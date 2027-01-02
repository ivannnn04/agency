import type { Currency } from '@/types'

// Shared by the private finance page and its API route

export type Kind = 'income' | 'expense'
export type Scope = 'personal' | 'business'

export interface Draft {
  id: string
  type: Kind
  scope: Scope
  amount: number
  currency: Currency
  category: string | null
  note: string | null
  day: string          // YYYY-MM-DD
  photos: string[]     // paths in the private bucket
  account_id?: string | null      // one of the owner's own accounts
  account_amount?: number | null  // the sum there, when its currency differs
}

// The owner's own account, card or cash
export interface MyAccount {
  id: string
  name: string
  currency: Currency
  balance: number
  counted_on: string
}

export interface Entry extends Draft {
  transaction_id: string | null
  created_at: string
}

export const CURRENCIES: Currency[] = ['UAH', 'USD', 'EUR']
export const SIGN: Record<Currency, string> = { UAH: '₴', USD: '$', EUR: '€' }

// Starting suggestions; any other category can be typed in and is offered later
export const CATEGORIES: Record<Kind, string[]> = {
  expense: ['Продукти', 'Кафе', 'Транспорт', 'Авто', 'Житло', 'Комуналка', 'Звʼязок', 'Здоровʼя', 'Спорт', 'Одяг', 'Дім', 'Розваги', 'Подорожі', 'Підписки', 'Сімʼя', 'Подарунки', 'Освіта', 'Податки', 'Інше'],
  income: ['Зарплата', 'Дивіденди', 'Проєкт', 'Повернення', 'Подарунок', 'Інше'],
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v > '2000' && v < '2100'
}

export const isPhoto = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(v)

// Local calendar day (not UTC: late evening must still be today)
export function dayOf(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

// Checks the fields that are present; returns an error text for the person
export function readFields(b: Record<string, unknown>): Partial<Draft> | string {
  const out: Partial<Draft> = {}
  if ('type' in b) { if (b.type !== 'income' && b.type !== 'expense') return 'Невідомий тип запису'; out.type = b.type }
  if ('scope' in b) { if (b.scope !== 'personal' && b.scope !== 'business') return 'Невідомий розділ'; out.scope = b.scope }
  if ('amount' in b) {
    const n = Math.round(Number(b.amount) * 100) / 100
    if (!(n > 0 && n < 1e12)) return 'Вкажи суму'
    out.amount = n
  }
  if ('currency' in b) { if (!CURRENCIES.includes(b.currency as Currency)) return 'Невідома валюта'; out.currency = b.currency as Currency }
  if ('category' in b) out.category = text(b.category, 60)
  if ('note' in b) out.note = text(b.note, 1000)
  if ('day' in b) { if (!isDay(b.day)) return 'Неправильна дата'; out.day = b.day }
  if ('photos' in b) {
    if (!Array.isArray(b.photos) || b.photos.length > 10 || !b.photos.every(isPhoto)) return 'Неправильне фото'
    out.photos = b.photos
  }
  if ('account_id' in b) {
    if (b.account_id !== null && !isId(b.account_id)) return 'Рахунок не знайдено'
    out.account_id = b.account_id
  }
  if ('account_amount' in b) {
    const n = b.account_amount === null ? null : Math.round(Number(b.account_amount) * 100) / 100
    if (n !== null && !(n > 0 && n < 1e12)) return 'Вкажи суму на рахунку'
    out.account_amount = n
  }
  return out
}

// ── Reading a note without AI ────────────────────────────────────────────────
// The backup for when the AI is not available: one amount, its currency, a few
// date words; everything else becomes the note.

const MONEY = /(\$|€|₴)?\s*(\d{1,3}(?:[ \u00a0]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(тис(?:яч[а-яі]*|\.)?|к(?![а-яіїєґ])|k(?![a-z]))?\s*(грн\.?|гривень|гривні|гривня|uah|₴|долар[а-яів]*|usd|\$|євро|eur|€)?/giu

function currencyOf(s?: string): Currency | null {
  if (!s) return null
  if (/^(\$|usd|дол)/i.test(s)) return 'USD'
  if (/^(€|eur|євро)/i.test(s)) return 'EUR'
  return 'UAH'
}

export function parseNote(raw: string, base: { today: string; currency: Currency; scope: Scope }): Omit<Draft, 'id' | 'photos'> | null {
  let note = raw.trim()
  let day = base.today
  const ago = /позавчора/i.test(note) ? 2 : /вчора|вчера/i.test(note) ? 1 : 0
  if (ago) day = shiftDay(base.today, -ago)
  note = note.replace(/позавчора|позавчера|вчора|вчера|сьогодні|сегодня/giu, ' ')
  // «iPhone 15 за 900 євро»: the number with a currency wins, then the largest
  const sum = (x: RegExpMatchArray) => Number(x[2].replace(/[ \u00a0]/g, '').replace(',', '.')) * (x[3] ? 1000 : 1)
  const found = [...note.matchAll(MONEY)].filter(x => sum(x) > 0)
  if (!found.length) return null
  const m = found.find(x => x[1] || x[4]) ?? found.reduce((a, b) => (sum(b) > sum(a) ? b : a))
  const amount = sum(m)
  const income = /отрима|надійш|прийшл|дохід|дивіденд|повернули|получил|доход/iu.test(note)
  const rest = (note.slice(0, m.index) + ' ' + note.slice((m.index ?? 0) + m[0].length)).replace(/\s+/g, ' ').replace(/^[\s,.\-–:+]+|[\s,\-–:]+$/g, '').trim()
  return {
    type: income ? 'income' : 'expense',
    scope: base.scope,
    amount: Math.round(amount * 100) / 100,
    currency: currencyOf(m[1]) ?? currencyOf(m[4]) ?? base.currency,
    category: null,
    note: rest ? rest[0].toUpperCase() + rest.slice(1) : null,
    day,
  }
}
