import { NextRequest, NextResponse } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { BUCKET, MAX_FILE, bad, dbFail, editorFor, isUuid, ownPath, readContent, signPaths } from '@/lib/passport/server'
import { filled, type PNode } from '@/lib/passport/merge'

// Files, history and the starting template of a passport.

type Ctx = { params: Promise<{ id: string; action: string }> }

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id, action } = await params
  if (!isUuid(id) || action !== 'versions') return bad('Not found', 404)
  if (!await editorFor(req, id)) return bad('Немає доступу до цього проєкту', 403)
  const one = req.nextUrl.searchParams.get('v')
  if (one) {
    if (!isUuid(one)) return bad('Not found', 404)
    const { data, error } = await supabaseAdmin.from('project_passport_versions').select('title, content')
      .eq('id', one).eq('project_id', id).maybeSingle()
    if (error) return dbFail(error)
    return data ? NextResponse.json(data) : bad('Цієї версії вже немає', 404)
  }
  const { data, error } = await supabaseAdmin.from('project_passport_versions')
    .select('id, version, title, saved_by_name, created_at').eq('project_id', id).order('created_at', { ascending: false }).limit(60)
  if (error) return dbFail(error)
  return NextResponse.json({ versions: data ?? [] })
}

// Files a passport can take from a template would belong to another project
const withoutFiles = (n: PNode): PNode =>
  n.content ? filled({ ...n, content: n.content.filter(c => c.type !== 'fileBlock').map(withoutFiles) }) : n

export async function POST(req: NextRequest, { params }: Ctx) {
  const { id, action } = await params
  if (!isUuid(id)) return bad('Not found', 404)
  const me = await editorFor(req, id)
  if (!me) return bad('Немає доступу до цього проєкту', 403)
  const body = await req.json().catch(() => ({})) as Record<string, unknown>

  // The browser uploads straight to the storage: our server has a 4.5 MB limit
  if (action === 'upload') {
    const name = String(body.name ?? '').trim()
    const size = Number(body.size)
    if (!name) return bad('Немає назви файлу')
    if (!(size > 0)) return bad('Файл порожній')
    if (size > MAX_FILE) return bad('Файл завеликий: до 50 МБ')
    const safe = name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/\.{2,}/g, '.').slice(-80)
    const path = `${id}/${crypto.randomUUID()}-${safe}`
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) {
      return bad(/not found|bucket/i.test(error?.message ?? '') ? 'Запусти міграцію supabase/project_passport_migration.sql у Supabase SQL Editor' : error?.message ?? 'Не вдалося почати завантаження', 502)
    }
    return NextResponse.json({ path, url: data.signedUrl, token: data.token })
  }

  if (action === 'sign') {
    const list = (Array.isArray(body.paths) ? body.paths : []).filter((p): p is string => ownPath(id, p)).slice(0, 100)
    return NextResponse.json({ files: await signPaths(list) })
  }

  if (action === 'template') {
    if (!me.isAdmin) return bad('Змінювати шаблон може лише адмін', 403)
    if (body.reset === true) {
      const { error } = await supabaseAdmin.from('project_passport_template').delete().eq('id', 'main')
      return error ? dbFail(error) : NextResponse.json({ ok: true })
    }
    const content = readContent(body.content)
    if (typeof content === 'string') return bad(content)
    const { error } = await supabaseAdmin.from('project_passport_template')
      .upsert({ id: 'main', content: withoutFiles(content), updated_at: new Date().toISOString() })
    return error ? dbFail(error) : NextResponse.json({ ok: true })
  }
  return bad('Not found', 404)
}
