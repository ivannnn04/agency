'use client'

import { useState } from 'react'
import { Check, Loader2, Trash2 } from 'lucide-react'
import { CURRENCIES, SIGN, dayOf, type MyAccount } from '@/lib/myMoney'
import type { Currency } from '@/types'
import Sheet, { Segmented, field, label } from './Sheet'
import { call, toNumber } from './client'

const NAMES = ['Готівка', 'Картка', 'Заощадження', 'Крипта']

// One of the owner's own accounts: its name and how much is there now
export default function AccountSheet({ account, currency: first, onClose, onSaved }: {
  account: MyAccount | null
  currency: Currency
  onClose: () => void
  onSaved: (text: string) => void
}) {
  const was = account ? String(account.balance).replace('.', ',') : ''
  const [id] = useState(() => account?.id ?? crypto.randomUUID())
  const [name, setName] = useState(account?.name ?? '')
  const [currency, setCurrency] = useState<Currency>(account?.currency ?? first)
  const [balance, setBalance] = useState(was)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState('')

  async function run(body: Record<string, unknown>, done: string) {
    if (busy) return
    setBusy(true); setError('')
    try { await call('POST', '', body); onSaved(done) } catch (e) { setError((e as Error).message); setBusy(false) }
  }
  function save() {
    const n = toNumber(balance.replace('−', '-'))
    if (!name.trim()) { setError('Назви рахунок'); return }
    if (!balance.trim() || isNaN(n)) { setError('Вкажи, скільки там зараз'); return }
    // An untouched balance is not sent: a note saved meanwhile must not be lost
    const counted = !account || balance !== was ? { balance: n, today: dayOf() } : {}
    run({ action: 'account', id, isNew: !account, name, currency, ...counted }, account ? 'Збережено' : 'Рахунок додано')
  }

  return (
    <Sheet title={account ? 'Мій рахунок' : 'Новий рахунок'} onClose={() => { if (!busy) onClose() }} footer={
      <div className="flex gap-2">
        {account && (
          <button type="button" disabled={busy} onClick={() => (sure ? run({ action: 'account-delete', id }, 'Рахунок видалено') : setSure(true))}
            aria-label={sure ? 'Так, видалити' : 'Видалити рахунок'}
            className={`h-12 rounded-xl flex items-center justify-center gap-2 text-sm font-medium ${sure ? 'px-4 bg-red-500 text-white' : 'w-12 bg-gray-100 text-gray-600'}`}>
            <Trash2 size={18} />{sure && 'Так, видалити'}
          </button>
        )}
        <button type="button" onClick={save} disabled={busy} className="flex-1 h-12 rounded-xl bg-teal-500 text-white font-medium flex items-center justify-center gap-2 disabled:opacity-60">
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} Зберегти
        </button>
      </div>
    }>
      <div className="flex flex-col gap-4 pt-1">
        <div>
          <label className={label} htmlFor="ma-name">Назва</label>
          {!account && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {NAMES.map(n => (
                <button key={n} type="button" aria-pressed={name === n} onClick={() => setName(n)}
                  className={`h-10 px-3.5 rounded-full text-sm ${name === n ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-700'}`}>{n}</button>
              ))}
            </div>
          )}
          <input id="ma-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="Наприклад, Mono" className={field} />
        </div>
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <label className={label} htmlFor="ma-balance">Скільки там зараз</label>
            <input id="ma-balance" inputMode="text" autoComplete="off" value={balance} placeholder="0"
              onChange={e => setBalance(e.target.value.replace(/[^\d.,\s\-−]/g, ''))} className={`${field} !h-14 !text-2xl font-semibold`} />
          </div>
          <div>
            <span className={label}>Валюта</span>
            <div className="flex h-14 items-center">
              <Segmented name="Валюта рахунку" value={currency} disabled={!!account} options={CURRENCIES.map(c => [c, SIGN[c]])} onChange={setCurrency} />
            </div>
          </div>
        </div>
        <p className="text-sm text-gray-500">{sure
          ? 'Записи залишаться, зникне лише сам рахунок і його залишок.'
          : 'Далі особисті записи самі змінюватимуть цей залишок. Якщо він розійдеться з реальним, просто впиши правильну суму. Борг пиши з мінусом.'}</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </Sheet>
  )
}
