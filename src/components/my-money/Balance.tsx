'use client'

import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import type { MyAccount, Scope } from '@/lib/myMoney'
import type { Currency } from '@/types'
import { about, money, type Convert, type Loaded } from './client'

// «Мої гроші»: how much there is right now. The owner's own accounts are kept
// here; the business ones are the live balances of the common app.
export default function Balance({ mine, business, filter, currency, convert, onAdd, onEdit }: {
  mine: Loaded['mine']
  business: Loaded['business']
  filter: 'all' | Scope
  currency: Currency
  convert: Convert
  onAdd: () => void
  onEdit: (a: MyAccount) => void
}) {
  const [open, setOpen] = useState<Record<Scope, boolean>>({ personal: false, business: false })
  const sum = (list: { balance: number; currency: Currency }[]) => list.reduce((s, a) => s + convert(Number(a.balance), a.currency, currency), 0)
  const own = sum(mine ?? []), biz = sum(business)
  const total = filter === 'personal' ? own : filter === 'business' ? biz : own + biz
  const title = filter === 'personal' ? 'Мої особисті гроші' : filter === 'business' ? 'Гроші бізнесу' : 'Мої гроші'

  const groups = ([
    ['personal', 'Особисті', own, mine ?? []],
    ['business', 'Бізнес', biz, business],
  ] as [Scope, string, number, (MyAccount | Loaded['business'][number])[]][]).filter(([k]) => filter === 'all' || filter === k)

  return (
    <section aria-label={title} className="on-dark bg-[#00140c] text-white rounded-2xl px-4 pt-4 pb-2 mb-4">
      <p className="text-sm text-white/70">{title}</p>
      <p className="text-4xl font-semibold tracking-tight tabular-nums mt-0.5 mb-2">{about(total, currency)}</p>

      {groups.map(([key, name, value, list]) => {
        // One kind of money chosen: nothing to fold
        const shown = open[key] || filter !== 'all'
        return (
          <div key={key} className="border-t border-white/10">
            {filter === 'all' && (
              <button type="button" aria-expanded={shown} onClick={() => setOpen(o => ({ ...o, [key]: !o[key] }))} className="w-full h-12 flex items-center gap-2 text-left">
                <span className="flex-1">{name}</span>
                <span className="font-medium tabular-nums">{about(value, currency)}</span>
                <ChevronDown size={18} className={`text-white/70 transition-transform ${shown ? 'rotate-180' : ''}`} />
              </button>
            )}
            {shown && (
              <ul className="pb-2">
                {list.map(a => {
                  const row = (
                    <>
                      <span className="flex-1 min-w-0 truncate text-white/80">{a.name}</span>
                      <span className="tabular-nums whitespace-nowrap">{money(Number(a.balance), a.currency)}</span>
                    </>
                  )
                  const box = 'w-full min-h-11 flex items-center gap-3 text-sm text-left'
                  return (
                    <li key={a.id}>
                      {key === 'personal'
                        ? <button type="button" onClick={() => onEdit(a as MyAccount)} className={`${box} underline-offset-4 hover:underline`}>{row}</button>
                        : <div className={box}>{row}</div>}
                    </li>
                  )
                })}
                {key === 'business' && <li className="text-xs text-white/70 py-1">{list.length ? 'Баланси з CRM, змінюються разом із «Платежами»' : 'У CRM ще немає рахунків'}</li>}
                {key === 'personal' && !mine && <li className="text-sm text-white/80 py-1">Щоб додати рахунки, запусти міграцію supabase/my_accounts_migration.sql у Supabase SQL Editor</li>}
              </ul>
            )}
            {key === 'personal' && mine && (shown || !mine.length) && (
              <button type="button" onClick={onAdd} className="h-11 px-3.5 mb-3 rounded-xl bg-white/10 text-sm font-medium inline-flex items-center gap-1.5"><Plus size={16} /> Додати рахунок або готівку</button>
            )}
          </div>
        )
      })}
    </section>
  )
}
