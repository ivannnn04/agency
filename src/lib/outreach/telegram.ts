import supabaseAdmin from '@/lib/supabaseAdmin'

// Telegram for the outreach autopilot. Messages go through a queue with
// "take → send": a row is marked taken in the DB first (only if nobody took
// it), then sent. Telegram said no → back to the queue. No answer (timeout)
// → at most one more try. So a failed DB write never sends one digest 27 times.

const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN
export const ADMIN_IDS = () =>
  (process.env.TELEGRAM_ADMIN_ID ?? '').split(',').map(s => s.trim()).filter(Boolean)

export type Buttons = { text: string; data: string }[][]

export const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function tgApi(method: string, body: Record<string, unknown>, timeoutMs = 10_000):
  Promise<{ ok: boolean; result?: Record<string, unknown>; description?: string; timeout?: boolean }> {
  const token = TOKEN()
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN не задано' }
  try {
    const base = process.env.TELEGRAM_API_URL || 'https://api.telegram.org'
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    return await res.json()
  } catch (e) {
    const timeout = (e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError'
    return { ok: false, description: (e as Error).message, timeout }
  }
}

function markup(buttons?: Buttons | null) {
  if (!buttons || buttons.length === 0) return undefined
  return { inline_keyboard: buttons.map(row => row.map(b => ({ text: b.text, callback_data: b.data.slice(0, 64) }))) }
}

type TgResult = Awaited<ReturnType<typeof tgApi>>

async function sendToAdmins(text: string, buttons?: Buttons | null): Promise<TgResult> {
  const ids = ADMIN_IDS()
  if (ids.length === 0) return { ok: false, description: 'TELEGRAM_ADMIN_ID не задано' }
  let first: TgResult | null = null
  for (const chat_id of ids) {
    const r = await tgApi('sendMessage', {
      chat_id,
      text: text.slice(0, 4000),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: markup(buttons),
    })
    first ??= r
  }
  return first!
}

// Bypasses the queue — for "the DB is down" / "the whole pass failed"
export async function sendDirect(text: string) {
  return sendToAdmins(text)
}

export async function notify(text: string, opts: { buttons?: Buttons; urgent?: boolean; jobId?: string } = {}) {
  const { error } = await supabaseAdmin.from('outreach_notifications').insert({
    text, buttons: opts.buttons ?? null, urgent: !!opts.urgent, job_id: opts.jobId ?? null,
  })
  if (error) {
    // The queue itself is broken — say it straight away rather than lose it
    await sendDirect(text)
    return
  }
  await flushNotifications()
}

export async function flushNotifications(max = 15) {
  if (!TOKEN() || ADMIN_IDS().length === 0) return 0
  const staleBefore = new Date(Date.now() - 10 * 60_000).toISOString()
  const { data: rows } = await supabaseAdmin
    .from('outreach_notifications')
    .select('id, text, buttons, job_id, attempts, taken_at')
    .is('sent_at', null)
    .or(`taken_at.is.null,and(taken_at.lt."${staleBefore}",attempts.lt.2)`)
    .order('urgent', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(max)
  let sent = 0
  for (const row of rows ?? []) {
    // take: only if the mark is still what we read
    let take = supabaseAdmin
      .from('outreach_notifications')
      .update({ taken_at: new Date().toISOString(), attempts: (row.attempts ?? 0) + 1 })
      .eq('id', row.id)
      .is('sent_at', null)
    take = row.taken_at ? take.eq('taken_at', row.taken_at) : take.is('taken_at', null)
    const { data: took } = await take.select('id')
    if (!took || took.length === 0) continue

    const r = await sendToAdmins(row.text, row.buttons as Buttons | null)
    if (r.ok) {
      sent++
      await supabaseAdmin.from('outreach_notifications').update({ sent_at: new Date().toISOString(), error: null }).eq('id', row.id)
      const messageId = (r.result as { message_id?: number } | undefined)?.message_id
      if (row.job_id && messageId) {
        await supabaseAdmin.from('outreach_jobs').update({ telegram_message_id: messageId }).eq('id', row.job_id)
      }
    } else if (r.timeout) {
      // Unknown whether it arrived: leave it taken — the stale rule retries once
      await supabaseAdmin.from('outreach_notifications').update({ error: 'timeout' }).eq('id', row.id)
    } else {
      // Telegram refused: back into the queue (a bad message gives up after 5)
      await supabaseAdmin.from('outreach_notifications').update({
        taken_at: (row.attempts ?? 0) + 1 >= 5 ? new Date().toISOString() : null,
        sent_at: (row.attempts ?? 0) + 1 >= 5 ? new Date().toISOString() : null,
        error: String(r.description ?? 'refused').slice(0, 300),
      }).eq('id', row.id)
    }
  }
  return sent
}
