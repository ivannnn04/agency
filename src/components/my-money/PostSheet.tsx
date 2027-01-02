'use client'

import { useEffect, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import type { Entry } from '@/lib/myMoney'
import type { Currency } from '@/types'
import Sheet, { field, label } from './Sheet'
import { call, dayLabel, money, toNumber } from './client'

interface Refs {
  accounts: { id: string; name: string; currency: Currency; balance: number }[]
  categories: { id: string; name: string; type: string }[]
  projects: { id: string; name: string }[]
}
interface Line { on: boolean; account: string; category: string; project: string; amount: string }

const LAST = 'gudrix:myMoneyAccount:'
const remembered = (c: Currency) => { try { return localStorage.getItem(LAST + c) } catch { return null } }
const two = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')

// Post one or several notes to the common app as real operations
export default function PostSheet({ entries, convert, onClose, onDone }: {
  entries: Entry[]
  convert: (n: number, from: Currency, to: Currency) => number
  onClose: () => void
  onDone: (text: string) => void
}) {
  const [refs, setRefs] = useState<Refs | null>(null)
  const [lines, setLines] = useState<Record<string, Line>>({})
  const [done, setDone] = useState<string[]>([])
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(entries.length === 1 ? entries[0].id : null)

  useEffect(() => {
    call<Refs>('POST', '', { action: 'refs' }).then(r => {
      setRefs(r)
      setLines(Object.fromEntries(entries.map(e => {
        const same = r.accounts.filter(a => a.currency === e.currency)
        const acc = same.find(a => a.id === remembered(e.currency)) ?? same[0]
        const cat = r.categories.find(c => c.type === e.type && c.name.toLowerCase() === (e.category ?? '').toLowerCase())
        return [e.id, { on: true, account: acc?.id ?? '', category: cat?.id ?? '', project: '', amount: two(e.amount) }]
      })))
    }).catch(e => setError((e as Error).message))
    // once, for the notes the panel was opened with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const account = (id: string) => refs?.accounts.find(a => a.id === id)
  const set = (id: string, p: Partial<Line>) => setLines(l => ({ ...l, [id]: { ...l[id], ...p } }))
  // An account in another currency: the amount becomes what left that account
  function pick(e: Entry, id: string) {
    const a = account(id)
    set(e.id, { account: id, amount: a && a.currency !== e.currency ? two(convert(e.amount, e.currency, a.currency)) : two(e.amount) })
  }

  const left = entries.filter(e => !done.includes(e.id))
  const chosen = left.filter(e => lines[e.id]?.on)
  const noAccount = chosen.filter(e => !lines[e.id].account)

  async function post() {
    if (noAccount.length) { setError('Обери рахунок'); setOpen(noAccount[0].id); return }
    setBusy(true); setError(''); setFailed({})
    const ok: string[] = [], bad: Record<string, string> = {}
    for (const e of chosen) {
      const l = lines[e.id], a = account(l.account)
      try {
        await call('POST', '', { action: 'post', id: e.id, account_id: l.account, amount: toNumber(l.amount), category_id: l.category || null, project_id: l.project || null })
        ok.push(e.id)
        if (a?.currency === e.currency) try { localStorage.setItem(LAST + e.currency, a.id) } catch { /* storage blocked */ }
      } catch (err) { bad[e.id] = (err as Error).message }
    }
    setBusy(false)
    if (!Object.keys(bad).length) { onDone(ok.length === 1 ? 'Проведено в CRM' : `Проведено в CRM: ${ok.length}`); return }
    setDone(d => [...d, ...ok]); setFailed(bad)
    setError(`Не проведено: ${Object.keys(bad).length}. Решта вже в CRM`)
    if (!ok.length) setError('')
  }

  return (
    <Sheet title="Провести в CRM" onClose={() => (done.length ? onDone(`Проведено в CRM: ${done.length}`) : onClose())} footer={
      <button type="button" onClick={post} disabled={busy || !refs || !chosen.length}
        className="w-full h-12 rounded-xl bg-teal-500 text-white font-medium flex items-center justify-center gap-2 disabled:opacity-60">
        {busy ? <Loader2 size={18} className="animate-spin" /> : <Send size={16} />} Провести{entries.length > 1 && ` (${chosen.length})`}
      </button>
    }>
      <p className="text-sm text-gray-500 mb-3">Зʼявиться операція в «Платежах», і баланс рахунку зміниться.{entries.some(e => e.account_id) && ' На твій особистий рахунок ці гроші повернуться, бо платить бізнес.'}</p>
      {error && <p role="alert" className="text-sm text-red-600 mb-3">{error}</p>}
      {!refs && !error && <p className="flex items-center gap-2 text-sm text-gray-500 py-4"><Loader2 size={16} className="animate-spin" /> Відкриваю рахунки</p>}
      {refs && (
        <ul className="flex flex-col gap-2">
          {left.map(e => {
            const l = lines[e.id]
            if (!l) return null
            const a = account(l.account), other = a && a.currency !== e.currency
            return (
              <li key={e.id} className="border border-gray-200 rounded-2xl px-3.5 py-2">
                <div className="flex items-center gap-3">
                  {entries.length > 1 && (
                    <input type="checkbox" checked={l.on} onChange={x => set(e.id, { on: x.target.checked })} aria-label={`Провести: ${e.note ?? e.category ?? 'запис'}`} className="w-6 h-6 flex-shrink-0 accent-gray-900" />
                  )}
                  <button type="button" aria-expanded={open === e.id} onClick={() => setOpen(o => (o === e.id && entries.length > 1 ? null : e.id))} className="flex-1 min-w-0 flex items-center gap-3 text-left min-h-12">
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-gray-900">{e.note || e.category || 'Без нотатки'}</span>
                      <span className="block truncate text-xs text-gray-500">{dayLabel(e.day)} · {a?.name ?? 'рахунок не обрано'}</span>
                    </span>
                    <span className="font-semibold text-gray-900 whitespace-nowrap">{e.type === 'income' ? '+' : '−'}{money(e.amount, e.currency)}</span>
                  </button>
                </div>
                {failed[e.id] && <p role="alert" className="text-sm text-red-600 py-1">{failed[e.id]}</p>}
                {open === e.id && (
                  <div className="flex flex-col gap-3 pt-2 pb-2">
                    <div>
                      <label className={label} htmlFor={`a-${e.id}`}>Рахунок</label>
                      <select id={`a-${e.id}`} value={l.account} onChange={x => pick(e, x.target.value)} className={field}>
                        <option value="">Обери рахунок</option>
                        {refs.accounts.map(x => <option key={x.id} value={x.id}>{x.name} ({money(x.balance, x.currency)})</option>)}
                      </select>
                    </div>
                    {other && (
                      <div>
                        <label className={label} htmlFor={`s-${e.id}`}>Сума на рахунку, {a.currency} (за курсом НБУ, можна змінити)</label>
                        <input id={`s-${e.id}`} inputMode="decimal" value={l.amount} onChange={x => set(e.id, { amount: x.target.value.replace(/[^\d.,\s]/g, '') })} className={field} />
                      </div>
                    )}
                    <div>
                      <label className={label} htmlFor={`c-${e.id}`}>Категорія в CRM</label>
                      <select id={`c-${e.id}`} value={l.category} onChange={x => set(e.id, { category: x.target.value })} className={field}>
                        <option value="">Без категорії</option>
                        {refs.categories.filter(c => c.type === e.type).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor={`p-${e.id}`}>Проєкт</label>
                      <select id={`p-${e.id}`} value={l.project} onChange={x => set(e.id, { project: x.target.value })} className={field}>
                        <option value="">Без проєкту</option>
                        {refs.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Sheet>
  )
}
