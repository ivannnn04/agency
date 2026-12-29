import { NextRequest, NextResponse, after } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { tgApi, ADMIN_IDS, esc, notify, flushNotifications } from '@/lib/outreach/telegram'
import { getSettings, setSetting } from '@/lib/outreach/settings'
import { accountStats, type AccountStats } from '@/lib/outreach/stats'
import {
  approveJob, skipJob, rewriteJob, setManualBid, decideFollowup, tick, type Account,
} from '@/lib/outreach/engine'

// Telegram webhook of the outreach bot. Telegram signs every call with the
// secret we gave it in setWebhook; only TELEGRAM_ADMIN_ID may command.

export const maxDuration = 300

const SOURCE: Record<string, string> = { dribbble: 'Dribbble', behance: 'Behance' }
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'

async function reply(chatId: number, text: string) {
  await tgApi('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })
}

async function accountsMatching(arg: string): Promise<Account[]> {
  const { data } = await supabaseAdmin.from('outreach_bot_accounts').select('*')
  const all = (data ?? []) as Account[]
  if (!arg) return all
  return all.filter(a => a.handle.toLowerCase().includes(arg.toLowerCase()))
}

async function statusText() {
  const s = await getSettings()
  const accs = await accountsMatching('')
  const { count: cards } = await supabaseAdmin.from('outreach_jobs').select('id', { count: 'exact', head: true }).eq('status', 'card')
  const { count: queue } = await supabaseAdmin.from('outreach_actions').select('id', { count: 'exact', head: true }).in('status', ['pending', 'taken'])
  const stats = await accountStats(30).catch(() => ({} as Record<string, AccountStats>))
  const lines = accs.map(a => {
    const st = stats[a.id]
    if (a.platform === 'behance') return `${a.status === 'active' ? '✍️' : '⏸'} <b>Behance · ${esc(a.handle)}</b>\n   чернетки в CRM, надсилає людина` +
      `\n   30 днів: подано ${st?.sent ?? 0} · відповіли ${st?.replied ?? 0} · виграно ${st?.won ?? 0}`
    return `${a.status === 'active' ? '🟢' : '⏸'} <b>${SOURCE[a.platform]} · ${esc(a.handle)}</b>` +
    (a.seen_handle ? ` · вхід @${esc(a.seen_handle)}` : '') +
    `\n   авто: ${a.auto_send ? 'так' : 'ні'} · тест: ${a.test_passed ? '✅' : '—'} · кредити: ${a.credits ?? '—'}` +
    `\n   на зв'язку: ${fmt(a.last_seen_at)} · дошка: ${fmt(a.last_scan_at)}` +
    `\n   30 днів: подано ${st?.sent ?? 0} · відповіли ${st?.replied ?? 0}${st?.sent ? ` (${Math.round(st.reply_rate * 100)}%)` : ''} · виграно ${st?.won ?? 0}` +
    ` · за добу ${st?.bids_24h ?? 0}/${a.daily_limit}` +
    (a.status === 'paused' ? `\n   пауза: ${esc(a.pause_reason)}${a.paused_until ? ` (до ${fmt(a.paused_until)})` : ''}` : '')
  })
  return `🛰 <b>Автопілот: ${s.auto_enabled ? 'увімкнено' : 'вимкнено'}</b> · поріг $${s.budget_floor_usd}\n` +
    `Карток чекає: ${cards ?? 0} · у черзі на відправку: ${queue ?? 0}\n\n` +
    (lines.join('\n\n') || 'Акаунтів ще немає — додай у CRM → Аутріч → Акаунти.')
}

async function statsText() {
  const since = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
  const row = async (h: number) => {
    const { count: seen } = await supabaseAdmin.from('outreach_jobs').select('id', { count: 'exact', head: true }).not('external_id', 'like', '%::acc:%').gte('created_at', since(h))
    const { count: rej } = await supabaseAdmin.from('outreach_jobs').select('id', { count: 'exact', head: true }).in('status', ['rejected', 'scam']).gte('created_at', since(h))
    const { count: sent } = await supabaseAdmin.from('outreach_proposals').select('id', { count: 'exact', head: true }).gte('sent_at', since(h))
    const { count: rep } = await supabaseAdmin.from('outreach_proposals').select('id', { count: 'exact', head: true }).gte('replied_at', since(h))
    return `джоб ${seen ?? 0} · відсіяно ${rej ?? 0} · подано ${sent ?? 0} · відповідей ${rep ?? 0}`
  }
  const { data: usage } = await supabaseAdmin.from('outreach_ai_usage').select('model, input_tokens, output_tokens').gte('created_at', since(24 * 7))
  const calls = usage?.length ?? 0
  return `📈 <b>Статистика</b>\n24 год: ${await row(24)}\n7 днів: ${await row(24 * 7)}\nClaude за 7 днів: ${calls} викликів`
}

const HELP =
  '/status — стан акаунтів\n/stats — статистика\n/auto on | off — автовідправка\n' +
  '/resume [нік] — зняти паузу\n/pause [нік] — поставити на паузу\n/test [нік] — скинути тестову відправку\n' +
  '/cancel — скасувати чергу відправок\n/tick — прогнати обробку зараз'

async function command(chatId: number, text: string) {
  const [cmdRaw, ...rest] = text.trim().split(/\s+/)
  const cmd = cmdRaw.toLowerCase().replace(/@\w+$/, '')
  const arg = rest.join(' ').trim()
  switch (cmd) {
    case '/start': case '/help': return reply(chatId, `Бот аутрічу Gudrix.\n\n${HELP}`)
    case '/status': return reply(chatId, await statusText())
    case '/stats': return reply(chatId, await statsText())
    case '/auto': {
      const on = /^(on|1|так|yes)$/i.test(arg)
      if (!/^(on|off|1|0|так|ні|yes|no)$/i.test(arg)) return reply(chatId, 'Напиши /auto on або /auto off')
      await setSetting('auto_enabled', on)
      return reply(chatId, on ? '🤖 Автовідправку увімкнено (діє для акаунтів з увімкненим «авто» і пройденим тестом)' : '✋ Автовідправку вимкнено — усе приходитиме карткою')
    }
    case '/resume': case '/pause': {
      const accs = await accountsMatching(arg)
      if (accs.length === 0) return reply(chatId, 'Не знайшов такого акаунта')
      const patch = cmd === '/resume'
        ? { status: 'active', pause_reason: null, paused_until: null }
        : { status: 'paused', pause_reason: 'вручну (/pause)', paused_until: null }
      await supabaseAdmin.from('outreach_bot_accounts').update(patch).in('id', accs.map(a => a.id))
      return reply(chatId, `${cmd === '/resume' ? '▶️ Знято паузу' : '⏸ На паузі'}: ${accs.map(a => esc(a.handle)).join(', ')}`)
    }
    case '/test': {
      const accs = await accountsMatching(arg)
      await supabaseAdmin.from('outreach_bot_accounts').update({ test_passed: false }).in('id', accs.map(a => a.id))
      return reply(chatId, `Тестову відправку скинуто: ${accs.map(a => esc(a.handle)).join(', ') || '—'}. Наступний бід, який ти схвалиш кнопкою, буде тестовим.`)
    }
    case '/cancel': {
      const { data } = await supabaseAdmin.from('outreach_actions').update({ status: 'cancelled' }).in('status', ['pending', 'draft']).select('job_id, kind')
      const jobIds = (data ?? []).filter(a => a.kind === 'bid' && a.job_id).map(a => a.job_id)
      if (jobIds.length) await supabaseAdmin.from('outreach_jobs').update({ status: 'card' }).in('id', jobIds).eq('status', 'approved')
      return reply(chatId, `Скасовано дій у черзі: ${data?.length ?? 0}`)
    }
    case '/tick': {
      await reply(chatId, '⏳ Обробляю…')
      const r = await tick(200_000)
      return reply(chatId, `Готово: оброблено джоб ${r.processed ?? 0}`)
    }
  }
  return reply(chatId, HELP)
}

async function callback(q: { id: string; data?: string; message?: { chat: { id: number }; message_id: number } }) {
  const [kind, id] = String(q.data ?? '').split(':')
  let answer = ''
  let keepButtons = false
  if (kind === 's') answer = await approveJob(id, 'telegram')
  else if (kind === 'k') { await skipJob(id); answer = 'Пропущено' }
  else if (kind === 'x') { await skipJob(id, true); answer = 'Позначено як скам — схожі джоби відсіються самі' }
  else if (kind === 'r') {
    await tgApi('answerCallbackQuery', { callback_query_id: q.id, text: 'Переписую…' })
    const r = await rewriteJob(id)
    if (q.message) await reply(q.message.chat.id, r)
    return
  }
  else if (kind === 'fa') answer = await decideFollowup(id, true)
  else if (kind === 'fx') answer = await decideFollowup(id, false)
  else { answer = '?'; keepButtons = true }

  await tgApi('answerCallbackQuery', { callback_query_id: q.id, text: answer.slice(0, 190) })
  if (q.message && !keepButtons && !/^Немає тексту/.test(answer)) {
    await tgApi('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } })
    await reply(q.message.chat.id, `→ ${esc(answer)}`)
  }
}

export async function POST(req: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const update = await req.json().catch(() => null)
  if (!update) return NextResponse.json({ ok: true })
  const admins = ADMIN_IDS()
  const from = String(update.message?.from?.id ?? update.callback_query?.from?.id ?? '')
  if (!admins.includes(from)) return NextResponse.json({ ok: true })   // strangers: silence

  // Answer Telegram at once; the work runs after (Claude rewrites take a while)
  after(async () => {
    try {
      if (update.callback_query) await callback(update.callback_query)
      else if (update.message?.text) {
        const m = update.message
        const replyTo = m.reply_to_message?.message_id
        if (replyTo && !m.text.startsWith('/')) {
          const { data: job } = await supabaseAdmin.from('outreach_jobs').select('id').eq('telegram_message_id', replyTo).maybeSingle()
          if (job) await setManualBid(job.id, m.text)
          else await reply(m.chat.id, 'Відповідати текстом можна тільки на картку біда.')
        } else {
          await command(m.chat.id, m.text)
        }
      }
      await flushNotifications()
    } catch (e) {
      await notify(`Помилка бота: ${esc((e as Error).message)}`)
    }
  })
  return NextResponse.json({ ok: true })
}
