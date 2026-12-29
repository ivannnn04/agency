import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { requireAdmin } from '@/lib/adminAuth'
import { getSettings, setSetting, DEFAULTS } from '@/lib/outreach/settings'
import { approveJob, skipJob, rewriteJob, setManualBid, tick, decideFollowup, reconsiderRejected } from '@/lib/outreach/engine'
import { SERVICES, CATEGORIES } from '@/lib/outreach/filter'
import { addBrief, behanceBoard, followupDone, markSent, saveDraft, saveReply, skipBrief, unmarkSent, writeDraft } from '@/lib/outreach/behance'
import { latinName } from '@/lib/outreach/fanout'
import { accountStats } from '@/lib/outreach/stats'
import { tgApi, notify } from '@/lib/outreach/telegram'

// The CRM side of the outreach autopilot (admin only). The autopilot tables
// have RLS with no policies, so the browser reads them only through here.

export const maxDuration = 300

// every column, so the page keeps working before and after the multi-account
// migration (specialties, seen_handle); the token hash never leaves the server
const ACCOUNT_COLS = '*'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

const done = (error: string | null) => error ? bad(error) : NextResponse.json({ ok: true })

export async function GET(req: NextRequest) {
  if (!(await requireAdmin())) return bad('Forbidden', 403)
  const view = req.nextUrl.searchParams.get('view') ?? 'overview'

  if (view === 'overview') {
    const [accounts, settings, cases, stats] = await Promise.all([
      supabaseAdmin.from('outreach_bot_accounts').select(ACCOUNT_COLS).order('created_at'),
      getSettings(),
      supabaseAdmin.from('outreach_cases').select('*').order('platform', { ascending: false }).order('code'),
      accountStats(30).catch(() => ({})),
    ])
    if (accounts.error) {
      // Show the real reason: a missing table, a stale schema cache or a bad key look alike otherwise
      const m = accounts.error.message
      const hint = /does not exist|schema cache|Could not find/i.test(m)
        ? 'Таблиць автопілота не видно. Якщо міграцію вже запущено — виконай у SQL Editor: notify pgrst, \'reload schema\';'
        : 'Не вдалося прочитати акаунти автопілота'
      return bad(`${hint} (${m})`)
    }
    const since = new Date(Date.now() - 7 * 86400_000).toISOString()
    const { data: usage } = await supabaseAdmin.from('outreach_ai_usage').select('purpose, model, input_tokens, output_tokens, ok').gte('created_at', since)
    return NextResponse.json({
      accounts: (accounts.data ?? []).map(a => {
        const { token_hash, ...rest } = a as unknown as Record<string, unknown>
        return { ...rest, paired: !!token_hash }
      }),
      settings,
      defaults: DEFAULTS,
      services: SERVICES.map(x => ({ key: x.key, label: x.label })),
      categories: CATEGORIES.map(x => ({ key: x.key, label: x.label })),
      stats,
      cases: cases.data ?? [],
      usage: usage ?? [],
      telegram: {
        token: !!process.env.TELEGRAM_BOT_TOKEN,
        admin: !!process.env.TELEGRAM_ADMIN_ID,
        secret: !!process.env.TELEGRAM_WEBHOOK_SECRET,
      },
      anthropic: !!process.env.ANTHROPIC_API_KEY,
    })
  }

  if (view === 'jobs') {
    const status = req.nextUrl.searchParams.get('status') ?? 'card'
    const statuses = status.split(',')
    const { data, error } = await supabaseAdmin.from('outreach_jobs')
      .select('id, platform, external_id, url, title, brief, budget_text, budget_usd, client_name, status, reject_reason, score, score_reason, account_id, bid_text, bid_problem, created_at, updated_at')
      // Behance letters live in their own tab: a person sends them
      .neq('platform', statuses.includes('card') ? 'behance' : '')
      .in('status', statuses).order('created_at', { ascending: false }).limit(200)
    if (error) return bad(error.message)
    return NextResponse.json({ jobs: data ?? [] })
  }

  if (view === 'behance') {
    const board = await behanceBoard()
    return 'error' in board ? bad(board.error!) : NextResponse.json(board)
  }

  if (view === 'events') {
    const { data } = await supabaseAdmin.from('outreach_events').select('*').order('created_at', { ascending: false }).limit(200)
    const { data: actions } = await supabaseAdmin.from('outreach_actions')
      .select('id, account_id, kind, job_id, proposal_id, approved_via, status, attempts, error, created_at, done_at, payload')
      .order('created_at', { ascending: false }).limit(60)
    return NextResponse.json({ events: data ?? [], actions: actions ?? [] })
  }
  return bad('Unknown view')
}

const ACCOUNT_FIELDS = ['platform', 'handle', 'owner_name', 'sender_name', 'voice', 'auto_send', 'daily_limit', 'followup_daily_limit', 'min_credits', 'status', 'specialties']
const NAME_HINT = 'Ім\'я в бідах пиши латинкою: ним підписується лист клієнту'
const CATEGORY_KEYS = new Set(CATEGORIES.map(c => c.key).concat('other'))
const CASE_FIELDS = ['account_id', 'platform', 'code', 'label', 'industry', 'kind', 'title', 'fits', 'url', 'extra_urls', 'proofs', 'active']
const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter(k => k in o).map(k => [k, o[k]]))

export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return bad('Forbidden', 403)
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const op = String(body.op ?? '')
  const id = body.id ? String(body.id) : ''

  switch (op) {
    case 'account_create': {
      const row = pick(body, ACCOUNT_FIELDS)
      if (!row.handle || !['dribbble', 'behance'].includes(String(row.platform))) return bad('Потрібні платформа і нік')
      if (row.sender_name && !latinName(String(row.sender_name))) return bad(NAME_HINT)
      const { data, error } = await supabaseAdmin.from('outreach_bot_accounts').insert(row).select('id').single()
      if (error) return bad(error.message)
      return NextResponse.json({ ok: true, id: data.id })
    }
    case 'account_update': {
      const patch = pick(body, ACCOUNT_FIELDS)
      if (patch.sender_name && !latinName(String(patch.sender_name))) return bad(NAME_HINT)
      if ('specialties' in patch) {
        if (!Array.isArray(patch.specialties)) return bad('specialties: список')
        patch.specialties = [...new Set((patch.specialties as unknown[]).map(String).filter(k => CATEGORY_KEYS.has(k)))]
      }
      if (patch.status === 'active') Object.assign(patch, { pause_reason: null, paused_until: null })
      if (patch.status === 'paused') Object.assign(patch, { pause_reason: 'вручну з CRM' })
      if ('test_passed' in body) patch.test_passed = !!body.test_passed
      const { error } = await supabaseAdmin.from('outreach_bot_accounts').update(patch).eq('id', id)
      if (error) return bad(error.message)
      return NextResponse.json({ ok: true })
    }
    case 'account_pair_code': {
      // 8 characters without look-alikes, valid 15 minutes; re-pairing revokes the old token
      const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
      const code = Array.from(crypto.randomBytes(8)).map(b => alphabet[b % alphabet.length]).join('')
      const expires = new Date(Date.now() + 15 * 60_000).toISOString()
      const { error } = await supabaseAdmin.from('outreach_bot_accounts')
        .update({ pair_code: code, pair_code_expires: expires, token_hash: null }).eq('id', id)
      if (error) return bad(error.message)
      return NextResponse.json({ ok: true, code, expires })
    }
    case 'account_login_reset': {
      // The admin confirms the login now open in that Chrome profile: forget the
      // remembered one (the next page the extension reads sets it again) and resume
      const { data: a } = await supabaseAdmin.from('outreach_bot_accounts').select('status, pause_reason').eq('id', id).maybeSingle()
      const patch: Record<string, unknown> = { seen_handle: null, seen_handle_at: null }
      if (a?.status === 'paused' && /^(wrong_account|same_login)/.test(a.pause_reason ?? '')) Object.assign(patch, { status: 'active', pause_reason: null, paused_until: null })
      const { error } = await supabaseAdmin.from('outreach_bot_accounts').update(patch).eq('id', id)
      if (error) return bad(/seen_handle/.test(error.message) ? 'Спершу запусти supabase/outreach_multiaccount_migration.sql' : error.message)
      return NextResponse.json({ ok: true })
    }
    case 'account_delete': {
      await supabaseAdmin.from('outreach_bot_accounts').delete().eq('id', id)
      return NextResponse.json({ ok: true })
    }
    case 'case_save': {
      const row = pick(body, CASE_FIELDS)
      if (row.account_id === '') row.account_id = null
      if (!id && (!row.title || !row.url)) return bad('Потрібні назва і посилання')
      if (row.url && !/^https:\/\/(www\.)?(dribbble\.com\/shots\/|behance\.net\/gallery\/)/.test(String(row.url))) return bad('Посилання — тільки шот Dribbble або кейс Behance')
      if (row.platform && !['dribbble', 'behance'].includes(String(row.platform))) return bad('Платформа: dribbble або behance')
      const q = id
        ? supabaseAdmin.from('outreach_cases').update(row).eq('id', id)
        : supabaseAdmin.from('outreach_cases').insert(row)
      const { error } = await q
      if (error) return bad(error.message)
      return NextResponse.json({ ok: true })
    }
    case 'case_delete': {
      await supabaseAdmin.from('outreach_cases').delete().eq('id', id)
      return NextResponse.json({ ok: true })
    }
    case 'setting': {
      const key = String(body.key ?? '')
      if (!(key in DEFAULTS)) return bad('Unknown setting')
      await setSetting(key, body.value)
      return NextResponse.json({ ok: true })
    }
    case 'job_approve': return NextResponse.json({ ok: true, message: await approveJob(id, 'crm') })
    case 'job_skip': await skipJob(id); return NextResponse.json({ ok: true })
    case 'job_scam': await skipJob(id, true); return NextResponse.json({ ok: true })
    case 'job_rewrite': return NextResponse.json({ ok: true, message: await rewriteJob(id, body.note ? String(body.note) : undefined) })
    case 'job_bid': await setManualBid(id, String(body.text ?? '')); return NextResponse.json({ ok: true })
    case 'job_reconsider': {
      // a rejected job the admin wants after all → full processing, no filter
      await supabaseAdmin.from('outreach_jobs').update({ status: 'card', reject_reason: null }).eq('id', id)
      return NextResponse.json({ ok: true, message: await rewriteJob(id, 'the admin picked this job by hand') })
    }
    // Behance: a person sends, the CRM writes and keeps the record
    case 'behance_add': {
      const r = await addBrief(body)
      return 'error' in r ? bad(r.error) : NextResponse.json({ ok: true, ...r })
    }
    case 'behance_write': return done((await writeDraft(id)).error ?? null)
    case 'behance_rewrite': return done((await writeDraft(id, String(body.note || 'the sender asked for a fresh, different draft'))).error ?? null)
    case 'behance_save': return done(await saveDraft(id, String(body.text ?? '')))
    case 'behance_sent': return done(await markSent(id))
    case 'behance_unsent': return done(await unmarkSent(id))
    case 'behance_skip_brief': return done(await skipBrief(id))
    case 'behance_followup': return done(await followupDone(id, !!body.sent))
    case 'behance_reply': return done(await saveReply(id, String(body.text ?? '')))
    case 'followup_decide': return NextResponse.json({ ok: true, message: await decideFollowup(id, !!body.send) })
    case 'tick': return NextResponse.json({ ok: true, result: await tick(200_000) })
    case 'reconsider_rejected': {
      const n = await reconsiderRejected()
      const result = await tick(200_000)
      return NextResponse.json({ ok: true, message: `Переглядаю ${n} відсіяних джоб заново`, result })
    }

    case 'telegram_webhook': {
      const secret = process.env.TELEGRAM_WEBHOOK_SECRET
      if (!process.env.TELEGRAM_BOT_TOKEN || !secret) return bad('Додай у Vercel TELEGRAM_BOT_TOKEN і TELEGRAM_WEBHOOK_SECRET, потім Redeploy')
      const origin = req.nextUrl.origin
      const r = await tgApi('setWebhook', {
        url: `${origin}/api/outreach/telegram`,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query'],
        drop_pending_updates: true,
      })
      if (!r.ok) return bad(`Telegram: ${r.description}`)
      await tgApi('setMyCommands', {
        commands: [
          ['status', 'стан акаунтів'], ['stats', 'статистика'], ['auto', 'on | off — автовідправка'],
          ['resume', 'зняти паузу'], ['pause', 'пауза'], ['test', 'скинути тестову відправку'],
          ['cancel', 'скасувати чергу'], ['tick', 'обробити зараз'],
        ].map(([command, description]) => ({ command, description })),
      })
      await notify('✅ Бот підключено до CRM Gudrix. Надішли /status')
      return NextResponse.json({ ok: true })
    }
  }
  return bad('Unknown op')
}
