'use client'

import { useEffect, useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { dayOf, isDay, type Scope } from '@/lib/myMoney'
import type { Currency } from '@/types'
import Sheet, { Segmented, field, label } from './Sheet'
import { about, call, type Convert } from './client'
import { pick, workbook, type ExportData } from './excel'

const monthEnd = (m: string) => { const [y, n] = m.split('-').map(Number); return dayOf(new Date(y, n, 0)) }

// Everything for a period as one Excel file
const START = '2000-01-02'   // «Увесь час»

export default function ExportSheet({ month, filter: first, currency, convert, rateDay, onClose, onDone }: {
  month: string
  filter: 'all' | Scope
  currency: Currency
  convert: Convert
  rateDay: string
  onClose: () => void
  onDone: () => void
}) {
  const today = dayOf(), year = today.slice(0, 4)
  const [from, setFrom] = useState(`${month}-01`)
  const [to, setTo] = useState(monthEnd(month))
  const [filter, setFilter] = useState(first)
  const [crm, setCrm] = useState(true)
  const [got, setGot] = useState<{ key: string; data?: ExportData; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1
  const q1 = `${year}-${String(quarter).padStart(2, '0')}`
  const presets: [string, string, string][] = [
    ['Цей місяць', `${today.slice(0, 7)}-01`, monthEnd(today.slice(0, 7))],
    ['Цей квартал', `${q1}-01`, monthEnd(`${year}-${String(quarter + 2).padStart(2, '0')}`)],
    ['Цей рік', `${year}-01-01`, `${year}-12-31`],
    ['Минулий рік', `${Number(year) - 1}-01-01`, `${Number(year) - 1}-12-31`],
    ['Увесь час', START, `${year}-12-31`],
  ]

  // Loaded as soon as the period is chosen: on the iPhone the file can be handed
  // over only right after the tap, with no waiting in between
  const key = `${from}|${to}`
  const wrong = !isDay(from) || !isDay(to) || from > to
  useEffect(() => {
    if (wrong) return
    let alive = true
    const t = setTimeout(() => {
      call<ExportData>('GET', `?from=${from}&to=${to}`)
        .then(data => { if (alive) setGot({ key, data }) }, e => { if (alive) setGot({ key, error: (e as Error).message }) })
      import('xlsx').catch(() => {})
    }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [from, to, key, wrong])

  const data = !wrong && got?.key === key ? got.data : undefined
  const entries = data ? pick(data, filter) : []
  const payments = crm && filter !== 'personal'
  const sum = (t: string) => entries.filter(e => e.type === t).reduce((s, e) => s + convert(Number(e.amount), e.currency, currency), 0)
  const empty = !!data && !entries.length && !(payments && data.payments.length)

  async function save() {
    if (!data || busy) return
    setBusy(true); setError('')
    try {
      const all = from === START
      const begin = all ? [entries[0]?.day, payments ? data.payments[0]?.day : undefined].filter(d => !!d).sort()[0] ?? from : from
      const blob = await workbook(data, { from: begin, to, filter, payments, currency, convert, rateDay })
      const name = all ? 'Фінанси за весь час.xlsx' : `Фінанси ${from} – ${to}.xlsx`
      const file = new File([blob], name, { type: blob.type })
      // An app on the phone's home screen has no downloads: use the share menu
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); onDone(); return } catch (e) {
          if ((e as Error).name === 'AbortError') { setBusy(false); return }
        }
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = name
      document.body.append(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      onDone()
    } catch { setError('Не вдалося зробити файл. Спробуй ще раз'); setBusy(false) }
  }

  return (
    <Sheet title="Вивантажити в Excel" onClose={onClose} footer={
      <button type="button" onClick={save} disabled={!data || busy || empty}
        className="w-full h-12 rounded-xl bg-teal-500 text-white font-medium flex items-center justify-center gap-2 disabled:opacity-60">
        {busy || (!data && !wrong && got?.key !== key) ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />} Завантажити файл
      </button>
    }>
      <div className="flex flex-col gap-4 pt-1">
        <div className="flex flex-wrap gap-1.5">
          {presets.map(([name, a, b]) => (
            <button key={name} type="button" aria-pressed={from === a && to === b} onClick={() => { setFrom(a); setTo(b) }}
              className={`h-10 px-3.5 rounded-full text-sm ${from === a && to === b ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-700'}`}>{name}</button>
          ))}
        </div>
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <label className={label} htmlFor="ex-from">Від</label>
            <input id="ex-from" type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} />
          </div>
          <div className="flex-1 min-w-0">
            <label className={label} htmlFor="ex-to">До</label>
            <input id="ex-to" type="date" value={to} onChange={e => setTo(e.target.value)} className={field} />
          </div>
        </div>
        <Segmented<'all' | Scope> name="Що вивантажити" value={filter} options={[['all', 'Усе'], ['personal', 'Особисті'], ['business', 'Бізнес']]} onChange={setFilter} />
        {filter !== 'personal' && (
          <label className="flex items-center gap-3 min-h-11 text-gray-900">
            <input type="checkbox" checked={crm} onChange={e => setCrm(e.target.checked)} className="w-6 h-6 accent-gray-900" /> Платежі бізнесу з CRM
          </label>
        )}
        <div className="text-sm text-gray-600 min-h-10" role="status">
          {wrong ? 'Перевір дати: початок має бути не пізніше кінця'
            : got?.key === key && got.error ? <span className="text-red-600">{got.error}</span>
            : !data ? 'Рахую записи'
            : empty ? 'За цей період записів немає'
            : <>
                <p>Записів: {entries.length}. Витрати {about(sum('expense'), currency)}, доходи {about(sum('income'), currency)}</p>
                {payments && <p>Платежів із CRM: {data.payments.length}</p>}
              </>}
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </Sheet>
  )
}
