import { NextResponse } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { requireAdmin } from '@/lib/adminAuth'
import { safeUrl } from './embeds'
import { buildTemplate, defaultTitle, type PassportLang } from './template'
import { filled, type PNode } from './merge'

// Server side of the project passport. Who may do what:
//  - the admin: everything, on every project
//  - a team member: read and edit, on projects they are on (added to the
//    project, or with a task in it — the same rule as their dashboard)
//  - the client: read, through /api/portal, only while client_visible is on

export const BUCKET = 'passport-files'
export const MAX_FILE = 50 * 1024 * 1024
const LINK_SECONDS = 6 * 3600
const MAX_CONTENT = 2_000_000

export interface Editor { key: string; name: string; isAdmin: boolean }
export interface PassportRow {
  project_id: string; title: string | null; icon: string | null; content: PNode; version: number
  client_visible: boolean; updated_by: string | null; updated_by_name: string | null; updated_at: string | null
}

export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s)
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })

type DbErr = { message?: string; code?: string } | null
export const notMigrated = (e: DbErr) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''))
export function dbFail(e: DbErr) {
  return notMigrated(e)
    ? bad('Запусти міграцію supabase/project_passport_migration.sql у Supabase SQL Editor', 503)
    : bad(e?.message ?? 'Помилка бази', 500)
}

export async function editorFor(req: Request, projectId: string): Promise<Editor | null> {
  if (await requireAdmin()) {
    const { data } = await supabaseAdmin.from('admin_profile').select('name').eq('id', 'main').maybeSingle()
    return { key: 'admin', name: (data?.name as string) || 'Ivan', isAdmin: true }
  }
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) return null
  const { data: u } = await supabaseAdmin.auth.getUser(token)
  if (!u?.user) return null
  const { data: m } = await supabaseAdmin.from('team_members').select('id, name').eq('supabase_user_id', u.user.id).maybeSingle()
  if (!m) return null
  const me = { key: m.id as string, name: m.name as string, isAdmin: false }

  const { data: onProject } = await supabaseAdmin.from('project_members').select('id')
    .eq('project_id', projectId).eq('team_member_id', m.id).limit(1)
  if (onProject?.length) return me
  const { data: mine } = await supabaseAdmin.from('task_assignees').select('task_id').eq('team_member_id', m.id)
  const ids = (mine ?? []).map(r => r.task_id as string)
  for (let i = 0; i < ids.length; i += 100) {
    const { data: hit } = await supabaseAdmin.from('pm_tasks').select('id')
      .eq('finance_project_id', projectId).in('id', ids.slice(i, i + 100)).limit(1)
    if (hit?.length) return me
  }
  return null
}

// A new passport is written in the language of the project's client
async function projectLang(projectId: string): Promise<PassportLang> {
  const { data } = await supabaseAdmin.from('project_clients').select('client_id').eq('project_id', projectId).limit(1)
  const client = data?.[0]?.client_id
  if (!client) return 'en'
  const { data: c } = await supabaseAdmin.from('clients').select('lang').eq('id', client).maybeSingle()
  return c?.lang === 'uk' ? 'uk' : 'en'
}

export async function getRow(projectId: string) {
  const { data, error } = await supabaseAdmin.from('project_passports').select('*').eq('project_id', projectId).maybeSingle()
  return { row: data as PassportRow | null, error }
}

// What a project without a saved passport starts from: every project has one,
// old and new; it is stored once somebody changes it or shows it to the client
export async function freshRow(projectId: string, lang?: PassportLang): Promise<PassportRow | null> {
  const { data: project } = await supabaseAdmin.from('projects').select('name').eq('id', projectId).maybeSingle()
  if (!project) return null
  const [l, { data: tpl }] = await Promise.all([
    lang ? Promise.resolve(lang) : projectLang(projectId),
    supabaseAdmin.from('project_passport_template').select('content').eq('id', 'main').maybeSingle(),
  ])
  return {
    project_id: projectId, title: defaultTitle(l, project.name as string), icon: null,
    content: !lang && tpl?.content ? tpl.content as PNode : buildTemplate(l),
    version: 0, client_visible: false, updated_by: null, updated_by_name: null, updated_at: null,
  }
}

// The project's programme for the timeline block: always the live dates
export async function programme(projectId: string) {
  const [{ data: dates }, { data: phases }] = await Promise.all([
    supabaseAdmin.from('projects').select('start_date, deadline').eq('id', projectId).maybeSingle(),
    supabaseAdmin.from('project_milestones').select('id, title, start_date, end_date, done').eq('project_id', projectId).order('position'),
  ])
  return { start: dates?.start_date ?? null, deadline: dates?.deadline ?? null, phases: phases ?? [] }
}

// Only this project's own files may be opened from its passport
export const ownPath = (projectId: string, path: unknown): path is string =>
  typeof path === 'string' && path.startsWith(`${projectId}/`) && !path.includes('..') && path.length < 300

function paths(projectId: string, node: PNode, out = new Set<string>()) {
  if (node.type === 'fileBlock' && ownPath(projectId, node.attrs?.path)) out.add(node.attrs!.path as string)
  for (const c of node.content ?? []) paths(projectId, c, out)
  return out
}

export async function signPaths(list: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (let i = 0; i < list.length; i += 100) {
    const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(list.slice(i, i + 100), LINK_SECONDS)
    for (const f of data ?? []) if (f.path && f.signedUrl) out[f.path] = f.signedUrl
  }
  return out
}
export const fileLinks = (projectId: string, content: PNode) => signPaths([...paths(projectId, content)])

// ------------------------------------------------------------ validation --

const NODES = new Set([
  'doc', 'paragraph', 'text', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'codeBlock',
  'horizontalRule', 'hardBreak', 'callout', 'columns', 'column', 'embed', 'fileBlock', 'programme',
  'details', 'detailsSummary', 'detailsContent', 'table', 'tableRow', 'tableCell', 'tableHeader',
])

// The page is shown to clients: only known blocks, only web links
export function cleanContent(raw: unknown, depth = 0): PNode | null {
  if (!raw || typeof raw !== 'object' || depth > 40) return null
  const n = raw as PNode
  if (!NODES.has(n.type)) return null
  const out: PNode = { type: n.type }
  if (n.type === 'text') {
    if (typeof n.text !== 'string' || !n.text) return null
    out.text = n.text
  }
  if (n.attrs && typeof n.attrs === 'object') {
    out.attrs = { ...n.attrs }
    if ('url' in out.attrs) out.attrs.url = safeUrl(out.attrs.url)
  }
  if (Array.isArray(n.marks)) {
    const marks = n.marks.filter(m => {
      const mark = m as { type?: string; attrs?: { href?: unknown } }
      return typeof mark?.type === 'string' && (mark.type !== 'link' || /^(https?:|mailto:|tel:)/i.test(String(mark.attrs?.href ?? '').trim()))
    })
    if (marks.length) out.marks = marks
  }
  if (Array.isArray(n.content)) out.content = n.content.map(c => cleanContent(c, depth + 1)).filter((c): c is PNode => !!c)
  return filled(out)
}

export function readContent(raw: unknown): PNode | string {
  // an empty page is a broken request, never a wish to erase the passport
  const doc = (raw as PNode | null)?.content?.length ? cleanContent(raw) : null
  if (!doc || doc.type !== 'doc' || !doc.content?.length) return 'Порожній або зламаний документ'
  if (JSON.stringify(doc).length > MAX_CONTENT) return 'Документ завеликий: перенеси частину тексту у файли'
  return doc
}

// ---------------------------------------------------------------- saving --

const KEEP = 80

// The state before this save goes to the history: once in ten minutes for one
// author, once in three when several take turns, and always when a merge had
// to choose between two edits of the same paragraph
async function snapshot(row: PassportRow, by: Editor, always: boolean) {
  const { data } = await supabaseAdmin.from('project_passport_versions').select('id, saved_by, created_at')
    .eq('project_id', row.project_id).order('created_at', { ascending: false }).limit(KEEP + 20)
  const last = data?.[0]
  const gap = (row.updated_by === by.key ? 10 : 3) * 60_000
  if (!always && last && Date.now() - new Date(last.created_at).getTime() < gap) return
  await supabaseAdmin.from('project_passport_versions').insert({
    project_id: row.project_id, version: row.version, title: row.title, content: row.content,
    saved_by: row.updated_by, saved_by_name: row.updated_by_name,
  })
  const old = (data ?? []).slice(KEEP - 1).map(v => v.id as string)
  if (old.length) await supabaseAdmin.from('project_passport_versions').delete().in('id', old)
}

export async function savePassport(projectId: string, by: Editor, base: number, patch: { title: string | null; icon: string | null; content: PNode }, keep = false):
  Promise<{ row?: PassportRow; conflict?: PassportRow; error?: DbErr }> {
  const { row: current, error } = await getRow(projectId)
  if (error) return { error }
  if ((current?.version ?? 0) !== base) return current ? { conflict: current } : { error: { message: 'Паспорт не знайдено' } }
  const next = { ...patch, version: base + 1, updated_by: by.key, updated_by_name: by.name, updated_at: new Date().toISOString() }
  if (!current) {
    const { data, error: e } = await supabaseAdmin.from('project_passports').insert({ project_id: projectId, ...next }).select('*').single()
    if (!e) return { row: data as PassportRow }
    // somebody created it a moment earlier
    const again = await getRow(projectId)
    return again.row ? { conflict: again.row } : { error: e }
  }
  // Only when nobody saved in between: the version is part of the condition
  const { data, error: e } = await supabaseAdmin.from('project_passports').update(next)
    .eq('project_id', projectId).eq('version', base).select('*')
  if (e) return { error: e }
  if (!data?.length) {
    const again = await getRow(projectId)
    return again.row ? { conflict: again.row } : { error: { message: 'Паспорт не знайдено' } }
  }
  await snapshot(current, by, keep).catch(() => {})
  return { row: data[0] as PassportRow }
}
