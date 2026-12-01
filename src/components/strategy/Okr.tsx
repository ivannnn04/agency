'use client'

import { useState } from 'react'
import { Plus, ChevronLeft, ChevronRight, Target, TrendingUp, Pencil, Trash2, History } from 'lucide-react'
import { quarterOf, shiftQuarter, quarterLabel, krProgress, quarterElapsed, fmtNum } from '@/lib/strategy/shared'
import { useStrategy, type KeyResult, type Objective } from './store'
import { Avatar, InlineText, Modal, Progress, Empty, PersonSelect, inputCls, btnPrimary, btnGhost, timeAgo } from './ui'
import { useCreateInitiative } from './Initiatives'

// Behind / on track, against how much of the quarter has passed
export function paceColor(p: number, expected: number) {
  if (p >= 1) return '#10b981'
  if (p >= expected - 0.1) return '#10b981'
  if (p >= expected - 0.25) return '#f59e0b'
  return '#ef4444'
}

function KrForm({ kr, objectiveId, onDone }: { kr?: KeyResult; objectiveId: string; onDone: () => void }) {
  const { call, reload, people, me } = useStrategy()
  const [f, setF] = useState({
    title: kr?.title ?? '', start_value: String(kr?.start_value ?? 0), target_value: String(kr?.target_value ?? ''),
    current_value: String(kr?.current_value ?? kr?.start_value ?? 0), unit: kr?.unit ?? '', owner: kr?.owner ?? me?.key ?? null,
  })
  const [err, setErr] = useState('')
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!f.title.trim() || f.target_value === '') { setErr('Назва і ціль обовʼязкові'); return }
    const body = { ...f, start_value: Number(f.start_value), target_value: Number(f.target_value), current_value: Number(f.current_value) }
    try {
      if (kr) await call('krs', 'PATCH', { id: kr.id, ...body }, 'okr')
      else await call('krs', 'POST', { objective_id: objectiveId, ...body }, 'okr')
      await reload(['okr']); onDone()
    } catch (x) { setErr((x as Error).message) }
  }
  return (
    <form onSubmit={save} className="space-y-3">
      <input autoFocus value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Напр.: Нових лідів з Outreach на місяць" className={inputCls} />
      <div className="grid grid-cols-4 gap-2">
        <label className="text-xs text-gray-500">Було<input type="number" step="any" value={f.start_value} onChange={e => setF({ ...f, start_value: e.target.value })} className={`${inputCls} mt-1`} /></label>
        <label className="text-xs text-gray-500">Зараз<input type="number" step="any" value={f.current_value} onChange={e => setF({ ...f, current_value: e.target.value })} className={`${inputCls} mt-1`} /></label>
        <label className="text-xs text-gray-500">Ціль<input type="number" step="any" value={f.target_value} onChange={e => setF({ ...f, target_value: e.target.value })} className={`${inputCls} mt-1`} /></label>
        <label className="text-xs text-gray-500">Одиниця<input value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} placeholder="$, %, лідів" className={`${inputCls} mt-1`} /></label>
      </div>
      <PersonSelect people={people} value={f.owner} onChange={v => setF({ ...f, owner: v })} className="w-full" />
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div className="flex justify-end gap-2"><button type="button" onClick={onDone} className={btnGhost}>Скасувати</button><button className={btnPrimary}>Зберегти</button></div>
    </form>
  )
}

function CheckinForm({ kr, onDone }: { kr: KeyResult; onDone: () => void }) {
  const { call, reload, okr, person } = useStrategy()
  const [value, setValue] = useState(String(kr.current_value))
  const [confidence, setConfidence] = useState(kr.confidence ?? 7)
  const [note, setNote] = useState('')
  const history = okr.checkins.filter(c => c.kr_id === kr.id).slice(0, 8)
  return (
    <form
      className="space-y-4"
      onSubmit={async e => { e.preventDefault(); await call('checkins', 'POST', { kr_id: kr.id, value: Number(value), confidence, note }, 'okr'); await reload(['okr']); onDone() }}
    >
      <div className="text-sm text-gray-600">{kr.title}</div>
      <label className="block text-xs text-gray-500">Нове значення ({fmtNum(kr.start_value, kr.unit)} → {fmtNum(kr.target_value, kr.unit)})
        <input autoFocus type="number" step="any" value={value} onChange={e => setValue(e.target.value)} className={`${inputCls} mt-1 text-lg font-semibold`} />
      </label>
      <div>
        <div className="text-xs text-gray-500 mb-1.5">Наскільки впевнені, що досягнемо: <b className="text-gray-900">{confidence}/10</b></div>
        <input type="range" min={1} max={10} value={confidence} onChange={e => setConfidence(Number(e.target.value))} className="w-full accent-gray-900" />
      </div>
      <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} placeholder="Що змінилось, що заважає (необовʼязково)" className={inputCls} />
      {history.length > 0 && (
        <div>
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5 flex items-center gap-1"><History size={12} />Історія</div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {history.map(h => (
              <div key={h.id} className="flex items-start gap-2 text-xs">
                <span className="text-gray-400 w-20 flex-shrink-0">{timeAgo(h.created_at)}</span>
                <span className="font-semibold text-gray-900 w-16">{fmtNum(h.value, kr.unit)}</span>
                <span className="text-gray-500 flex-1">{h.note}</span>
                <span className="text-gray-400">{person(h.author)?.name.split(' ')[0]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="flex justify-end gap-2"><button type="button" onClick={onDone} className={btnGhost}>Скасувати</button><button className={btnPrimary}>Записати чекін</button></div>
    </form>
  )
}

function ObjectiveCard({ o, quarter }: { o: Objective; quarter: string }) {
  const { okr, call, reload, person, initiatives, openInitiative, people } = useStrategy()
  const create = useCreateInitiative()
  const [krModal, setKrModal] = useState<KeyResult | 'new' | null>(null)
  const [checkin, setCheckin] = useState<KeyResult | null>(null)
  const krs = okr.key_results.filter(k => k.objective_id === o.id)
  const expected = quarterElapsed(quarter)
  const progress = krs.length ? krs.reduce((s, k) => s + krProgress(k), 0) / krs.length : 0

  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className="h-1" style={{ background: o.color || '#111827' }} />
      <div className="p-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: `${o.color || '#111827'}1a`, color: o.color || '#111827' }}><Target size={18} /></div>
          <div className="flex-1 min-w-0">
            <InlineText value={o.title} onSave={t => t && call('objectives', 'PATCH', { id: o.id, title: t }, 'okr').then(() => reload(['okr']))} className="text-lg font-semibold text-gray-900" />
            <div className="mt-0.5">
              <InlineText value={o.description ?? ''} placeholder="Чому це важливо…" multiline onSave={t => call('objectives', 'PATCH', { id: o.id, description: t || null }, 'okr').then(() => reload(['okr']))} className="text-sm text-gray-500" />
            </div>
          </div>
          <div className="text-right flex-shrink-0">
            <div className="text-2xl font-bold" style={{ color: paceColor(progress, expected) }}>{Math.round(progress * 100)}%</div>
            <div className="text-[11px] text-gray-400">очікуємо {Math.round(expected * 100)}%</div>
          </div>
        </div>
        <div className="mt-3"><Progress value={progress} color={paceColor(progress, expected)} expected={expected} height={8} /></div>
        <div className="flex items-center gap-2 mt-3">
          <PersonSelect people={people} value={o.owner} onChange={v => call('objectives', 'PATCH', { id: o.id, owner: v }, 'okr').then(() => reload(['okr']))} className="text-xs py-1" />
          <span className="flex-1" />
          <button onClick={() => { if (confirm(`Видалити ціль «${o.title}» разом з ключовими результатами?`)) call('objectives', 'DELETE', { id: o.id }, 'okr').then(() => reload(['okr'])) }} className="p-1.5 rounded-lg text-gray-400 hover:text-red-600" title="Видалити ціль"><Trash2 size={14} /></button>
        </div>

        <div className="mt-4 space-y-3">
          {krs.map(k => {
            const p = krProgress(k)
            const linked = initiatives.filter(i => i.kr_id === k.id)
            const c = paceColor(p, expected)
            return (
              <div key={k.id} className="group rounded-xl bg-gray-50 p-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-900 flex-1 min-w-0">{k.title}</span>
                  {person(k.owner) && <Avatar person={person(k.owner)} size={20} />}
                  <button onClick={() => setKrModal(k)} className="p-1 rounded text-gray-400 hover:text-gray-900 opacity-0 group-hover:opacity-100" title="Редагувати"><Pencil size={13} /></button>
                  <button onClick={() => { if (confirm('Видалити ключовий результат?')) call('krs', 'DELETE', { id: k.id }, 'okr').then(() => reload(['okr'])) }} className="p-1 rounded text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100"><Trash2 size={13} /></button>
                </div>
                <div className="flex items-center gap-3 mt-2">
                  <div className="flex-1"><Progress value={p} color={c} expected={expected} /></div>
                  <button onClick={() => setCheckin(k)} className="text-xs font-semibold text-gray-900 bg-white border border-gray-200 rounded-lg px-2 py-1 hover:border-gray-400 whitespace-nowrap" title="Оновити значення (чекін)">
                    {fmtNum(k.current_value, k.unit)} <span className="text-gray-400 font-normal">/ {fmtNum(k.target_value, k.unit)}</span>
                  </button>
                </div>
                <div className="flex items-center gap-2 mt-2 text-[11px] text-gray-500 flex-wrap">
                  {k.confidence != null && (
                    <span title="Впевненість" className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ background: k.confidence >= 7 ? '#10b981' : k.confidence >= 4 ? '#f59e0b' : '#ef4444' }} />впевненість {k.confidence}/10
                    </span>
                  )}
                  {linked.map(i => (
                    <button key={i.id} onClick={() => openInitiative(i.id)} className="inline-flex items-center gap-1 bg-white border border-gray-200 rounded-md px-1.5 py-0.5 hover:border-gray-400 text-gray-700 max-w-[200px]">
                      <TrendingUp size={10} /><span className="truncate">{i.title}</span>
                    </button>
                  ))}
                  <button onClick={() => create({ title: `Ініціатива для: ${k.title}`, kr_id: k.id, status: 'plan' })} className="inline-flex items-center gap-0.5 text-gray-400 hover:text-gray-900">
                    <Plus size={11} />ініціатива
                  </button>
                </div>
              </div>
            )
          })}
          <button onClick={() => setKrModal('new')} className={`${btnGhost} w-full border border-dashed border-gray-300`}><Plus size={14} />Ключовий результат</button>
        </div>
      </div>
      {krModal && <Modal title={krModal === 'new' ? 'Новий ключовий результат' : 'Ключовий результат'} onClose={() => setKrModal(null)}><KrForm kr={krModal === 'new' ? undefined : krModal} objectiveId={o.id} onDone={() => setKrModal(null)} /></Modal>}
      {checkin && <Modal title="Чекін" onClose={() => setCheckin(null)}><CheckinForm kr={checkin} onDone={() => setCheckin(null)} /></Modal>}
    </div>
  )
}

const OBJ_COLORS = ['#111827', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#a855f7']

export default function Okr({ quarter, setQuarter }: { quarter: string; setQuarter: (q: string) => void }) {
  const { okr, call, reload } = useStrategy()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const list = okr.objectives.filter(o => o.quarter === quarter)

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) return
    await call('objectives', 'POST', { title, quarter, color: OBJ_COLORS[list.length % OBJ_COLORS.length] }, 'okr')
    setTitle(''); setAdding(false); await reload(['okr'])
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 flex-wrap">
        <button onClick={() => setQuarter(shiftQuarter(quarter, -1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronLeft size={16} /></button>
        <span className="text-base font-semibold text-gray-900 w-24 text-center">{quarterLabel(quarter)}</span>
        <button onClick={() => setQuarter(shiftQuarter(quarter, 1))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><ChevronRight size={16} /></button>
        {quarter !== quarterOf() && <button onClick={() => setQuarter(quarterOf())} className="text-xs text-gray-500 hover:text-gray-900">Поточний</button>}
        <span className="text-xs text-gray-400 hidden md:inline ml-2">Сіра риска на смузі — де маємо бути сьогодні. Клікни на число, щоб зробити чекін.</span>
        <button onClick={() => setAdding(true)} className={`${btnPrimary} ml-auto`}><Plus size={15} />Ціль</button>
      </div>
      {adding && (
        <form onSubmit={add} className="flex gap-2">
          <input autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Ціль кварталу: напр. «Стабільні $30k на місяць»" className={inputCls} />
          <button className={btnPrimary}>Додати</button>
          <button type="button" onClick={() => setAdding(false)} className={btnGhost}>Скасувати</button>
        </form>
      )}
      {!list.length && !adding ? (
        <Empty
          icon={<Target size={22} />} title={`Немає цілей на ${quarterLabel(quarter)}`}
          hint="2–3 цілі на квартал, у кожної 2–4 ключові результати з числами. Ініціативи прив'язуються до результатів, і видно, що реально рухає цифри."
          action={<button onClick={() => setAdding(true)} className={btnPrimary}><Plus size={15} />Перша ціль</button>}
        />
      ) : (
        <div className="grid lg:grid-cols-2 gap-4">{list.map(o => <ObjectiveCard key={o.id} o={o} quarter={quarter} />)}</div>
      )}
    </div>
  )
}
