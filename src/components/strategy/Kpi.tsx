'use client'

import { useState } from 'react'
import { Plus, Gauge, TrendingUp, TrendingDown, Trash2, Pencil } from 'lucide-react'
import { LineChart, Line, ResponsiveContainer, ReferenceLine, YAxis } from 'recharts'
import { fmtNum } from '@/lib/strategy/shared'
import { useStrategy, type Kpi as KpiT, type KpiValue } from './store'
import { Avatar, Modal, Empty, PersonSelect, inputCls, btnPrimary, btnGhost } from './ui'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function periodStart(period: 'week' | 'month', d = new Date()) {
  if (period === 'month') return iso(new Date(d.getFullYear(), d.getMonth(), 1))
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return iso(x)
}
function lastPeriods(period: 'week' | 'month', n: number) {
  const out: string[] = []
  const d = new Date()
  for (let i = 0; i < n; i++) {
    out.unshift(periodStart(period, d))
    if (period === 'month') d.setMonth(d.getMonth() - 1, 1); else d.setDate(d.getDate() - 7)
  }
  return out
}
const periodLabel = (period: 'week' | 'month', p: string) => {
  const d = new Date(`${p}T12:00:00`)
  return period === 'month' ? d.toLocaleDateString('uk-UA', { month: 'short', year: '2-digit' }) : `тижд. ${d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })}`
}

export function kpiState(k: KpiT, values: KpiValue[]) {
  const own = values.filter(v => v.kpi_id === k.id).sort((a, b) => a.period_start.localeCompare(b.period_start))
  const last = own.at(-1) ?? null
  const prev = own.at(-2) ?? null
  const good = last && k.target != null ? (k.direction === 'up' ? last.value >= k.target : last.value <= k.target) : null
  const delta = last && prev ? last.value - prev.value : null
  return { own, last, prev, good, delta }
}

function KpiForm({ kpi, onDone }: { kpi?: KpiT; onDone: () => void }) {
  const { call, reload, people, me } = useStrategy()
  const [f, setF] = useState({
    title: kpi?.title ?? '', unit: kpi?.unit ?? '', target: kpi?.target != null ? String(kpi.target) : '',
    direction: kpi?.direction ?? 'up', period: kpi?.period ?? 'month', owner: kpi?.owner ?? me?.key ?? null,
  })
  return (
    <form
      className="space-y-3"
      onSubmit={async e => {
        e.preventDefault()
        if (!f.title.trim()) return
        const body = { ...f, target: f.target === '' ? null : Number(f.target) }
        if (kpi) await call('kpis', 'PATCH', { id: kpi.id, ...body }, 'kpi'); else await call('kpis', 'POST', body, 'kpi')
        await reload(['kpi']); onDone()
      }}
    >
      <input autoFocus value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Напр.: Виручка, Нові ліди, Конверсія в угоду" className={inputCls} />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-gray-500">Ціль<input type="number" step="any" value={f.target} onChange={e => setF({ ...f, target: e.target.value })} className={`${inputCls} mt-1`} /></label>
        <label className="text-xs text-gray-500">Одиниця<input value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} placeholder="$, %, шт" className={`${inputCls} mt-1`} /></label>
        <label className="text-xs text-gray-500">Добре, коли
          <select value={f.direction} onChange={e => setF({ ...f, direction: e.target.value as 'up' | 'down' })} className={`${inputCls} mt-1`}>
            <option value="up">більше — краще</option><option value="down">менше — краще</option>
          </select>
        </label>
        <label className="text-xs text-gray-500">Міряємо
          <select value={f.period} onChange={e => setF({ ...f, period: e.target.value as 'week' | 'month' })} className={`${inputCls} mt-1`}>
            <option value="month">щомісяця</option><option value="week">щотижня</option>
          </select>
        </label>
      </div>
      <PersonSelect people={people} value={f.owner} onChange={v => setF({ ...f, owner: v })} className="w-full" />
      <div className="flex justify-end gap-2"><button type="button" onClick={onDone} className={btnGhost}>Скасувати</button><button className={btnPrimary}>Зберегти</button></div>
    </form>
  )
}

export function KpiTile({ k, onOpen }: { k: KpiT; onOpen?: () => void }) {
  const { kpis, person } = useStrategy()
  const s = kpiState(k, kpis.values)
  const data = s.own.slice(-12).map(v => ({ v: Number(v.value) }))
  const color = s.good == null ? '#111827' : s.good ? '#10b981' : '#ef4444'
  const better = s.delta == null ? null : k.direction === 'up' ? s.delta > 0 : s.delta < 0
  return (
    <button onClick={onOpen} className="text-left rounded-2xl border border-gray-200 bg-white p-4 hover:border-gray-300 transition-colors w-full">
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-500 flex-1 truncate">{k.title}</span>
        {person(k.owner) && <Avatar person={person(k.owner)} size={18} />}
      </div>
      <div className="flex items-end gap-2 mt-1">
        <span className="text-2xl font-bold" style={{ color }}>{s.last ? fmtNum(s.last.value, k.unit) : '—'}</span>
        {k.target != null && <span className="text-xs text-gray-400 mb-1">ціль {fmtNum(k.target, k.unit)}</span>}
      </div>
      <div className="flex items-center gap-2 mt-1 h-4">
        {s.delta != null && s.delta !== 0 && (
          <span className={`inline-flex items-center gap-0.5 text-xs font-medium ${better ? 'text-emerald-600' : 'text-red-600'}`}>
            {s.delta > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{s.delta > 0 ? '+' : ''}{fmtNum(s.delta, k.unit)}
          </span>
        )}
        <span className="text-[11px] text-gray-400">{s.last ? periodLabel(k.period, s.last.period_start) : 'ще немає даних'}</span>
      </div>
      <div className="h-12 mt-2 -mx-1">
        {data.length > 1 && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
              <YAxis hide domain={['dataMin', 'dataMax']} />
              {k.target != null && <ReferenceLine y={k.target} stroke="#cbd5e1" strokeDasharray="3 3" ifOverflow="extendDomain" />}
              <Line type="monotone" dataKey="v" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </button>
  )
}

function KpiDetail({ k, onClose }: { k: KpiT; onClose: () => void }) {
  const { kpis, call, reload } = useStrategy()
  const [edit, setEdit] = useState(false)
  const periods = lastPeriods(k.period, k.period === 'month' ? 12 : 12).reverse()
  const byPeriod = new Map(kpis.values.filter(v => v.kpi_id === k.id).map(v => [v.period_start, v]))
  if (edit) return <Modal title="Редагувати KPI" onClose={() => setEdit(false)}><KpiForm kpi={k} onDone={() => setEdit(false)} /></Modal>
  return (
    <Modal title={k.title} onClose={onClose}>
      <div className="flex gap-2 mb-3">
        <button onClick={() => setEdit(true)} className={btnGhost}><Pencil size={14} />Налаштувати</button>
        <button onClick={async () => { if (!confirm(`Видалити KPI «${k.title}» з усіма значеннями?`)) return; await call('kpis', 'DELETE', { id: k.id }, 'kpi'); await reload(['kpi']); onClose() }} className={`${btnGhost} text-red-600`}><Trash2 size={14} />Видалити</button>
      </div>
      <div className="text-xs text-gray-500 mb-2">Впиши значення — зберігається одразу. Порожньо — прибрати.</div>
      <div className="space-y-1 max-h-[50vh] overflow-y-auto">
        {periods.map(p => {
          const v = byPeriod.get(p)
          return (
            <div key={p} className="flex items-center gap-3">
              <span className="text-sm text-gray-600 w-28 capitalize">{periodLabel(k.period, p)}</span>
              <input
                type="number" step="any" defaultValue={v?.value ?? ''} placeholder="—"
                onBlur={async e => {
                  const raw = e.target.value
                  if ((raw === '' && !v) || (v && Number(raw) === Number(v.value) && raw !== '')) return
                  await call('kpi-values', 'POST', { kpi_id: k.id, period_start: p, value: raw === '' ? null : Number(raw) }, 'kpi')
                  await reload(['kpi'])
                }}
                onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                className={`${inputCls} py-1.5 w-36`}
              />
              <span className="text-xs text-gray-400">{k.unit}</span>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

export default function Kpi() {
  const { kpis } = useStrategy()
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<KpiT | null>(null)
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-500">Ключові метрики бізнесу. Клікни на картку — внести значення за тиждень чи місяць.</span>
        <button onClick={() => setAdding(true)} className={`${btnPrimary} ml-auto`}><Plus size={15} />KPI</button>
      </div>
      {!kpis.kpis.length ? (
        <Empty
          icon={<Gauge size={22} />} title="Ще немає KPI"
          hint="Напр.: Виручка на місяць, Нові ліди, Конверсія лід → угода, Середній чек, Кількість проєктів у роботі."
          action={<button onClick={() => setAdding(true)} className={btnPrimary}><Plus size={15} />Перший KPI</button>}
        />
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">{kpis.kpis.map(k => <KpiTile key={k.id} k={k} onOpen={() => setOpen(k)} />)}</div>
      )}
      {adding && <Modal title="Новий KPI" onClose={() => setAdding(false)}><KpiForm onDone={() => setAdding(false)} /></Modal>}
      {open && <KpiDetail k={kpis.kpis.find(x => x.id === open.id) ?? open} onClose={() => setOpen(null)} />}
    </div>
  )
}
