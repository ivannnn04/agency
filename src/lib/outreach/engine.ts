import crypto from 'crypto'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { sendPushTo } from '@/lib/pushServer'
import { getSettings, getMarker, setMarker, type OutreachSettings } from './settings'
import { ruleFilter, scamMatch, parseBudgetUsd, costRange, SERVICES, briefKey, sameBrief, JUNK_TITLE, categorize, CATEGORY_LABEL, normHandle } from './filter'
import { scoreJob, writeBid, writeFollowup, AiError, type BidDraft, type CaseRow } from './ai'
import { validateMessage, firstNameOf } from './validate'
import { notify, esc, type Buttons } from './telegram'
import { ensureLead, SOURCE_LABEL } from './leads'
import {
  COPY_LIKE, FRESH_HOURS, copyId, family, freePlaces, platformId, releaseWaiting, senderOf, stopOthers, tooSimilar,
} from './fanout'

// The brain of the outreach autopilot. The extension in each account only
// reads pages and presses buttons; every decision is made here.

export interface Account {
  id: string
  platform: 'dribbble' | 'behance'
  handle: string
  owner_name: string | null
  sender_name: string | null
  voice: 'we' | 'i'
  status: 'active' | 'paused'
  pause_reason: string | null
  paused_until: string | null
  auto_send: boolean
  daily_limit: number
  followup_daily_limit: number
  min_credits: number
  credits: number | null
  test_passed: boolean
  last_seen_at: string | null
  last_scan_at: string | null
  ext_version: string | null
  specialties?: string[] | null      // kinds of briefs this account takes; empty = any
  seen_handle?: string | null        // who is logged in in its Chrome profile, as last seen
  seen_handle_at?: string | null
  token_hash?: string | null
}

export interface Job {
  id: string
  platform: string
  external_id: string
  url: string | null
  title: string | null
  brief: string | null
  budget_text: string | null
  budget_usd: number | null
  client_name: string | null
  status: string
  reject_reason: string | null
  score: number | null
  score_reason: string | null
  account_id: string | null
  proposal_id: string | null
  bid_text: string | null
  bid_attempts: number
  bid_problem: string | null
  bid_meta?: { hook?: string; cases?: string[]; no_close_case?: boolean } | null
  raw?: { category?: string | null; timeline?: string | null; posted?: string | null; client_handle?: string | null; page?: boolean | null
    brief_id?: string | null } | null       // a copy of this brief for another account (fanout.ts)
  category?: string | null
  telegram_message_id: number | null
  created_at: string
  updated_at: string
}

const now = () => new Date().toISOString()
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const PLATFORM_HOSTS: Record<string, RegExp> = {
  dribbble: /^https:\/\/(www\.)?dribbble\.com\//,
  behance: /^https:\/\/(www\.)?behance\.net\//,
}
export const platformUrl = (platform: string, url: string | null | undefined) =>
  !!url && (PLATFORM_HOSTS[platform]?.test(url) ?? false)

export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex')

export async function accountFromRequest(req: Request): Promise<Account | null> {
  const h = req.headers.get('authorization') ?? ''
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : ''
  if (token.length < 20) return null
  const { data } = await supabaseAdmin.from('outreach_bot_accounts').select('*').eq('token_hash', hashToken(token)).maybeSingle()
  return (data as Account) ?? null
}

export async function logEvent(kind: string, message: string, ids: { account?: string | null; job?: string | null } = {}, data?: unknown) {
  await supabaseAdmin.from('outreach_events').insert({
    kind, message: message.slice(0, 2000), account_id: ids.account ?? null, job_id: ids.job ?? null, data: data ?? null,
  })
}

const accLabel = (a: Pick<Account, 'platform' | 'handle'>) => `${SOURCE_LABEL[a.platform] ?? a.platform} · ${esc(a.handle)}`

// ---------------------------------------------------------------- pairing --

export async function pairAccount(code: string, extVersion?: string) {
  const c = code.trim().toUpperCase()
  if (c.length < 6) return null
  const { data: acc } = await supabaseAdmin
    .from('outreach_bot_accounts')
    .select('*')
    .eq('pair_code', c)
    .gt('pair_code_expires', now())
    .maybeSingle()
  if (!acc) return null
  const token = crypto.randomBytes(32).toString('base64url')
  await supabaseAdmin.from('outreach_bot_accounts').update({
    token_hash: hashToken(token), pair_code: null, pair_code_expires: null,
    last_seen_at: now(), ext_version: extVersion ?? null,
    // someone is sitting at this Chrome right now: the next page read checks the login again
    ...(personPause(acc as Account) ? { status: 'active', pause_reason: null, paused_until: null } : {}),
  }).eq('id', acc.id)
  await setMarker(`paired_${acc.id}`, now())
  await logEvent('paired', 'Розширення підключено', { account: acc.id })
  await notify(`🔌 Розширення підключено: ${accLabel(acc as Account)}`)
  return { token, account: acc as Account }
}

// ------------------------------------------------------------ stop events --

export async function pauseAccount(acc: Account, kind: string, message: string, hint?: string) {
  const s = await getSettings()
  const rate = /rate|429|too many/i.test(kind + message)
  const until = rate ? new Date(Date.now() + s.rate_limit_pause_hours * 3600_000).toISOString() : null
  await supabaseAdmin.from('outreach_bot_accounts').update({
    status: 'paused', pause_reason: `${kind}: ${message}`.slice(0, 300), paused_until: until,
  }).eq('id', acc.id)
  await logEvent('stop', `${kind}: ${message}`, { account: acc.id })
  await notify(
    `⛔️ <b>Стоп-подія</b> — ${accLabel(acc)}\n${esc(kind)}: ${esc(message)}\n\n` +
    (until
      ? `Акаунт на паузі до ${new Date(until).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' })}, потім продовжить сам.`
      : hint ?? 'Акаунт на паузі. Пройди перевірку / увійди руками в цьому Chrome, потім натисни «Продовжити» в розширенні або надішли /resume.') +
    '\nІнші акаунти працюють далі.',
    { urgent: true },
  )
}

// A pause that only a person at that Chrome can end: signing in or passing a
// check. Rate limits, a wrong login and a manual pause are not among them.
const personPause = (acc: Account) =>
  acc.status === 'paused' && /^(logged_out|human_verification|http_405)\b/.test(acc.pause_reason ?? '')

// The «Я увійшов, продовжити» button in the extension
export async function resumeByPerson(acc: Account) {
  if (acc.status === 'active') return { ok: true }
  if (!personPause(acc)) return { ok: false, error: 'Цю паузу знімають у CRM → Аутріч → Автопілот → Акаунти' }
  await supabaseAdmin.from('outreach_bot_accounts').update({ status: 'active', pause_reason: null, paused_until: null }).eq('id', acc.id)
  await logEvent('resumed', 'Паузу знято з розширення', { account: acc.id })
  return { ok: true }
}

async function resumeIfDue(acc: Account): Promise<Account> {
  if (acc.status !== 'paused' || !acc.paused_until || acc.paused_until > now()) return acc
  await supabaseAdmin.from('outreach_bot_accounts').update({ status: 'active', pause_reason: null, paused_until: null }).eq('id', acc.id)
  await notify(`▶️ ${accLabel(acc)} — пауза після ліміту минула, продовжую.`)
  return { ...acc, status: 'active', pause_reason: null, paused_until: null }
}

// ------------------------------------------------------------ heartbeat ----

export async function heartbeat(acc: Account, extVersion?: string) {
  const offline = await getMarker(`offline_${acc.id}`)
  await supabaseAdmin.from('outreach_bot_accounts').update({ last_seen_at: now(), ext_version: extVersion ?? acc.ext_version }).eq('id', acc.id)
  if (offline) {
    await setMarker(`offline_${acc.id}`, '')
    await notify(`✅ ${accLabel(acc)} — розширення знову на зв'язку.`)
  }
  acc = await resumeIfDue(acc)
  await nudgeOldExtension(acc, extVersion ?? acc.ext_version)
  const s = await getSettings()
  return {
    account: { id: acc.id, platform: acc.platform, handle: acc.handle, status: acc.status, pause_reason: acc.pause_reason },
    selectors: s.selectors[acc.platform] ?? {},
    scan_minutes: Math.max(10, Number(s.scan_minutes) || 60),
  }
}

// ------------------------------------------------------------- identity ----
// Each account runs in its own Chrome profile. The extension tells which
// login it sees on the platform's pages; the first one seen is remembered.
// A different login later, or the same login in two profiles, pauses the
// account: otherwise bids would go out from the wrong account and replies
// would be counted for the wrong one.

export const MIN_IDENTITY_VERSION = '1.7.0'

export async function checkIdentity(acc: Account, who: unknown): Promise<{ acc: Account; mismatch: boolean }> {
  const w = (who && typeof who === 'object' ? who : {}) as { handle?: unknown }
  const h = normHandle(typeof w.handle === 'string' ? w.handle : '')
  if (!h || !/^[a-z0-9][a-z0-9_.-]{1,59}$/.test(h)) return { acc, mismatch: false }
  const seen = acc.seen_handle ? normHandle(acc.seen_handle) : null
  if (seen === h) {
    if (!acc.seen_handle_at || new Date(acc.seen_handle_at).getTime() < Date.now() - 3600_000) {
      await supabaseAdmin.from('outreach_bot_accounts').update({ seen_handle_at: now() }).eq('id', acc.id)
    }
    return { acc, mismatch: false }
  }
  if (!seen) {
    const { data: twins } = await supabaseAdmin.from('outreach_bot_accounts').select('id, handle')
      .eq('platform', acc.platform).eq('seen_handle', h).neq('id', acc.id).not('token_hash', 'is', null)
    const { error } = await supabaseAdmin.from('outreach_bot_accounts').update({ seen_handle: h, seen_handle_at: now() }).eq('id', acc.id)
    if (error) return { acc, mismatch: false }   // the multi-account migration is not run yet
    if (twins?.length) {
      await pauseAccount(acc, 'same_login',
        `у цьому Chrome увійдено в той самий акаунт @${h}, що й у профілі ${twins.map(t => t.handle).join(', ')}`,
        'Один вхід — один профіль Chrome: інакше подачі й відповіді змішаються. Увійди в цьому профілі в інший акаунт, потім у CRM натисни «Підтвердити новий вхід».')
      return { acc: { ...acc, seen_handle: h, status: 'paused' }, mismatch: true }
    }
    await logEvent('login', `У Chrome увійдено як @${h}`, { account: acc.id })
    await notify(`🔐 ${accLabel(acc)}: у цьому Chrome увійдено як @${esc(h)}. Якщо це не той акаунт — постав паузу в CRM.`)
    return { acc: { ...acc, seen_handle: h, seen_handle_at: now() }, mismatch: false }
  }
  if (acc.status === 'active') {
    await pauseAccount(acc, 'wrong_account', `у цьому Chrome тепер увійдено як @${h}, а був @${seen}`,
      'Подачі зупинено, щоб не піти не з того акаунта. Поверни вхід, або, якщо так і треба, у CRM натисни «Підтвердити новий вхід».')
  }
  return { acc: { ...acc, status: 'paused' }, mismatch: true }
}

// Several profiles of one platform need the extension that reports its login
async function nudgeOldExtension(acc: Account, version: string | null | undefined) {
  if (!older(version, MIN_IDENTITY_VERSION)) return
  const { count } = await supabaseAdmin.from('outreach_bot_accounts').select('id', { count: 'exact', head: true })
    .eq('platform', acc.platform).not('token_hash', 'is', null)
  if ((count ?? 0) < 2) return
  const day = now().slice(0, 10)
  if ((await getMarker(`identity_ext_${acc.id}`)) === day) return
  await setMarker(`identity_ext_${acc.id}`, day)
  await notify(`⬆️ ${accLabel(acc)}: онови розширення до ${MIN_IDENTITY_VERSION} — з кількома акаунтами воно перевіряє, хто залогінений у цьому Chrome.`)
}

// --------------------------------------------------------------- intake ----

export interface ExtJob {
  external_id: string
  url?: string
  title?: string
  brief?: string
  budget_text?: string
  client_name?: string
  responded?: boolean      // the platform shows we have already answered this brief
  raw?: unknown
}

export async function ingestJobs(acc: Account, jobs: ExtJob[], credits: number | null) {
  await supabaseAdmin.from('outreach_bot_accounts').update({
    last_scan_at: now(), last_seen_at: now(), ...(credits != null ? { credits } : {}),
  }).eq('id', acc.id)

  const s = await getSettings()
  const since = new Date(Date.now() - 60 * 86400_000).toISOString()
  const { data: known } = await supabaseAdmin.from('outreach_jobs').select('*')
    .eq('platform', acc.platform).gte('created_at', since).not('external_id', 'like', COPY_LIKE)
    .order('created_at', { ascending: false }).limit(2000)
  const { data: copies } = await supabaseAdmin.from('outreach_jobs').select('id, external_id, brief, status, account_id')
    .eq('platform', acc.platform).eq('account_id', acc.id).gte('created_at', since).like('external_id', COPY_LIKE)
    .order('created_at', { ascending: false }).limit(1000)
  // This account's own rows: what its board says about "answered" is about them
  const own = [...(known ?? []).filter(k => !s.every_account || k.account_id === acc.id), ...(copies ?? [])]

  // Briefs the platform marks as already answered: never bid on them again
  for (const j of jobs.filter(x => x.responded)) {
    const mine = own.filter(k => platformId(k.external_id) === String(j.external_id) || sameBrief(k.brief, j.brief))
    for (const k of mine) {
      if (['sent', 'skipped', 'scam', 'rejected', 'failed'].includes(k.status)) continue
      await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled', error: 'на майданчику вже подано' })
        .eq('job_id', k.id).eq('kind', 'bid').in('status', ['pending', 'draft'])
      await setJob(k.id, { status: 'skipped', reject_reason: 'на майданчику вже подано на цей бриф' })
      k.status = 'skipped'
    }
  }

  // Extension 1.8 took the wrong title and judged Behance jobs by the title
  // alone: those get read properly and judged once more
  if (acc.platform === 'behance') {
    for (const k of (known ?? []) as Job[]) {
      const again = ['waiting', 'card'].includes(k.status) || (k.status === 'rejected' && /^(Claude:|не наш профіль|без бюджету)/.test(k.reject_reason ?? ''))
      const j = again && k.raw?.page == null && unread(k) && k.account_id === acc.id && jobs.find(x => String(x.external_id) === k.external_id && !x.responded)
      if (j) await setJob(k.id, { status: 'new', reject_reason: null, score: null, score_reason: null, bid_text: null, title: j.title?.slice(0, 300) ?? k.title, brief: j.brief?.slice(0, 12000) ?? k.brief, raw: { ...(k.raw ?? {}), page: false } })
    }
  }

  const rows = jobs
    .filter(j => !j.responded && j.external_id && (j.brief || j.title))
    .slice(0, 100)
    .map(j => ({
      platform: acc.platform,
      external_id: String(j.external_id).slice(0, 120),
      url: platformUrl(acc.platform, j.url) ? j.url!.slice(0, 500) : null,
      title: j.title && !JUNK_TITLE.test(j.title.trim()) ? j.title.slice(0, 300) : null,
      brief: j.brief?.slice(0, 12000) ?? null,
      budget_text: j.budget_text?.slice(0, 120) ?? null,
      budget_usd: parseBudgetUsd(j.budget_text),
      client_name: j.client_name?.slice(0, 120) ?? null,
      account_id: acc.id,
      // page: has the job's own page been read (Behance shows no text in the list)
      raw: acc.platform === 'behance' ? { ...((j.raw as object | null) ?? {}), page: false } : j.raw ?? null,
    }))
  // Every account writes its own letter: a brief that another account brought
  // in and that passed the checks gets a row for this account too
  let added = 0
  if (s.every_account) {
    const specs = acc.specialties ?? []
    const fresh = Date.now() - FRESH_HOURS * 3600_000
    const mine: Record<string, unknown>[] = []
    for (const r of rows) {
      const k = ((known ?? []) as Job[]).find(x => x.external_id === r.external_id) ?? ((known ?? []) as Job[]).find(x => sameBrief(x.brief, r.brief))
      if (!k || k.account_id === acc.id || new Date(k.created_at).getTime() < fresh) continue
      if (k.score == null || !['waiting', 'card', 'approved', 'sent', 'failed', 'skipped'].includes(k.status)) continue
      if (k.status === 'skipped' && k.reject_reason === SKIPPED_BY_HAND) continue
      if (own.some(o => platformId(o.external_id) === r.external_id || sameBrief(o.brief, r.brief))) continue
      const category = k.category ?? categorize(k.title, k.brief, k.raw?.category)
      if (specs.length > 0 && !specs.includes(category)) continue
      mine.push({
        ...r, external_id: copyId(r.external_id, acc.id), title: r.title ?? k.title, client_name: r.client_name ?? k.client_name,
        status: 'waiting', score: k.score, score_reason: k.score_reason, raw: { ...(k.raw ?? {}), ...(r.raw ?? {}), brief_id: k.id },
        // the list cuts the text; the first account has read the whole job page
        brief: (k.brief?.length ?? 0) > (r.brief?.length ?? 0) ? k.brief : r.brief,
        ...('category' in k ? { category } : {}),
      })
    }
    if (mine.length > 0) {
      const { data } = await supabaseAdmin.from('outreach_jobs')
        .upsert(mine, { onConflict: 'platform,external_id', ignoreDuplicates: true }).select('id')
      added = data?.length ?? 0
    }
  }
  // The same brief already known under another id (older scans had no real ids)
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]
    const dup = (known ?? []).some(k => k.external_id !== r.external_id && sameBrief(k.brief, r.brief)) ||
      rows.some((o, n) => n < i && sameBrief(o.brief, r.brief))
    if (dup) rows.splice(i, 1)
  }
  let fresh = 0
  if (rows.length > 0) {
    // Seen before (by this or another account) → ignored; one job, one bid
    const { data } = await supabaseAdmin
      .from('outreach_jobs')
      .upsert(rows, { onConflict: 'platform,external_id', ignoreDuplicates: true })
      .select('id')
    fresh = data?.length ?? 0
  }
  await logEvent('scan', `Дошка прочитана: ${rows.length} карток, нових ${fresh}${added ? `, до листа від цього акаунта ${added}` : ''}${credits != null ? `, кредитів ${credits}` : ''}`, { account: acc.id })

  if (credits != null && credits <= acc.min_credits) {
    const day = now().slice(0, 10)
    if ((await getMarker(`credits_${acc.id}`)) !== day) {
      await setMarker(`credits_${acc.id}`, day)
      await notify(`🪙 Мало кредитів: ${accLabel(acc)} — лишилось ${credits} (поріг ${acc.min_credits}). Автовідправка для акаунта стоїть.`)
    }
  }
  return { seen: rows.length, fresh }
}

// ---------------------------------------------------------- processing -----

// Dribbble letters use only cases published on Dribbble; Behance letters may
// use Behance and Dribbble cases
async function casesFor(accountId: string | null, platform: string): Promise<CaseRow[]> {
  let q = supabaseAdmin.from('outreach_cases')
    .select('id, code, platform, title, label, industry, kind, fits, url, extra_urls, proofs, details, shots').eq('active', true)
  q = accountId ? q.or(`account_id.is.null,account_id.eq.${accountId}`) : q.is('account_id', null)
  if (platform !== 'behance') q = q.eq('platform', 'dribbble')
  const { data } = await q.order('code').limit(80)
  return (data ?? []) as CaseRow[]
}

async function getAccount(id: string | null): Promise<Account | null> {
  if (!id) return null
  const { data } = await supabaseAdmin.from('outreach_bot_accounts').select('*').eq('id', id).maybeSingle()
  return (data as Account) ?? null
}

async function setJob(id: string, patch: Partial<Job>) {
  await supabaseAdmin.from('outreach_jobs').update({ ...patch, updated_at: now() }).eq('id', id)
}

async function aiTrouble(e: AiError) {
  if (e.kind !== 'limit' && e.kind !== 'billing') return
  const slot = String(Math.floor(Date.now() / (6 * 3600_000)))
  if ((await getMarker('ai_alert')) === slot) return
  await setMarker('ai_alert', slot)
  await notify(
    e.kind === 'billing'
      ? `🧠 <b>Claude недоступний</b>: закінчився баланс API або немає ключа.\n${esc(e.message).slice(0, 300)}\nДжоби чекають і обробляться, щойно баланс поповниться.`
      : `🧠 Claude перевантажений / ліміт запитів. Спробую ще на наступних проходах, нічого не губиться.`,
    { urgent: true },
  )
}

// Jobs that wait: new ones, retries after a Claude failure (with backoff),
// and stuck "processing" rows (a function that died mid-way)
export async function processPending(timeBudgetMs = 200_000) {
  const started = Date.now()
  await supabaseAdmin.from('outreach_jobs').update({ status: 'new' }).eq('status', 'processing').lt('updated_at', hoursAgo(0.2))
  await releaseWaiting(await getSettings())
  await clearOldCards()
  const { data: jobs } = await supabaseAdmin
    .from('outreach_jobs')
    .select('*')
    .eq('status', 'new')
    .order('created_at', { ascending: true })
    .limit(200)
  let done = 0
  for (const job of (jobs ?? []) as Job[]) {
    if (done >= 12 || Date.now() - started > timeBudgetMs) break
    if (job.bid_attempts > 0 && new Date(job.updated_at).getTime() > Date.now() - Math.min(job.bid_attempts, 6) * 10 * 60_000) continue
    // claim it: two parallel ticks never process the same job twice
    const { data: claimed } = await supabaseAdmin
      .from('outreach_jobs').update({ status: 'processing', updated_at: now() })
      .eq('id', job.id).eq('status', 'new').select('id')
    if (!claimed?.length) continue
    try {
      await processJob(job)
    } catch (e) {
      if (e instanceof AiError) {
        await aiTrouble(e)
        const attempts = job.bid_attempts + 1
        if (job.created_at < hoursAgo(FRESH_HOURS)) {
          await setJob(job.id, { status: 'skipped', bid_attempts: attempts, reject_reason: `Claude не відповів: ${e.message}`.slice(0, 300) })
        } else {
          await setJob(job.id, { status: 'new', bid_attempts: attempts, bid_problem: e.message.slice(0, 300) })
        }
      } else {
        await setJob(job.id, { status: 'new', bid_attempts: job.bid_attempts + 1, bid_problem: (e as Error).message?.slice(0, 300) })
        await logEvent('error', `Обробка джоби: ${(e as Error).message}`, { job: job.id })
      }
    }
    done++
  }
  return done
}

const NO_NAME = 'впиши в CRM → Акаунти «Ім\'я в бідах» латинкою, а нік так, як в адресі профілю'

// Nobody approves letters any more. What still waits for a button from the
// earlier versions goes through the usual path again, or is closed when stale
async function clearOldCards() {
  const { data: cards } = await supabaseAdmin.from('outreach_jobs').select('id, created_at, bid_meta').eq('status', 'card').limit(300)
  const old = (cards ?? []).filter(c => (c.bid_meta as { hook?: string } | null)?.hook !== 'manual')
  const fresh = old.filter(c => c.created_at >= hoursAgo(FRESH_HOURS)).map(c => c.id)
  const stale = old.filter(c => c.created_at < hoursAgo(FRESH_HOURS)).map(c => c.id)
  if (fresh.length) await supabaseAdmin.from('outreach_jobs').update({ status: 'new', bid_attempts: 0, bid_problem: null, updated_at: now() }).in('id', fresh).eq('status', 'card')
  if (stale.length) await supabaseAdmin.from('outreach_jobs').update({ status: 'skipped', reject_reason: 'картка застаріла: бриф старший за 3 дні', updated_at: now() }).in('id', stale).eq('status', 'card')
  // follow-up drafts: written again and sent by planFollowups
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).eq('kind', 'followup').eq('status', 'draft')
}

// The letter cannot be written until the admin fills something in the CRM:
// the brief waits, and the admin is asked once a day
async function waitForAdmin(job: Job, acc: Account, key: string, problem: string, rewrite: boolean) {
  if (rewrite) throw new Error(problem)
  await setJob(job.id, { status: 'waiting', bid_problem: problem })
  const day = now().slice(0, 10)
  if ((await getMarker(`${key}_${acc.id}`)) === day) return
  await setMarker(`${key}_${acc.id}`, day)
  await notify(`✍️ ${accLabel(acc)}: ${problem}. До того цей акаунт не пише.`, { urgent: true })
}

const unread = (job: Job) => job.platform === 'behance' && !job.raw?.brief_id && !job.raw?.page

// Asks the extension to open the job page. False when there is nothing to
// wait for: the page has been read, or two tries brought nothing
async function readPage(job: Job, acc: Account | null) {
  if (!unread(job) || !acc || !platformUrl(job.platform, job.url)) return false
  const { data: tried } = await supabaseAdmin.from('outreach_actions').select('id').eq('job_id', job.id).eq('kind', 'detail').limit(2)
  if ((tried?.length ?? 0) >= 2) return false
  await supabaseAdmin.from('outreach_actions').insert({
    account_id: acc.id, kind: 'detail', job_id: job.id, payload: { url: job.url }, approved_via: 'auto',
  })
  await setJob(job.id, { status: 'detail' })
  return true
}

async function processJob(job: Job, opts: { rewrite?: string } = {}) {
  const s = await getSettings()
  let acc = await getAccount(job.account_id)
  // another account's copy of a brief that already passed the checks
  const copy = !!job.raw?.brief_id

  if (!opts.rewrite && !copy) {
    // 1. rules
    const rule = ruleFilter(job, { titleOnly: unread(job), stopTopics: s.stop_topics, budgetFloor: s.budget_floor_usd, services: s.services, bidAll: s.bid_all, category: job.raw?.category })
    if (!rule.pass) {
      await setJob(job.id, { status: rule.scam ? 'scam' : 'rejected', reject_reason: rule.reason ?? null })
      return
    }
    // The Behance list shows a title and a budget, no text: the page is read
    // before anybody judges the job
    if (await readPage(job, acc)) return
    // 2. scam memory: like a job the admin marked as scam
    const { data: scams } = await supabaseAdmin
      .from('outreach_jobs').select('id, title, brief, external_id').eq('status', 'scam').neq('id', job.id)
      .order('updated_at', { ascending: false }).limit(200)
    const hit = scamMatch(`${job.title ?? ''} ${job.brief ?? ''}`,
      (scams ?? []).map(x => ({ id: x.id, text: `${x.title ?? ''} ${x.brief ?? ''}`, n: String(x.external_id) })))
    if (hit) {
      await setJob(job.id, { status: 'rejected', reject_reason: `скам: схоже на джобу №${hit.n}` })
      return
    }
    // 3. score (cheap model) — only sorts and catches non-web jobs
    if (job.score == null) {
      const sc = await scoreJob(job, s.identity, SERVICES.filter(x => s.services.includes(x.key)).map(x => x.label))
      job.score = sc.score
      job.score_reason = sc.reason
      await setJob(job.id, { score: sc.score, score_reason: sc.reason })
      if (!sc.website && !s.bid_all) {
        await setJob(job.id, { status: 'rejected', reject_reason: `Claude: не наш профіль — ${sc.reason}`.slice(0, 300) })
        return
      }
      // Weak matches get no letter
      if (!s.bid_all && sc.score < s.min_score_card) {
        await setJob(job.id, { status: 'rejected', reject_reason: `Claude: слабкий збіг (${sc.score}) — ${sc.reason}`.slice(0, 300) })
        return
      }
      if (rule.noBudget && !sc.real_company && !s.bid_all) {
        await setJob(job.id, { status: 'rejected', reject_reason: 'без бюджету і не схоже на реальну компанію' })
        return
      }
    }
  }

  // 4. the client's first name (optional: the letter can open without it).
  //    If the board card had none, the extension reads the job page once.
  const firstName = firstNameOf(job.client_name)
  if (!firstName && job.platform !== 'behance') {
    const { data: tried } = await supabaseAdmin.from('outreach_actions').select('id').eq('job_id', job.id).eq('kind', 'detail').limit(1)
    // Dribbble briefs carry no client name anywhere: nothing to read on the page
    if (acc && !copy && job.platform !== 'dribbble' && platformUrl(job.platform, job.url) && !tried?.length) {
      await supabaseAdmin.from('outreach_actions').insert({
        account_id: acc.id, kind: 'detail', job_id: job.id, payload: { url: job.url }, approved_via: 'auto',
      })
      await setJob(job.id, { status: 'detail' })
      return
    }
  }

  // 5. the account that will send it: by the kind of work and the load. When
  //    every account answers every brief, this row stays with the account that
  //    found it and the others get their own rows from their own boards.
  if (!opts.rewrite && !copy) {
    const kind = categorize(job.title, job.brief, job.raw?.category)
    const specs = acc?.specialties ?? []
    const stays = s.every_account && !!acc && (specs.length === 0 || specs.includes(kind))
    const route = stays ? { acc, category: kind, reason: '' } : await routeJob(job, acc)
    await supabaseAdmin.from('outreach_jobs').update({ category: route.category }).eq('id', job.id)   // fails quietly before the migration
    job.category = route.category
    if (route.acc && route.acc.id !== acc?.id) {
      await setJob(job.id, { account_id: route.acc.id })
      await logEvent('routed', `${CATEGORY_LABEL[route.category] ?? route.category} → ${route.acc.handle}: ${route.reason}`, { account: route.acc.id, job: job.id })
      job.account_id = route.acc.id
      acc = route.acc
    }
  }

  if (!acc) {
    if (opts.rewrite) throw new Error('немає акаунта')
    await setJob(job.id, { status: 'skipped', reject_reason: 'немає акаунта, який це надішле' })
    return
  }
  if (!opts.rewrite) {
    if (await repeatClient(job, s, acc)) {
      await setJob(job.id, { status: 'skipped', reject_reason: `цьому клієнтові вже подавались за ${s.repeat_client_days} днів` })
      return
    }
    // No room now (daily limit, pause, credits, autopilot off): the letter
    // waits unwritten and goes out by itself when there is room
    if ((await freePlaces(acc, s, job.id)) <= 0) {
      await setJob(job.id, { status: 'waiting', bid_problem: null })
      return
    }
  }

  // 6. who signs it, and the cases of this platform
  const platform = acc.platform
  // never signed with somebody else's name
  const sender = await senderOf(acc, platform)
  if (!sender) return waitForAdmin(job, acc, 'noname', NO_NAME, !!opts.rewrite)
  const cases = await casesFor(acc.id, platform)
  if (cases.length < 1) return waitForAdmin(job, acc, 'nocases', 'у CRM немає активних кейсів для цієї платформи', !!opts.rewrite)

  // 7. letter by the playbook + code check, one more try with the reasons
  const hookKey = `last_hook_${acc.id}`
  const lastHook = await getMarker(hookKey)
  let draft: BidDraft = { bid: '', hook_type: '', case_codes: [], no_close_case: false }
  let check = { ok: false, problems: [] as string[], caseCodes: [] as string[] }
  for (let attempt = 0; attempt < 3; attempt++) {
    // what the other accounts have already written to this client
    const others = s.every_account ? (await family(job)).filter(j => j.id !== job.id && j.bid_text).map(j => j.bid_text!) : []
    draft = await writeBid({
      job, firstName, platform, cases, lastHook, sender, others,
      problem: attempt === 0 ? opts.rewrite : check.problems.join('; '),
    })
    check = validateMessage(draft.bid, { kind: 'bid', platform, cases, sender })
    const copied = tooSimilar(draft.bid, others)
    if (copied) check = { ...check, ok: false, problems: [...check.problems, copied] }
    // a repeated opening is worth a rewrite, not a lost brief
    if (attempt < 2 && lastHook && draft.hook_type === lastHook) check = { ...check, ok: false, problems: [...check.problems, `той самий вид хука ${lastHook}, що й у попередньому листі`] }
    if (check.ok) break
  }
  if (draft.hook_type) await setMarker(hookKey, draft.hook_type)
  const bid = draft.bid
  const meta = { hook: draft.hook_type, cases: check.caseCodes.length ? check.caseCodes : draft.case_codes, no_close_case: draft.no_close_case }
  await supabaseAdmin.from('outreach_jobs').update({ bid_meta: meta }).eq('id', job.id)

  // 8. a letter that passed the check goes out by itself; one that did not is
  // written again later, and after three rounds the brief is dropped
  if (!check.ok) {
    const why = `лист не пройшов перевірку: ${check.problems.join('; ')}`.slice(0, 300)
    if (opts.rewrite) throw new Error(why)
    const attempts = job.bid_attempts + 1
    await setJob(job.id, attempts >= 3
      ? { status: 'skipped', bid_attempts: attempts, bid_text: bid, reject_reason: why }
      : { status: 'new', bid_attempts: attempts, bid_text: bid, bid_problem: why })
    return
  }
  if (opts.rewrite && await beingSent(job.id)) throw new Error('попередній лист саме зараз надсилається')
  await setJob(job.id, { bid_text: bid, bid_problem: null, reject_reason: null, status: 'approved' })
  await queueBid({ ...job, bid_text: bid }, acc, opts.rewrite ? 'crm' : 'auto')
}

// Live accounts of the brief's platform: paired, active, seen in the last
// 30 minutes, an extension that can send, credits above the floor.
// Specialists of this kind of work first, then the one with the most room
// left today; the account that found the brief wins a tie.
export async function routeJob(job: Pick<Job, 'id' | 'platform' | 'title' | 'brief' | 'raw'>, scanner: Account | null):
  Promise<{ acc: Account | null; category: string; reason: string }> {
  const category = categorize(job.title, job.brief, job.raw?.category)
  const { data } = await supabaseAdmin.from('outreach_bot_accounts').select('*')
    .eq('platform', job.platform).not('token_hash', 'is', null)
  const live = ((data ?? []) as Account[]).filter(a =>
    a.status === 'active' && !!a.last_seen_at && Date.now() - new Date(a.last_seen_at).getTime() < 30 * 60_000 &&
    !older(a.ext_version, minSend(a.platform)) && !(a.credits != null && a.credits <= a.min_credits))
  if (live.length === 0) return { acc: scanner, category, reason: 'немає живих акаунтів — лишається тому, хто знайшов' }
  if (live.length === 1) return { acc: live[0], category, reason: 'єдиний живий акаунт' }

  const { data: acts } = await supabaseAdmin.from('outreach_actions').select('account_id')
    .eq('kind', 'bid').neq('status', 'cancelled').gte('created_at', hoursAgo(24)).in('account_id', live.map(a => a.id))
  const load = new Map<string, number>()
  for (const x of acts ?? []) load.set(x.account_id, (load.get(x.account_id) ?? 0) + 1)
  const specs = (a: Account) => a.specialties ?? []
  const expert = (a: Account) => specs(a).includes(category)
  const takes = (a: Account) => specs(a).length === 0 || expert(a)
  const ratio = (a: Account) => (load.get(a.id) ?? 0) / Math.max(1, a.daily_limit)

  let pool = live.filter(takes)
  const fallback = pool.length === 0
  if (fallback) pool = live
  const room = pool.filter(a => (load.get(a.id) ?? 0) < Math.max(1, a.daily_limit))
  const cands = (room.length ? room : pool).slice().sort((a, b) =>
    Number(expert(b)) - Number(expert(a)) || ratio(a) - ratio(b) || Number(b.id === scanner?.id) - Number(a.id === scanner?.id))
  const pick = cands[0]
  const reason = [
    expert(pick) ? 'спеціалізація' : fallback ? 'ніхто не бере цей тип, найвільніший' : 'бере все',
    `сьогодні ${load.get(pick.id) ?? 0} з ${pick.daily_limit}`,
    room.length ? null : 'усі на денній стелі',
  ].filter(Boolean).join(', ')
  return { acc: pick, category, reason }
}

// Already written to this client: by anyone of us, or, when every account
// answers on its own, by this account
async function repeatClient(job: Job, s: OutreachSettings, acc: Account) {
  const since = new Date(Date.now() - s.repeat_client_days * 86400_000).toISOString()
  // Dribbble briefs carry the client's id: any of our accounts already wrote to them
  const handle = job.raw?.client_handle
  if (handle) {
    let q = supabaseAdmin.from('outreach_jobs').select('id')
      .eq('platform', job.platform).eq('status', 'sent').eq('raw->>client_handle', handle).neq('id', job.id).gte('updated_at', since)
    if (s.every_account) q = q.eq('account_id', acc.id)
    const { data } = await q.limit(1)
    if ((data?.length ?? 0) > 0) return true
  }
  if (!job.client_name) return false
  let q = supabaseAdmin.from('outreach_proposals').select('id')
    .eq('source', job.platform).ilike('client_name', job.client_name.replace(/[%_]/g, '')).gte('sent_at', since)
  if (s.every_account) q = q.eq('account_id', acc.id)
  const { data } = await q.limit(1)
  return (data?.length ?? 0) > 0
}

// The extension has the letter in hand: a second one would be a second message
async function beingSent(jobId: string) {
  const { data } = await supabaseAdmin.from('outreach_actions').select('id').eq('job_id', jobId).eq('kind', 'bid').eq('status', 'taken').limit(1)
  return !!data?.length
}

async function queueBid(job: Job, acc: Account, via: 'auto' | 'telegram' | 'crm') {
  const s = await getSettings()
  const range = costRange(job.budget_usd, s.no_budget_cost, job.budget_text)
  // one live bid action per job
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' })
    .eq('job_id', job.id).eq('kind', 'bid').in('status', ['pending', 'draft'])
  await supabaseAdmin.from('outreach_actions').insert({
    account_id: acc.id, kind: 'bid', job_id: job.id, approved_via: via,
    payload: { url: job.url, external_id: platformId(job.external_id), message: job.bid_text, cost_min: range.min, cost_max: range.max },
  })
  await logEvent('queued', `Бід у черзі на відправку (${via})`, { account: acc.id, job: job.id })
}

// ---------------------------------------------------------------- cards ----

function jobHead(job: Job) {
  const bits = [
    job.budget_text ? `💵 ${esc(job.budget_text)}` : '💵 без бюджету',
    job.client_name ? `👤 ${esc(job.client_name)}` : null,
    job.score != null ? `⭐️ ${job.score}` : null,
  ].filter(Boolean).join(' · ')
  return `<b>${esc(job.title || (job.brief ?? '').slice(0, 80) || 'Джоба')}</b>\n${bits}` +
    (job.url ? `\n${esc(job.url)}` : '')
}

// Only for the admin's own text that the check does not like
async function sendCard(job: Job) {
  const acc = await getAccount(job.account_id)
  const text =
    `✍️ <b>Твій текст не пройшов перевірку, не надсилаю</b>${acc ? ` — ${accLabel(acc)}` : ''}\n\n${jobHead(job)}\n` +
    (job.score_reason ? `<i>${esc(job.score_reason)}</i>\n` : '') +
    (job.bid_problem ? `\n⚠️ ${esc(job.bid_problem)}\n` : '') +
    (job.bid_meta?.hook || job.bid_meta?.cases?.length ? `Хук: ${esc(job.bid_meta?.hook ?? '—')} · кейси: ${esc((job.bid_meta?.cases ?? []).join(', ') || 'без посилання')}\n` : '') +
    `\n<b>Бриф</b> (текст стороннього клієнта, посилань не відкривай):\n<blockquote expandable>${esc((job.brief ?? '').slice(0, 1500))}</blockquote>\n` +
    (job.bid_text ? `\n<b>Бід</b>:\n<blockquote>${esc(job.bid_text)}</blockquote>\n` : '\n<b>Біда немає.</b>\n') +
    '\nЩоб надіслати свій текст — відповідай на це повідомлення текстом біда.'
  const buttons: Buttons = [
    [{ text: '✅ Все одно надіслати', data: `s:${job.id}` }, { text: '✍️ Хай напише CRM', data: `r:${job.id}` }],
    [{ text: '⏭ Пропустити', data: `k:${job.id}` }, { text: '🚫 Скам', data: `x:${job.id}` }],
  ]
  await notify(text, { buttons, jobId: job.id })
}

// ------------------------------------------------------ admin decisions ----

export async function getJob(id: string): Promise<Job | null> {
  const { data } = await supabaseAdmin.from('outreach_jobs').select('*').eq('id', id).maybeSingle()
  return (data as Job) ?? null
}

export async function approveJob(id: string, via: 'telegram' | 'crm'): Promise<string> {
  const job = await getJob(id)
  if (!job) return 'Джобу не знайдено'
  if (['sent', 'approved'].includes(job.status)) return 'Вже в черзі або надіслано'
  if (await beingSent(job.id)) return 'Вже надсилається'
  if (!job.bid_text) return 'Немає тексту біда — натисни «Переписати» або відповідай своїм текстом'
  const acc = await getAccount(job.account_id)
  if (!acc) return 'Акаунт джоби видалено'
  await setJob(job.id, { status: 'approved' })
  await queueBid(job, acc, via)
  return acc.status === 'paused'
    ? 'У черзі, але акаунт на паузі — піде після /resume'
    : 'У черзі — розширення надішле протягом кількох хвилин'
}

// After the services or the budget floor change: look at what was rejected again
export async function reconsiderRejected(days = 14) {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  const { data } = await supabaseAdmin.from('outreach_jobs')
    .update({ status: 'new', reject_reason: null, score: null, score_reason: null, bid_attempts: 0, updated_at: now() })
    .eq('status', 'rejected').gte('created_at', since)
    .not('reject_reason', 'ilike', 'скам%')
    .select('id')
  return data?.length ?? 0
}

const SKIPPED_BY_HAND = 'пропущено вручну'

export async function skipJob(id: string, scam = false) {
  const job = scam ? await getJob(id) : null
  await setJob(id, { status: scam ? 'scam' : 'skipped', reject_reason: scam ? 'позначено як скам' : SKIPPED_BY_HAND })
  if (job) {
    await stopOthers(job, 'позначено як скам')
    // the brief itself is a scam too, so no other account picks it up later
    if (job.raw?.brief_id) await setJob(job.raw.brief_id, { status: 'scam', reject_reason: 'позначено як скам' })
  }
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).eq('job_id', id).in('status', ['pending', 'draft'])
}

export async function rewriteJob(id: string, note = 'the admin asked for a fresh, different draft') {
  const job = await getJob(id)
  if (!job) return 'Джобу не знайдено'
  if (job.status === 'sent') return 'Вже надіслано'
  try {
    await processJob(job, { rewrite: note })
    return 'Новий лист написано, він у черзі на відправку'
  } catch (e) {
    if (e instanceof AiError) await aiTrouble(e)
    return `Не вдалося: ${(e as Error).message}`
  }
}

// The admin's own text: sent as it is, unless the check finds a problem
export async function setManualBid(id: string, text: string) {
  const job = await getJob(id)
  if (!job) return 'Джобу не знайдено'
  if (job.status === 'sent' || await beingSent(id)) return 'Цей лист уже надіслано або саме надсилається'
  const acc = await getAccount(job.account_id)
  const platform = acc?.platform ?? job.platform
  const cases = await casesFor(job.account_id, platform)
  const check = validateMessage(text, { kind: 'bid', platform, cases, sender: await senderOf(acc, platform) ?? undefined })
  await supabaseAdmin.from('outreach_jobs').update({ bid_meta: { ...(job.bid_meta ?? {}), cases: check.caseCodes, hook: 'manual' } }).eq('id', id)
  if (check.ok) {
    await setJob(id, { bid_text: text.slice(0, 4000), bid_problem: null, reject_reason: null })
    return approveJob(id, 'crm')
  }
  const problem = check.problems.join('; ')
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).eq('job_id', id).eq('kind', 'bid').eq('status', 'pending')
  await setJob(id, { bid_text: text.slice(0, 4000), bid_problem: `твій текст, зауваження: ${problem}`, status: 'card' })
  await sendCard({ ...job, bid_text: text, bid_problem: problem })
  return `Не надіслано, зауваження: ${problem}`
}

// ------------------------------------------------- extension: the queue ----

export async function sweepStale() {
  const { data: stale } = await supabaseAdmin.from('outreach_actions')
    .select('id, account_id, job_id, kind').eq('status', 'taken').lt('taken_at', hoursAgo(0.25))
  for (const a of stale ?? []) {
    await supabaseAdmin.from('outreach_actions').update({ status: 'failed', error: 'розширення не відзвітувало — невідомо, чи надіслано' }).eq('id', a.id)
    if (a.kind === 'bid' && a.job_id) {
      await setJob(a.job_id, { status: 'failed', bid_problem: 'невідомо, чи надіслано — перевір на майданчику' })
      await notify(`❓ Бід міг піти, а міг і ні: розширення не відзвітувало 15 хв. Перевір переписку на майданчику. Повторно не надсилаю.`)
    } else if (a.kind === 'detail' && a.job_id) {
      await setJob(a.job_id, { status: 'new' })
    }
  }
}

// Sends need the extension that knows Dribbble's "Respond to Brief" flow
export const MIN_SEND_VERSION = '1.5.0'
export const MIN_FOLLOWUP_VERSION = '1.6.0'
// ... and Behance: Apply → «Ask a question» → «Send Message»
export const MIN_BEHANCE_VERSION = '1.9.0'
const minSend = (platform: string) => platform === 'behance' ? MIN_BEHANCE_VERSION : MIN_SEND_VERSION
const older = (v: string | undefined | null, min: string) => {
  const a = String(v ?? '0').split('.').map(Number), b = min.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0)
  return false
}

// What became of each brief of this account, in plain words: the extension
// shows it, so "read, but no letter" is never a mystery
export async function decisions(acc: Account) {
  const s = await getSettings()
  const { data } = await supabaseAdmin.from('outreach_jobs')
    .select('id, platform, title, brief, status, score, reject_reason, bid_text, bid_problem, raw, updated_at')
    .eq('account_id', acc.id).gte('created_at', hoursAgo(72)).order('updated_at', { ascending: false }).limit(300)
  const jobs = (data ?? []) as Job[]
  const isUnread = (j: Job) => j.status === 'detail' || (j.status === 'new' && unread(j))
  const what = (j: Job): { text: string; tone: 'wait' | 'ok' | 'no' | 'bad' } => {
    switch (j.status) {
      case 'card': return { text: j.bid_problem ?? 'Твій текст не надіслано', tone: 'bad' }
      case 'waiting': return { text: j.bid_problem ?? (
        !s.auto_enabled ? 'Підходить. Чекає, поки увімкнеш автопілот'
          : !acc.test_passed ? 'Підходить. Піде сам, щойно Behance чи Dribbble підтвердить перший лист'
            : 'Підходить. Піде сам, коли звільниться місце в ліміті'), tone: 'wait' }
      case 'approved': return { text: 'У черзі на відправку', tone: 'ok' }
      case 'sent': return { text: 'Надіслано', tone: 'ok' }
      case 'failed': return { text: `Не надіслано: ${j.bid_problem ?? 'невідома причина'}`, tone: 'bad' }
      case 'new': case 'processing': return j.bid_problem
        ? { text: `Лист ще не вийшов, спробую знову: ${j.bid_problem}`, tone: 'bad' }
        : { text: 'CRM оцінює й пише лист', tone: 'wait' }
      default: return { text: `Не підходить: ${j.reject_reason ?? '—'}`, tone: 'no' }
    }
  }
  const n = (...st: string[]) => jobs.filter(j => st.includes(j.status) && !isUnread(j)).length
  const { count: fails } = await supabaseAdmin.from('outreach_actions').select('id', { count: 'exact', head: true })
    .eq('account_id', acc.id).in('kind', ['bid', 'followup']).eq('status', 'failed').gte('created_at', hoursAgo(24))
  const headline = acc.status !== 'active' ? null
    : !s.auto_enabled ? 'Автопілот вимкнено, тому листи не йдуть. Увімкни його в CRM → Автопілот → Налаштування'
      : (fails ?? 0) >= s.max_failures_24h ? `За добу ${fails} невдалих відправок, тому я зупинився. Причини в CRM → Автопілот → Журнал` : null
  const shown = jobs.filter(j => !isUnread(j))
  return {
    headline,
    counts: { unread: jobs.filter(isUnread).length, waiting: n('waiting', 'new', 'processing', 'approved'), card: n('card'), sent: n('sent'), rejected: n('rejected', 'skipped', 'scam') },
    items: [...shown.filter(j => j.status === 'card'), ...shown.filter(j => j.status !== 'card')].slice(0, 15)
      .map(j => ({ title: (j.title || (j.brief ?? '').slice(0, 70) || 'Без назви').slice(0, 90), t: j.updated_at, ...what(j) })),
  }
}

export async function takeAction(acc: Account, extVersion?: string) {
  acc = await resumeIfDue(acc)
  if (acc.status !== 'active') return null
  await sweepStale()
  const sendsAllowed = !older(extVersion ?? acc.ext_version, minSend(acc.platform))
  if (!sendsAllowed) {
    const day = now().slice(0, 10)
    if ((await getMarker(`oldext_${acc.id}`)) !== day) {
      await setMarker(`oldext_${acc.id}`, day)
      await notify(`⬆️ ${accLabel(acc)}: онови розширення до ${minSend(acc.platform)} — до того біди стоять у черзі й не відправляються.`, { urgent: true })
    }
  }
  // Approved sends always go first; reading brief pages ("detail") waits —
  // otherwise a big scan puts dozens of page reads ahead of the admin's bids
  const pending = (kinds: string[]) => supabaseAdmin.from('outreach_actions')
    .select('*').eq('account_id', acc.id).eq('status', 'pending').in('kind', kinds)
    .order('created_at', { ascending: true }).limit(1)
  // follow-ups need 1.6.0: older versions misread Dribbble's hidden contact warning
  const followupsAllowed = !older(extVersion ?? acc.ext_version, MIN_FOLLOWUP_VERSION)
  let { data: rows } = sendsAllowed ? await pending(followupsAllowed ? ['bid', 'followup'] : ['bid']) : { data: [] as Record<string, unknown>[] }
  if (!rows?.length && (sendsAllowed || acc.platform !== 'behance')) ({ data: rows } = await pending(['detail']))
  const a = rows?.[0]
  if (!a) return null
  if (a.kind === 'bid' && a.job_id) {
    const job = await getJob(a.job_id)
    const key = briefKey(job?.brief, 1500)
    // One brief, one bid: the same brief may sit in the base twice under two card ids
    if (job && key.length >= 40) {
      let q = supabaseAdmin.from('outreach_jobs').select('id, brief')
        .eq('platform', job.platform).eq('status', 'sent').neq('id', job.id)
        .gte('updated_at', new Date(Date.now() - 60 * 86400_000).toISOString())
      if ((await getSettings()).every_account) q = q.eq('account_id', acc.id)
      const { data: sent } = await q.order('updated_at', { ascending: false }).limit(500)
      if ((sent ?? []).some(x => sameBrief(x.brief, job.brief))) {
        await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled', error: 'дубль: на цей бриф бід уже надіслано' }).eq('id', a.id)
        await setJob(job.id, { status: 'skipped', reject_reason: 'дубль уже надісланого брифу' })
        return null
      }
    }
    // the extension finds the card by the brief text (cards have no stable id);
    // the price is recomputed from the client's budget at send time
    const range = costRange(job?.budget_usd ?? null, (await getSettings()).no_budget_cost, job?.budget_text)
    a.payload = { ...(a.payload as Record<string, unknown>), brief_key: key, cost_min: range.min, cost_max: range.max }
  }
  const { data: took } = await supabaseAdmin.from('outreach_actions')
    .update({ status: 'taken', taken_at: now(), attempts: (a.attempts ?? 0) + 1 })
    .eq('id', a.id).eq('status', 'pending').select('id')
  if (!took?.length) return null
  return { id: a.id as string, kind: a.kind as string, payload: a.payload as Record<string, unknown> }
}

export async function recordResult(acc: Account, r: {
  action_id: string
  ok: boolean
  submitted?: boolean       // false = failed BEFORE the final button: safe to retry
  error?: string
  stop?: { kind: string; message: string }
  credits?: number
  data?: Record<string, unknown>
}) {
  const { data: a } = await supabaseAdmin.from('outreach_actions').select('*').eq('id', r.action_id).eq('account_id', acc.id).maybeSingle()
  if (!a || a.status !== 'taken') return { ok: false, error: 'action not taken by this account' }
  if (r.credits != null) await supabaseAdmin.from('outreach_bot_accounts').update({ credits: r.credits }).eq('id', acc.id)
  if (r.stop) await pauseAccount(acc, r.stop.kind, r.stop.message)

  // The platform shows this brief as already answered: not a failure, no retry
  if (!r.ok && (r.data as { already?: boolean } | undefined)?.already) {
    await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled', error: 'на майданчику вже подано', taken_at: null }).eq('id', a.id)
    if (a.job_id) await setJob(a.job_id, { status: 'skipped', reject_reason: 'на майданчику вже подано на цей бриф' })
    await logEvent('already_sent', 'На цей бриф уже подано — пропущено', { account: acc.id, job: a.job_id })
    return { ok: true }
  }
  if (!r.ok) {
    // A follow-up is never retried by itself: a message that "failed" may
    // still have reached the client, and a second one must not follow
    const retry = r.submitted === false && a.kind !== 'followup' && (a.attempts ?? 1) < 3
    await supabaseAdmin.from('outreach_actions').update({
      status: retry ? 'pending' : 'failed', error: (r.error ?? 'error').slice(0, 500), taken_at: null,
    }).eq('id', a.id)
    await logEvent('send_failed', `${a.kind}: ${r.error ?? 'error'}`, { account: acc.id, job: a.job_id }, r.data)
    if (!retry && a.kind === 'bid' && a.job_id) {
      await setJob(a.job_id, { status: 'failed', bid_problem: r.error?.slice(0, 300) ?? 'error' })
      const job = await getJob(a.job_id)
      await notify(`❌ <b>Не надіслано</b> — ${accLabel(acc)}\n${job ? jobHead(job) : ''}\nПричина: ${esc(r.error ?? 'невідомо')}` +
        (r.submitted !== false ? '\nМожливо, форма все ж пішла — перевір на майданчику.' : ''))
    } else if (!retry && a.kind === 'followup') {
      // stop this client's sequence: no new follow-up is planned for them
      if (a.proposal_id) await supabaseAdmin.from('outreach_proposals').update({ next_followup_at: null }).eq('id', a.proposal_id)
      const { data: p } = a.proposal_id ? await supabaseAdmin.from('outreach_proposals').select('job_title, thread_url').eq('id', a.proposal_id).maybeSingle() : { data: null }
      await notify(`❌ Фолоуап не підтверджено — ${accLabel(acc)}: ${esc(r.error ?? 'невідомо')}\n${p ? `${esc(p.job_title ?? '')}\n${esc(p.thread_url ?? '')}\n` : ''}Фолоуапи цьому клієнту зупинено. Перевір переписку: можливо, повідомлення все ж пішло.`)
    } else if (!retry && a.kind === 'detail' && a.job_id) {
      await setJob(a.job_id, { status: 'new' })
    }
    return { ok: true }
  }

  await supabaseAdmin.from('outreach_actions').update({ status: 'done', done_at: now(), error: null }).eq('id', a.id)

  if (a.kind === 'detail' && a.job_id) {
    const d = r.data ?? {}
    const patch: Partial<Job> = { status: 'new' }
    if (d.client_name) patch.client_name = String(d.client_name).slice(0, 120)
    if (d.brief && String(d.brief).length > 40) patch.brief = String(d.brief).slice(0, 12000)
    if (d.budget_text) { patch.budget_text = String(d.budget_text).slice(0, 120); patch.budget_usd = parseBudgetUsd(String(d.budget_text)) }
    if (d.title) patch.title = String(d.title).slice(0, 300)
    if (acc.platform === 'behance') {
      if (d.applied || d.closed) {
        await setJob(a.job_id, { status: 'skipped', reject_reason: d.applied ? 'на майданчику вже подано на цей бриф' : 'на сторінці немає подачі через Behance' })
        return { ok: true }
      }
      if (patch.brief) { patch.score = null; patch.score_reason = null }   // judged by the cut text so far
      const job = await getJob(a.job_id)
      patch.raw = { ...(job?.raw ?? {}), page: true, ...(d.client_handle ? { client_handle: String(d.client_handle).slice(0, 80) } : {}) }
    }
    await setJob(a.job_id, patch)
    return { ok: true }
  }

  if (a.kind === 'bid' && a.job_id) {
    const job = await getJob(a.job_id)
    if (!job) return { ok: true }
    const s = await getSettings()
    const { data: prop } = await supabaseAdmin.from('outreach_proposals').insert({
      source: acc.platform,
      job_title: (job.title || (job.brief ?? '').slice(0, 90) || `${SOURCE_LABEL[acc.platform]} brief`).slice(0, 300),
      job_url: job.url,
      client_name: job.client_name,
      budget: job.budget_text,
      cover_letter: String((a.payload as { message?: string }).message ?? job.bid_text ?? ''),
      sent_at: now(),
      account_id: acc.id,
      job_id: job.id,
      approved_via: a.approved_via,
      notes: job.bid_meta ? `Cases: ${(job.bid_meta.cases ?? []).join(', ') || '—'} · Hook: ${job.bid_meta.hook ?? '—'}` : null,
      last_our_message_at: now(),
      thread_url: platformUrl(acc.platform, String(r.data?.thread_url ?? '')) ? String(r.data!.thread_url).slice(0, 500) : null,
      next_followup_at: new Date(Date.now() + s.followup_days[0] * 86400_000).toISOString(),
    }).select('id').single()
    await setJob(job.id, { status: 'sent', proposal_id: prop?.id ?? null })
    if (!acc.test_passed) await supabaseAdmin.from('outreach_bot_accounts').update({ test_passed: true }).eq('id', acc.id)
    await logEvent('sent', `Бід надіслано (${a.approved_via})${r.data?.how ? `: ${String(r.data.how).slice(0, 120)}` : ''}`, { account: acc.id, job: job.id }, r.data?.outline ? { outline: String(r.data.outline).slice(0, 1800) } : undefined)
    const firstCase = /https?:\/\/\S+/.exec(job.bid_text ?? '')?.[0]
    // ten accounts on one brief are not ten messages: the first send is
    // reported, the rest are in the digest and in the CRM
    if (a.approved_via === 'auto' && s.every_account && (await family(job)).some(j => j.id !== job.id && j.status === 'sent')) return { ok: true }
    await notify(
      `${a.approved_via === 'auto' ? '🤖 Надіслано автоматично' : '📨 Надіслано'}${acc.test_passed ? '' : ' (перший лист із цього акаунта ✅)'} — ${accLabel(acc)}\n` +
      `${jobHead(job)}\nПерший кейс: ${esc(firstCase ?? '—')}${acc.platform === 'behance' ? `\nНадіслано через «Ask a question»${r.data?.how ? `: ${esc(String(r.data.how).slice(0, 120))}` : ''}` : `\nКредитів лишилось: ${r.credits ?? acc.credits ?? '—'}`}`,
    )
    return { ok: true }
  }

  if (a.kind === 'followup' && a.proposal_id) {
    const s = await getSettings()
    const stage = Number((a.payload as { stage?: number }).stage ?? 1)
    const { data: p } = await supabaseAdmin.from('outreach_proposals').select('sent_at').eq('id', a.proposal_id).maybeSingle()
    const next = stage < s.followup_days.length && p ? new Date(new Date(p.sent_at).getTime() + s.followup_days[stage] * 86400_000) : null
    await supabaseAdmin.from('outreach_proposals').update({
      followup_stage: stage, last_our_message_at: now(),
      next_followup_at: next && next.getTime() > Date.now() ? next.toISOString() : next ? new Date(Date.now() + 86400_000).toISOString() : null,
    }).eq('id', a.proposal_id)
    await logEvent('followup_sent', `Фолоуап ${stage} надіслано`, { account: acc.id, job: a.job_id })
    await notify(`🔁 Фолоуап ${stage} надіслано — ${accLabel(acc)}\n<blockquote>${esc(String((a.payload as { message?: string }).message ?? ''))}</blockquote>`)
  }
  return { ok: true }
}

// ------------------------------------------------------------ follow-ups ---

export async function planFollowups(timeBudgetMs = 60_000) {
  const started = Date.now()
  const s = await getSettings()
  if (!s.auto_enabled || !s.followups_auto) return
  const { data: due } = await supabaseAdmin.from('outreach_proposals')
    .select('id, account_id, job_id, client_name, cover_letter, followup_stage, last_our_message_at, thread_url, job_title, status, approved_via')
    .not('account_id', 'is', null).eq('status', 'sent').lt('followup_stage', Math.max(1, s.followup_days.length))
    .lte('next_followup_at', now()).not('thread_url', 'is', null)
    .neq('source', 'behance')   // the extension does not write into Behance chats yet
    .order('next_followup_at', { ascending: true }).limit(20)
  const perAccount = new Set<string>()
  for (const p of due ?? []) {
    if (Date.now() - started > timeBudgetMs) break
    if (p.approved_via === 'test' || perAccount.has(p.account_id)) continue
    if (p.last_our_message_at && p.last_our_message_at > hoursAgo(s.followup_gap_hours)) continue
    const acc = await getAccount(p.account_id)
    if (!acc || acc.status !== 'active') continue
    const { count: open } = await supabaseAdmin.from('outreach_actions').select('id', { count: 'exact', head: true })
      .eq('account_id', acc.id).eq('kind', 'followup').in('status', ['pending', 'taken', 'draft'])
    if ((open ?? 0) > 0) continue
    const { count: today } = await supabaseAdmin.from('outreach_actions').select('id', { count: 'exact', head: true })
      .eq('account_id', acc.id).eq('kind', 'followup').neq('status', 'cancelled').gte('created_at', hoursAgo(24))
    if ((today ?? 0) >= acc.followup_daily_limit) continue
    perAccount.add(acc.id)

    const stage = p.followup_stage + 1
    // a follow-up of this stage already went out (or was tried): never again
    const { count: tried } = await supabaseAdmin.from('outreach_actions').select('id', { count: 'exact', head: true })
      .eq('proposal_id', p.id).eq('kind', 'followup').in('status', ['done', 'failed', 'taken', 'pending'])
    if ((tried ?? 0) >= stage) {
      await supabaseAdmin.from('outreach_proposals').update({ next_followup_at: null }).eq('id', p.id)
      perAccount.delete(acc.id)
      continue
    }
    const job = p.job_id ? await getJob(p.job_id) : null
    const firstName = firstNameOf(p.client_name)
    if (!platformUrl(acc.platform, p.thread_url)) continue
    const sender = await senderOf(acc, acc.platform)
    if (!sender) continue
    const cases = await casesFor(acc.id, acc.platform)
    const { data: prev } = await supabaseAdmin.from('outreach_actions').select('payload')
      .eq('proposal_id', p.id).eq('kind', 'followup').eq('status', 'done')
    const used = [p.cover_letter, ...(prev ?? []).map(x => String((x.payload as { message?: string }).message ?? ''))].join('\n---\n')
    let text = ''
    const usedUrls = [...used.matchAll(/https?:\/\/[^\s)>\]]+/gi)].map(m => m[0])
    let check = { ok: false, problems: [] as string[] }
    try {
      for (let i = 0; i < 3; i++) {
        text = await writeFollowup({
          job: job ?? { title: p.job_title, brief: '' }, firstName, platform: acc.platform, usedText: used, cases, sender,
          stage, total: s.followup_days.length,
          problem: i ? check.problems.join('; ') : undefined,
        })
        check = validateMessage(text, { kind: 'fu', platform: acc.platform, cases, usedUrls, sender })
        if (check.ok) break
      }
    } catch (e) {
      if (e instanceof AiError) await aiTrouble(e)
      continue
    }
    if (!check.ok) {
      await logEvent('followup_skipped', `Фолоуап ${stage} не пройшов перевірку: ${check.problems.join('; ')}`, { account: acc.id, job: p.job_id })
      await skipStage(p.id)
      continue
    }
    await supabaseAdmin.from('outreach_actions').insert({
      account_id: acc.id, kind: 'followup', job_id: p.job_id, proposal_id: p.id,
      approved_via: 'auto', status: 'pending', payload: { thread_url: p.thread_url, message: text, stage },
    })
  }
}

// Move on to the next stage date without this one
async function skipStage(proposalId: string) {
  const s = await getSettings()
  const { data: p } = await supabaseAdmin.from('outreach_proposals').select('followup_stage, sent_at').eq('id', proposalId).maybeSingle()
  if (!p) return
  const stage = p.followup_stage + 1
  const next = stage < s.followup_days.length ? new Date(new Date(p.sent_at).getTime() + s.followup_days[stage] * 86400_000).toISOString() : null
  await supabaseAdmin.from('outreach_proposals').update({ followup_stage: stage, next_followup_at: next }).eq('id', proposalId)
}

// Buttons under follow-up drafts sent to Telegram before 29.12.2026
export async function decideFollowup(actionId: string, send: boolean) {
  const { data: a } = await supabaseAdmin.from('outreach_actions').select('id, status, proposal_id').eq('id', actionId).maybeSingle()
  if (!a || a.status !== 'draft') return 'Вже вирішено'
  if (send) {
    await supabaseAdmin.from('outreach_actions').update({ status: 'pending', approved_via: 'telegram' }).eq('id', a.id)
    return 'Фолоуап у черзі'
  }
  await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).eq('id', a.id)
  await skipStage(a.proposal_id)
  return 'Пропущено'
}

// --------------------------------------------------------- inbox / replies --

export interface InboxRow { thread_id?: string; thread_url: string; name?: string; time?: string; preview?: string }

export async function handleInbox(acc: Account, rows: InboxRow[]) {
  await supabaseAdmin.from('outreach_bot_accounts').update({ last_seen_at: now() }).eq('id', acc.id)
  const open: string[] = []
  for (const row of rows.slice(0, 30)) {
    if (!platformUrl(acc.platform, row.thread_url)) continue
    type P = { id: string; thread_seen_at: string | null; sent_at: string; client_name: string | null; cover_letter?: string | null; thread_url?: string | null }
    const same = (u: string | null | undefined) => String(u ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '')
    const { data: recent } = await supabaseAdmin.from('outreach_proposals')
      .select('id, thread_seen_at, sent_at, client_name, cover_letter, thread_url').eq('account_id', acc.id)
      .gte('sent_at', new Date(Date.now() - 45 * 86400_000).toISOString()).limit(500)
    let p: P | null = (recent ?? []).find(c => c.thread_url && same(c.thread_url) === same(row.thread_url)) ?? null
    if (p && p.thread_url !== row.thread_url) await supabaseAdmin.from('outreach_proposals').update({ thread_url: row.thread_url }).eq('id', p.id)
    if (!p) {
      // A fresh bid's conversation. Dribbble briefs carry no client name, so
      // the surest sign is the preview: it starts like our own letter. The
      // name is a second sign. Only when exactly one bid fits.
      const free = (recent ?? []).filter(c => !c.thread_url)
      const pv = normText(row.preview ?? '').slice(0, 40)
      const name = (row.name ?? '').trim().toLowerCase()
      const fit = free.filter(c => {
        const letter = normText(c.cover_letter ?? '')
        const cn = (c.client_name ?? '').trim().toLowerCase()
        return (pv.length >= 20 && letter.startsWith(pv)) || (!!cn && !!name && (cn === name || cn.split(/\s+/)[0] === name.split(/\s+/)[0]))
      })
      if (fit.length === 1) {
        p = fit[0]
        await supabaseAdmin.from('outreach_proposals').update({ thread_url: row.thread_url }).eq('id', p.id)
      }
    }
    // the conversation list is where the client's name first appears
    if (p && !p.client_name && row.name?.trim()) {
      await supabaseAdmin.from('outreach_proposals').update({ client_name: row.name.trim().slice(0, 120) }).eq('id', p.id)
    }
    if (!p) continue
    const t = row.time ? new Date(row.time).getTime() : NaN
    const seen = new Date(p.thread_seen_at ?? p.sent_at).getTime()
    if (Number.isFinite(t) && t > seen + 60_000) open.push(row.thread_url)
  }
  return { open: open.slice(0, 4) }
}

const normText = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[^\p{L}\p{N} ]/gu, '').trim()

export async function handleThread(acc: Account, t: {
  thread_url: string
  time?: string
  messages: { author: 'client' | 'us'; text: string }[]
}) {
  if (!platformUrl(acc.platform, t.thread_url)) return { ok: false }
  const { data: p } = await supabaseAdmin.from('outreach_proposals')
    .select('*').eq('account_id', acc.id).eq('thread_url', t.thread_url).maybeSingle()
  if (!p) return { ok: false }
  const { data: sentFus } = await supabaseAdmin.from('outreach_actions').select('payload')
    .eq('proposal_id', p.id).eq('kind', 'followup').eq('status', 'done')
  const ours = [p.cover_letter, ...(sentFus ?? []).map(x => String((x.payload as { message?: string }).message ?? ''))]
    .map(x => normText(String(x ?? ''))).filter(Boolean)

  const fresh: string[] = []
  for (const m of t.messages.slice(-30)) {
    if (m.author !== 'client') continue
    const text = String(m.text ?? '').trim().slice(0, 10000)
    if (!text) continue
    // extra guard: a "reply" that equals our own bid / follow-up is not a reply
    const n = normText(text)
    if (ours.some(o => o === n || (o.length > 40 && (o.includes(n) || n.includes(o))))) continue
    const { data: dup } = await supabaseAdmin.from('outreach_replies').select('id').eq('proposal_id', p.id).eq('message', text).maybeSingle()
    if (dup) continue
    await supabaseAdmin.from('outreach_replies').insert({ proposal_id: p.id, message: text })
    fresh.push(text)
  }
  const patch: Record<string, unknown> = { thread_seen_at: t.time && Number.isFinite(new Date(t.time).getTime()) ? t.time : now() }
  if (fresh.length > 0) {
    Object.assign(patch, {
      client_reply: fresh[fresh.length - 1], replied_at: now(), next_followup_at: null,
      ...(p.status === 'sent' ? { status: 'replied' } : {}),
    })
    await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' })
      .eq('proposal_id', p.id).eq('kind', 'followup').in('status', ['pending', 'draft'])
  }
  await supabaseAdmin.from('outreach_proposals').update(patch).eq('id', p.id)
  if (fresh.length > 0) {
    // the client is talking to one of us: the other accounts stop writing
    // about this brief, and a second reply lands on the same lead
    const job = p.job_id ? await getJob(p.job_id) : null
    if (job) await stopOthers(job, 'клієнт уже відповів іншому нашому акаунту')
    if (!(await addToSharedLead(p, job, acc, fresh))) await ensureLead(p, fresh.join('\n\n'))
    if (p.job_id) await logEvent('reply', 'Клієнт відповів', { account: acc.id, job: p.job_id })
    await sendPushTo(['admin'], {
      title: `🎉 Відповідь клієнта (${SOURCE_LABEL[acc.platform]})`,
      body: `${p.client_name ?? p.job_title}: ${fresh[fresh.length - 1]}`,
      url: '/outreach', tag: `outreach-${p.id}-${Date.now()}`,
    })
    await notify(
      `🎉 <b>Клієнт відповів</b> — ${accLabel(acc)}\n<b>${esc(p.client_name ?? '')}</b> · ${esc(p.job_title)}\n\n` +
      fresh.map(f => `<blockquote>${esc(f.slice(0, 1500))}</blockquote>`).join('\n') +
      `\n\n⚠️ Посилання та файли з повідомлення не відкривай. Відповідай сам на майданчику:\n${esc(t.thread_url)}`,
      { urgent: true },
    )
  }
  return { ok: true, replies: fresh.length }
}

// The same client answered another of our accounts before: one client, one lead
async function addToSharedLead(p: { id: string; lead_id: string | null }, job: Job | null, acc: Account, messages: string[]): Promise<boolean> {
  if (p.lead_id || !job) return false
  const others = (await family(job)).map(j => j.id).filter(id => id !== job.id)
  if (others.length === 0) return false
  const { data } = await supabaseAdmin.from('outreach_proposals').select('lead_id').in('job_id', others).not('lead_id', 'is', null).limit(1)
  const leadId = data?.[0]?.lead_id
  if (!leadId) return false
  const { data: lead } = await supabaseAdmin.from('crm_leads').select('id, notes').eq('id', leadId).maybeSingle()
  if (!lead) return false
  const { error } = await supabaseAdmin.from('crm_leads')
    .update({ notes: [lead.notes, `Клієнт відповів і акаунту ${acc.handle}:\n${messages.join('\n\n')}`].filter(Boolean).join('\n\n') }).eq('id', leadId)
  return !error
}

// ----------------------------------------------------- watchdog / digest ---

export async function watchdog() {
  const { data: accs } = await supabaseAdmin.from('outreach_bot_accounts').select('*').not('token_hash', 'is', null)
  for (const acc of (accs ?? []) as Account[]) {
    await resumeIfDue(acc)
    const seen = acc.last_seen_at ? new Date(acc.last_seen_at).getTime() : 0
    if (Date.now() - seen > 30 * 60_000) {
      if (!(await getMarker(`offline_${acc.id}`))) {
        await setMarker(`offline_${acc.id}`, now())
        await notify(
          `📴 <b>Розширення не на зв'язку</b> 30+ хв — ${accLabel(acc)}\n` +
          'Перевір, що комп\'ютер не спить, Chrome відкритий і розширення увімкнене. Інші акаунти працюють.',
          { urgent: true },
        )
      }
      continue
    }
    // A freshly paired extension has not read the board yet — count from the pairing
    const paired = await getMarker(`paired_${acc.id}`)
    const scanned = Math.max(
      acc.last_scan_at ? new Date(acc.last_scan_at).getTime() : 0,
      paired ? new Date(paired).getTime() : 0,
    )
    if (acc.status === 'active' && Date.now() - scanned > 90 * 60_000) {
      const slot = String(Math.floor(Date.now() / (3 * 3600_000)))
      if ((await getMarker(`noscan_${acc.id}`)) !== slot) {
        await setMarker(`noscan_${acc.id}`, slot)
        await notify(`👀 Дошка не читалась 90+ хв — ${accLabel(acc)}. Розширення живе, але сканування не проходить — глянь журнал у CRM.`)
      }
    }
  }
  await sweepStale()
}

export async function digestIfDue() {
  const s = await getSettings()
  const last = await getMarker('digest_at')
  if (last && Date.now() - new Date(last).getTime() < s.digest_hours * 3600_000 - 5 * 60_000) return false
  await setMarker('digest_at', now())
  if (!last) return false   // first run only sets the clock
  const since = last
  const { data: jobs } = await supabaseAdmin.from('outreach_jobs').select('status, reject_reason').gte('created_at', since).not('external_id', 'like', COPY_LIKE)
  const all = jobs ?? []
  const reasons = new Map<string, number>()
  for (const j of all) if (j.status === 'rejected' || j.status === 'scam') {
    const k = (j.reject_reason ?? 'інше').replace(/\$\d+/g, '$…').split(' — ')[0].slice(0, 60)
    reasons.set(k, (reasons.get(k) ?? 0) + 1)
  }
  const { data: sentRows } = await supabaseAdmin.from('outreach_proposals').select('account_id').gte('sent_at', since).limit(1000)
  const { data: accs } = await supabaseAdmin.from('outreach_bot_accounts').select('id, handle')
  const perAcc = (accs ?? []).map(a => ({ h: a.handle as string, n: (sentRows ?? []).filter(p => p.account_id === a.id).length })).filter(a => a.n > 0)
  const { count: cards } = await supabaseAdmin.from('outreach_jobs').select('id', { count: 'exact', head: true }).eq('status', 'waiting')
  const { count: fuWait } = await supabaseAdmin.from('outreach_proposals').select('id', { count: 'exact', head: true })
    .eq('status', 'sent').not('next_followup_at', 'is', null)
  const top = [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `  · ${esc(k)} — ${n}`).join('\n')
  await notify(
    `📊 <b>Зведення за ${s.digest_hours} год</b>\nПереглянуто джоб: ${all.length}\nВідсіяно: ${all.filter(j => j.status === 'rejected' || j.status === 'scam').length}` +
    (top ? `\n${top}` : '') +
    `\nПодано: ${sentRows?.length ?? 0}${perAcc.length > 1 ? ` (${perAcc.map(a => `${esc(a.h)} ${a.n}`).join(', ')})` : ''}\nЧекають місця в ліміті: ${cards ?? 0}\nФолоуапів чекає строку: ${fuWait ?? 0}`,
  )
  return true
}

// One tick: everything that should happen without anyone pressing anything
export async function tick(budgetMs = 240_000) {
  const started = Date.now()
  const out: Record<string, unknown> = {}
  try { await watchdog() } catch (e) { out.watchdog = (e as Error).message }
  try { out.processed = await processPending(Math.max(30_000, budgetMs - 60_000)) } catch (e) { out.process = (e as Error).message }
  if (Date.now() - started < budgetMs - 40_000) {
    try { await planFollowups(30_000) } catch (e) { out.followups = (e as Error).message }
  }
  try { out.digest = await digestIfDue() } catch (e) { out.digest = (e as Error).message }
  try { const { flushNotifications } = await import('./telegram'); out.flushed = await flushNotifications() } catch { /* next tick */ }
  return out
}

// Ticks started by extension calls are throttled: at most one per 2 minutes
export async function tickIfIdle() {
  const last = await getMarker('tick_at')
  if (last && Date.now() - new Date(last).getTime() < 2 * 60_000) return null
  await setMarker('tick_at', now())
  return tick()
}
