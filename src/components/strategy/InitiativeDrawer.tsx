'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { X, Trash2, Plus, Link2, FileText, PenTool, MessageSquare, LayoutList, Calendar, Target, GripVertical, ExternalLink, Check } from 'lucide-react'
import RichDescription from '@/components/RichDescription'
import { sFetch, useLive } from '@/lib/strategy/client'
import { STATUSES, PRIORITIES } from '@/lib/strategy/shared'
import { useStrategy } from './store'
import { Avatar, InlineText, LinkChip, PersonSelect, inputCls, btnGhost, fmtDate, timeAgo } from './ui'
import Chat from './Chat'
import { DOC_TEMPLATES } from './templates'
import { TagPicker } from './Tags'

interface Full {
  initiative: {
    id: string; title: string; description_html: string | null; description_text: string | null; status: string; priority: string
    owner: string | null; start_date: string | null; due_date: string | null; kr_id: string | null; color: string | null; tags: string[] | null; created_at: string; created_by: string | null
  }
  checklist: { id: string; text: string; done: boolean; owner: string | null; due_date: string | null; sort: number }[]
  links: { id: string; url: string; title: string | null }[]
  docs: { id: string; title: string; emoji: string | null; updated_at: string }[]
  boards: { id: string; title: string; updated_at: string }[]
}

type Tab = 'main' | 'chat' | 'work'

const COLORS = ['#a855f7', '#3b82f6', '#06b6d4', '#10b981', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#111827']

export default function InitiativeDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { call, reload, people, okr, person, goto } = useStrategy()
  const [d, setD] = useState<Full | null>(null)
  const [tab, setTab] = useState<Tab>('main')
  const [err, setErr] = useState('')
  const [newItem, setNewItem] = useState('')
  const [newLink, setNewLink] = useState('')
  const [dragItem, setDragItem] = useState<string | null>(null)

  // Every change bumps the generation; a load that started before the latest
  // change is stale and must not undo what is already on screen
  const gen = useRef(0)
  const load = useCallback(async () => {
    const g = gen.current
    try {
      const data = await sFetch<Full>(`initiative?id=${id}`)
      if (g === gen.current) { setD(data); setErr('') }
    } catch (e) { setErr((e as Error).message) }
  }, [id])
  useEffect(() => { load() }, [load])
  useLive(t => t === 'initiatives' || t === 'docs' || t === 'boards', load, 30_000)
  useEffect(() => {
    // Esc in a field leaves the field first (nothing typed is lost); the next Esc closes
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.fixed.z-\\[60\\]')) return
      const field = (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable="true"]') as HTMLElement | null
      if (field) field.blur(); else onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  // Every change is sent at once; the «Зберегти» button finishes what is still
  // being typed, waits for all of it to reach the server and closes
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const pending = useRef(new Set<Promise<unknown>>())
  const failed = useRef(false)
  function track<T>(p: Promise<T>) {
    pending.current.add(p)
    p.catch(() => { failed.current = true }).finally(() => pending.current.delete(p))
    return p
  }
  async function patch(fields: Record<string, unknown>) {
    if (!d) return
    gen.current++
    setD(cur => cur ? { ...cur, initiative: { ...cur.initiative, ...fields } as Full['initiative'] } : cur)
    setSaveState('saving')
    try {
      await track(call('initiatives', 'PATCH', { id, ...fields }, 'initiatives'))
      setSaveState('saved')
    } catch (e) {
      setSaveState('error'); setErr((e as Error).message)
    }
    reload(['initiatives'])
  }
  async function checklist(method: string, body: Record<string, unknown>) {
    gen.current++
    // ticks and edits show at once; the server answer then confirms them
    if (method === 'PATCH') setD(cur => cur ? { ...cur, checklist: cur.checklist.map(c => c.id === body.id ? { ...c, ...body } as typeof c : c) } : cur)
    if (method === 'DELETE') setD(cur => cur ? { ...cur, checklist: cur.checklist.filter(c => c.id !== body.id) } : cur)
    try { await track(call('checklist', method, body, 'initiatives')) } finally { await load(); reload(['initiatives']) }
  }
  async function addSteps(text: string) {
    const lines = text.split('\n').map(x => x.replace(/^[-•*\d.)\s[\]x]+/i, '').trim()).filter(Boolean)
    if (!lines.length || !d) return
    setNewItem('')
    gen.current++
    const base = (d.checklist.at(-1)?.sort ?? Date.now()) + 1
    for (const [n, line] of lines.entries()) await track(call('checklist', 'POST', { initiative_id: id, text: line, sort: base + n }))
    await load(); reload(['initiatives'])
  }
  async function addLink(raw: string) {
    const url = raw.trim()
    if (!url) return
    try { await track(call('links', 'POST', { initiative_id: id, url }, 'initiatives')); setNewLink(''); await load(); reload(['initiatives']) } catch (x) { setErr((x as Error).message); setSaveState('error') }
  }
  async function saveAndClose() {
    failed.current = false
    setSaveState('saving')
    // the title and the description save when they lose focus
    ;(document.activeElement as HTMLElement | null)?.blur()
    await new Promise(r => setTimeout(r, 80))
    if (newItem.trim()) track(addSteps(newItem))
    if (newLink.trim()) track(addLink(newLink))
    while (pending.current.size) await Promise.allSettled([...pending.current])
    await reload(['initiatives'])
    if (failed.current) { setSaveState('error'); return }
    setSaveState('saved')
    onClose()
  }

  if (!d) {
    return (
      <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onMouseDown={onClose}>
        <div className="w-full max-w-[760px] h-full bg-white shadow-2xl p-6 text-sm text-gray-500" onMouseDown={e => e.stopPropagation()}>{err || 'Завантаження…'}</div>
      </div>
    )
  }
  const it = d.initiative
  const st = STATUSES.find(s => s.key === it.status)!
  const objectives = okr.objectives
  const done = d.checklist.filter(c => c.done).length

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onMouseDown={onClose}>
      <div className="w-full max-w-[760px] h-full bg-white shadow-2xl flex flex-col" onMouseDown={e => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-center gap-2 px-5 h-14 border-b border-gray-100 flex-shrink-0">
          <select
            value={it.status} onChange={e => patch({ status: e.target.value })}
            className="text-xs font-semibold rounded-full px-3 py-1.5 border-0 focus:outline-none cursor-pointer text-white"
            style={{ background: st.color }}
          >
            {STATUSES.map(s => <option key={s.key} value={s.key}>{s.short}</option>)}
          </select>
          <select value={it.priority} onChange={e => patch({ priority: e.target.value })} className="text-xs bg-gray-100 rounded-full px-3 py-1.5 border-0 focus:outline-none cursor-pointer text-gray-700">
            {PRIORITIES.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          <div className="flex items-center gap-1 ml-1">
            {COLORS.map(c => (
              <button key={c} onClick={() => patch({ color: it.color === c ? null : c })} className={`w-4 h-4 rounded-full ${it.color === c ? 'ring-2 ring-offset-1 ring-gray-400' : ''}`} style={{ background: c }} title="Колір" />
            ))}
          </div>
          <span className="flex-1" />
          <button
            onClick={async () => { if (!confirm(`Видалити «${it.title}»? Обговорення і чекліст теж зникнуть.`)) return; await call('initiatives', 'DELETE', { id }, 'initiatives'); await reload(['initiatives']); onClose() }}
            className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50" title="Видалити"
          ><Trash2 size={16} /></button>
          <span className={`text-xs mr-1 ${saveState === 'error' ? 'text-red-600' : 'text-gray-400'}`} title={saveState === 'error' ? err : ''}>
            {saveState === 'saving' ? 'Зберігаю…' : saveState === 'error' ? `Не збережено: ${err}`.slice(0, 60) : saveState === 'saved' ? 'Збережено ✓' : ''}
          </span>
          <button onClick={saveAndClose} disabled={saveState === 'saving'} className="inline-flex items-center gap-1.5 text-sm font-medium bg-gray-900 text-white rounded-lg px-3.5 py-1.5 hover:opacity-90 disabled:opacity-60">
            <Check size={15} />Зберегти
          </button>
          <button onClick={onClose} className="p-2 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100"><X size={18} /></button>
        </div>

        <div className="px-6 pt-5 flex-shrink-0">
          <InlineText value={it.title} onSave={t => t && patch({ title: t })} className="text-2xl font-bold text-gray-900 leading-tight" />
          <div className="mt-2"><TagPicker value={it.tags ?? []} onChange={ids => patch({ tags: ids })} /></div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
            <label className="block">
              <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wide">Відповідальний</span>
              <div className="flex items-center gap-2 mt-1">
                <Avatar person={person(it.owner)} size={22} />
                <PersonSelect people={people} value={it.owner} onChange={v => patch({ owner: v })} className="flex-1 min-w-0" />
              </div>
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wide">Старт</span>
              <input type="date" value={it.start_date ?? ''} onChange={e => patch({ start_date: e.target.value || null })} className={`${inputCls} mt-1 py-1.5`} />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wide">Дедлайн</span>
              <input type="date" value={it.due_date ?? ''} onChange={e => patch({ due_date: e.target.value || null })} className={`${inputCls} mt-1 py-1.5`} />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wide">Рухає результат</span>
              <select value={it.kr_id ?? ''} onChange={e => patch({ kr_id: e.target.value || null })} className={`${inputCls} mt-1 py-1.5`}>
                <option value="">— не прив&apos;язано —</option>
                {objectives.map(o => (
                  <optgroup key={o.id} label={`${o.quarter} · ${o.title}`}>
                    {okr.key_results.filter(k => k.objective_id === o.id).map(k => <option key={k.id} value={k.id}>{k.title}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-1 mt-5 border-b border-gray-100">
            {([['main', 'Огляд', LayoutList], ['chat', 'Обговорення', MessageSquare], ['work', `Документи й дошки${d.docs.length + d.boards.length ? ` · ${d.docs.length + d.boards.length}` : ''}`, FileText]] as const).map(([k, label, Icon]) => (
              <button key={k} onClick={() => setTab(k)} className={`flex items-center gap-1.5 text-sm px-3 py-2 -mb-px border-b-2 ${tab === k ? 'border-gray-900 text-gray-900 font-medium' : 'border-transparent text-gray-500 hover:text-gray-900'}`}>
                <Icon size={14} />{label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {tab === 'main' && (
            <div className="px-6 py-5 space-y-7">
              <section>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Опис і план</h4>
                <RichDescription
                  key={it.id}
                  html={it.description_html} text={it.description_text}
                  placeholder="Навіщо це, що вважаємо успіхом, план кроків… Списки, чеклісти, посилання."
                  onSave={v => patch({ description_html: v.html, description_text: v.text })}
                />
              </section>

              <section>
                <div className="flex items-center gap-2 mb-2">
                  <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Чекліст</h4>
                  {d.checklist.length > 0 && <span className="text-xs text-gray-400">{done}/{d.checklist.length}</span>}
                </div>
                {d.checklist.length > 0 && (
                  <div className="h-1 rounded-full bg-gray-100 overflow-hidden mb-3"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${(done / d.checklist.length) * 100}%` }} /></div>
                )}
                <div className="space-y-0.5">
                  {d.checklist.map((c, i) => (
                    <div
                      key={c.id}
                      draggable onDragStart={() => setDragItem(c.id)}
                      onDragOver={e => e.preventDefault()}
                      onDrop={async () => {
                        if (!dragItem || dragItem === c.id) return
                        const prev = d.checklist[i - 1]?.sort
                        const sort = prev == null ? c.sort - 1 : (prev + c.sort) / 2
                        setDragItem(null)
                        await checklist('PATCH', { id: dragItem, sort })
                      }}
                      className="group flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-gray-50"
                    >
                      <GripVertical size={14} className="text-gray-300 opacity-0 group-hover:opacity-100 cursor-grab" />
                      <input type="checkbox" checked={c.done} onChange={e => checklist('PATCH', { id: c.id, done: e.target.checked })} className="w-4 h-4 rounded accent-gray-900 cursor-pointer" />
                      <InlineText value={c.text} onSave={t => (t ? checklist('PATCH', { id: c.id, text: t }) : checklist('DELETE', { id: c.id }))} className={`text-sm flex-1 ${c.done ? 'line-through text-gray-400' : 'text-gray-800'}`} />
                      <select
                        value={c.owner ?? ''} onChange={e => checklist('PATCH', { id: c.id, owner: e.target.value || null })}
                        className="text-xs bg-transparent text-gray-500 focus:outline-none opacity-60 group-hover:opacity-100 max-w-[90px]"
                      >
                        <option value="">хто?</option>
                        {people.map(p => <option key={p.key} value={p.key}>{p.name.split(' ')[0]}</option>)}
                      </select>
                      <input type="date" value={c.due_date ?? ''} onChange={e => checklist('PATCH', { id: c.id, due_date: e.target.value || null })} className="text-xs bg-transparent text-gray-500 focus:outline-none w-[110px] opacity-60 group-hover:opacity-100" />
                      <button onClick={() => checklist('DELETE', { id: c.id })} className="p-1 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100"><X size={13} /></button>
                    </div>
                  ))}
                </div>
                <form className="flex items-center gap-2 mt-2" onSubmit={e => { e.preventDefault(); addSteps(newItem) }}>
                  <Plus size={15} className="text-gray-400 ml-1" />
                  <input
                    value={newItem} onChange={e => setNewItem(e.target.value)}
                    onPaste={e => { const t = e.clipboardData.getData('text'); if (t.includes('\n')) { e.preventDefault(); setNewItem(t) } }}
                    placeholder="Додати крок (можна вставити список — кожен рядок стане пунктом)"
                    className="flex-1 text-sm bg-transparent focus:outline-none placeholder:text-gray-400 py-1"
                  />
                </form>
              </section>

              <section>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Посилання — Google Таблиці, Docs, Figma…</h4>
                <div className="grid sm:grid-cols-2 gap-2">
                  {d.links.map(l => (
                    <LinkChip key={l.id} url={l.url} title={l.title} onRemove={async () => { await call('links', 'DELETE', { id: l.id }, 'initiatives'); await load(); reload(['initiatives']) }} />
                  ))}
                </div>
                <form className="flex items-center gap-2 mt-2" onSubmit={e => { e.preventDefault(); addLink(newLink) }}>
                  <Link2 size={15} className="text-gray-400 ml-1" />
                  <input value={newLink} onChange={e => setNewLink(e.target.value)} placeholder="Встав посилання на Google Таблицю чи будь-що і натисни Enter" className="flex-1 text-sm bg-transparent focus:outline-none placeholder:text-gray-400 py-1" />
                </form>
              </section>

              <div className="text-xs text-gray-400 flex items-center gap-1.5 pb-4">
                <Calendar size={12} />Створено {fmtDate(it.created_at)}{it.created_by && person(it.created_by) ? ` · ${person(it.created_by)!.name}` : ''}
                {it.kr_id && <><span className="mx-1">·</span><Target size={12} />рухає ключовий результат</>}
              </div>
            </div>
          )}

          {tab === 'chat' && <div className="h-full flex flex-col"><Chat initiativeId={id} compact /></div>}

          {tab === 'work' && (
            <div className="px-6 py-5 space-y-6">
              <section>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Документи</h4>
                </div>
                <div className="space-y-1.5">
                  {d.docs.map(doc => (
                    <button key={doc.id} onClick={() => { onClose(); goto('docs', { docId: doc.id }) }} className="w-full flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2.5 hover:border-gray-300 text-left">
                      <span className="text-lg w-6 text-center">{doc.emoji || '📄'}</span>
                      <span className="text-sm font-medium text-gray-900 flex-1 truncate">{doc.title}</span>
                      <span className="text-xs text-gray-400">{timeAgo(doc.updated_at)}</span>
                      <ExternalLink size={13} className="text-gray-400" />
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {DOC_TEMPLATES.map(t => (
                    <button
                      key={t.key}
                      onClick={async () => {
                        const { doc } = await call<{ doc: { id: string } }>('docs', 'POST', { title: t.key === 'blank' ? it.title : `${t.title}: ${it.title}`, emoji: t.emoji, content_html: t.html, initiative_id: id }, 'docs')
                        onClose(); goto('docs', { docId: doc.id })
                      }}
                      className={`${btnGhost} border border-dashed border-gray-300 py-1.5`}
                    >
                      <Plus size={13} />{t.emoji} {t.title}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Дошки</h4>
                <div className="space-y-1.5">
                  {d.boards.map(b => (
                    <button key={b.id} onClick={() => { onClose(); goto('boards', { boardId: b.id }) }} className="w-full flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2.5 hover:border-gray-300 text-left">
                      <PenTool size={16} className="text-gray-500" />
                      <span className="text-sm font-medium text-gray-900 flex-1 truncate">{b.title}</span>
                      <span className="text-xs text-gray-400">{timeAgo(b.updated_at)}</span>
                      <ExternalLink size={13} className="text-gray-400" />
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => { onClose(); goto('boards', { boardId: `new:${id}` }) }}
                  className={`${btnGhost} border border-dashed border-gray-300 py-1.5 mt-2`}
                ><Plus size={13} />Нова дошка для цієї ініціативи</button>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
