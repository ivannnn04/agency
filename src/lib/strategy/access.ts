import { NextResponse } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { requireAdmin } from '@/lib/adminAuth'

// Who may open «Стратегія»: the admin (Google sign-in) and the team members the
// admin let in (strategy_members). The tables have no browser policies, so
// every read and write goes through /api/strategy/* and this check.

export interface Viewer {
  key: string            // 'admin' or the team member id
  name: string
  color: string
  avatar_url: string | null
  isAdmin: boolean
}

export interface Person { key: string; name: string; color: string; avatar_url: string | null }

async function adminPerson(): Promise<Person> {
  const { data } = await supabaseAdmin.from('admin_profile').select('name, avatar_url').eq('id', 'main').maybeSingle()
  return { key: 'admin', name: (data?.name as string) || 'Ivan', color: '#0f172a', avatar_url: (data?.avatar_url as string | null) ?? null }
}

// A team member signs in with Supabase: the page sends its access token
async function teamMemberFrom(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  const token = /^Bearer\s+(.+)$/i.exec(auth)?.[1]
  if (!token) return null
  const { data: u } = await supabaseAdmin.auth.getUser(token)
  if (!u?.user) return null
  const { data: m } = await supabaseAdmin.from('team_members')
    .select('id, name, color, avatar_url').eq('supabase_user_id', u.user.id).maybeSingle()
  return m as { id: string; name: string; color: string | null; avatar_url: string | null } | null
}

export async function getViewer(req: Request): Promise<Viewer | null> {
  if (await requireAdmin()) {
    const p = await adminPerson()
    return { ...p, isAdmin: true }
  }
  const m = await teamMemberFrom(req)
  if (!m) return null
  const { data: allowed } = await supabaseAdmin.from('strategy_members').select('team_member_id').eq('team_member_id', m.id).maybeSingle()
  if (!allowed) return null
  return { key: m.id, name: m.name, color: m.color || '#14b8a6', avatar_url: m.avatar_url ?? null, isAdmin: false }
}

// Everyone in the space: the admin and the members with access
export async function people(): Promise<Person[]> {
  const admin = await adminPerson()
  const { data: rows } = await supabaseAdmin.from('strategy_members').select('team_member_id')
  const ids = (rows ?? []).map(r => r.team_member_id as string)
  if (!ids.length) return [admin]
  const { data: ms } = await supabaseAdmin.from('team_members').select('id, name, color, avatar_url').in('id', ids).order('name')
  return [admin, ...(ms ?? []).map(m => ({ key: m.id as string, name: m.name as string, color: (m.color as string) || '#14b8a6', avatar_url: (m.avatar_url as string | null) ?? null }))]
}

export const deny = () => NextResponse.json({ error: 'Немає доступу до «Стратегії»' }, { status: 403 })
export const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status })
export const ok = (body: unknown = { ok: true }) => NextResponse.json(body)

// A Supabase error that means the migration has not been run yet
export function dbError(e: { message?: string; code?: string } | null) {
  if (!e) return null
  const missing = e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? '')
  return NextResponse.json(
    { error: missing ? 'Запусти міграцію supabase/strategy_migration.sql' : e.message ?? 'Помилка бази' },
    { status: missing ? 503 : 500 },
  )
}

// Only fields from this list may be written from the client
export function pick<T extends Record<string, unknown>>(body: Record<string, unknown>, keys: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {}
  for (const k of keys) if (k in body) out[k] = body[k as string] as T[keyof T]
  return out
}

export const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s)
