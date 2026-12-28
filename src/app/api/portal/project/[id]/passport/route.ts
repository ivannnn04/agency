import { NextRequest, NextResponse } from 'next/server'
import { getPortalUser, clientHasProject } from '@/lib/portalAuth'
import { fileLinks, getRow, isUuid, programme } from '@/lib/passport/server'
import { forReader } from '@/lib/passport/reader'

// The client reads the project passport while the admin has it switched on.
// Switched off, it answers as if there were none.

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { client } = await getPortalUser(req)
  if (!client) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await params
  if (!isUuid(id) || !await clientHasProject(client.id, id)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { row } = await getRow(id)
  if (!row?.client_visible) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const since = req.nextUrl.searchParams.get('since')
  const plan = await programme(id)
  if (since !== null && Number(since) === row.version) return NextResponse.json({ unchanged: true, programme: plan })
  // Fields the team has not filled in yet are left out
  const content = forReader(row.content, plan.phases.length > 0 || !!plan.start || !!plan.deadline)
  return NextResponse.json({
    title: row.title, icon: row.icon, content, version: row.version, updated_at: row.updated_at,
    files: await fileLinks(id, content), programme: plan,
  })
}
