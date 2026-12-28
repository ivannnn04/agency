import { NextRequest, NextResponse } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { bad, dbFail, editorFor, fileLinks, freshRow, getRow, isUuid, programme, readContent, savePassport, type PassportRow } from '@/lib/passport/server'

// The passport of one project, for the admin (cookie) and the team members on
// the project (Supabase token). The proxy skips this path; every method checks
// the caller itself. Clients read theirs through /api/portal.

type Ctx = { params: Promise<{ id: string }> }

const view = async (row: PassportRow) => ({
  title: row.title, icon: row.icon, content: row.content, version: row.version, client_visible: row.client_visible,
  updated_by_name: row.updated_by_name, updated_at: row.updated_at, files: await fileLinks(row.project_id, row.content),
})

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id } = await params
  if (!isUuid(id)) return bad('Not found', 404)
  const me = await editorFor(req, id)
  if (!me) return bad('Немає доступу до цього проєкту', 403)

  const { row, error } = await getRow(id)
  if (error) return dbFail(error)
  const extra = { me: { name: me.name, isAdmin: me.isAdmin }, programme: await programme(id) }
  const since = req.nextUrl.searchParams.get('since')
  if (since !== null && Number(since) === (row?.version ?? 0)) {
    return NextResponse.json({ unchanged: true, client_visible: row?.client_visible ?? false, ...extra })
  }
  const lang = req.nextUrl.searchParams.get('template')
  const shown = lang === 'en' || lang === 'uk' ? await freshRow(id, lang) : row ?? await freshRow(id)
  if (!shown) return bad('Проєкт не знайдено', 404)
  return NextResponse.json({ ...(await view(shown)), ...extra })
}

export async function PUT(req: NextRequest, { params }: Ctx) {
  const { id } = await params
  if (!isUuid(id)) return bad('Not found', 404)
  const me = await editorFor(req, id)
  if (!me) return bad('Немає доступу до цього проєкту', 403)
  const body = await req.json().catch(() => null) as Record<string, unknown> | null
  const base = Number(body?.version)
  if (!body || !Number.isInteger(base) || base < 0) return bad('version is required')
  const content = readContent(body.content)
  if (typeof content === 'string') return bad(content)
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

  const r = await savePassport(id, me, base, { title: text(body.title, 200), icon: text(body.icon, 16), content }, body.keep === true)
  if (r.conflict) return NextResponse.json({ error: 'conflict', ...(await view(r.conflict)) }, { status: 409 })
  if (r.error || !r.row) return dbFail(r.error ?? null)
  return NextResponse.json({ version: r.row.version, updated_at: r.row.updated_at, updated_by_name: r.row.updated_by_name })
}

// Show the passport to the client or hide it — the admin only
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id } = await params
  if (!isUuid(id)) return bad('Not found', 404)
  const me = await editorFor(req, id)
  if (!me?.isAdmin) return bad('Показувати паспорт клієнту може лише адмін', 403)
  const body = await req.json().catch(() => null)
  if (typeof body?.client_visible !== 'boolean') return bad('client_visible is required')

  const { row, error } = await getRow(id)
  if (error) return dbFail(error)
  if (!row) {
    if (!body.client_visible) return NextResponse.json({ client_visible: false, version: 0 })
    const fresh = await freshRow(id)
    if (!fresh) return bad('Проєкт не знайдено', 404)
    const r = await savePassport(id, me, 0, { title: fresh.title, icon: fresh.icon, content: fresh.content })
    if (r.error) return dbFail(r.error)
  }
  const { data, error: e } = await supabaseAdmin.from('project_passports')
    .update({ client_visible: body.client_visible }).eq('project_id', id).select('client_visible, version').single()
  if (e) return dbFail(e)
  return NextResponse.json(data)
}
