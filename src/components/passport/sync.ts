'use client'

import type { Editor } from '@tiptap/react'
import type { Schema } from '@tiptap/pm/model'
import { supabase } from '@/lib/supabase'
import { mergeDocs, mergeText, same, type PNode } from '@/lib/passport/merge'
import type { Programme, UploadedFile } from './blocks'

// Loading, saving and live updates of one passport, outside of React: it goes
// on saving after its page is closed or another tab of the project is opened.

export type Mode = 'admin' | 'team' | 'client'
export interface Payload {
  title: string | null; icon: string | null; content: PNode; version: number; client_visible?: boolean
  updated_by_name?: string | null; updated_at?: string | null; files: Record<string, string>
  programme?: Programme; me?: { name: string; isAdmin: boolean }; unchanged?: boolean; error?: string
}
interface Snapshot { title: string; icon: string | null; content: PNode; version: number }
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'
export interface View {
  title: string; icon: string | null; files: Record<string, string>; programme: Programme | null
  visible: boolean; state: SaveState; note: string; by: string | null; at: string | null
}

const POLL_MS = 20_000
const LINKS_LIVE_MS = 5 * 3600_000   // signed file links are good for 6 hours

class HttpError extends Error { constructor(m: string, readonly status: number, readonly data: Payload) { super(m) } }

export async function call(url: string, mode: Mode, token: string | undefined, init: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<Payload> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  // The team and the clients: their session's current token (it is renewed every
  // hour). The admin looking as a client comes with a preview token.
  if (mode === 'client' && token?.startsWith('gxp.')) headers.Authorization = `Bearer ${token}`
  else if (mode !== 'admin') {
    const { data } = await supabase.auth.getSession()
    const t = data.session?.access_token ?? token
    if (t) headers.Authorization = `Bearer ${t}`
  }
  const body = init.body === undefined ? undefined : JSON.stringify(init.body)
  const res = await fetch(url, { method: init.method ?? 'GET', headers, body, cache: 'no-store', keepalive: !!init.keepalive && (body?.length ?? 0) < 60_000 })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new HttpError(data.error || `Помилка ${res.status}`, res.status, data)
  return data
}

// The document as the editor itself would write it, or null when it does not
// fit the schema
export function normal(schema: Schema, doc: PNode): PNode | null {
  try {
    const n = schema.nodeFromJSON(doc)
    n.check()
    return n.toJSON() as PNode
  } catch { return null }
}

// Puts a document into the editor touching only the part that differs, so the
// cursor and the undo history survive somebody else's edit
function applyDoc(editor: Editor, doc: PNode) {
  const next = editor.schema.nodeFromJSON(doc), cur = editor.state.doc
  const start = cur.content.findDiffStart(next.content)
  if (start === null) return
  const end = cur.content.findDiffEnd(next.content)!
  let { a, b } = end
  const overlap = start - Math.min(a, b)
  if (overlap > 0) { a += overlap; b += overlap }
  let tr = editor.state.tr
  try { tr = tr.replace(start, a, next.slice(start, b)) } catch { tr = editor.state.tr }
  if (!tr.doc.eq(next)) tr = editor.state.tr.replaceWith(0, cur.content.size, next.content)
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta('passportRemote', true))
}


export class PassportSync {
  private view: View
  private listeners = new Set<() => void>()
  private editor: Editor | null = null
  private schema: Schema | null = null
  // What the server has, as far as we know, and what is on the screen
  private base: Snapshot | null = null
  private mine: PNode | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy = false
  private again = false
  private filesAt = Date.now()
  private channel: ReturnType<typeof supabase.channel> | null = null

  constructor(readonly url: string, readonly mode: Mode, readonly token: string | undefined, private readonly first: Payload) {
    this.view = {
      title: first.title ?? '', icon: first.icon, files: first.files, programme: first.programme ?? null, visible: !!first.client_visible,
      state: 'saved', note: '', by: first.updated_by_name ?? null, at: first.updated_at ?? null,
    }
  }
  get readOnly() { return this.mode === 'client' }

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  get = () => this.view
  set(patch: Partial<View>) { this.view = { ...this.view, ...patch }; this.listeners.forEach(l => l()) }

  attach(editor: Editor) {
    this.editor = editor
    if (this.base) return
    this.schema = editor.schema
    this.mine = editor.getJSON() as PNode
    this.base = { title: this.first.title ?? '', icon: this.first.icon, content: normal(editor.schema, this.first.content) ?? this.mine, version: this.first.version }
  }

  // The admin, the team and the client of one project hear each other's saves.
  // The signal carries no content: the page reloads through the API.
  start(projectId: string) {
    const ch = supabase.channel(`project-passport-${projectId}`, { config: { broadcast: { self: false } } })
    ch.on('broadcast', { event: 'changed' }, () => { this.pull() }).subscribe()
    this.channel = ch
    const poll = setInterval(() => { if (document.visibilityState === 'visible') this.pull() }, POLL_MS)
    const vis = () => { if (document.visibilityState === 'visible') this.pull(); else this.save(true) }
    const leave = (e: BeforeUnloadEvent) => { if (!this.readOnly && !this.clean()) { this.save(true); e.preventDefault() } }
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('beforeunload', leave)
    return () => {
      this.save(true)
      this.channel = null
      supabase.removeChannel(ch)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', vis)
      window.removeEventListener('beforeunload', leave)
    }
  }
  private announce() { this.channel?.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {}) }

  private clean() {
    const b = this.base
    return !b || !this.mine || (b.title === this.view.title && b.icon === this.view.icon && same(b.content, this.mine))
  }

  edited(content: PNode, byMe: boolean) { this.mine = content; if (byMe) this.touch() }
  setMeta(patch: Partial<Pick<View, 'title' | 'icon'>>) { this.set(patch); this.touch() }

  private touch() {
    if (this.readOnly) return
    if (this.view.state !== 'saving' && this.view.state !== 'dirty') this.set({ state: 'dirty' })
    if (this.busy) { this.again = true; return }
    this.later(900)
  }
  private later(ms: number) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => { this.save() }, ms)
  }

  // Somebody saved in between: joins both sets of edits. True when the same
  // paragraph was edited by both (the other text is kept in the history).
  private join(theirs: Payload): boolean {
    const b = this.base, schema = this.schema
    if (!b || !schema || !this.mine) return false
    const t = normal(schema, theirs.content) ?? theirs.content
    let lost = false
    const merged = normal(schema, mergeDocs(b.content, this.mine, t, () => { lost = true })) ?? this.mine
    const title = mergeText(b.title, this.view.title, theirs.title ?? '')
    const icon = this.view.icon === b.icon ? theirs.icon : this.view.icon
    this.base = { title: theirs.title ?? '', icon: theirs.icon, content: t, version: theirs.version }
    this.mine = merged
    this.set({ title, icon, files: { ...theirs.files, ...this.view.files } })
    if (this.editor && !this.editor.isDestroyed) { applyDoc(this.editor, merged); this.mine = this.editor.getJSON() as PNode }
    return lost
  }

  async save(closing = false): Promise<void> {
    if (this.readOnly) return
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    if (this.busy) { this.again = true; return }
    if (this.clean()) { if (this.view.state !== 'saved') this.set({ state: 'saved' }); return }
    this.busy = true
    this.set({ state: 'saving' })
    let keep = false
    try {
      for (let i = 0; i < 8 && !this.clean(); i++) {
        const sent: Snapshot = { title: this.view.title, icon: this.view.icon, content: this.mine!, version: this.base!.version }
        try {
          const r = await call(this.url, this.mode, this.token, { method: 'PUT', body: { ...sent, keep }, keepalive: closing })
          this.base = { ...sent, version: r.version }
          this.set({ by: r.updated_by_name ?? null, at: r.updated_at ?? null })
          this.announce()
          if (!closing) break
        } catch (e) {
          if (!(e instanceof HttpError) || e.status !== 409) throw e
          keep = this.join(e.data) || keep
        }
      }
      this.set({ note: '', state: this.clean() ? 'saved' : 'dirty' })
      if (!this.clean()) this.again = true
    } catch (e) {
      this.set({ state: 'error', note: (e as Error).message })
      // keep trying: the network may be back
      this.later(8000)
    }
    this.busy = false
    if (this.again) { this.again = false; this.later(600) }
  }

  // Others' edits, visibility, dates of the programme and fresh file links
  async pull() {
    const b = this.base
    if (!b || this.busy) return
    const stale = Date.now() - this.filesAt > LINKS_LIVE_MS
    try {
      const d = await call(stale ? this.url : `${this.url}?since=${b.version}`, this.mode, this.token)
      if (d.programme && !same(d.programme, this.view.programme)) this.set({ programme: d.programme })
      if (typeof d.client_visible === 'boolean' && d.client_visible !== this.view.visible) this.set({ visible: d.client_visible })
      if (d.unchanged) return
      if (stale) { this.filesAt = Date.now(); this.set({ files: d.files }) }
      if (this.busy || d.version <= (this.base?.version ?? 0)) return
      this.set({ by: d.updated_by_name ?? null, at: d.updated_at ?? null })
      this.join(d)
      if (!this.clean()) this.touch()
    } catch (e) {
      // switched off by the admin while the client was reading
      if (this.readOnly && e instanceof HttpError && e.status === 404) window.location.reload()
    }
  }

  async toggleVisible() {
    const next = !this.view.visible
    try {
      await this.save()
      const r = await call(this.url, this.mode, this.token, { method: 'PATCH', body: { client_visible: next } })
      // the first switch stores the passport: its version is known from now on
      if (this.base?.version === 0 && r.version) this.base = { ...this.base, version: r.version }
      this.set({ visible: next, note: '' })
      this.announce()
    } catch (e) { this.set({ note: (e as Error).message }) }
  }

  async upload(file: File): Promise<UploadedFile> {
    if (file.size > 50 * 1024 * 1024) throw new Error(`${file.name}: файл завеликий, до 50 МБ`)
    const up = await call(`${this.url}/upload`, this.mode, this.token, { method: 'POST', body: { name: file.name, size: file.size } }) as unknown as { path: string; token: string }
    const { error } = await supabase.storage.from('passport-files').uploadToSignedUrl(up.path, up.token, file, { contentType: file.type || 'application/octet-stream' })
    if (error) throw new Error(`${file.name}: ${error.message}`)
    const signed = await call(`${this.url}/sign`, this.mode, this.token, { method: 'POST', body: { paths: [up.path] } })
    this.set({ files: { ...this.view.files, ...signed.files } })
    return { path: up.path, name: file.name, size: file.size, mime: file.type }
  }
}
