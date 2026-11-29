import { NextResponse, after } from 'next/server'
import { tick } from '@/lib/outreach/engine'
import { sendDirect } from '@/lib/outreach/telegram'
import supabaseAdmin from '@/lib/supabaseAdmin'

// Outreach watchdog + background work: process waiting jobs, plan follow-ups,
// alert when an extension went silent, send the digest, flush Telegram.
// Called every 15 minutes by Supabase pg_cron (see the migration notes) and
// once a day by Vercel Cron as a fallback. Authorization: Bearer CRON_SECRET.

export const maxDuration = 300

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // The DB itself not answering is told straight to Telegram, past the queue
  const { error: dbErr } = await supabaseAdmin.from('outreach_settings').select('key').limit(1)
  if (dbErr) {
    await sendDirect(`🛑 Аутріч: база не відповідає — ${dbErr.message.slice(0, 200)}`)
    return NextResponse.json({ ok: false, error: dbErr.message }, { status: 500 })
  }
  // Answer at once (pg_net waits only a few seconds); the pass runs after
  after(async () => {
    try {
      await tick(240_000)
    } catch (e) {
      await sendDirect(`🛑 Аутріч: прохід упав — ${(e as Error).message.slice(0, 300)}`)
    }
  })
  return NextResponse.json({ ok: true, started: true })
}

export const POST = GET
