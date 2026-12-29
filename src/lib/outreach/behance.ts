import crypto from 'crypto'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { AiError } from './ai'
import {
  aiTrouble, casesFor, clientAnswered, draftLetter, getAccount, getJob, logEvent, platformUrl, recordSent, repeatClient, setJob,
  type Account, type Job,
} from './engine'
import { COPY_LIKE, copyId, family, senderOf, tooSimilar } from './fanout'
import { categorize, parseBudgetUsd, ruleFilter, sameBrief, scamMatch } from './filter'
import { getSettings } from './settings'
import { firstNameOf, validateMessage } from './validate'

// Behance: the CRM writes, a person sends. Behance's rules forbid automation,
// so nothing here opens Behance: a person pastes the brief, copies the letter
// of each account, sends it by hand and marks it as sent. From there on it is
// the same list, follow-up dates, leads and statistics as for Dribbble.
//
// Job statuses: new → processing → draft → sent (or skipped / scam).

const P = 'behance'
const now = () => new Date().toISOString()
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString()
const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

export interface BriefInput { url?: unknown; title?: unknown; brief?: unknown; budget?: unknown; client?: unknown; accounts?: unknown; force?: unknown }

// A pasted brief: one row per chosen account; the letters are written one by
// one after that, so that each sees the ones before it
export async function addBrief(input: BriefInput): Promise<{ error: string } | { warning: string } | { ids: string[]; note: string }> {
  const url = clean(input.url, 500), title = clean(input.title, 300), brief = clean(input.brief, 12000)
  if (url && !platformUrl(P, url)) return { error: 'Посилання має бути на behance.net' }
  if (brief.replace(/\s+/g, '').length < 40) return { error: 'Встав повний текст вакансії: з кількох слів лист не написати' }

  const wanted = new Set(Array.isArray(input.accounts) ? input.accounts.map(String) : [])
  const { data: accs } = await supabaseAdmin.from('outreach_bot_accounts').select('*').eq('platform', P).eq('status', 'active').order('created_at')
  const chosen = ((accs ?? []) as Account[]).filter(a => wanted.has(a.id))
  if (chosen.length === 0) return { error: 'Вибери хоча б один акаунт Behance' }
  const ready: Account[] = [], nameless: string[] = []
  for (const a of chosen) if (await senderOf(a, P)) ready.push(a); else nameless.push(a.handle)
  if (ready.length === 0) return { error: `Впиши «Ім'я в бідах» латинкою (Акаунти): ${nameless.join(', ')}` }

  // the same vacancy pasted again: only the accounts that have no letter yet
  const number = /\/joblist\/(\d+)/.exec(url)?.[1]
  const externalId = number ?? 'b' + crypto.createHash('sha256').update(brief.toLowerCase().replace(/\s+/g, ' ')).digest('hex').slice(0, 20)
  const { data: known } = await supabaseAdmin.from('outreach_jobs').select('*').eq('platform', P)
    .not('external_id', 'like', COPY_LIKE).gte('created_at', daysAgo(60)).order('created_at', { ascending: false }).limit(1000)
  const root = ((known ?? []) as Job[]).find(k => k.external_id === externalId) ?? ((known ?? []) as Job[]).find(k => sameBrief(k.brief, brief))
  const rows = root ? await family(root) : []
  if (rows.length > 0) {
    if (rows.some(r => r.status === 'scam')) return { error: 'Цей бриф уже позначено як скам' }
    const { data: talks } = await supabaseAdmin.from('outreach_proposals').select('id').in('job_id', rows.map(r => r.id)).not('replied_at', 'is', null).limit(1)
    if (talks?.length) return { error: 'Цей клієнт уже відповів одному з наших акаунтів: інші йому не пишуть' }
  }
  const left = ready.filter(a => !rows.some(r => r.account_id === a.id))
  if (left.length === 0) return { error: 'На цей бриф листи для вибраних акаунтів уже є' }

  if (!input.force) {
    const rule = ruleFilter({ title, brief, budget_text: clean(input.budget, 120) }, { stopTopics: [], budgetFloor: 0, bidAll: true })
    if (rule.scam) return { warning: `Схоже на скам: ${rule.reason}` }
    const { data: scams } = await supabaseAdmin.from('outreach_jobs').select('id, title, brief').eq('status', 'scam').order('updated_at', { ascending: false }).limit(200)
    const hit = scamMatch(`${title} ${brief}`, (scams ?? []).map(x => ({ id: x.id as string, text: `${x.title ?? ''} ${x.brief ?? ''}`, t: x.title as string | null })))
    if (hit) return { warning: `Схоже на джобу, яку ти позначив як скам${hit.t ? `: «${hit.t}»` : ''}` }
  }

  const base = root
    ? { url: root.url, title: root.title, brief: root.brief, budget_text: root.budget_text, budget_usd: root.budget_usd, client_name: root.client_name }
    : {
        url: url || null, title: title || null, brief, budget_text: clean(input.budget, 120) || null,
        budget_usd: parseBudgetUsd(clean(input.budget, 120)), client_name: clean(input.client, 120) || null,
      }
  const row = (a: Account, external_id: string, raw: Record<string, unknown>) =>
    ({ ...base, platform: P, external_id, account_id: a.id, status: 'new', raw })
  const ids: string[] = []
  let first = root
  if (!first) {
    const { data, error } = await supabaseAdmin.from('outreach_jobs').insert(row(left[0], externalId, {})).select('*').single()
    if (error || !data) return { error: /duplicate|unique/i.test(error?.message ?? '') ? 'Цей бриф уже додано' : error?.message ?? 'Не вдалося зберегти бриф' }
    first = data as Job
    ids.push(first.id)
  }
  const rest = left.filter(a => a.id !== first!.account_id)
  if (rest.length > 0) {
    const { data, error } = await supabaseAdmin.from('outreach_jobs')
      .upsert(rest.map(a => row(a, copyId(first!.external_id, a.id), { brief_id: first!.id })), { onConflict: 'platform,external_id', ignoreDuplicates: true }).select('id, account_id')
    if (error) return { error: error.message }
    for (const a of rest) { const r = (data ?? []).find(x => x.account_id === a.id); if (r) ids.push(r.id) }
  }
  await supabaseAdmin.from('outreach_jobs').update({ category: categorize(title, brief, null) }).in('id', ids)   // fails quietly before the migration
  await logEvent('brief_added', `Behance: бриф додано вручну, листів ${ids.length}`, { job: first.id })
  return { ids, note: nameless.length ? `Без листа (немає «Ім'я в бідах» латинкою): ${nameless.join(', ')}` : '' }
}

// Writes the letter of one account, or writes it anew
export async function writeDraft(id: string, note?: string): Promise<{ ok: boolean; error?: string }> {
  const from = note ? 'draft' : 'new'
  const { data: claimed } = await supabaseAdmin.from('outreach_jobs').update({ status: 'processing', updated_at: now() })
    .eq('id', id).eq('platform', P).eq('status', from).select('*')
  const job = claimed?.[0] as Job | undefined
  if (!job) return { ok: false, error: 'Цей лист уже пишеться або його вже надіслано' }
  // the letters still waiting are this run's too: the background pass, which
  // picks up abandoned ones, leaves them alone meanwhile
  await supabaseAdmin.from('outreach_jobs').update({ updated_at: now() }).eq('status', 'new').in('id', (await family(job)).map(j => j.id))
  // only while it is still ours: the brief may have been skipped meanwhile
  const finish = (patch: Partial<Job>) => supabaseAdmin.from('outreach_jobs').update({ ...patch, updated_at: now() }).eq('id', id).eq('status', 'processing')
  try {
    const [acc, s] = await Promise.all([getAccount(job.account_id), getSettings()])
    const sender = acc && await senderOf(acc, P)
    if (!acc || !sender) {
      await finish({ status: 'draft', bid_problem: 'впиши «Ім\'я в бідах» латинкою (Акаунти) і натисни «Переписати»' })
      return { ok: false, error: 'Немає імені для підпису' }
    }
    const cases = await casesFor(acc.id, P)
    if (cases.length === 0) {
      await finish({ status: 'draft', bid_problem: 'у CRM немає активних кейсів' })
      return { ok: false, error: 'У CRM немає активних кейсів' }
    }
    const { bid, check, meta } = await draftLetter(job, { accId: acc.id, platform: P, sender, cases, firstName: firstNameOf(job.client_name), everyAccount: true }, note)
    const problems = [
      ...check.problems,
      meta.no_close_case ? 'немає близького кейсу' : null,
      await repeatClient(job, { ...s, every_account: true }, acc) ? 'цей акаунт уже писав цьому клієнту' : null,
    ].filter(Boolean)
    await finish({ status: 'draft', bid_text: bid, bid_attempts: 0, bid_problem: problems.join('; ') || null })
    return { ok: true }
  } catch (e) {
    if (e instanceof AiError) await aiTrouble(e)
    const message = ((e as Error).message || 'помилка').slice(0, 300)
    const attempts = job.bid_attempts + 1
    // a rewrite keeps the old text; a first letter is tried again later
    await finish({ status: note || attempts >= 4 ? 'draft' : 'new', bid_attempts: attempts, bid_problem: `Claude не відповів: ${message}` })
    return { ok: false, error: `Claude не відповів: ${message}` }
  }
}

// Letters left unwritten because the page was closed
export async function finishDrafts(budgetMs: number) {
  const started = Date.now()
  const { data } = await supabaseAdmin.from('outreach_jobs').select('id').eq('platform', P).eq('status', 'new')
    .lt('updated_at', new Date(Date.now() - 5 * 60_000).toISOString()).order('created_at', { ascending: true }).limit(10)
  let done = 0
  for (const j of data ?? []) {
    if (Date.now() - started > budgetMs) break
    if ((await writeDraft(j.id)).ok) done++
  }
  return done
}

export async function saveDraft(id: string, text: string): Promise<string | null> {
  const job = await getJob(id)
  if (!job || job.platform !== P || job.status !== 'draft') return 'Цей лист уже не чернетка'
  const t = text.trim().slice(0, 4000)
  if (!t) return 'Порожній лист'
  const acc = await getAccount(job.account_id)
  const check = validateMessage(t, { kind: 'bid', platform: P, cases: await casesFor(job.account_id, P), sender: await senderOf(acc, P) ?? undefined })
  const copied = tooSimilar(t, (await family(job)).filter(j => j.id !== id && j.bid_text).map(j => j.bid_text!))
  await supabaseAdmin.from('outreach_jobs').update({ bid_meta: { ...(job.bid_meta ?? {}), cases: check.caseCodes, hook: 'manual' } }).eq('id', id)
  await setJob(id, { bid_text: t, bid_problem: [...check.problems, copied].filter(Boolean).join('; ') || null })
  return null
}

// The person has sent the letter on Behance and says so
export async function markSent(id: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('outreach_jobs').update({ status: 'processing', updated_at: now() })
    .eq('id', id).eq('platform', P).eq('status', 'draft').not('bid_text', 'is', null).select('*')
  const job = data?.[0] as Job | undefined
  if (!job) return 'Цей лист уже позначено або він ще не написаний'
  const acc = await getAccount(job.account_id)
  const res = acc ? await recordSent(job, acc, { via: 'manual', text: job.bid_text!, followups: true }) : { id: null, error: 'Акаунт видалено' }
  if (!acc || !res.id) {
    await setJob(id, { status: 'draft' })
    return `Не збережено: ${res.error ?? 'помилка бази'}`
  }
  await logEvent('sent', 'Behance: лист надіслано вручну', { account: acc.id, job: id })
  return null
}

// Pressed by mistake: the letter is a draft again
export async function unmarkSent(id: string): Promise<string | null> {
  const job = await getJob(id)
  if (!job || job.platform !== P || job.status !== 'sent') return 'Цей лист не позначено як надісланий'
  if (job.proposal_id) {
    const { data: gone, error } = await supabaseAdmin.from('outreach_proposals').delete()
      .eq('id', job.proposal_id).eq('status', 'sent').eq('followup_stage', 0).is('replied_at', null).select('id')
    if (error) return error.message
    if (!gone?.length) {
      const { data: still } = await supabaseAdmin.from('outreach_proposals').select('id').eq('id', job.proposal_id).maybeSingle()
      if (still) return 'Тут уже є відповідь або фолоуап: позначку не зняти'
    }
    await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).eq('proposal_id', job.proposal_id).eq('status', 'draft')
  }
  await setJob(id, { status: 'draft', proposal_id: null })
  return null
}

// The whole vacancy is not for us: every letter that is not sent yet
export async function skipBrief(id: string): Promise<string | null> {
  const job = await getJob(id)
  if (!job || job.platform !== P) return 'Бриф не знайдено'
  await supabaseAdmin.from('outreach_jobs').update({ status: 'skipped', reject_reason: 'пропущено вручну', updated_at: now() })
    .in('id', (await family(job)).map(j => j.id)).in('status', ['new', 'processing', 'draft'])
  return null
}

export async function followupDone(actionId: string, sent: boolean): Promise<string | null> {
  const { data: rows } = await supabaseAdmin.from('outreach_actions')
    .update({ status: sent ? 'done' : 'cancelled', approved_via: 'manual', done_at: now() })
    .eq('id', actionId).eq('kind', 'followup').eq('status', 'draft').select('*')
  const a = rows?.[0]
  if (!a) return 'Вже вирішено'
  const s = await getSettings()
  const { data: p } = await supabaseAdmin.from('outreach_proposals').select('sent_at, status').eq('id', a.proposal_id).maybeSingle()
  if (!p) return null
  const stage = Number((a.payload as { stage?: number }).stage ?? 1)
  // a person may send late: the next one still comes a day later at the earliest
  const next = p.status === 'sent' && stage < s.followup_days.length
    ? new Date(Math.max(new Date(p.sent_at).getTime() + s.followup_days[stage] * 86400_000, Date.now() + 86400_000)).toISOString()
    : null
  await supabaseAdmin.from('outreach_proposals')
    .update({ followup_stage: stage, next_followup_at: next, ...(sent ? { last_our_message_at: now() } : {}) }).eq('id', a.proposal_id)
  return null
}

// The client answered on Behance; the person pastes the message here
export async function saveReply(jobId: string, text: string): Promise<string | null> {
  const message = text.trim().slice(0, 10000)
  if (!message) return 'Встав текст відповіді'
  const job = await getJob(jobId)
  if (!job || job.platform !== P || !job.proposal_id) return 'Спершу познач лист як надісланий'
  const [{ data: p }, acc] = await Promise.all([
    supabaseAdmin.from('outreach_proposals').select('*').eq('id', job.proposal_id).maybeSingle(), getAccount(job.account_id),
  ])
  if (!p || !acc) return 'Запис про лист або акаунт видалено'
  const { error } = await supabaseAdmin.from('outreach_replies').insert({ proposal_id: p.id, message })
  if (error) return error.message
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).eq('proposal_id', p.id).eq('kind', 'followup').eq('status', 'draft')
  await supabaseAdmin.from('outreach_proposals').update({
    client_reply: message, replied_at: now(), next_followup_at: null, ...(p.status === 'sent' ? { status: 'replied' } : {}),
  }).eq('id', p.id)
  await clientAnswered(p, acc, [message])
  return null
}

// Everything the Behance tab shows
export async function behanceBoard() {
  const { data: jobs, error } = await supabaseAdmin.from('outreach_jobs')
    .select('id, url, title, brief, budget_text, client_name, status, account_id, proposal_id, bid_text, bid_problem, raw, created_at, updated_at')
    .eq('platform', P).in('status', ['new', 'processing', 'draft', 'sent']).gte('created_at', daysAgo(30))
    .order('created_at', { ascending: false }).limit(600)
  if (error) return { error: error.message }
  const ids = (jobs ?? []).map(j => j.proposal_id).filter(Boolean) as string[]
  const proposals: Record<string, unknown>[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabaseAdmin.from('outreach_proposals').select('id, status, sent_at, followup_stage, next_followup_at, client_reply').in('id', ids.slice(i, i + 100))
    proposals.push(...(data ?? []))
  }
  const { data: accs } = await supabaseAdmin.from('outreach_bot_accounts').select('id').eq('platform', P)
  const { data: acts } = accs?.length
    ? await supabaseAdmin.from('outreach_actions').select('id, account_id, job_id, payload, created_at')
        .eq('kind', 'followup').eq('status', 'draft').in('account_id', accs.map(a => a.id)).order('created_at', { ascending: true }).limit(200)
    : { data: [] }
  return {
    jobs: (jobs ?? []).map(({ raw, ...j }) => ({ ...j, brief_id: (raw as { brief_id?: string } | null)?.brief_id ?? j.id })),
    proposals,
    followups: (acts ?? []).map(a => ({
      id: a.id, account_id: a.account_id, job_id: a.job_id, created_at: a.created_at,
      stage: (a.payload as { stage?: number }).stage ?? 1, text: (a.payload as { message?: string }).message ?? '',
    })),
  }
}
