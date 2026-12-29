import { NextRequest, NextResponse, after } from 'next/server'
import {
  accountFromRequest, pairAccount, heartbeat, ingestJobs, takeAction, recordResult,
  handleInbox, handleThread, pauseAccount, logEvent, tickIfIdle, checkIdentity, resumeByPerson, decisions, type ExtJob,
} from '@/lib/outreach/engine'
import { notify, esc } from '@/lib/outreach/telegram'

// API for the Gudrix Outreach Chrome extension. Each installed extension
// holds a per-account token (only its sha256 is stored). The proxy matcher
// skips /api/outreach, so every call authenticates here.

export const maxDuration = 300

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params
  const body = await req.json().catch(() => ({})) as Record<string, unknown>

  if (action === 'pair') {
    const res = await pairAccount(String(body.code ?? ''), body.version ? String(body.version) : undefined)
    if (!res) return json({ error: 'Код неправильний або прострочений — згенеруй новий у CRM' }, 400)
    return json({
      token: res.token,
      account: { id: res.account.id, platform: res.account.platform, handle: res.account.handle },
    })
  }

  const found = await accountFromRequest(req)
  if (!found) return json({ error: 'Unauthorized' }, 401)
  // Who is logged in in this Chrome profile (extension 1.7+). A different
  // login than before, or one already used by another profile, pauses the
  // account; nothing it reads is then credited to it.
  const { acc, mismatch } = await checkIdentity(found, body.who)

  // Every call from a living extension also moves the autopilot forward
  // (throttled), so it works even without an external scheduler
  after(async () => { await tickIfIdle().catch(() => {}) })

  switch (action) {
    case 'heartbeat':
      return json(await heartbeat(acc, body.version ? String(body.version) : undefined))

    case 'jobs': {
      if (mismatch) return json({ seen: 0, fresh: 0, paused: true })
      const jobs = Array.isArray(body.jobs) ? (body.jobs as ExtJob[]) : []
      const credits = Number.isFinite(Number(body.credits)) && body.credits !== null ? Number(body.credits) : null
      return json(await ingestJobs(acc, jobs, credits))
    }

    case 'queue':
      return json({ action: await takeAction(acc, body.version ? String(body.version) : undefined) })

    case 'result':
      return json(await recordResult(acc, body as never))

    case 'inbox':
      if (mismatch) return json({ open: [], paused: true })
      return json(await handleInbox(acc, Array.isArray(body.rows) ? (body.rows as never) : []))

    case 'thread':
      if (mismatch) return json({ ok: false, paused: true })
      return json(await handleThread(acc, body as never))

    case 'stop': {
      // Human verification, rate limit, logged out — this account only
      await pauseAccount(acc, String(body.kind ?? 'stop'), String(body.message ?? '').slice(0, 300))
      return json({ ok: true })
    }

    case 'decisions':
      return json(await decisions(acc))

    case 'resume':
      return json(await resumeByPerson(acc))

    case 'event': {
      // Anything the admin should know: off-allowlist navigation, popup closed, scan errors
      const kind = String(body.kind ?? 'info')
      const message = String(body.message ?? '').slice(0, 500)
      await logEvent(`ext_${kind}`, message, { account: acc.id }, body.data)
      if (body.urgent) await notify(`⚠️ ${esc(acc.handle)}: ${esc(message)}`, { urgent: true })
      return json({ ok: true })
    }
  }
  return json({ error: 'Unknown action' }, 404)
}
