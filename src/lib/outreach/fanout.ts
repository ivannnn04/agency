import supabaseAdmin from '@/lib/supabaseAdmin'
import { PROFILE_LINE, PROFILE_URL } from './playbook'
import type { Account, Job } from './engine'

// "Every account answers every brief": one brief, a separate letter from each
// account. The brief's first row in outreach_jobs is the one that was judged
// (rules, scam memory, score); every other account gets its own copy of that
// row with raw.brief_id pointing at it, so letters, sends, replies and results
// never mix. A copy waits (status "waiting") until its account has room today,
// and only then is its letter written.

const MARK = '::acc:'
export const copyId = (externalId: string, accountId: string) => `${externalId}${MARK}${accountId}`
// what the platform itself calls the brief
export const platformId = (externalId: string) => externalId.split(MARK)[0]
export const COPY_LIKE = `%${MARK}%`

// Older briefs are not answered by accounts that saw them late, and a letter
// that waited this long for a free place is dropped
export const FRESH_HOURS = 72
const briefId = (job: Pick<Job, 'id' | 'raw'>) => job.raw?.brief_id || job.id

// All rows of the same brief, this one included
export async function family(job: Pick<Job, 'id' | 'raw'>): Promise<Job[]> {
  const root = briefId(job)
  const [{ data: first }, { data: copies }] = await Promise.all([
    supabaseAdmin.from('outreach_jobs').select('*').eq('id', root),
    supabaseAdmin.from('outreach_jobs').select('*').eq('raw->>brief_id', root).limit(100),
  ])
  return [...(first ?? []), ...(copies ?? [])] as Job[]
}

// Nobody else writes to this brief any more: the client is already talking to
// one of us, or the brief is a scam. Letters on their way right now are left.
export async function stopOthers(job: Pick<Job, 'id' | 'raw'>, reason: string) {
  const others = (await family(job)).filter(j => j.id !== job.id).map(j => j.id)
  if (others.length === 0) return
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled', error: reason })
    .in('job_id', others).in('kind', ['bid', 'followup']).in('status', ['pending', 'draft'])
  await supabaseAdmin.from('outreach_jobs').update({ status: 'skipped', reject_reason: reason, updated_at: new Date().toISOString() })
    .in('id', others).in('status', ['new', 'waiting', 'card', 'approved'])
  await supabaseAdmin.from('outreach_proposals').update({ next_followup_at: null }).in('job_id', others)
}

// -------------------------------------------------------- who is writing --

export interface Sender { name: string; profileUrl: string; profileLine: string; lead: boolean }

const LATIN = /^[A-Za-z][A-Za-z' .-]{1,40}$/
export const latinName = (s: string | null | undefined) => {
  const n = String(s ?? '').trim().replace(/\s+/g, ' ')
  return LATIN.test(n) ? n : null
}

// The name and the profile a letter is signed with. Ivan's studio account is
// the one whose nick is in the playbook (on Dribbble also the oldest one, that
// was connected first); any other needs the name of its owner, otherwise a
// colleague's letter would be signed "Ivan".
export async function senderOf(acc: Account | null, platform: string): Promise<Sender | null> {
  const p = platform === 'behance' ? 'behance' : 'dribbble'
  const studio = { name: 'Ivan', profileUrl: PROFILE_URL[p], profileLine: PROFILE_LINE[p], lead: true }
  if (!acc) return studio
  const named = latinName(acc.sender_name)
  const studioNick = PROFILE_URL[p].split('/').pop()!
  let lead = [acc.seen_handle, acc.handle].some(h => String(h ?? '').trim().replace(/^@/, '').toLowerCase() === studioNick)
  if (!lead && p === 'dribbble') {
    const { data } = await supabaseAdmin.from('outreach_bot_accounts').select('id').eq('platform', p).order('created_at', { ascending: true }).limit(1)
    lead = data?.[0]?.id === acc.id
  }
  if (lead) return { ...studio, name: named ?? studio.name }
  const name = named ?? latinName(acc.owner_name)
  const nick = [acc.seen_handle, acc.handle].map(h => String(h ?? '').trim().replace(/^@/, '')).find(h => /^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$/.test(h))
  if (!name || !nick) return null
  const profileUrl = p === 'behance' ? `https://www.behance.net/${nick}` : `https://dribbble.com/${nick}`
  return { name, profileUrl, profileLine: `${p === 'behance' ? 'Behance' : 'Dribbble'}: ${profileUrl}`, lead: false }
}

// ---------------------------------------------------------- free places ----

export interface Limits { auto_enabled: boolean; pass_limit: number; max_failures_24h: number }

// How many more letters this account may take on now
export async function freePlaces(acc: Account, s: Limits, exceptJob?: string): Promise<number> {
  if (!s.auto_enabled || acc.status !== 'active' || !acc.token_hash) return 0
  if (!acc.last_seen_at || Date.now() - new Date(acc.last_seen_at).getTime() > 30 * 60_000) return 0
  // Behance has no credits
  if (acc.platform !== 'behance' && (acc.credits == null || acc.credits <= acc.min_credits)) return 0
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
  const { data: rows } = await supabaseAdmin.from('outreach_jobs').select('id, status, score, bid_attempts')
    .eq('account_id', acc.id).in('status', ['new', 'processing', 'approved']).limit(300)
  // a brief nobody has judged yet may still be rejected, and a letter put off
  // for a rewrite is checked again on its turn: they take no place
  const open = (rows ?? []).filter(j => j.id !== exceptJob && !(j.status === 'new' && (j.score == null || j.bid_attempts > 0)))
  const writing = open.filter(j => j.status === 'new' || j.status === 'processing').length
  const { data: acts } = await supabaseAdmin.from('outreach_actions').select('kind, status, approved_via, created_at')
    .eq('account_id', acc.id).in('kind', ['bid', 'followup']).neq('status', 'cancelled').gte('created_at', ago(24)).limit(500)
  const list = acts ?? []
  if (list.filter(a => a.status === 'failed').length >= s.max_failures_24h) return 0
  // until the platform has confirmed the first letter of this account, one at
  // a time: a broken form costs one brief, not ten
  if (!acc.test_passed) return 1 - open.length
  const auto = list.filter(a => a.kind === 'bid' && a.approved_via === 'auto')
  const lately = Date.now() - 0.75 * 3600_000
  return Math.min(
    acc.daily_limit - auto.length,
    s.pass_limit - auto.filter(a => new Date(a.created_at).getTime() >= lately).length,
  ) - writing
}

// Waiting letters whose account has room go to work, the newest brief first
export async function releaseWaiting(s: Limits) {
  const old = new Date(Date.now() - FRESH_HOURS * 3600_000).toISOString()
  const now = new Date().toISOString()
  await supabaseAdmin.from('outreach_jobs').update({ status: 'skipped', reject_reason: 'не дочекався місця в акаунта', updated_at: now })
    .eq('status', 'waiting').lt('created_at', old)
  const { data: accs } = await supabaseAdmin.from('outreach_bot_accounts').select('*').eq('status', 'active').not('token_hash', 'is', null)
  for (const acc of (accs ?? []) as Account[]) {
    const { data: rows } = await supabaseAdmin.from('outreach_jobs').select('id')
      .eq('account_id', acc.id).eq('status', 'waiting').order('created_at', { ascending: false }).limit(10)
    if (!rows?.length) continue
    const free = await freePlaces(acc, s)
    if (free <= 0) continue
    await supabaseAdmin.from('outreach_jobs').update({ status: 'new', bid_attempts: 0, updated_at: now })
      .in('id', rows.slice(0, free).map(r => r.id)).eq('status', 'waiting')
  }
}

// ------------------------------------------------------- distinct letters --

const plain = (t: string) => t.replace(/https?:\/\/\S+/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean)
const runs = (t: string, n = 5) => {
  const w = plain(t), out = new Set<string>()
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '))
  return out
}
// The share of this letter that repeats another one word for word (runs of five words)
export function overlap(a: string, b: string): number {
  const x = runs(a), y = runs(b)
  if (x.size === 0) return 0
  let same = 0
  for (const r of x) if (y.has(r)) same++
  return same / x.size
}
export function tooSimilar(letter: string, others: string[]): string | null {
  const max = Math.max(0, ...others.map(o => overlap(letter, o)))
  return max > 0.15 ? `лист на ${Math.round(max * 100)}% повторює лист іншого акаунта на цей же бриф: інший початок, інша думка, інші слова` : null
}
