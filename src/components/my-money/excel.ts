import type { Entry, MyAccount, Scope } from '@/lib/myMoney'
import type { Currency } from '@/types'
import type { Convert } from './client'

export interface ExportData {
  entries: Entry[]
  mine: MyAccount[] | null
  business: { name: string; currency: Currency; balance: number }[]
  payments: {
    day: string; type: string; amount: number; currency: Currency; to_amount: number | null; to_currency: Currency | null
    comment: string; account: string; to_account: string; category: string; project: string; counterparty: string
  }[]
}

type Cell = string | number | { day: string } | { money: number }
const KIND: Record<string, string> = { income: 'Дохід', expense: 'Витрата', transfer: 'Переказ' }

export function pick(d: ExportData, filter: 'all' | Scope): Entry[] {
  return d.entries.filter(e => filter === 'all' || e.scope === filter)
}

// The workbook: notes, totals, the CRM payments and what is on the accounts now.
// Dates and sums are real Excel dates and numbers, so they sort and add up.
export async function workbook(d: ExportData, o: {
  from: string; to: string; filter: 'all' | Scope; payments: boolean; currency: Currency; convert: Convert; rateDay: string
}): Promise<Blob> {
  const XLSX = await import('xlsx')
  const round = (n: number) => Math.round(n * 100) / 100
  const book = XLSX.utils.book_new()

  function sheet(name: string, widths: number[], rows: Cell[][], filterRow = true) {
    const ws: Record<string, unknown> = {}
    rows.forEach((row, r) => row.forEach((v, c) => {
      ws[XLSX.utils.encode_cell({ r, c })] =
        typeof v === 'string' ? { t: 's', v }
        : typeof v === 'number' ? { t: 'n', v }
        : 'day' in v ? { t: 'n', v: Date.parse(`${v.day}T00:00:00Z`) / 86400000 + 25569, z: 'dd.mm.yyyy' }
        : { t: 'n', v: round(v.money), z: '#,##0.00' }
    }))
    const last = { r: rows.length - 1, c: widths.length - 1 }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: last })
    ws['!cols'] = widths.map(wch => ({ wch }))
    if (filterRow && rows.length > 1) ws['!autofilter'] = { ref: ws['!ref'] }
    XLSX.utils.book_append_sheet(book, ws, name)
  }

  const cur = o.currency
  const entries = pick(d, o.filter)
  const own = new Map((d.mine ?? []).map(a => [a.id, a.name]))
  const inCur = (e: { amount: number; currency: Currency }) => o.convert(Number(e.amount), e.currency, cur)

  sheet('Записи', [12, 10, 12, 18, 40, 14, 9, 14, 18, 10, 7], [
    ['Дата', 'Тип', 'Чиї гроші', 'Категорія', 'Нотатка', 'Сума', 'Валюта', `Сума, ${cur}`, 'Мій рахунок', 'У CRM', 'Фото'],
    ...entries.map((e): Cell[] => [
      { day: e.day }, KIND[e.type], e.scope === 'business' ? 'Бізнес' : 'Особисті', e.category ?? '', e.note ?? '',
      { money: Number(e.amount) }, e.currency, { money: inCur(e) }, own.get(e.account_id ?? '') ?? '', e.transaction_id ? 'Так' : '', e.photos.length || '',
    ]),
  ])

  const total = (t: string) => entries.filter(e => e.type === t).reduce((s, e) => s + inCur(e), 0)
  const cats = (t: string) => {
    const m = new Map<string, number>()
    for (const e of entries) if (e.type === t) m.set(e.category ?? 'Без категорії', (m.get(e.category ?? 'Без категорії') ?? 0) + inCur(e))
    return [...m].sort((a, b) => b[1] - a[1]).map(([name, v]): Cell[] => [name, { money: v }])
  }
  const months = new Map<string, { income: number; expense: number }>()
  for (const e of entries) {
    const k = e.day.slice(0, 7), m = months.get(k) ?? { income: 0, expense: 0 }
    m[e.type] += inCur(e); months.set(k, m)
  }
  sheet('Підсумок', [30, 16, 16, 16], [
    ['Період', { day: o.from }, { day: o.to }],
    ['Валюта', cur],
    ['Курс', o.rateDay ? `НБУ на ${o.rateDay}, для всіх дат` : 'Приблизний'],
    [],
    ['Доходи', { money: total('income') }],
    ['Витрати', { money: total('expense') }],
    ['Різниця', { money: total('income') - total('expense') }],
    [],
    ['Витрати за категоріями'], ...cats('expense'),
    [],
    ['Доходи за категоріями'], ...cats('income'),
    [],
    ['Місяць', 'Доходи', 'Витрати', 'Різниця'],
    ...[...months].sort().map(([k, m]): Cell[] => [`${k.slice(5)}.${k.slice(0, 4)}`, { money: m.income }, { money: m.expense }, { money: m.income - m.expense }]),
  ], false)

  if (o.payments) {
    sheet('Платежі CRM', [12, 10, 14, 9, 14, 20, 20, 20, 22, 22, 40], [
      ['Дата', 'Тип', 'Сума', 'Валюта', `Сума, ${cur}`, 'Рахунок', 'На рахунок', 'Категорія', 'Проєкт', 'Контрагент', 'Коментар'],
      ...d.payments.map((t): Cell[] => [
        { day: t.day }, KIND[t.type] ?? t.type, { money: t.amount }, t.currency, { money: inCur(t) }, t.account, t.to_account, t.category, t.project, t.counterparty, t.comment,
      ]),
    ])
  }

  const accounts = [
    ...(o.filter === 'business' ? [] : (d.mine ?? []).map(a => ({ ...a, whose: 'Особисті' }))),
    ...(o.filter === 'personal' ? [] : d.business.map(a => ({ ...a, whose: 'Бізнес' }))),
  ]
  sheet('Рахунки зараз', [26, 12, 16, 9, 16], [
    ['Рахунок', 'Чиї гроші', 'Залишок', 'Валюта', `Залишок, ${cur}`],
    ...accounts.map((a): Cell[] => [a.name, a.whose, { money: Number(a.balance) }, a.currency, { money: o.convert(Number(a.balance), a.currency, cur) }]),
    ['Разом', '', '', '', { money: accounts.reduce((s, a) => s + o.convert(Number(a.balance), a.currency, cur), 0) }],
  ], false)

  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
