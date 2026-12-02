'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus, CheckSquare, Square, Trash2, Clock, Target } from 'lucide-react'
import { sFetch, useLive } from '@/lib/strategy/client'
import { useStrategy } from './store'
import { Avatar, Modal, PersonSelect, inputCls, btnPrimary, btnGhost, todayIso } from './ui'
import { TagFilter, TagPicker } from './Tags'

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
  start_time: string | null; owner: string | null; initiative_id: string | null; url: string | null; tags?: string[] | null
}
interface CalInit { id: string; title: string; status: string; owner: string | null; start_date: string | null; due_date: string | null; color: string | null; tags?: string[] | null }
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
    tags: ev?.tags ?? [] as string[],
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
      <div className="flex items-center gap-2"><span className="text-xs text-gray-500">Теги</span><TagPicker value={f.tags} onChange={ids => setF({ ...f, tags: ids })} /></div>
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

// What a bar can be: an event, an initiative (start → deadline) or a checklist step
type Kind = 'event' | 'init' | 'step'
interface Bar {
  key: string; kind: Kind; id: string; label: string; color: string; start: string; end: string
  time?: string | null; done?: boolean; owner: string | null; open: () => void
}
type Drag = { kind: Kind; id: string; grab: string; start: string; end: string }
type Resize = { kind: 'event' | 'init'; id: string; edge: 'start' | 'end'; start: string; end: string; day: string }

const LANES = 4          // bars shown per day before "ще N"
const LANE_H = 24

export default function Calendar() {
  const { call, person, people, openInitiative, reload, me, colorFor } = useStrategy()
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [show, setShow] = useState({ events: true, initiatives: true, steps: true })
  const [who, setWho] = useState('all')
  const [tag, setTag] = useState<string | null>(null)
  const [modal, setModal] = useState<{ ev?: CalEvent; start?: string; end?: string } | null>(null)
  const [dayModal, setDayModal] = useState<string | null>(null)
  const [sel, setSel] = useState<{ a: string; b: string } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [resize, setResize] = useState<Resize | null>(null)

  // Monday-first grid covering the whole month, cut into weeks
  const days = useMemo(() => {
    const first = new Date(month)
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7))
    const last = new Date(month.getFullYear(), month.getMonth() + 1, 0)
    const end = new Date(last); end.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)))
    const out: string[] = []
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) out.push(iso(d))
    return out
  }, [month])
  const weeks = useMemo(() => Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7)), [days])
  const from = days[0], to = days[days.length - 1]
  const { events, initiatives: inits, steps, error, load } = useCalendarRange(from, to)
  const today = todayIso()
  const monthKey = iso(month).slice(0, 7)
  const pass = (owner: string | null, tags: string[] | null | undefined) => (who === 'all' || owner === who) && (!tag || (tags ?? []).includes(tag))

  const bars = useMemo(() => {
    const out: Bar[] = []
    if (show.events) for (const e of events) {
      if (!pass(e.owner, e.tags)) continue
      out.push({ key: `e${e.id}`, kind: 'event', id: e.id, label: e.title, color: e.tags?.length ? colorFor({ tags: e.tags }) : kindOf(e.kind).color, start: e.start_date, end: e.end_date, time: e.start_time, owner: e.owner, open: () => setModal({ ev: e }) })
    }
    if (show.initiatives) for (const i of inits) {
      if (!pass(i.owner, i.tags)) continue
      const s0 = i.start_date ?? i.due_date!, e0 = i.due_date ?? i.start_date!
      out.push({ key: `i${i.id}`, kind: 'init', id: i.id, label: i.title, color: colorFor(i), start: s0 <= e0 ? s0 : e0, end: e0 >= s0 ? e0 : s0, done: i.status === 'done', owner: i.owner, open: () => openInitiative(i.id) })
    }
    if (show.steps) for (const st of steps) {
      if (tag || (who !== 'all' && st.owner !== who)) continue   // steps carry no tags
      out.push({ key: `c${st.id}`, kind: 'step', id: st.id, label: st.text, color: '#64748b', start: st.due_date, end: st.due_date, done: st.done, owner: st.owner, open: () => openInitiative(st.initiative_id) })
    }
    // what is being resized shows its new length while dragging the edge
    if (resize) for (const b of out) if (b.kind === resize.kind && b.id === resize.id) {
      if (resize.edge === 'start') { b.start = resize.day <= resize.end ? resize.day : resize.end }
      else { b.end = resize.day >= resize.start ? resize.day : resize.start }
    }
    return out
  }, [events, inits, steps, show, who, tag, colorFor, openInitiative, resize]) // eslint-disable-line react-hooks/exhaustive-deps

  // Lanes per week: a bar keeps one lane across the whole week, so a
  // multi-day bar is one continuous strip
  const layout = useMemo(() => weeks.map(week => {
    const w0 = week[0], w6 = week[6]
    const inWeek = bars.filter(b => b.start <= w6 && b.end >= w0)
      .sort((x, y) => (x.start < w0 ? w0 : x.start).localeCompare(y.start < w0 ? w0 : y.start) || diffDays(y.start, y.end) - diffDays(x.start, x.end) || (x.time ?? '99').localeCompare(y.time ?? '99'))
    const lanes: string[][] = []   // per lane: last occupied day
    const placed: { bar: Bar; lane: number; c0: number; c1: number }[] = []
    for (const b of inWeek) {
      const c0 = Math.max(0, diffDays(w0, b.start)), c1 = Math.min(6, diffDays(w0, b.end))
      let lane = lanes.findIndex(l => l.every(range => { const [a, z] = range.split('|').map(Number); return c1 < a || c0 > z }))
      if (lane < 0) { lanes.push([]); lane = lanes.length - 1 }
      lanes[lane].push(`${c0}|${c1}`)
      placed.push({ bar: b, lane, c0, c1 })
    }
    const hidden = week.map((_, i) => placed.filter(p => p.lane >= LANES && p.c0 <= i && p.c1 >= i).length)
    return { week, placed, hidden }
  }), [weeks, bars])

  // ---- moving: drag a bar, drop on a day; the grabbed day lands there
  async function dropOn(day: string) {
    const d = drag
    setDrag(null); setOver(null)
    if (!d || d.grab === day) return
    const shift = diffDays(d.grab, day)
    const s2 = addDays(d.start, shift), e2 = addDays(d.end, shift)
    if (d.kind === 'event') await call('events', 'PATCH', { id: d.id, start_date: s2, end_date: e2 }, 'calendar')
    else if (d.kind === 'init') {
      const i = inits.find(x => x.id === d.id)
      await call('initiatives', 'PATCH', { id: d.id, ...(i?.start_date ? { start_date: s2 } : {}), ...(i?.due_date ? { due_date: e2 } : {}) }, 'initiatives')
      reload(['initiatives'])
    } else {
      await call('checklist', 'PATCH', { id: d.id, due_date: s2 }, 'initiatives')
      reload(['initiatives'])
    }
    load()
  }

  // ---- stretching: pull a bar's edge to another day
  useEffect(() => {
    if (!resize) return
    const dayAt = (x: number, y: number) => (document.elementsFromPoint(x, y).find(el => (el as HTMLElement).dataset?.day) as HTMLElement | undefined)?.dataset.day
    const move = (e: PointerEvent) => { const d = dayAt(e.clientX, e.clientY); if (d && d !== resize.day) setResize(r => r ? { ...r, day: d } : r) }
    const up = async () => {
      const r = resize
      setResize(null)
      if (!r) return
      let s2 = r.start, e2 = r.end
      if (r.edge === 'start') s2 = r.day <= r.end ? r.day : r.end
      else e2 = r.day >= r.start ? r.day : r.start
      if (s2 === r.start && e2 === r.end) return
      if (r.kind === 'event') await call('events', 'PATCH', { id: r.id, start_date: s2, end_date: e2 }, 'calendar')
      else { await call('initiatives', 'PATCH', { id: r.id, start_date: s2, due_date: e2 }, 'initiatives'); reload(['initiatives']) }
      load()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [resize, call, load, reload])

  const inSel = (d: string) => sel && d >= (sel.a < sel.b ? sel.a : sel.b) && d <= (sel.a < sel.b ? sel.b : sel.a)
  function endSelect() {
    if (!sel) return
    const [a, b] = sel.a <= sel.b ? [sel.a, sel.b] : [sel.b, sel.a]
    setSel(null)
    setModal({ start: a, end: b })
  }

  const counts = { events: events.length, initiatives: inits.length, steps: steps.length }
  const busy = !!drag || !!resize

  // A plain render function, not a component: a component defined in here
  // would be a new type each render and React would remount the bar mid-drag
  function bar(p: { bar: Bar; lane: number; c0: number; c1: number }, week: string[]) {
    const b = p.bar
    const fromPrev = b.start < week[0], toNext = b.end > week[6]
    const solid = b.kind === 'event'
    const Icon = b.kind === 'step' ? (b.done ? CheckSquare : Square) : b.kind === 'init' ? Target : null
    const showLabel = !fromPrev || p.c0 === 0
    const canStretch = b.kind !== 'step'
    return (
      <div
        key={b.key + week[0]}
        draggable={!resize}
        onDragStart={e => {
          e.stopPropagation()
          // which day of the bar was grabbed: that day follows the pointer
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
          const col = Math.min(p.c1, p.c0 + Math.floor(((e.clientX - r.left) / r.width) * (p.c1 - p.c0 + 1)))
          setDrag({ kind: b.kind, id: b.id, grab: week[col], start: b.start, end: b.end })
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDragEnd={() => { setDrag(null); setOver(null) }}
        onPointerDown={e => e.stopPropagation()}
        onClick={e => { e.stopPropagation(); b.open() }}
        title={`${b.kind === 'init' ? 'Ініціатива: ' : b.kind === 'step' ? 'Крок: ' : ''}${b.label} · ${b.start === b.end ? b.start.slice(5).split('-').reverse().join('.') : `${b.start.slice(5).split('-').reverse().join('.')} — ${b.end.slice(5).split('-').reverse().join('.')}`}${b.owner && person(b.owner) ? ` · ${person(b.owner)!.name}` : ''}`}
        className={`group/bar relative z-10 mx-0.5 flex items-center gap-1 px-1.5 text-[11px] leading-none cursor-pointer select-none
          ${solid ? 'text-white font-medium' : 'text-gray-800'} ${b.done ? 'opacity-45 line-through' : ''}
          ${fromPrev ? 'rounded-l-none -ml-px' : 'rounded-l-md'} ${toNext ? 'rounded-r-none -mr-px' : 'rounded-r-md'}
          ${busy ? 'pointer-events-none' : ''} ${drag?.id === b.id ? 'opacity-40' : ''}`}
        style={{
          gridColumn: `${p.c0 + 1} / ${p.c1 + 2}`, gridRow: p.lane + 2, height: LANE_H - 4,
          background: solid ? b.color : `${b.color}26`,
          borderLeft: !solid && !fromPrev ? `3px solid ${b.color}` : undefined,
        }}
      >
        {canStretch && !fromPrev && <span onPointerDown={e => { e.stopPropagation(); e.preventDefault(); setResize({ kind: b.kind as 'event' | 'init', id: b.id, edge: 'start', start: b.start, end: b.end, day: b.start }) }} className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize opacity-0 group-hover/bar:opacity-100 bg-black/10 rounded-l-md" />}
        {Icon && <Icon size={10} className="flex-shrink-0" style={{ color: b.color }} />}
        {b.time && !fromPrev && <span className="opacity-80 flex-shrink-0">{b.time}</span>}
        <span className="truncate">{showLabel ? b.label : ''}</span>
        {people.length > 1 && b.owner && person(b.owner) && !toNext && <span className="ml-auto flex-shrink-0 w-1.5 h-1.5 rounded-full" style={{ background: solid ? '#fff' : person(b.owner)!.color }} />}
        {canStretch && !toNext && <span onPointerDown={e => { e.stopPropagation(); e.preventDefault(); setResize({ kind: b.kind as 'event' | 'init', id: b.id, edge: 'end', start: b.start, end: b.end, day: b.end }) }} className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize opacity-0 group-hover/bar:opacity-100 bg-black/10 rounded-r-md" />}
      </div>
    )
  }

  const dayBars = (d: string) => bars.filter(b => b.start <= d && b.end >= d)

  return (
    <div className="flex flex-col gap-3 h-full min-h-0">
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronLeft size={16} /></button>
        <span className="text-lg font-bold text-gray-900 w-44 text-center">{monthTitle(month)}</span>
        <button onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronRight size={16} /></button>
        <button onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }} className="text-xs text-gray-500 hover:text-gray-900 border border-gray-200 rounded-lg px-2 py-1 ml-1">Сьогодні</button>
        <div className="flex items-center gap-1 ml-3">
          {([['events', 'Події'], ['initiatives', 'Ініціативи'], ['steps', 'Кроки']] as const).map(([k, label]) => (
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
      <TagFilter value={tag} onChange={setTag} />
      {error && <div className="text-sm text-red-600">{error}{/міграц/i.test(error) && ' — supabase/strategy_calendar_migration.sql'}</div>}

      <div className={`flex-1 min-h-0 overflow-auto rounded-2xl border border-gray-200 bg-white ${resize ? 'cursor-ew-resize' : ''}`} onPointerUp={endSelect} onPointerLeave={() => sel && endSelect()}>
        <div className="min-w-[760px] h-full flex flex-col">
          <div className="grid grid-cols-7 border-b border-gray-100 flex-shrink-0">
            {WEEKDAYS.map((w, i) => <div key={w} className={`px-2 py-2 text-xs font-semibold uppercase tracking-wide ${i >= 5 ? 'text-gray-400' : 'text-gray-500'}`}>{w}</div>)}
          </div>
          <div className="flex-1 flex flex-col select-none">
            {layout.map(({ week, placed, hidden }) => (
              <div
                key={week[0]}
                className="grid flex-1 border-b border-gray-100"
                style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gridTemplateRows: `30px repeat(${LANES}, ${LANE_H}px) 18px 1fr`, minHeight: 30 + LANES * LANE_H + 26 }}
              >
                {week.map((d, i) => {
                  const out = d.slice(0, 7) !== monthKey
                  return (
                    <div
                      key={d}
                      data-day={d}
                      onPointerDown={e => { if (e.button === 0 && !resize) setSel({ a: d, b: d }) }}
                      onPointerEnter={() => { if (sel) setSel(s => s ? { ...s, b: d } : s) }}
                      onDragOver={e => { if (drag) { e.preventDefault(); if (over !== d) setOver(d) } }}
                      onDrop={e => { e.preventDefault(); dropOn(d) }}
                      className={`border-r border-gray-100 cursor-cell transition-colors
                        ${out ? 'bg-gray-50/70' : i >= 5 ? 'bg-gray-50/40' : ''} ${inSel(d) ? '!bg-gray-900/10' : ''} ${over === d ? '!bg-gray-900/10 ring-2 ring-inset ring-gray-900' : ''}`}
                      style={{ gridColumn: i + 1, gridRow: '1 / -1' }}
                    >
                      <div className="flex items-center justify-between px-1.5 pt-1.5">
                        <span className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${d === today ? 'bg-red-500 text-white' : out ? 'text-gray-300' : 'text-gray-700'}`}>{Number(d.slice(8))}</span>
                        {d.endsWith('-01') && <span className="text-[10px] text-gray-400">{new Date(`${d}T12:00:00`).toLocaleDateString('uk-UA', { month: 'short' })}</span>}
                      </div>
                    </div>
                  )
                })}
                {placed.filter(p => p.lane < LANES).map(p => bar(p, week))}
                {hidden.map((n, i) => n > 0 && (
                  <button
                    key={`more${i}`} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); setDayModal(week[i]) }}
                    className="relative z-10 text-[11px] text-gray-500 hover:text-gray-900 text-left px-2"
                    style={{ gridColumn: i + 1, gridRow: LANES + 2 }}
                  >ще {n}</button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 text-[11px] text-gray-400 flex-wrap">
        {EVENT_KINDS.map(k => <span key={k.key} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm" style={{ background: k.color }} />{k.label}</span>)}
        <span className="inline-flex items-center gap-1"><Target size={10} />ініціатива (старт → дедлайн)</span>
        <span className="inline-flex items-center gap-1"><Square size={10} />крок чекліста</span>
        <span className="ml-auto hidden md:inline">Клік по дню — подія · протягни по днях — на кілька днів · тягни смугу — перенести · тягни край — розтягнути</span>
      </div>

      {modal && (
        <Modal title={modal.ev ? 'Подія' : 'Нова подія'} onClose={() => setModal(null)} wide>
          <EventForm ev={modal.ev} start={modal.start} end={modal.end} onDone={() => { setModal(null); load() }} />
        </Modal>
      )}
      {dayModal && (
        <Modal title={new Date(`${dayModal}T12:00:00`).toLocaleDateString('uk-UA', { weekday: 'long', day: 'numeric', month: 'long' })} onClose={() => setDayModal(null)}>
          <div className="space-y-1.5">
            {dayBars(dayModal).map(b => (
              <button key={b.key} onClick={() => { setDayModal(null); b.open() }} className="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-gray-50">
                <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: b.color }} />
                <span className={`flex-1 truncate ${b.done ? 'line-through text-gray-400' : 'text-gray-900'}`}>{b.label}</span>
                {b.time && <span className="text-xs text-gray-400">{b.time}</span>}
                <span className="text-[11px] text-gray-400">{b.kind === 'init' ? 'ініціатива' : b.kind === 'step' ? 'крок' : 'подія'}</span>
              </button>
            ))}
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

