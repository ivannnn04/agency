// Shared by the server routes and the pages of «Стратегія».

export interface BoardElement {
  id: string
  version: number
  versionNonce: number
  isDeleted?: boolean
  fileId?: string | null
  [k: string]: unknown
}

// Two copies of a board: for every element keep the newer edit. Same rule as
// Excalidraw's own collaboration: higher version wins; on a tie the lower
// versionNonce wins, so both sides end up with the same picture.
export function mergeElements<T extends BoardElement>(stored: T[], incoming: T[]): T[] {
  const byId = new Map<string, T>()
  const order: string[] = []
  for (const e of stored ?? []) { if (e?.id) { byId.set(e.id, e); order.push(e.id) } }
  for (const e of incoming ?? []) {
    if (!e?.id) continue
    const cur = byId.get(e.id)
    if (!cur) { byId.set(e.id, e); order.push(e.id); continue }
    if (e.version > cur.version || (e.version === cur.version && e.versionNonce < cur.versionNonce)) byId.set(e.id, e)
  }
  return order.map(id => byId.get(id)!).filter(Boolean)
}

// What a link is, for the icon and the default title
export function linkKind(url: string): { key: string; label: string } {
  const u = url.toLowerCase()
  if (u.includes('docs.google.com/spreadsheets')) return { key: 'sheet', label: 'Google Таблиця' }
  if (u.includes('docs.google.com/document')) return { key: 'gdoc', label: 'Google Документ' }
  if (u.includes('docs.google.com/presentation')) return { key: 'slides', label: 'Google Презентація' }
  if (u.includes('docs.google.com/forms')) return { key: 'form', label: 'Google Форма' }
  if (u.includes('drive.google.com')) return { key: 'drive', label: 'Google Диск' }
  if (u.includes('figma.com')) return { key: 'figma', label: 'Figma' }
  if (u.includes('notion.so') || u.includes('notion.site')) return { key: 'notion', label: 'Notion' }
  if (u.includes('miro.com')) return { key: 'miro', label: 'Miro' }
  if (u.includes('loom.com')) return { key: 'loom', label: 'Loom' }
  if (u.includes('dribbble.com') || u.includes('behance.net')) return { key: 'portfolio', label: 'Портфоліо' }
  return { key: 'link', label: 'Посилання' }
}

export const STATUSES = [
  { key: 'idea', label: 'Ідеї', short: 'Ідея', color: '#a855f7' },
  { key: 'plan', label: 'Плануємо', short: 'План', color: '#3b82f6' },
  { key: 'doing', label: 'В роботі', short: 'В роботі', color: '#f59e0b' },
  { key: 'review', label: 'Перевіряємо', short: 'Перевірка', color: '#ec4899' },
  { key: 'done', label: 'Готово', short: 'Готово', color: '#10b981' },
] as const
export type Status = typeof STATUSES[number]['key']

export const PRIORITIES = [
  { key: 'critical', label: 'Критично', color: '#ef4444' },
  { key: 'high', label: 'Високий', color: '#f97316' },
  { key: 'medium', label: 'Середній', color: '#64748b' },
  { key: 'low', label: 'Низький', color: '#94a3b8' },
] as const
export type Priority = typeof PRIORITIES[number]['key']

export function quarterOf(d = new Date()) {
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`
}
export function shiftQuarter(q: string, by: number) {
  const m = /^(\d{4})-Q([1-4])$/.exec(q)
  if (!m) return quarterOf()
  const i = Number(m[1]) * 4 + Number(m[2]) - 1 + by
  return `${Math.floor(i / 4)}-Q${(i % 4) + 1}`
}
export function quarterRange(q: string) {
  const m = /^(\d{4})-Q([1-4])$/.exec(q)
  const y = m ? Number(m[1]) : new Date().getFullYear()
  const n = m ? Number(m[2]) : 1
  return { start: new Date(y, (n - 1) * 3, 1), end: new Date(y, n * 3, 0) }
}
export const quarterLabel = (q: string) => q.replace('-', ' · ')

// Progress of a key result, 0…1 (works both ways: up or down to the target)
export function krProgress(kr: { start_value: number; target_value: number; current_value: number }) {
  const span = Number(kr.target_value) - Number(kr.start_value)
  if (!span) return Number(kr.current_value) === Number(kr.target_value) ? 1 : 0
  return Math.max(0, Math.min(1, (Number(kr.current_value) - Number(kr.start_value)) / span))
}

// Expected progress today inside the quarter, to colour "behind / on track"
export function quarterElapsed(q: string, today = new Date()) {
  const { start, end } = quarterRange(q)
  const total = end.getTime() - start.getTime() + 86400_000
  return Math.max(0, Math.min(1, (today.getTime() - start.getTime()) / total))
}

export const fmtNum = (n: number | null | undefined, unit = '') => {
  if (n == null || !Number.isFinite(Number(n))) return '—'
  const v = Number(n)
  const s = Math.abs(v) >= 1000 ? v.toLocaleString('uk-UA', { maximumFractionDigits: 0 }) : v.toLocaleString('uk-UA', { maximumFractionDigits: 2 })
  if (!unit) return s
  return ['$', '€', '£', '₴'].includes(unit) ? `${unit}${s}` : `${s} ${unit}`
}
