'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, Flag, Play, CheckSquare, Square, Trash2, Clock, Target } from 'lucide-react'
import { sFetch, useLive } from '@/lib/strategy/client'
import { STATUSES } from '@/lib/strategy/shared'
import { useStrategy } from './store'
import { Avatar, Modal, PersonSelect, inputCls, btnPrimary, btnGhost, todayIso } from './ui'

// Month calendar of «Стратегія»: our own events (marketing, launches,
// meetings…) together with the initiative deadlines and checklist steps that
// fall on each day. Click a day — new event; drag across days — a multi-day
// one; drag a chip to another day — moved.

export const EVENT_KINDS = [
  { key: 'marketing', label: 'Маркетинг', color: '#ec4899' },
  { key: 'content', label: 'Контент', color: '#a855f7' },
  { key: 'event', label: 'Захід', color: '#f59e0b' },
  { key: 'meeting', label: 'Зустріч', color: '#3b82f6' },
  { key: 'launch', label: 'Запуск', color: '#10b981' },
  { key: 'deadline', label: 'Дедлайн', color: '#ef4444' },
  { key: 'other', label: 'Інше', color: '#64748b' },
] as const
export const kindOf = (k: string) => EVENT_KINDS.find(x => x.key === k) ?? EVENT_KINDS[6]

export interface CalEvent {
  id: string; title: string; description: string | null; kind: string; start_date: string; end_date: string
  start_time: string | null; owner: string | null; initiative_id: string | null; url: string | null
}
interface CalInit { id: string; title: string; status: string; owner: string | null; start_date: string | null; due_date: string | null; color: string | null }
interface CalStep { id: string; initiative_id: string; text: string; done: boolean; owner: string | null; due_date: string; initiative_title: string }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (s: string, n: number) => { const d = new Date(`${s}T12:00:00`); d.setDate(d.getDate() + n); return iso(d) }
const diffDays = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400_000)
// "Грудень 2026" (the locale gives "грудень 2026 р.")
const monthTitle = (d: Date) => { const m = d.toLocaleDateString('uk-UA', { month: 'long' }); return `${m[0].toUpperCase()}${m.slice(1)} ${d.getFullYear()}` }
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']

export function useCalendarRange(from: string, to: string) {
  const [data, setData] = useState<{ events: CalEvent[]; initiatives: CalInit[]; steps: CalStep[] }>({ events: [], initiatives: [], steps: [] })
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { setData(await sFetch(`events?from=${from}&to=${to}`)); setError('') } catch (e) { setError((e as Error).message) }
  }, [from, to])
  useEffect(() => { load() }, [load])
  useLive(['calendar', 'initiatives'], load)
  return { ...data, error, load }
}

function EventForm({ ev, start, end, onDone }: { ev?: CalEvent; start?: string; end?: string; onDone: () => void }) {
  const { call, people, initiatives, me } = useStrategy()
  const [f, setF] = useState({
    title: ev?.title ?? '', kind: ev?.kind ?? 'marketing', start_date: ev?.start_date ?? start ?? todayIso(), end_date: ev?.end_date ?? end ?? start ?? todayIso(),
    start_time: ev?.start_time ?? '', owner: ev?.owner ?? me?.key ?? null, initiative_id: ev?.initiative_id ?? '', url: ev?.url ?? '', description: ev?.description ?? '',
  })
  const [err, setErr] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!f.title.trim()) { setErr('Назва порожня'); return }
    const body = { ...f, end_date: f.end_date < f.start_date ? f.start_date : f.end_date, initiative_id: f.initiative_id || null, start_time: f.start_time || null, url: f.url.trim() ? (/^https?:\/\//i.test(f.url.trim()) ? f.url.trim() : `https://${f.url.trim()}`) : null }
    try {
      if (ev) await call('events', 'PATCH', { id: ev.id, ...body }, 'calendar')
      else await call('events', 'POST', body, 'calendar')
      onDone()
    } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <input autoFocus value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Напр.: Пост у LinkedIn про кейс, Вебінар, Дзвінок з партнером" className={inputCls} />
      <div className="flex flex-wrap gap-1.5">
        {EVENT_KINDS.map(k => (
          <button
            type="button" key={k.key} onClick={() => setF({ ...f, kind: k.key })}
            className={`text-xs font-medium rounded-full px-2.5 py-1 border ${f.kind === k.key ? 'text-white border-transparent' : 'text-gray-600 border-gray-200 bg-white'}`}
            style={f.kind === k.key ? { background: k.color } : {}}
          >{k.label}</button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-gray-500">Початок<input type="date" value={f.start_date} onChange={e => setF({ ...f, start_date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date })} className={`${inputCls} mt-1 py-1.5`} /></label>
        <label className="text-xs text-gray-500">Кінець<input type="date" value={f.end_date} min={f.start_date} onChange={e => setF({ ...f, end_date: e.target.value })} className={`${inputCls} mt-1 py-1.5`} /></label>
        <label className="text-xs text-gray-500">Час (необовʼязково)<input type="time" value={f.start_time} onChange={e => setF({ ...f, start_time: e.target.value })} className={`${inputCls} mt-1 py-1.5`} /></label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <PersonSelect people={people} value={f.owner} onChange={v => setF({ ...f, owner: v })} className="w-full" />
        <select value={f.initiative_id} onChange={e => setF({ ...f, initiative_id: e.target.value })} className={`${inputCls} py-1.5`}>
          <option value="">Без ініціативи</option>
          {initiatives.map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
        </select>
      </div>
      <input value={f.url} onChange={e => setF({ ...f, url: e.target.value })} placeholder="Посилання (Google Таблиця, Meet, сторінка заходу…)" className={inputCls} />
      <textarea value={f.description} onChange={e => setF({ ...f, description: e.target.value })} rows={3} placeholder="Деталі, ідеї, хто що готує" className={inputCls} />
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div className="flex items-center gap-2">
        {ev && (
          <button type="button" onClick={async () => { if (!confirm(`Видалити «${ev.title}»?`)) return; await call('events', 'DELETE', { id: ev.id }, 'calendar'); onDone() }} className={`${btnGhost} text-red-600`}>
            <Trash2 size={14} />Видалити
          </button>
        )}
        <span className="flex-1" />
        <button type="button" onClick={onDone} className={btnGhost}>Скасувати</button>
        <button className={btnPrimary}>{ev ? 'Зберегти' : 'Додати'}</button>
      </div>
    </form>
  )
}

type Drag = { kind: 'event'; id: string; from: string } | { kind: 'due' | 'start'; id: string; from: string } | { kind: 'step'; id: string; from: string }

export default function Calendar() {
  const { call, person, people, openInitiative, initiatives, reload, me } = useStrategy()
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [show, setShow] = useState({ events: true, initiatives: true, steps: true })
  const [who, setWho] = useState('all')
  const [modal, setModal] = useState<{ ev?: CalEvent; start?: string; end?: string } | null>(null)
  const [dayModal, setDayModal] = useState<string | null>(null)
  const [sel, setSel] = useState<{ a: string; b: string } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)

  // Monday-first grid covering the whole month
  const days = useMemo(() => {
    const first = new Date(month)
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7))
    const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
    const end = new Date(last); end.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)))
    const out: string[] = []
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) out.push(iso(d))
    return out
  }, [month])
  const from = days[0], to = days[days.length - 1]
  const { events, initiatives: inits, steps, error, load } = useCalendarRange(from, to)
  const today = todayIso()
  const monthKey = iso(month).slice(0, 7)
  const mine = (owner: string | null) => who === 'all' || owner === who

  type Item = { key: string; label: string; color: string; time?: string | null; done?: boolean; icon?: 'due' | 'start' | 'step'; drag: Drag; open: () => void; owner: string | null; cont?: boolean }
  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>()
    const add = (d: string, it: Item) => { if (!m.has(d)) m.set(d, []); m.get(d)!.push(it) }
    if (show.events) for (const e of events) {
      if (!mine(e.owner)) continue
      const k = kindOf(e.kind)
      for (let d = e.start_date; d <= e.end_date && d <= to; d = addDays(d, 1)) {
        if (d < from) continue
        add(d, { key: `e${e.id}${d}`, label: e.title, color: k.color, time: d === e.start_date ? e.start_time : null, drag: { kind: 'event', id: e.id, from: d }, open: () => setModal({ ev: e }), owner: e.owner, cont: d !== e.start_date && new Date(`${d}T12:00:00`).getDay() !== 1 })
      }
    }
    if (show.initiatives) for (const i of inits) {
      if (!mine(i.owner)) continue
      const c = i.color || STATUSES.find(s => s.key === i.status)?.color || '#111827'
      if (i.start_date && i.start_date !== i.due_date) add(i.start_date, { key: `s${i.id}`, label: i.title, color: c, icon: 'start', drag: { kind: 'start', id: i.id, from: i.start_date }, open: () => openInitiative(i.id), owner: i.owner, done: i.status === 'done' })
      if (i.due_date) add(i.due_date, { key: `d${i.id}`, label: i.title, color: c, icon: 'due', drag: { kind: 'due', id: i.id, from: i.due_date }, open: () => openInitiative(i.id), owner: i.owner, done: i.status === 'done' })
    }
    if (show.steps) for (const s of steps) {
      if (!mine(s.owner)) continue
      add(s.due_date, { key: `c${s.id}`, label: s.text, color: '#64748b', icon: 'step', done: s.done, drag: { kind: 'step', id: s.id, from: s.due_date }, open: () => openInitiative(s.initiative_id), owner: s.owner })
    }
    // events first (by time), then deadlines, then steps
    for (const list of m.values()) list.sort((a, b) => (a.icon ? 1 : 0) - (b.icon ? 1 : 0) || (a.time ?? '99').localeCompare(b.time ?? '99'))
    return m
  }, [events, inits, steps, show, who, from, to, openInitiative]) // eslint-disable-line react-hooks/exhaustive-deps

  async function dropOn(day: string) {
    const d = drag
    setDrag(null); setOver(null)
    if (!d || d.from === day) return
    const shift = diffDays(d.from, day)
    if (d.kind === 'event') {
      const e = events.find(x => x.id === d.id)
      if (!e) return
      await call('events', 'PATCH', { id: e.id, start_date: addDays(e.start_date, shift), end_date: addDays(e.end_date, shift) }, 'calendar')
    } else if (d.kind === 'due' || d.kind === 'start') {
      const i = inits.find(x => x.id === d.id)
      const patch: Record<string, string> = d.kind === 'due' ? { due_date: day } : { start_date: day }
      if (d.kind === 'due' && i?.start_date && i.start_date > day) patch.start_date = day
      if (d.kind === 'start' && i?.due_date && i.due_date < day) patch.due_date = day
      await call('initiatives', 'PATCH', { id: d.id, ...patch }, 'initiatives')
      reload(['initiatives'])
    } else {
      await call('checklist', 'PATCH', { id: d.id, due_date: day }, 'initiatives')
      reload(['initiatives'])
    }
    load()
  }

  const inSel = (d: string) => sel && d >= (sel.a < sel.b ? sel.a : sel.b) && d <= (sel.a < sel.b ? sel.b : sel.a)
  function endSelect() {
    if (!sel) return
    const [a, b] = sel.a <= sel.b ? [sel.a, sel.b] : [sel.b, sel.a]
    setSel(null)
    setModal({ start: a, end: b })
  }

  const counts = { events: events.length, initiatives: inits.filter(i => i.due_date).length, steps: steps.length }

  // A plain render function, not a component: a component defined here would
  // be a new type on every render and React would remount the chip mid-drag
  function chip(it: Item, compact?: boolean) {
    const Icon = it.icon === 'due' ? Flag : it.icon === 'start' ? Play : it.icon === 'step' ? (it.done ? CheckSquare : Square) : null
    const solid = !it.icon
    return (
      <div
        key={it.key}
        draggable
        onDragStart={e => { e.stopPropagation(); setDrag(it.drag); e.dataTransfer.effectAllowed = 'move' }}
        onDragEnd={() => { setDrag(null); setOver(null) }}
        onPointerDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); it.open() }}
        title={`${it.icon === 'due' ? 'Дедлайн: ' : it.icon === 'start' ? 'Старт: ' : it.icon === 'step' ? 'Крок: ' : ''}${it.label}${it.owner && person(it.owner) ? ` · ${person(it.owner)!.name}` : ''}`}
        className={`flex items-center gap-1 rounded-md px-1.5 py-[3px] text-[11px] leading-tight cursor-pointer truncate ${solid ? 'text-white font-medium' : 'bg-white border text-gray-700'} ${it.done ? 'opacity-50 line-through' : ''} ${it.cont ? 'opacity-70' : ''}`}
        style={solid ? { background: it.color } : { borderColor: `${it.color}55` }}
      >
        {Icon && <Icon size={10} className="flex-shrink-0" style={{ color: it.color }} />}
        {it.time && <span className="opacity-80 flex-shrink-0">{it.time}</span>}
        <span className="truncate">{it.label}</span>
        {!compact && people.length > 1 && it.owner && person(it.owner) && <span className="ml-auto flex-shrink-0 w-1.5 h-1.5 rounded-full" style={{ background: person(it.owner)!.color }} />}
      </div>
    )
  }

  const MAX = 4
  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronLeft size={16} /></button>
        <span className="text-lg font-bold text-gray-900 w-44 text-center">{monthTitle(month)}</span>
        <button onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronRight size={16} /></button>
        <button onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }} className="text-xs text-gray-500 hover:text-gray-900 border border-gray-200 rounded-lg px-2 py-1 ml-1">Сьогодні</button>
        <div className="flex items-center gap-1 ml-3">
          {([['events', 'Події'], ['initiatives', 'Дедлайни ініціатив'], ['steps', 'Кроки']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setShow(s => ({ ...s, [k]: !s[k] }))} className={`text-xs px-2 py-1 rounded-md border ${show[k] ? 'bg-gray-900 text-white border-gray-900' : 'text-gray-500 border-gray-200 bg-white'}`}>
              {label} <span className="opacity-60">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 ml-1">
          <button onClick={() => setWho('all')} className={`text-xs px-2 py-1 rounded-md ${who === 'all' ? 'bg-gray-200 text-gray-900' : 'text-gray-500 hover:bg-gray-100'}`}>Усі</button>
          {people.map(p => (
            <button key={p.key} onClick={() => setWho(p.key)} className={`flex items-center gap-1 text-xs px-1.5 py-1 rounded-md ${who === p.key ? 'bg-gray-200 text-gray-900' : 'text-gray-500 hover:bg-gray-100'}`}>
              <Avatar person={p} size={16} />{p.key === me?.key ? 'Мої' : p.name.split(' ')[0]}
            </button>
          ))}
        </div>
        <button onClick={() => setModal({ start: today })} className={`${btnPrimary} ml-auto`}><Plus size={15} />Подія</button>
      </div>
      {error && <div className="text-sm text-red-600">{error}{/міграц/i.test(error) && ' — supabase/strategy_calendar_migration.sql'}</div>}

      <div className="flex-1 min-h-0 overflow-auto rounded-2xl border border-gray-200 bg-white" onPointerUp={endSelect} onPointerLeave={() => sel && endSelect()}>
        <div className="min-w-[760px] h-full flex flex-col">
          <div className="grid grid-cols-7 border-b border-gray-100 flex-shrink-0">
            {WEEKDAYS.map((w, i) => <div key={w} className={`px-2 py-2 text-xs font-semibold uppercase tracking-wide ${i >= 5 ? 'text-gray-400' : 'text-gray-500'}`}>{w}</div>)}
          </div>
          <div className="grid grid-cols-7 flex-1 select-none" style={{ gridAutoRows: 'minmax(118px, 1fr)' }}>
            {days.map((d, idx) => {
              const items = byDay.get(d) ?? []
              const out = d.slice(0, 7) !== monthKey
              const weekend = idx % 7 >= 5
              return (
                <div
                  key={d}
                  data-day={d}
                  onPointerDown={e => { if (e.button === 0) setSel({ a: d, b: d }) }}
                  onPointerEnter={() => { if (sel) setSel(s => s ? { ...s, b: d } : s) }}
                  onDragOver={e => { if (drag) { e.preventDefault(); if (over !== d) setOver(d) } }}
                  onDrop={e => { e.preventDefault(); dropOn(d) }}
                  className={`border-b border-r border-gray-100 p-1.5 flex flex-col gap-1 min-w-0 cursor-cell transition-colors
                    ${out ? 'bg-gray-50/70' : weekend ? 'bg-gray-50/40' : ''} ${inSel(d) ? '!bg-gray-900/10' : ''} ${over === d ? '!bg-gray-900/10 ring-2 ring-inset ring-gray-900' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${d === today ? 'bg-red-500 text-white' : out ? 'text-gray-300' : 'text-gray-700'}`}>{Number(d.slice(8))}</span>
                    {d.endsWith('-01') && <span className="text-[10px] text-gray-400 capitalize">{new Date(`${d}T12:00:00`).toLocaleDateString('uk-UA', { month: 'short' })}</span>}
                  </div>
                  {items.slice(0, MAX).map(it => chip(it))}
                  {items.length > MAX && (
                    <button onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setDayModal(d) }} className="text-[11px] text-gray-500 hover:text-gray-900 text-left px-1">
                      ще {items.length - MAX}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 text-[11px] text-gray-400 flex-wrap">
        {EVENT_KINDS.map(k => <span key={k.key} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: k.color }} />{k.label}</span>)}
        <span className="inline-flex items-center gap-1"><Flag size={10} />дедлайн ініціативи</span>
        <span className="inline-flex items-center gap-1"><Play size={10} />старт</span>
        <span className="inline-flex items-center gap-1"><Square size={10} />крок чекліста</span>
        <span className="ml-auto hidden md:inline">Клік по дню — подія · протягни по днях — багатоденна · тягни картку — перенести</span>
      </div>

      {modal && (
        <Modal title={modal.ev ? 'Подія' : 'Нова подія'} onClose={() => setModal(null)} wide>
          <EventForm ev={modal.ev} start={modal.start} end={modal.end} onDone={() => { setModal(null); load() }} />
        </Modal>
      )}
      {dayModal && (
        <Modal title={new Date(`${dayModal}T12:00:00`).toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })} onClose={() => setDayModal(null)}>
          <div className="space-y-1.5">
            {(byDay.get(dayModal) ?? []).map(it => <div key={it.key} onClick={() => setDayModal(null)}>{chip(it, true)}</div>)}
          </div>
          <button onClick={() => { const d = dayModal; setDayModal(null); setModal({ start: d }) }} className={`${btnGhost} mt-3 w-full border border-dashed border-gray-300`}><Plus size={14} />Подія на цей день</button>
        </Modal>
      )}
    </div>
  )
}

// For the overview: what is coming in the next days
export function Upcoming({ days = 7 }: { days?: number }) {
  const { person, openInitiative, goto } = useStrategy()
  const from = todayIso(), to = addDays(from, days - 1)
  const { events, initiatives, error } = useCalendarRange(from, to)
  const rows = [
    ...events.map(e => ({ key: e.id, date: e.start_date < from ? from : e.start_date, time: e.start_time, title: e.title, color: kindOf(e.kind).color, label: kindOf(e.kind).label, owner: e.owner, open: () => goto('calendar'), icon: null as null | 'due' })),
    ...initiatives.filter(i => i.due_date && i.due_date >= from && i.status !== 'done').map(i => ({ key: `d${i.id}`, date: i.due_date!, time: null, title: i.title, color: '#ef4444', label: 'дедлайн', owner: i.owner, open: () => openInitiative(i.id), icon: 'due' as const })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))
  if (error) return null
  return (
    <div>
      {!rows.length && <div className="text-sm text-gray-400 px-3 py-4">На тиждень нічого не заплановано</div>}
      {rows.slice(0, 8).map(r => (
        <button key={r.key} onClick={r.open} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-gray-50 text-left">
          <span className="text-xs text-gray-500 w-16 flex-shrink-0">
            {r.date === from ? 'сьогодні' : r.date === addDays(from, 1) ? 'завтра' : new Date(`${r.date}T12:00:00`).toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric' })}
          </span>
          {r.icon === 'due' ? <Target size={12} style={{ color: r.color }} /> : <span className="w-2 h-2 rounded-sm flex-shrink-0" style={{ background: r.color }} />}
          <span className="text-sm text-gray-900 flex-1 truncate">{r.title}</span>
          {r.time && <span className="text-xs text-gray-400 inline-flex items-center gap-0.5"><Clock size={10} />{r.time}</span>}
          {person(r.owner) && <Avatar person={person(r.owner)} size={18} />}
        </button>
      ))}
    </div>
  )
}

