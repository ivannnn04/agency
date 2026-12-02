'use client'

import { useEffect, useRef, useState } from 'react'
import { Plus, Check, Trash2, Tag as TagIcon, Settings2 } from 'lucide-react'
import { useStrategy, type Tag } from './store'
import { Modal, inputCls, btnPrimary } from './ui'

// Tags with colours: «Маркетинг», «Операційка», «Команда»… A task takes the
// colour of its first tag everywhere: kanban, timeline, list, calendar.

export const TAG_COLORS = ['#ec4899', '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#10b981', '#06b6d4', '#3b82f6', '#6366f1', '#a855f7', '#64748b']

export function TagChips({ ids, small, max = 3 }: { ids: string[] | null | undefined; small?: boolean; max?: number }) {
  const { tagOf } = useStrategy()
  const list = (ids ?? []).map(tagOf).filter(Boolean) as Tag[]
  if (!list.length) return null
  return (
    <span className="inline-flex flex-wrap gap-1">
      {list.slice(0, max).map(t => (
        <span key={t.id} className={`inline-flex items-center gap-1 rounded-md font-medium ${small ? 'text-[10px] px-1.5 py-0' : 'text-[11px] px-1.5 py-0.5'}`} style={{ background: `${t.color}1f`, color: t.color }}>
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: t.color }} />{t.name}
        </span>
      ))}
      {list.length > max && <span className="text-[10px] text-gray-400">+{list.length - max}</span>}
    </span>
  )
}

function ColorDots({ value, onPick }: { value: string; onPick: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {TAG_COLORS.map(c => (
        <button key={c} type="button" onClick={() => onPick(c)} className={`w-5 h-5 rounded-full ${value === c ? 'ring-2 ring-offset-2 ring-gray-500' : ''}`} style={{ background: c }} />
      ))}
    </div>
  )
}

export function TagManager({ onClose }: { onClose: () => void }) {
  const { tags, call, reload } = useStrategy()
  const [name, setName] = useState('')
  const [color, setColor] = useState(TAG_COLORS[tags.length % TAG_COLORS.length])
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => { try { setErr(''); await fn(); await reload(['tags', 'initiatives']) } catch (e) { setErr((e as Error).message) } }
  return (
    <Modal title="Теги" onClose={onClose}>
      <div className="text-sm text-gray-500 mb-3">Задача підсвічується кольором свого першого тегу — на канбані, таймлайні і в календарі.</div>
      <div className="space-y-1.5 mb-4">
        {tags.map(t => (
          <div key={t.id} className="rounded-xl border border-gray-200 px-3 py-2">
            <div className="flex items-center gap-2">
              <button onClick={() => setEditing(editing === t.id ? null : t.id)} className="w-5 h-5 rounded-full flex-shrink-0" style={{ background: t.color }} title="Змінити колір" />
              <input
                defaultValue={t.name}
                onBlur={e => { const v = e.target.value.trim(); if (v && v !== t.name) run(() => call('tags', 'PATCH', { id: t.id, name: v }, 'tags')) }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                className="flex-1 text-sm bg-transparent focus:outline-none text-gray-900"
              />
              <button onClick={() => { if (confirm(`Видалити тег «${t.name}»? З задач він теж зникне.`)) run(() => call('tags', 'DELETE', { id: t.id }, 'tags')) }} className="p-1 text-gray-400 hover:text-red-600"><Trash2 size={14} /></button>
            </div>
            {editing === t.id && <div className="mt-2 pl-7"><ColorDots value={t.color} onPick={c => { setEditing(null); run(() => call('tags', 'PATCH', { id: t.id, color: c }, 'tags')) }} /></div>}
          </div>
        ))}
        {!tags.length && <div className="text-sm text-gray-400">Ще немає тегів</div>}
      </div>
      <form
        className="rounded-xl bg-gray-50 p-3 space-y-2.5"
        onSubmit={e => { e.preventDefault(); if (!name.trim()) return; run(async () => { await call('tags', 'POST', { name, color }, 'tags'); setName(''); setColor(TAG_COLORS[(tags.length + 1) % TAG_COLORS.length]) }) }}
      >
        <div className="flex gap-2">
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Новий тег: напр. «Партнерства»" className={inputCls} />
          <button className={btnPrimary}><Plus size={14} />Додати</button>
        </div>
        <ColorDots value={color} onPick={setColor} />
      </form>
      {err && <div className="text-sm text-red-600 mt-2">{err}</div>}
    </Modal>
  )
}

// Choose tags for a task; a new tag can be made right here
export function TagPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { tags, call, reload } = useStrategy()
  const [open, setOpen] = useState(false)
  const [manage, setManage] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id])
  const shown = tags.filter(t => !q || t.name.toLowerCase().includes(q.toLowerCase()))
  const exact = tags.some(t => t.name.toLowerCase() === q.trim().toLowerCase())

  async function create() {
    const name = q.trim()
    if (!name) return
    const { tag } = await call<{ tag: Tag }>('tags', 'POST', { name, color: TAG_COLORS[tags.length % TAG_COLORS.length] }, 'tags')
    await reload(['tags'])
    onChange([...value, tag.id])
    setQ('')
  }

  return (
    <div className="relative inline-flex items-center gap-1.5 flex-wrap" ref={box}>
      <TagChips ids={value} max={8} />
      <button type="button" onClick={() => setOpen(o => !o)} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900 border border-dashed border-gray-300 rounded-md px-1.5 py-0.5">
        <TagIcon size={11} />{value.length ? 'змінити' : 'тег'}
      </button>
      {open && (
        <div className="absolute z-30 top-full left-0 mt-1 w-64 bg-white border border-gray-200 rounded-xl shadow-lg p-2">
          <input
            autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Знайти або створити…"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (shown.length === 1 && !(!exact && q.trim())) toggle(shown[0].id); else if (!exact) create() } if (e.key === 'Escape') setOpen(false) }}
            className="w-full text-sm bg-gray-50 border border-gray-200 rounded-lg px-2 py-1.5 mb-1.5 focus:outline-none"
          />
          <div className="max-h-56 overflow-y-auto">
            {shown.map(t => (
              <button key={t.id} type="button" onClick={() => toggle(t.id)} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 text-left">
                <span className="w-3 h-3 rounded-full" style={{ background: t.color }} />
                <span className="text-sm text-gray-800 flex-1">{t.name}</span>
                {value.includes(t.id) && <Check size={14} className="text-gray-900" />}
              </button>
            ))}
            {q.trim() && !exact && (
              <button type="button" onClick={create} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-gray-50 text-left text-sm text-gray-700">
                <Plus size={14} />Створити «{q.trim()}»
              </button>
            )}
          </div>
          <button type="button" onClick={() => { setOpen(false); setManage(true) }} className="w-full flex items-center gap-2 px-2 py-1.5 mt-1 border-t border-gray-100 text-xs text-gray-500 hover:text-gray-900">
            <Settings2 size={12} />Кольори й назви тегів
          </button>
        </div>
      )}
      {manage && <TagManager onClose={() => setManage(false)} />}
    </div>
  )
}

// Filter row: all / one tag
export function TagFilter({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { tags } = useStrategy()
  const [manage, setManage] = useState(false)
  return (
    <div className="flex items-center gap-1 flex-wrap">
      {tags.map(t => (
        <button
          key={t.id} onClick={() => onChange(value === t.id ? null : t.id)}
          className="inline-flex items-center gap-1 text-xs rounded-md px-2 py-1 border transition-colors"
          style={value === t.id ? { background: t.color, color: '#fff', borderColor: t.color } : { borderColor: `${t.color}55`, color: t.color }}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: value === t.id ? '#fff' : t.color }} />{t.name}
        </button>
      ))}
      <button onClick={() => setManage(true)} className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-900 px-1.5 py-1" title="Створити, перейменувати, змінити колір">
        <TagIcon size={12} />{tags.length ? '' : 'Теги'}<Plus size={11} />
      </button>
      {manage && <TagManager onClose={() => setManage(false)} />}
    </div>
  )
}
