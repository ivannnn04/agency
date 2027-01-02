import { supabase } from '@/lib/supabase'
import { CURRENCIES, SIGN, dayOf, type Draft, type Entry, type Kind, type Scope } from '@/lib/myMoney'
import type { Currency } from '@/types'

export class SetupError extends Error {}

export async function call<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', query = '', body?: unknown): Promise<T> {
  const res = await fetch(`/api/my-money${query}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('Немає звʼязку. Спробуй ще раз') })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) {
    if (data?.setup) throw new SetupError(data.error)
    throw new Error(data?.error ?? 'Не вдалося. Онови сторінку і спробуй ще раз')
  }
  return data as T
}

export interface Loaded {
  entries: Entry[]
  waiting: Entry[]
  used: { type: Kind; scope: Scope; category: string }[]
  photos: Record<string, string>
}

const plain = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 })
export const money = (n: number, c: Currency) => `${plain.format(n)} ${SIGN[c]}`
export const about = (n: number, c: Currency) => `${whole.format(n)} ${SIGN[c]}`

// «1 200,50» → 1200.5
export const toNumber = (s: string) => Number(s.replace(/[\s\u00a0]/g, '').replace(',', '.'))

export function dayLabel(day: string): string {
  const today = dayOf()
  const y = new Date(); y.setDate(y.getDate() - 1)
  if (day === today) return 'Сьогодні'
  if (day === dayOf(y)) return 'Вчора'
  const d = new Date(`${day}T00:00:00`)
  return d.toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}

const KEY = 'gudrix:myMoneyCurrency'
export function savedCurrency(): Currency {
  try { const c = localStorage.getItem(KEY) as Currency; return CURRENCIES.includes(c) ? c : 'EUR' } catch { return 'EUR' }
}
export function saveCurrency(c: Currency) { try { localStorage.setItem(KEY, c) } catch { /* storage blocked */ } }

export const blank = (scope: Scope, currency: Currency): Draft => ({
  id: crypto.randomUUID(), type: 'expense', scope, amount: 0, currency, category: null, note: null, day: dayOf(), photos: [],
})

// A phone photo is 3–10 MB; a receipt stays readable at a fraction of that
async function shrink(file: File): Promise<Blob> {
  try {
    const img = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const k = Math.min(1, 2000 / Math.max(img.width, img.height))
    const c = document.createElement('canvas')
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    img.close()
    const out = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.82))
    return out && (out.size < file.size || !/jpe?g|png|webp/.test(file.type)) ? out : file
  } catch { return file }
}

export async function uploadPhoto(file: File): Promise<string> {
  const blob = await shrink(file)
  if (blob.size > 20 * 1024 * 1024) throw new Error('Фото завелике: до 20 МБ')
  const ext = blob === file ? (file.name.split('.').pop() ?? '') : 'jpg'
  const up = await call<{ path: string; token: string }>('POST', '', { action: 'upload', ext })
  const { error } = await supabase.storage.from('my-finance').uploadToSignedUrl(up.path, up.token, blob, { contentType: blob.type || 'image/jpeg' })
  if (error) throw new Error('Фото не завантажилось. Спробуй ще раз')
  return up.path
}
