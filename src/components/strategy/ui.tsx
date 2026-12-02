'use client'

import { useEffect, useRef, useState } from 'react'
import { X, FileSpreadsheet, FileText, Presentation, Shapes, Link2, HardDrive, ClipboardList, Video, Palette, StickyNote } from 'lucide-react'
import { linkKind } from '@/lib/strategy/shared'
import { useStrategy } from './store'

export interface Person { key: string; name: string; color: string; avatar_url: string | null }

export function Avatar({ person, size = 24, ring }: { person?: Person | null; size?: number; ring?: boolean }) {
  const name = person?.name ?? '?'
  const initials = name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  return (
    <span
      title={name}
      className={`inline-flex items-center justify-center rounded-full flex-shrink-0 overflow-hidden font-semibold text-white ${ring ? 'ring-2 ring-white' : ''}`}
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.38), background: person?.color ?? '#94a3b8' }}
    >
      {person?.avatar_url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={person.avatar_url} alt="" className="w-full h-full object-cover" />
        : initials}
    </span>
  )
}

export function PersonSelect({ people, value, onChange, allowNone = true, className = '' }: {
  people: Person[]; value: string | null | undefined; onChange: (v: string | null) => void; allowNone?: boolean; className?: string
}) {
  const { me, goto, openInitiative } = useStrategy()
  return (
    <select
      value={value ?? ''}
      onChange={e => {
        // only people with access can be assigned: the admin opens the door here
        if (e.target.value === '__access') { openInitiative(null); goto('access'); return }
        onChange(e.target.value || null)
      }}
      className={`text-sm bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 text-gray-700 focus:outline-none focus:border-gray-400 ${className}`}
    >
      {allowNone && <option value="">Без відповідального</option>}
      {people.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}
      {me?.isAdmin && <option value="__access">＋ Дати доступ людині з команди…</option>}
    </select>
  )
}

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-start sm:items-center justify-center p-3 overflow-y-auto" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`bg-white rounded-2xl shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'} my-8`}>
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100"><X size={18} /></button>
        </div>
        <div className="px-5 pb-5">{children}</div>
      </div>
    </div>
  )
}

export const inputCls = 'w-full text-sm bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:border-gray-400 focus:bg-white'
export const btnPrimary = 'inline-flex items-center justify-center gap-1.5 text-sm font-medium bg-gray-900 text-white rounded-lg px-3 py-2 hover:opacity-90 disabled:opacity-40 transition-opacity'
export const btnGhost = 'inline-flex items-center justify-center gap-1.5 text-sm font-medium text-gray-600 rounded-lg px-3 py-2 hover:bg-gray-100 hover:text-gray-900 transition-colors'

// Text that turns into an input on click; saves on Enter / blur
export function InlineText({ value, onSave, className = '', placeholder = '', multiline }: {
  value: string; onSave: (v: string) => void; className?: string; placeholder?: string; multiline?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useEffect(() => { if (!editing) setDraft(value) }, [value, editing])
  useEffect(() => { if (editing) { ref.current?.focus(); ref.current?.select() } }, [editing])
  const commit = () => { setEditing(false); const t = draft.trim(); if (t !== value.trim()) onSave(t) }
  if (!editing) {
    return (
      <span onClick={() => setEditing(true)} className={`cursor-text hover:bg-gray-100 rounded px-1 -mx-1 ${!value ? 'text-gray-400' : ''} ${className}`}>
        {value || placeholder}
      </span>
    )
  }
  const props = {
    ref, value: draft, placeholder,
    onChange: (e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => setDraft(e.target.value),
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); commit() }
      if (e.key === 'Escape') { setDraft(value); setEditing(false) }
    },
    className: `bg-white border border-gray-300 rounded px-1 -mx-1 focus:outline-none w-full ${className}`,
  }
  return multiline ? <textarea rows={3} {...props} /> : <input {...props} />
}

const LINK_ICON: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  sheet: FileSpreadsheet, gdoc: FileText, slides: Presentation, form: ClipboardList, drive: HardDrive,
  figma: Shapes, notion: StickyNote, miro: Palette, loom: Video, portfolio: Palette, link: Link2,
}
const LINK_COLOR: Record<string, string> = {
  sheet: '#0f9d58', gdoc: '#4285f4', slides: '#f4b400', form: '#7248b9', drive: '#1a73e8', figma: '#a259ff',
  notion: '#111827', miro: '#ffd02f', loom: '#625df5', portfolio: '#ea4c89', link: '#64748b',
}

export function LinkChip({ url, title, onRemove }: { url: string; title?: string | null; onRemove?: () => void }) {
  const k = linkKind(url)
  const Icon = LINK_ICON[k.key] ?? Link2
  let host = ''
  try { host = new URL(url).hostname.replace(/^www\./, '') } catch { /* keep empty */ }
  return (
    <div className="group flex items-center gap-2.5 rounded-xl border border-gray-200 bg-white px-3 py-2 hover:border-gray-300 transition-colors">
      <span className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${LINK_COLOR[k.key]}1a`, color: LINK_COLOR[k.key] }}>
        <Icon size={16} />
      </span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1">
        <div className="text-sm font-medium text-gray-900 truncate">{title || k.label}</div>
        <div className="text-xs text-gray-400 truncate">{k.key === 'link' ? host : `${k.label} · ${host}`}</div>
      </a>
      {onRemove && (
        <button onClick={onRemove} className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-400 hover:text-red-500" title="Прибрати">
          <X size={14} />
        </button>
      )}
    </div>
  )
}

export function Progress({ value, color = '#111827', expected, height = 6 }: { value: number; color?: string; expected?: number; height?: number }) {
  return (
    <div className="relative w-full rounded-full bg-gray-100 overflow-hidden" style={{ height }}>
      <div className="h-full rounded-full transition-all" style={{ width: `${Math.round(value * 100)}%`, background: color }} />
      {expected != null && (
        <div className="absolute top-0 bottom-0 w-0.5 bg-gray-400/70" style={{ left: `${Math.round(expected * 100)}%` }} title="Де маємо бути сьогодні" />
      )}
    </div>
  )
}

export function Empty({ icon, title, hint, action }: { icon: React.ReactNode; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-12 h-12 rounded-2xl bg-gray-100 text-gray-500 flex items-center justify-center mb-3">{icon}</div>
      <div className="text-sm font-semibold text-gray-900">{title}</div>
      {hint && <div className="text-sm text-gray-500 mt-1 max-w-sm">{hint}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorLine({ text }: { text: string }) {
  if (!text) return null
  return <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-lg px-3 py-2">{text}</div>
}

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }) : ''

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'щойно'
  if (s < 3600) return `${Math.floor(s / 60)} хв тому`
  if (s < 86400) return `${Math.floor(s / 3600)} год тому`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} дн тому`
  return new Date(iso).toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })
}

export const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400_000)
