import { NextRequest } from 'next/server'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { getViewer, people, deny, bad, ok, dbError, isUuid, type Viewer } from '@/lib/strategy/access'
import { mergeElements, linkKind, type BoardElement } from '@/lib/strategy/shared'

// API of «Стратегія». One route, one handler per resource. Every call is
// checked by getViewer(); the tables are closed to the browser.

type Body = Record<string, unknown>
type Ctx = { v: Viewer; body: Body; q: URLSearchParams; method: string }
type Handler = (c: Ctx) => Promise<Response>

const db = supabaseAdmin
const now = () => new Date().toISOString()
const str = (x: unknown, max = 500) => (typeof x === 'string' ? x.trim().slice(0, max) : '')
const optStr = (x: unknown, max = 500) => (x === null ? null : typeof x === 'string' ? x.trim().slice(0, max) || null : undefined)
const optDate = (x: unknown) => (x === null || x === '' ? null : typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined)
const optNum = (x: unknown) => (x === null || x === '' ? null : Number.isFinite(Number(x)) ? Number(x) : undefined)

// Only the listed fields; undefined values (bad input) are dropped
function fields(body: Body, spec: Record<string, (x: unknown) => unknown>) {
  const out: Record<string, unknown> = {}
  for (const [k, fn] of Object.entries(spec)) {
    if (!(k in body)) continue
    const v = fn(body[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

const STATUS = ['idea', 'plan', 'doing', 'review', 'done']
const PRIORITY = ['low', 'medium', 'high', 'critical']
const oneOf = (list: string[]) => (x: unknown) => (typeof x === 'string' && list.includes(x) ? x : undefined)
const bool = (x: unknown) => (typeof x === 'boolean' ? x : undefined)
const html = (max = 400_000) => (x: unknown) => (x === null ? null : typeof x === 'string' ? x.slice(0, max) : undefined)

const tagList = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter(isUuid))].slice(0, 12) : undefined)

const INITIATIVE = {
  tags: tagList,
  title: (x: unknown) => str(x, 300) || undefined, description_html: html(), description_text: html(100_000),
  status: oneOf(STATUS), priority: oneOf(PRIORITY), owner: (x: unknown) => optStr(x, 64),
  start_date: optDate, due_date: optDate, kr_id: (x: unknown) => (x === null ? null : isUuid(x) ? x : undefined),
  color: (x: unknown) => optStr(x, 16), sort: optNum,
}

const EVENT = {
  tags: tagList,
  description: (x: unknown) => optStr(x, 4000), kind: oneOf(['marketing', 'content', 'event', 'meeting', 'launch', 'deadline', 'other']),
  start_time: (x: unknown) => (x === null || x === '' ? null : typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : undefined),
  owner: (x: unknown) => optStr(x, 64), initiative_id: (x: unknown) => (x === null ? null : isUuid(x) ? x : undefined),
  url: (x: unknown) => (x === null || x === '' ? null : typeof x === 'string' && /^https?:\/\/\S+$/i.test(x.trim()) ? x.trim().slice(0, 2000) : undefined),
}

// The "tags" column arrives with strategy_tags_migration.sql
const noTagsColumn = (e: { message?: string; code?: string } | null) => !!e && (e.code === '42703' || e.code === 'PGRST204' || /tags/.test(e.message ?? ''))

async function list<T>(p: PromiseLike<{ data: T[] | null; error: { message?: string; code?: string } | null }>) {
  const { data, error } = await p
  return { data: data ?? [], error }
}

// ------------------------------------------------------------------ handlers

const handlers: Record<string, Partial<Record<string, Handler>>> = {
  // Who am I, who else is here, unread chat
  me: {
    GET: async ({ v }) => {
      const { data: seen, error } = await db.from('strategy_reads').select('seen_at').eq('person', v.key).eq('scope', 'chat').maybeSingle()
      if (error) return dbError(error)!
      const { count } = await db.from('strategy_messages').select('id', { count: 'exact', head: true })
        .is('initiative_id', null).is('parent_id', null).neq('author', v.key)
        .gt('created_at', (seen?.seen_at as string) ?? '1970-01-01')
      return ok({ me: v, people: await people(), unreadChat: count ?? 0 })
    },
  },

  // The admin decides which team members see the space
  members: {
    GET: async ({ v }) => {
      if (!v.isAdmin) return deny()
      const { data: team } = await db.from('team_members').select('id, name, role, color, avatar_url').order('name')
      const { data: rows, error } = await db.from('strategy_members').select('team_member_id')
      if (error) return dbError(error)!
      const on = new Set((rows ?? []).map(r => r.team_member_id))
      return ok({ members: (team ?? []).map(m => ({ ...m, allowed: on.has(m.id) })) })
    },
    POST: async ({ v, body }) => {
      if (!v.isAdmin) return deny()
      if (!isUuid(body.team_member_id)) return bad('Немає учасника')
      const { error } = body.allowed
        ? await db.from('strategy_members').upsert({ team_member_id: body.team_member_id })
        : await db.from('strategy_members').delete().eq('team_member_id', body.team_member_id)
      return dbError(error) ?? ok()
    },
  },

  // ------------------------------------------------------ initiatives
  initiatives: {
    GET: async () => {
      const cols = 'id, title, description_text, status, priority, owner, start_date, due_date, kr_id, color, sort, created_at, updated_at'
      let { data, error } = await list<Record<string, unknown>>(db.from('strategy_initiatives').select(`${cols}, tags`).order('sort').order('created_at'))
      // before strategy_tags_migration.sql there is no "tags" column: work without it
      if (noTagsColumn(error)) ({ data, error } = await list<Record<string, unknown>>(db.from('strategy_initiatives').select(cols).order('sort').order('created_at')))
      if (error) return dbError(error)!
      const ids = data.map(i => i.id as string)
      const [cl, ln, ms, dc, bd] = ids.length ? await Promise.all([
        db.from('strategy_checklist').select('initiative_id, done').in('initiative_id', ids),
        db.from('strategy_links').select('initiative_id').in('initiative_id', ids),
        db.from('strategy_messages').select('initiative_id').in('initiative_id', ids),
        db.from('strategy_docs').select('initiative_id').in('initiative_id', ids),
        db.from('strategy_boards').select('initiative_id').in('initiative_id', ids),
      ]) : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [] }]
      const count = (rows: { initiative_id: string }[] | null, id: string) => (rows ?? []).filter(r => r.initiative_id === id).length
      return ok({
        initiatives: data.map(i => {
          const items = (cl.data ?? []).filter(r => r.initiative_id === i.id)
          return {
            ...i, checklist_total: items.length, checklist_done: items.filter(r => r.done).length,
            links: count(ln.data as never, i.id as string), messages: count(ms.data as never, i.id as string),
            docs: count(dc.data as never, i.id as string), boards: count(bd.data as never, i.id as string),
          }
        }),
      })
    },
    POST: async ({ v, body }) => {
      const row = fields(body, INITIATIVE)
      if (!row.title) return bad('Назва порожня')
      const { data, error } = await db.from('strategy_initiatives')
        .insert({ status: 'idea', priority: 'medium', ...row, owner: row.owner ?? v.key, created_by: v.key }).select().single()
      return dbError(error) ?? ok({ initiative: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, INITIATIVE)
      const { data, error } = await db.from('strategy_initiatives').update({ ...row, updated_at: now() }).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ initiative: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_initiatives').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },

  // Everything of one initiative at once
  initiative: {
    GET: async ({ q }) => {
      const id = q.get('id')
      if (!isUuid(id)) return bad('Немає id')
      const [i, cl, ln, dc, bd] = await Promise.all([
        db.from('strategy_initiatives').select('*').eq('id', id).maybeSingle(),
        db.from('strategy_checklist').select('*').eq('initiative_id', id).order('sort').order('created_at'),
        db.from('strategy_links').select('*').eq('initiative_id', id).order('created_at'),
        db.from('strategy_docs').select('id, title, emoji, updated_at, updated_by').eq('initiative_id', id).order('sort'),
        db.from('strategy_boards').select('id, title, updated_at, updated_by').eq('initiative_id', id).order('sort'),
      ])
      if (i.error) return dbError(i.error)!
      if (!i.data) return bad('Ініціативу не знайдено', 404)
      return ok({ initiative: i.data, checklist: cl.data ?? [], links: ln.data ?? [], docs: dc.data ?? [], boards: bd.data ?? [] })
    },
  },

  checklist: {
    POST: async ({ body }) => {
      if (!isUuid(body.initiative_id)) return bad('Немає ініціативи')
      const text = str(body.text, 1000)
      if (!text) return bad('Порожній пункт')
      const { data, error } = await db.from('strategy_checklist').insert({
        initiative_id: body.initiative_id, text, sort: optNum(body.sort) ?? Date.now(),
        owner: optStr(body.owner, 64) ?? null, due_date: optDate(body.due_date) ?? null,
      }).select().single()
      return dbError(error) ?? ok({ item: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, { text: x => str(x, 1000) || undefined, done: bool, owner: x => optStr(x, 64), due_date: optDate, sort: optNum })
      const { data, error } = await db.from('strategy_checklist').update(row).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ item: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_checklist').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },

  // Google Sheets, Docs, Figma… attached to an initiative or a doc
  links: {
    POST: async ({ v, body }) => {
      let url = str(body.url, 2000)
      if (!url) return bad('Порожнє посилання')
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`
      try { new URL(url) } catch { return bad('Це не посилання') }
      const initiative_id = isUuid(body.initiative_id) ? body.initiative_id : null
      const doc_id = isUuid(body.doc_id) ? body.doc_id : null
      if (!initiative_id && !doc_id) return bad('Куди прикріпити?')
      const kind = linkKind(url)
      const { data, error } = await db.from('strategy_links').insert({
        initiative_id, doc_id, url, kind: kind.key, title: str(body.title, 200) || null, created_by: v.key,
      }).select().single()
      return dbError(error) ?? ok({ link: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { data, error } = await db.from('strategy_links').update({ title: str(body.title, 200) || null }).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ link: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_links').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },

  // ------------------------------------------------------------- OKR
  okr: {
    GET: async ({ q }) => {
      const quarter = q.get('quarter')
      let query = db.from('strategy_objectives').select('*').order('sort').order('created_at')
      if (quarter) query = query.eq('quarter', quarter)
      const { data: objectives, error } = await query
      if (error) return dbError(error)!
      const { data: quarters } = await db.from('strategy_objectives').select('quarter')
      const ids = (objectives ?? []).map(o => o.id)
      const { data: krs } = ids.length
        ? await db.from('strategy_key_results').select('*').in('objective_id', ids).order('sort').order('created_at')
        : { data: [] }
      const krIds = (krs ?? []).map(k => k.id)
      const { data: checkins } = krIds.length
        ? await db.from('strategy_kr_checkins').select('*').in('kr_id', krIds).order('created_at', { ascending: false }).limit(500)
        : { data: [] }
      return ok({
        objectives: objectives ?? [], key_results: krs ?? [], checkins: checkins ?? [],
        quarters: [...new Set((quarters ?? []).map(x => x.quarter as string))].sort(),
      })
    },
  },
  objectives: {
    POST: async ({ v, body }) => {
      const title = str(body.title, 300)
      const quarter = str(body.quarter, 10)
      if (!title || !/^\d{4}-Q[1-4]$/.test(quarter)) return bad('Потрібні назва і квартал')
      const { data, error } = await db.from('strategy_objectives').insert({
        title, quarter, description: optStr(body.description, 4000) ?? null, owner: optStr(body.owner, 64) ?? v.key,
        color: optStr(body.color, 16) ?? '#14b8a6', sort: Date.now(),
      }).select().single()
      return dbError(error) ?? ok({ objective: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, {
        title: x => str(x, 300) || undefined, description: x => optStr(x, 4000), owner: x => optStr(x, 64),
        color: x => optStr(x, 16), sort: optNum, quarter: x => (typeof x === 'string' && /^\d{4}-Q[1-4]$/.test(x) ? x : undefined),
      })
      const { data, error } = await db.from('strategy_objectives').update(row).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ objective: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_objectives').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },
  krs: {
    POST: async ({ v, body }) => {
      if (!isUuid(body.objective_id)) return bad('Немає цілі')
      const title = str(body.title, 300)
      if (!title) return bad('Порожній ключовий результат')
      const start = optNum(body.start_value) ?? 0
      const { data, error } = await db.from('strategy_key_results').insert({
        objective_id: body.objective_id, title, start_value: start, current_value: optNum(body.current_value) ?? start,
        target_value: optNum(body.target_value) ?? 100, unit: str(body.unit, 20), owner: optStr(body.owner, 64) ?? v.key, sort: Date.now(),
      }).select().single()
      return dbError(error) ?? ok({ kr: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, {
        title: x => str(x, 300) || undefined, start_value: optNum, target_value: optNum, current_value: optNum,
        unit: x => (typeof x === 'string' ? x.slice(0, 20) : undefined), owner: x => optStr(x, 64),
        confidence: x => (Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 10 ? x : undefined), sort: optNum,
      })
      const { data, error } = await db.from('strategy_key_results').update({ ...row, updated_at: now() }).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ kr: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_key_results').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },
  // A check-in moves the key result and keeps the history
  checkins: {
    POST: async ({ v, body }) => {
      if (!isUuid(body.kr_id)) return bad('Немає ключового результату')
      const value = optNum(body.value)
      if (value == null) return bad('Немає значення')
      const confidence = Number.isInteger(body.confidence) && (body.confidence as number) >= 1 && (body.confidence as number) <= 10 ? body.confidence as number : null
      const { error } = await db.from('strategy_kr_checkins').insert({ kr_id: body.kr_id, value, confidence, note: optStr(body.note, 2000) ?? null, author: v.key })
      if (error) return dbError(error)!
      const { data, error: e2 } = await db.from('strategy_key_results')
        .update({ current_value: value, ...(confidence ? { confidence } : {}), updated_at: now() }).eq('id', body.kr_id).select().single()
      return dbError(e2) ?? ok({ kr: data })
    },
  },

  // ------------------------------------------------------------- KPI
  kpis: {
    GET: async () => {
      const { data: kpis, error } = await db.from('strategy_kpis').select('*').order('sort').order('created_at')
      if (error) return dbError(error)!
      const ids = (kpis ?? []).map(k => k.id)
      const { data: values } = ids.length
        ? await db.from('strategy_kpi_values').select('*').in('kpi_id', ids).order('period_start')
        : { data: [] }
      return ok({ kpis: kpis ?? [], values: values ?? [] })
    },
    POST: async ({ v, body }) => {
      const title = str(body.title, 200)
      if (!title) return bad('Порожня назва')
      const { data, error } = await db.from('strategy_kpis').insert({
        title, unit: str(body.unit, 20), target: optNum(body.target) ?? null,
        direction: body.direction === 'down' ? 'down' : 'up', period: body.period === 'week' ? 'week' : 'month',
        owner: optStr(body.owner, 64) ?? v.key, sort: Date.now(),
      }).select().single()
      return dbError(error) ?? ok({ kpi: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, {
        title: x => str(x, 200) || undefined, unit: x => (typeof x === 'string' ? x.slice(0, 20) : undefined), target: optNum,
        direction: oneOf(['up', 'down']), period: oneOf(['week', 'month']), owner: x => optStr(x, 64), sort: optNum,
      })
      const { data, error } = await db.from('strategy_kpis').update(row).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ kpi: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_kpis').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },
  'kpi-values': {
    POST: async ({ body }) => {
      if (!isUuid(body.kpi_id)) return bad('Немає KPI')
      const period_start = optDate(body.period_start)
      const value = optNum(body.value)
      if (!period_start) return bad('Немає періоду')
      if (value == null) {
        const { error } = await db.from('strategy_kpi_values').delete().eq('kpi_id', body.kpi_id).eq('period_start', period_start)
        return dbError(error) ?? ok()
      }
      const { data, error } = await db.from('strategy_kpi_values')
        .upsert({ kpi_id: body.kpi_id, period_start, value, note: optStr(body.note, 1000) ?? null }, { onConflict: 'kpi_id,period_start' })
        .select().single()
      return dbError(error) ?? ok({ value: data })
    },
  },

  // ------------------------------------------------------------ chat
  // ?initiative_id= — the initiative's discussion (none: the main channel)
  // ?parent_id=     — one thread: the first message and its replies
  messages: {
    GET: async ({ q }) => {
      const parent = q.get('parent_id')
      if (parent) {
        if (!isUuid(parent)) return bad('Немає треду')
        const [{ data: root, error }, { data: replies }] = await Promise.all([
          db.from('strategy_messages').select('*').eq('id', parent).maybeSingle(),
          db.from('strategy_messages').select('*').eq('parent_id', parent).order('created_at'),
        ])
        if (error) return dbError(error)!
        return ok({ root, replies: replies ?? [] })
      }
      const init = q.get('initiative_id')
      let query = db.from('strategy_messages').select('*').is('parent_id', null).order('created_at', { ascending: false }).limit(200)
      query = isUuid(init) ? query.eq('initiative_id', init) : query.is('initiative_id', null)
      const { data, error } = await query
      if (error) return dbError(error)!
      const ids = (data ?? []).map(m => m.id)
      const { data: reps } = ids.length
        ? await db.from('strategy_messages').select('parent_id, author, created_at').in('parent_id', ids).order('created_at')
        : { data: [] }
      const threads: Record<string, { count: number; last_at: string; authors: string[] }> = {}
      for (const r of reps ?? []) {
        const t = threads[r.parent_id as string] ??= { count: 0, last_at: '', authors: [] }
        t.count++; t.last_at = r.created_at as string
        if (!t.authors.includes(r.author as string)) t.authors.push(r.author as string)
      }
      return ok({ messages: (data ?? []).reverse().map(m => ({ ...m, thread: threads[m.id] ?? null })) })
    },
    POST: async ({ v, body }) => {
      const content = str(body.content, 8000)
      if (!content) return bad('Порожнє повідомлення')
      const parent_id = isUuid(body.parent_id) ? body.parent_id : null
      let initiative_id = isUuid(body.initiative_id) ? body.initiative_id : null
      if (parent_id) {
        const { data: p } = await db.from('strategy_messages').select('initiative_id, parent_id').eq('id', parent_id).maybeSingle()
        if (!p) return bad('Тред не знайдено', 404)
        if (p.parent_id) return bad('Відповідати можна лише на повідомлення, не на відповідь')
        initiative_id = p.initiative_id as string | null
      }
      const { data, error } = await db.from('strategy_messages')
        .insert({ content, parent_id, initiative_id, author: v.key, author_name: v.name }).select().single()
      return dbError(error) ?? ok({ message: data })
    },
    PATCH: async ({ v, body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { data: m } = await db.from('strategy_messages').select('author').eq('id', body.id).maybeSingle()
      if (!m) return bad('Не знайдено', 404)
      const row: Body = {}
      if (typeof body.pinned === 'boolean') row.pinned = body.pinned
      if (typeof body.content === 'string') {
        if (m.author !== v.key) return bad('Редагувати можна лише свої повідомлення', 403)
        const c = str(body.content, 8000)
        if (!c) return bad('Порожнє повідомлення')
        Object.assign(row, { content: c, edited_at: now() })
      }
      const { data, error } = await db.from('strategy_messages').update(row).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ message: data })
    },
    DELETE: async ({ v, body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { data: m } = await db.from('strategy_messages').select('author').eq('id', body.id).maybeSingle()
      if (!m) return ok()
      if (m.author !== v.key && !v.isAdmin) return bad('Видаляти можна лише свої повідомлення', 403)
      const { error } = await db.from('strategy_messages').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },
  reads: {
    POST: async ({ v, body }) => {
      const scope = str(body.scope, 80)
      if (!/^(chat|thread:[0-9a-f-]{36}|initiative:[0-9a-f-]{36})$/.test(scope)) return bad('Невідомий розділ')
      const { error } = await db.from('strategy_reads').upsert({ person: v.key, scope, seen_at: now() })
      return dbError(error) ?? ok()
    },
  },

  // ------------------------------------------------------------ docs
  docs: {
    GET: async ({ q }) => {
      const id = q.get('id')
      if (id) {
        if (!isUuid(id)) return bad('Немає id')
        const [{ data, error }, { data: links }] = await Promise.all([
          db.from('strategy_docs').select('*').eq('id', id).maybeSingle(),
          db.from('strategy_links').select('*').eq('doc_id', id).order('created_at'),
        ])
        if (error) return dbError(error)!
        if (!data) return bad('Документ не знайдено', 404)
        return ok({ doc: data, links: links ?? [] })
      }
      const { data, error } = await db.from('strategy_docs')
        .select('id, title, emoji, initiative_id, sort, updated_at, updated_by, content_text').order('sort').order('created_at')
      if (error) return dbError(error)!
      return ok({ docs: (data ?? []).map(d => ({ ...d, content_text: String(d.content_text ?? '').slice(0, 220) })) })
    },
    POST: async ({ v, body }) => {
      const { data, error } = await db.from('strategy_docs').insert({
        title: str(body.title, 200) || 'Без назви', emoji: optStr(body.emoji, 8) ?? null,
        content_html: typeof body.content_html === 'string' ? body.content_html.slice(0, 400_000) : null,
        content_text: typeof body.content_text === 'string' ? body.content_text.slice(0, 100_000) : null,
        initiative_id: isUuid(body.initiative_id) ? body.initiative_id : null, sort: Date.now(), updated_by: v.key,
      }).select().single()
      return dbError(error) ?? ok({ doc: data })
    },
    PATCH: async ({ v, body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, {
        title: x => str(x, 200) || undefined, emoji: x => optStr(x, 8), content_html: html(), content_text: html(100_000),
        initiative_id: x => (x === null ? null : isUuid(x) ? x : undefined), sort: optNum,
      })
      const { data, error } = await db.from('strategy_docs').update({ ...row, updated_by: v.key, updated_at: now() }).eq('id', body.id)
        .select('id, title, emoji, initiative_id, updated_at, updated_by').single()
      return dbError(error) ?? ok({ doc: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_docs').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },

  // ------------------------------------------------------------ tags
  tags: {
    GET: async () => {
      const { data, error } = await db.from('strategy_tags').select('id, name, color, sort').order('sort').order('created_at')
      return dbError(error) ?? ok({ tags: data ?? [] })
    },
    POST: async ({ body }) => {
      const name = str(body.name, 40)
      if (!name) return bad('Порожня назва')
      const color = typeof body.color === 'string' && /^#[0-9a-f]{6}$/i.test(body.color) ? body.color : '#64748b'
      const { data, error } = await db.from('strategy_tags').insert({ name, color, sort: Date.now() }).select().single()
      if (error?.code === '23505' || /duplicate|unique/i.test(error?.message ?? '')) return bad('Такий тег уже є')
      return dbError(error) ?? ok({ tag: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, {
        name: x => str(x, 40) || undefined, sort: optNum,
        color: x => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x : undefined),
      })
      // nothing valid to change: answer with the tag as it is
      const { data, error } = Object.keys(row).length
        ? await db.from('strategy_tags').update(row).eq('id', body.id).select().single()
        : await db.from('strategy_tags').select().eq('id', body.id).single()
      if (error?.code === '23505' || /duplicate|unique/i.test(error?.message ?? '')) return bad('Такий тег уже є')
      return dbError(error) ?? ok({ tag: data })
    },
    // the tag also leaves every initiative and event that had it
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      for (const table of ['strategy_initiatives', 'strategy_events']) {
        const { data } = await db.from(table).select('id, tags')
        for (const r of data ?? []) {
          const t = (r.tags as string[] | null) ?? []
          if (t.includes(body.id as string)) await db.from(table).update({ tags: t.filter(x => x !== body.id) }).eq('id', r.id)
        }
      }
      const { error } = await db.from('strategy_tags').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },

  // -------------------------------------------------------- calendar
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD — events that touch the range, plus the
  // initiative deadlines and checklist steps due in it
  events: {
    GET: async ({ q }) => {
      const from = optDate(q.get('from')), to = optDate(q.get('to'))
      if (!from || !to) return bad('Потрібні from і to')
      const [ev, inits, steps] = await Promise.all([
        db.from('strategy_events').select('*').lte('start_date', to).gte('end_date', from).order('start_date').order('start_time'),
        // everything that touches the range: start → deadline overlaps it,
        // or only one of the two dates is set and falls inside
        (async () => {
          const range = `and(start_date.lte.${to},due_date.gte.${from}),and(start_date.is.null,due_date.gte.${from},due_date.lte.${to}),and(due_date.is.null,start_date.gte.${from},start_date.lte.${to})`
          const cols = 'id, title, status, owner, start_date, due_date, color, priority'
          const r = await db.from('strategy_initiatives').select(`${cols}, tags`).or(range)
          return noTagsColumn(r.error) ? db.from('strategy_initiatives').select(cols).or(range) : r
        })(),
        db.from('strategy_checklist').select('id, initiative_id, text, done, owner, due_date').gte('due_date', from).lte('due_date', to),
      ])
      if (ev.error) return dbError(ev.error)!
      const titles = new Map<string, string>()
      const stepInits = [...new Set((steps.data ?? []).map(x => x.initiative_id as string))]
      if (stepInits.length) {
        const { data } = await db.from('strategy_initiatives').select('id, title').in('id', stepInits)
        for (const r of data ?? []) titles.set(r.id as string, r.title as string)
      }
      return ok({
        events: ev.data ?? [],
        initiatives: inits.data ?? [],
        steps: (steps.data ?? []).map(x => ({ ...x, initiative_title: titles.get(x.initiative_id as string) ?? '' })),
      })
    },
    POST: async ({ v, body }) => {
      const title = str(body.title, 300)
      const start_date = optDate(body.start_date)
      if (!title || !start_date) return bad('Потрібні назва і дата')
      const end_date = optDate(body.end_date) || start_date
      if (end_date < start_date) return bad('Кінець раніше за початок')
      const { data, error } = await db.from('strategy_events').insert({
        title, start_date, end_date, ...fields(body, EVENT), created_by: v.key, owner: optStr(body.owner, 64) ?? v.key,
      }).select().single()
      return dbError(error) ?? ok({ event: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, { ...EVENT, title: (x: unknown) => str(x, 300) || undefined, start_date: optDate, end_date: optDate })
      if (row.start_date === null || row.end_date === null) return bad('Дата обовʼязкова')
      if (row.start_date && row.end_date && row.end_date < row.start_date) return bad('Кінець раніше за початок')
      const { data, error } = await db.from('strategy_events').update({ ...row, updated_at: now() }).eq('id', body.id).select().single()
      return dbError(error) ?? ok({ event: data })
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_events').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },

  // ---------------------------------------------------------- boards
  boards: {
    GET: async ({ q }) => {
      const id = q.get('id')
      if (id) {
        if (!isUuid(id)) return bad('Немає id')
        const { data, error } = await db.from('strategy_boards').select('*').eq('id', id).maybeSingle()
        if (error) return dbError(error)!
        if (!data) return bad('Дошку не знайдено', 404)
        return ok({ board: data })
      }
      const { data, error } = await db.from('strategy_boards')
        .select('id, title, initiative_id, sort, updated_at, updated_by, version').order('sort').order('created_at')
      if (error) return dbError(error)!
      return ok({ boards: data ?? [] })
    },
    POST: async ({ v, body }) => {
      const elements = Array.isArray(body.elements) ? body.elements.slice(0, 5000) : []
      const { data, error } = await db.from('strategy_boards').insert({
        title: str(body.title, 200) || 'Нова дошка', elements, version: 1,
        initiative_id: isUuid(body.initiative_id) ? body.initiative_id : null, sort: Date.now(), updated_by: v.key,
      }).select('id, title, initiative_id, sort, updated_at, updated_by, version').single()
      return dbError(error) ?? ok({ board: data })
    },
    PATCH: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const row = fields(body, {
        title: x => str(x, 200) || undefined, initiative_id: x => (x === null ? null : isUuid(x) ? x : undefined), sort: optNum,
      })
      const { data, error } = await db.from('strategy_boards').update(row).eq('id', body.id)
        .select('id, title, initiative_id, sort, updated_at, updated_by, version').single()
      return dbError(error) ?? ok({ board: data })
    },
    // The scene: merged element by element with what is stored (the newer
    // version of each element wins), so two people drawing at once both keep
    // their strokes
    PUT: async ({ v, body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const incoming = Array.isArray(body.elements) ? body.elements : []
      const files = body.files && typeof body.files === 'object' ? body.files as Record<string, unknown> : {}
      if (JSON.stringify(incoming).length > 6_000_000) return bad('Дошка завелика (понад 6 МБ елементів)', 413)
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: cur, error } = await db.from('strategy_boards').select('elements, files, version').eq('id', body.id).maybeSingle()
        if (error) return dbError(error)!
        if (!cur) return bad('Дошку не знайдено', 404)
        const merged = mergeElements(cur.elements as BoardElement[], incoming as BoardElement[])
        const allFiles = { ...(cur.files as Record<string, unknown>), ...files }
        const used = new Set(merged.filter(e => !e.isDeleted && e.fileId).map(e => e.fileId as string))
        const keptFiles = Object.fromEntries(Object.entries(allFiles).filter(([k]) => used.has(k)))
        if (JSON.stringify(keptFiles).length > 15_000_000) return bad('Картинки на дошці завеликі (понад 15 МБ)', 413)
        const version = Number(cur.version) + 1
        const app_state = body.app_state && typeof body.app_state === 'object' ? body.app_state : undefined
        // optimistic lock: only if nobody saved in between
        const { data: saved } = await db.from('strategy_boards')
          .update({ elements: merged, files: keptFiles, version, updated_by: v.key, updated_at: now(), ...(app_state ? { app_state } : {}) })
          .eq('id', body.id).eq('version', cur.version).select('version')
        if (saved?.length) return ok({ elements: merged, version, fileIds: Object.keys(keptFiles) })
      }
      return bad('Дошку саме зберігає інша людина — спробуй ще раз', 409)
    },
    DELETE: async ({ body }) => {
      if (!isUuid(body.id)) return bad('Немає id')
      const { error } = await db.from('strategy_boards').delete().eq('id', body.id)
      return dbError(error) ?? ok()
    },
  },
}

async function handle(req: NextRequest, { params }: { params: Promise<{ resource: string }> }) {
  const { resource } = await params
  const h = handlers[resource]?.[req.method]
  if (!h) return bad('Невідомий запит', 404)
  const v = await getViewer(req)
  if (!v) return deny()
  const body = req.method === 'GET' ? {} : ((await req.json().catch(() => ({}))) as Body)
  try {
    return await h({ v, body, q: req.nextUrl.searchParams, method: req.method })
  } catch (e) {
    return bad((e as Error).message || 'Помилка сервера', 500)
  }
}

export const GET = handle
export const POST = handle
export const PATCH = handle
export const PUT = handle
export const DELETE = handle
