import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/adminAuth'
import { decideAction, listActions, moveAction, moveTargets, rerouteActions } from '@/lib/meetingActions'

// Action items taken from a project's calls, waiting for the admin.
// GET   ?project=                         the proposed ones (for the board) + where they can move
// PATCH { id, decision, title?, details? } approve → a To-Do task; dismiss; restore
// PATCH { id, project_id }                 move a proposed item to another project's board

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  if (!await requireAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const projectId = req.nextUrl.searchParams.get('project')
  if (!projectId) return NextResponse.json({ error: 'project is required' }, { status: 400 })
  try {
    const [items, targets] = await Promise.all([listActions(projectId, true), moveTargets(projectId)])
    return NextResponse.json({ items, targets })
  } catch (e) {
    // Before the migration the board simply has no such column
    return NextResponse.json({ items: [], error: (e as Error).message })
  }
}

export const maxDuration = 120

// POST { project, op: 'reroute' }  spread this board's proposed items over the client's projects
export async function POST(req: NextRequest) {
  if (!await requireAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => null) as { project?: string; op?: string } | null
  if (typeof body?.project !== 'string' || body.op !== 'reroute') return NextResponse.json({ error: 'project and op are required' }, { status: 400 })
  try {
    return NextResponse.json(await rerouteActions(body.project))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  if (!await requireAdmin()) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => null) as { id?: string; decision?: string; title?: string; details?: string; project_id?: string } | null
  if (typeof body?.id === 'string' && typeof body.project_id === 'string') {
    const r = await moveAction(body.id, body.project_id)
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
    return NextResponse.json(r)
  }
  const decision = body?.decision
  if (typeof body?.id !== 'string' || (decision !== 'approve' && decision !== 'dismiss' && decision !== 'restore')) {
    return NextResponse.json({ error: 'id and decision are required' }, { status: 400 })
  }
  const r = await decideAction(body.id, decision, {
    title: typeof body.title === 'string' ? body.title : undefined,
    details: typeof body.details === 'string' ? body.details : undefined,
  })
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json(r)
}
