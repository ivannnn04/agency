'use client'

import { useMemo, useRef, useState } from 'react'
import {
  Plus, Columns3, GanttChart, List as ListIcon, CheckSquare, MessageSquare, FileText, PenTool, Link2, Calendar, Search, ChevronLeft, ChevronRight, Target,
} from 'lucide-react'
import { STATUSES, PRIORITIES, quarterOf, shiftQuarter, quarterRange, quarterLabel } from '@/lib/strategy/shared'
import { useStrategy, type Initiative } from './store'
import { Avatar, Empty, fmtDate, todayIso, inputCls, btnPrimary } from './ui'
import { TagChips, TagFilter } from './Tags'

type View = 'kanban' | 'timeline' | 'list'

const prio = (k: string) => PRIORITIES.find(p => p.key === k) ?? PRIORITIES[2]
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return isoOf(d) }

export function useCreateInitiative() {
  const { call, reload, openInitiative, me } = useStrategy()
  return async (fields: Partial<Initiative> & { title: string }, open = true) => {
    const { initiative } = await call<{ initiative: Initiative }>('initiatives', 'POST', { owner: me?.key, sort: Date.now(), ...fields }, 'initiatives')
    await reload(['initiatives'])
    if (open) openInitiative(initiative.id)
    return initiative
  }
}

export function InitiativeCard({ it, compact, onDragStart }: { it: Initiative; compact?: boolean; onDragStart?: (e: React.DragEvent) => void }) {
  const { person, openInitiative, okr, colorFor } = useStrategy()
  const owner = person(it.owner)
  const today = todayIso()
  const overdue = it.due_date && it.status !== 'done' && it.due_date < today
  const soon = it.due_date && !overdue && it.status !== 'done' && it.due_date <= addDays(today, 7)
  const kr = okr.key_results.find(k => k.id === it.kr_id)
  const p = prio(it.priority)
  return (
    <div
      draggable={!!onDragStart}
      onDragStart={onDragStart}
      onClick={() => openInitiative(it.id)}
      className="group bg-white rounded-xl border border-gray-200 p-3 cursor-pointer hover:border-gray-300 hover:shadow-sm transition-all"
      style={{ borderLeft: `3px solid ${colorFor(it)}`, background: it.tags?.length ? `linear-gradient(90deg, ${colorFor(it)}0d, transparent 60%)` : undefined }}
    >
      <div className="flex items-start gap-2">
        <div className="text-sm font-medium text-gray-900 leading-snug flex-1">{it.title}</div>
        {owner && <Avatar person={owner} size={22} />}
      </div>
      {it.tags?.length > 0 && <div className="mt-1.5"><TagChips ids={it.tags} small /></div>}
      {!compact && it.description_text && <div className="text-xs text-gray-500 mt-1 line-clamp-2">{it.description_text}</div>}
      {kr && (
        <div className="mt-2 inline-flex items-center gap-1 text-[11px] text-gray-600 bg-gray-100 rounded-md px-1.5 py-0.5 max-w-full">
          <Target size={11} className="flex-shrink-0" /><span className="truncate">{kr.title}</span>
        </div>
      )}
      <div className="flex items-center gap-2.5 mt-2 text-[11px] text-gray-500 flex-wrap">
        {it.priority !== 'medium' && <span className="font-medium" style={{ color: p.color }}>{p.label}</span>}
        {it.due_date && (
          <span className={`inline-flex items-center gap-1 ${overdue ? 'text-red-600 font-medium' : soon ? 'text-amber-600 font-medium' : ''}`}>
            <Calendar size={11} />{fmtDate(it.due_date)}
          </span>
        )}
        {it.checklist_total > 0 && (
          <span className={`inline-flex items-center gap-1 ${it.checklist_done === it.checklist_total ? 'text-emerald-600' : ''}`}>
            <CheckSquare size={11} />{it.checklist_done}/{it.checklist_total}
          </span>
        )}
        {it.messages > 0 && <span className="inline-flex items-center gap-1"><MessageSquare size={11} />{it.messages}</span>}
        {it.docs > 0 && <span className="inline-flex items-center gap-1"><FileText size={11} />{it.docs}</span>}
        {it.boards > 0 && <span className="inline-flex items-center gap-1"><PenTool size={11} />{it.boards}</span>}
        {it.links > 0 && <span className="inline-flex items-center gap-1"><Link2 size={11} />{it.links}</span>}
      </div>
      {it.checklist_total > 0 && (
        <div className="mt-2 h-1 rounded-full bg-gray-100 overflow-hidden">
          <div className="h-full bg-emerald-500" style={{ width: `${(it.checklist_done / it.checklist_total) * 100}%` }} />
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- kanban
function Kanban({ items }: { items: Initiative[] }) {
  const { call, reload } = useStrategy()
  const create = useCreateInitiative()
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<{ status: string; index: number } | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [draft, setDraft] = useState('')

  async function drop(status: string, index: number) {
    const id = drag
    setDrag(null); setOver(null)
    if (!id) return
    const col = items.filter(i => i.status === status && i.id !== id).sort((a, b) => a.sort - b.sort)
    const before = col[index - 1]?.sort, after = col[index]?.sort
    const sort = before == null && after == null ? Date.now() : before == null ? after! - 1000 : after == null ? before + 1000 : (before + after) / 2
    await call('initiatives', 'PATCH', { id, status, sort }, 'initiatives')
    await reload(['initiatives'])
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-4 h-full">
      {STATUSES.map(st => {
        const col = items.filter(i => i.status === st.key).sort((a, b) => a.sort - b.sort)
        return (
          <div
            key={st.key}
            className={`w-[290px] flex-shrink-0 flex flex-col rounded-2xl bg-gray-50 border ${over?.status === st.key ? 'border-gray-400' : 'border-gray-100'}`}
            onDragOver={e => { e.preventDefault(); if (over?.status !== st.key || over.index !== col.length) setOver({ status: st.key, index: col.length }) }}
            onDrop={e => { e.preventDefault(); drop(st.key, over?.status === st.key ? over.index : col.length) }}
          >
            <div className="flex items-center gap-2 px-3 pt-3 pb-2">
              <span className="w-2 h-2 rounded-full" style={{ background: st.color }} />
              <span className="text-sm font-semibold text-gray-900">{st.label}</span>
              <span className="text-xs text-gray-400">{col.length}</span>
              <button onClick={() => { setAdding(st.key); setDraft('') }} className="ml-auto p-1 rounded-md text-gray-400 hover:text-gray-900 hover:bg-gray-200/60" title="Додати">
                <Plus size={15} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-2 min-h-[80px]">
              {adding === st.key && (
                <form onSubmit={async e => { e.preventDefault(); const t = draft.trim(); if (!t) return; setAdding(null); await create({ title: t, status: st.key, sort: (col[0]?.sort ?? Date.now()) - 1000 }, false) }}>
                  <textarea
                    autoFocus rows={2} value={draft} onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit() } if (e.key === 'Escape') setAdding(null) }}
                    onBlur={() => { if (!draft.trim()) setAdding(null) }}
                    placeholder="Що робимо? Enter — додати" className={`${inputCls} bg-white`}
                  />
                </form>
              )}
              {col.map((it, i) => (
                <div
                  key={it.id}
                  onDragOver={e => { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); const idx = e.clientY < r.top + r.height / 2 ? i : i + 1; if (over?.status !== st.key || over.index !== idx) setOver({ status: st.key, index: idx }) }}
                  className={drag === it.id ? 'opacity-40' : ''}
                >
                  {over?.status === st.key && over.index === i && drag && drag !== it.id && <div className="h-0.5 bg-gray-900 rounded mb-2" />}
                  <InitiativeCard it={it} onDragStart={e => { setDrag(it.id); e.dataTransfer.effectAllowed = 'move' }} />
                </div>
              ))}
              {over?.status === st.key && over.index === col.length && drag && <div className="h-0.5 bg-gray-900 rounded" />}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// -------------------------------------------------------------- timeline
function Timeline({ items }: { items: Initiative[] }) {
  const { call, reload, openInitiative, person, colorFor } = useStrategy()
  const [quarter, setQuarter] = useState(quarterOf())
  const wrap = useRef<HTMLDivElement>(null)
  const [dragState, setDragState] = useState<{ id: string; mode: 'move' | 'start' | 'end'; x0: number; start: string; end: string; dx: number } | null>(null)

  const { start, end } = quarterRange(quarter)
  const from = isoOf(new Date(start.getFullYear(), start.getMonth(), 1))
  const days = Math.round((end.getTime() - start.getTime()) / 86400_000) + 1
  const dayW = 14
  const width = days * dayW
  const col = (iso: string) => Math.round((new Date(`${iso}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86400_000)
  const months = [0, 1, 2].map(m => new Date(start.getFullYear(), start.getMonth() + m, 1))
  const today = todayIso()
  const todayCol = col(today)

  const dated = items.filter(i => i.start_date || i.due_date).sort((a, b) => (a.start_date ?? a.due_date!).localeCompare(b.start_date ?? b.due_date!))
  const undated = items.filter(i => !i.start_date && !i.due_date && i.status !== 'done')

  function onPointerDown(e: React.PointerEvent, it: Initiative, mode: 'move' | 'start' | 'end') {
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    const s = it.start_date ?? it.due_date!, en = it.due_date ?? it.start_date!
    setDragState({ id: it.id, mode, x0: e.clientX, start: s, end: en, dx: 0 })
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragState) return
    setDragState({ ...dragState, dx: e.clientX - dragState.x0 })
  }
  async function onPointerUp() {
    const d = dragState
    setDragState(null)
    if (!d) return
    const shift = Math.round(d.dx / dayW)
    if (!shift) { if (Math.abs(d.dx) < 3) openInitiative(d.id); return }
    let s = d.start, en = d.end
    if (d.mode === 'move') { s = addDays(s, shift); en = addDays(en, shift) }
    if (d.mode === 'start') { s = addDays(s, shift); if (s > en) s = en }
    if (d.mode === 'end') { en = addDays(en, shift); if (en < s) en = s }
    await call('initiatives', 'PATCH', { id: d.id, start_date: s, due_date: en }, 'initiatives')
    await reload(['initiatives'])
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setQuarter(q => shiftQuarter(q, -1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronLeft size={16} /></button>
        <span className="text-sm font-semibold text-gray-900 w-24 text-center">{quarterLabel(quarter)}</span>
        <button onClick={() => setQuarter(q => shiftQuarter(q, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronRight size={16} /></button>
        <button onClick={() => setQuarter(quarterOf())} className="text-xs text-gray-500 hover:text-gray-900 ml-1">Сьогодні</button>
        <span className="text-xs text-gray-400 ml-auto hidden sm:block">Тягни смугу — зсуваєш, тягни край — міняєш дати</span>
      </div>
      <div ref={wrap} className="rounded-2xl border border-gray-200 bg-white overflow-x-auto" onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
        <div className="flex" style={{ minWidth: width + 240 }}>
          <div className="w-[240px] flex-shrink-0 border-r border-gray-100">
            <div className="h-10 border-b border-gray-100" />
            {dated.map(it => (
              <button key={it.id} onClick={() => openInitiative(it.id)} className="h-10 w-full flex items-center gap-2 px-3 border-b border-gray-50 text-left hover:bg-gray-50">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: colorFor(it) }} />
                <span className="text-sm text-gray-800 truncate flex-1">{it.title}</span>
                {person(it.owner) && <Avatar person={person(it.owner)} size={18} />}
              </button>
            ))}
          </div>
          <div className="relative" style={{ width }}>
            <div className="h-10 border-b border-gray-100 relative">
              {months.map(m => (
                <div key={m.toISOString()} className="absolute top-0 h-full border-l border-gray-100 px-2 flex items-center text-xs font-medium text-gray-500 capitalize" style={{ left: col(isoOf(m)) * dayW }}>
                  {m.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' })}
                </div>
              ))}
            </div>
            {todayCol >= 0 && todayCol < days && <div className="absolute top-10 bottom-0 w-px bg-red-400 z-10" style={{ left: todayCol * dayW + dayW / 2 }} />}
            {dated.map(it => {
              let s = it.start_date ?? it.due_date!, en = it.due_date ?? it.start_date!
              if (dragState?.id === it.id) {
                const sh = Math.round(dragState.dx / dayW)
                if (dragState.mode === 'move') { s = addDays(dragState.start, sh); en = addDays(dragState.end, sh) }
                if (dragState.mode === 'start') s = addDays(dragState.start, sh)
                if (dragState.mode === 'end') en = addDays(dragState.end, sh)
              }
              const left = col(s) * dayW, w = Math.max(dayW, (col(en) - col(s) + 1) * dayW)
              const color = colorFor(it)
              return (
                <div key={it.id} className="h-10 border-b border-gray-50 relative">
                  <div
                    className="absolute top-2 h-6 rounded-md text-[11px] text-white font-medium flex items-center px-2 cursor-grab active:cursor-grabbing select-none shadow-sm"
                    style={{ left, width: w, background: color, opacity: it.status === 'done' ? 0.55 : 1 }}
                    onPointerDown={e => onPointerDown(e, it, 'move')}
                    title={`${it.title} · ${fmtDate(s)} — ${fmtDate(en)}`}
                  >
                    <span className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize" onPointerDown={e => onPointerDown(e, it, 'start')} />
                    <span className="truncate">{it.title}</span>
                    <span className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize" onPointerDown={e => onPointerDown(e, it, 'end')} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        {!dated.length && <div className="text-sm text-gray-400 text-center py-10">Немає ініціатив з датами в цьому кварталі. Постав дати нижче.</div>}
      </div>
      {undated.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Без дат</div>
          <div className="flex flex-wrap gap-2">
            {undated.map(it => (
              <button
                key={it.id}
                onClick={async () => { const s = todayIso(); await call('initiatives', 'PATCH', { id: it.id, start_date: s, due_date: addDays(s, 13) }, 'initiatives'); await reload(['initiatives']) }}
                className="text-sm bg-white border border-dashed border-gray-300 rounded-lg px-3 py-1.5 text-gray-700 hover:border-gray-500"
                title="Поставити на 2 тижні з сьогодні"
              >
                <Calendar size={12} className="inline mr-1.5 -mt-0.5" />{it.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ list
function ListView({ items }: { items: Initiative[] }) {
  const { openInitiative, person } = useStrategy()
  const today = todayIso()
  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      {STATUSES.map(st => {
        const rows = items.filter(i => i.status === st.key).sort((a, b) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))
        if (!rows.length) return null
        return (
          <div key={st.key}>
            <div className="flex items-center gap-2 px-4 py-2 bg-gray-50 border-y border-gray-100 first:border-t-0">
              <span className="w-2 h-2 rounded-full" style={{ background: st.color }} />
              <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide">{st.label}</span>
              <span className="text-xs text-gray-400">{rows.length}</span>
            </div>
            {rows.map(it => {
              const p = prio(it.priority)
              return (
                <button key={it.id} onClick={() => openInitiative(it.id)} className="w-full flex items-center gap-3 px-4 py-2.5 border-b border-gray-50 hover:bg-gray-50 text-left">
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: p.color }} title={p.label} />
                  <span className="text-sm text-gray-900 flex-1 truncate">{it.title}</span>
                  <TagChips ids={it.tags} small max={2} />
                  {it.checklist_total > 0 && <span className="text-xs text-gray-500 w-12 text-right">{it.checklist_done}/{it.checklist_total}</span>}
                  <span className={`text-xs w-16 text-right ${it.due_date && it.due_date < today && it.status !== 'done' ? 'text-red-600 font-medium' : 'text-gray-500'}`}>{fmtDate(it.due_date)}</span>
                  <span className="w-6">{person(it.owner) && <Avatar person={person(it.owner)} size={20} />}</span>
                </button>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

export default function Initiatives() {
  const { initiatives, people, me } = useStrategy()
  const create = useCreateInitiative()
  const [view, setView] = useState<View>(() => {
    try { return (localStorage.getItem('strategy:view') as View) || 'kanban' } catch { return 'kanban' }
  })
  const [who, setWho] = useState<string>('all')
  const [tag, setTag] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const setV = (v: View) => { setView(v); try { localStorage.setItem('strategy:view', v) } catch { /* ignore */ } }

  const items = useMemo(() => initiatives.filter(i =>
    (who === 'all' || i.owner === who) && (!tag || (i.tags ?? []).includes(tag)) && (!q || i.title.toLowerCase().includes(q.toLowerCase()))), [initiatives, who, tag, q])

  return (
    <div className="flex flex-col h-full gap-4">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex bg-gray-100 rounded-lg p-0.5">
          {([['kanban', 'Канбан', Columns3], ['timeline', 'Таймлайн', GanttChart], ['list', 'Список', ListIcon]] as const).map(([k, label, Icon]) => (
            <button key={k} onClick={() => setV(k)} className={`flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md ${view === k ? 'bg-white text-gray-900 shadow-sm font-medium' : 'text-gray-500 hover:text-gray-900'}`}>
              <Icon size={14} />{label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 ml-1">
          <button onClick={() => setWho('all')} className={`text-xs px-2 py-1 rounded-md ${who === 'all' ? 'bg-gray-900 text-white' : 'text-gray-500 hover:bg-gray-100'}`}>Усі</button>
          {people.map(p => (
            <button key={p.key} onClick={() => setWho(p.key)} className={`flex items-center gap-1 text-xs px-1.5 py-1 rounded-md ${who === p.key ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
              <Avatar person={p} size={16} />{p.key === me?.key ? 'Мої' : p.name.split(' ')[0]}
            </button>
          ))}
        </div>
        <div className="ml-1"><TagFilter value={tag} onChange={setTag} /></div>
        <div className="relative ml-auto">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Пошук" className="text-sm bg-gray-50 border border-gray-200 rounded-lg pl-8 pr-3 py-1.5 w-44 focus:outline-none focus:border-gray-400" />
        </div>
        <button onClick={() => create({ title: 'Нова ініціатива', status: 'plan' })} className={btnPrimary}><Plus size={15} />Ініціатива</button>
      </div>
      {!initiatives.length ? (
        <Empty
          icon={<Target size={22} />}
          title="Ще немає стратегічних завдань"
          hint="Ініціатива — це великий крок до цілі: «Запустити Outreach на Behance», «Підняти середній чек до $5k». Усередині — опис, чекліст, документи, дошки, посилання на таблиці й обговорення."
          action={<button onClick={() => create({ title: 'Нова ініціатива', status: 'plan' })} className={btnPrimary}><Plus size={15} />Перша ініціатива</button>}
        />
      ) : view === 'kanban' ? <div className="flex-1 min-h-0"><Kanban items={items} /></div>
        : view === 'timeline' ? <Timeline items={items} />
        : <ListView items={items} />}
    </div>
  )
}
