'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { finishedEntries } from '@/lib/timeEntries'

// What one member's tracked hours of a month went on: projects → tasks →
// subtasks. Opened under their row in Зарплата; loaded only when opened.

interface Entry { task_id: string; subtask_id?: string | null; duration_seconds: number | null; started_at: string }
interface Sub { id: string; title: string; seconds: number }
interface Task { id: string; title: string; seconds: number; days: Set<string>; first: Date; last: Date; subs: Sub[] }
interface Group { id: string | null; name: string; seconds: number; tasks: Task[] }

const CHUNK = 100

function fmt(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h === 0) return m === 0 && seconds > 0 ? '<1хв' : `${m}хв`
  return m === 0 ? `${h}г` : `${h}г ${m}хв`
}
const day = (d: Date) => d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })
const daysWord = (n: number) => {
  const a = n % 10, b = n % 100
  return a === 1 && b !== 11 ? 'день' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'дні' : 'днів'
}

async function byIds<T>(table: string, columns: string, ids: string[]): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await supabase.from(table).select(columns).in('id', ids.slice(i, i + CHUNK))
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
  }
  return out
}

async function load(memberId: string, from: string, to: string): Promise<Group[]> {
  const entries = await finishedEntries<Entry>('*', from, to, memberId)
  const uniq = (ids: (string | null | undefined)[]) => [...new Set(ids.filter((x): x is string => !!x))]
  const [taskRows, subRows] = await Promise.all([
    byIds<{ id: string; title: string; finance_project_id: string | null }>('pm_tasks', 'id, title, finance_project_id', uniq(entries.map(e => e.task_id))),
    byIds<{ id: string; title: string }>('pm_subtasks', 'id, title', uniq(entries.map(e => e.subtask_id))),
  ])
  const projRows = await byIds<{ id: string; name: string }>('projects', 'id, name', uniq(taskRows.map(t => t.finance_project_id)))
  const taskOf = new Map(taskRows.map(t => [t.id, t]))
  const subOf = new Map(subRows.map(s => [s.id, s.title]))
  const projOf = new Map(projRows.map(p => [p.id, p.name]))

  const groups = new Map<string, Group>()
  const tasks = new Map<string, Task>()
  for (const e of entries) {
    const sec = e.duration_seconds ?? 0
    if (sec <= 0) continue
    const at = new Date(e.started_at)
    const info = taskOf.get(e.task_id)
    const pid = info?.finance_project_id ?? null
    let g = groups.get(pid ?? '')
    if (!g) groups.set(pid ?? '', g = { id: pid, name: pid ? projOf.get(pid) ?? 'Невідомий проєкт' : 'Без проєкту', seconds: 0, tasks: [] })
    let t = tasks.get(e.task_id)
    if (!t) {
      tasks.set(e.task_id, t = { id: e.task_id, title: info?.title ?? 'Невідома задача', seconds: 0, days: new Set(), first: at, last: at, subs: [] })
      g.tasks.push(t)
    }
    g.seconds += sec
    t.seconds += sec
    t.days.add(at.toDateString())
    t.last = at   // entries come in time order
    const subTitle = e.subtask_id ? subOf.get(e.subtask_id) : null
    if (e.subtask_id && subTitle) {
      const s = t.subs.find(x => x.id === e.subtask_id)
      if (s) s.seconds += sec
      else t.subs.push({ id: e.subtask_id, title: subTitle, seconds: sec })
    }
  }
  const desc = (a: { seconds: number }, b: { seconds: number }) => b.seconds - a.seconds
  const list = [...groups.values()].sort(desc)
  for (const g of list) { g.tasks.sort(desc); for (const t of g.tasks) t.subs.sort(desc) }
  return list
}

export default function MemberHours({ memberId, from, to, paidSeconds }: {
  memberId: string
  from: string
  to: string
  paidSeconds?: number   // what the paid salary was counted from
}) {
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    load(memberId, from, to)
      .then(g => { if (alive) setGroups(g) })
      .catch(e => { if (alive) setError((e as Error).message) })
    return () => { alive = false }
  }, [memberId, from, to])

  if (error) return <p className="text-xs text-red-500 py-2">Не вдалося завантажити години: {error}</p>
  if (!groups) return <p className="text-xs text-gray-400 py-2">Завантаження...</p>
  const total = groups.reduce((s, g) => s + g.seconds, 0)
  if (total === 0) return <p className="text-xs text-gray-400 py-2">За цей місяць у трекері немає годин</p>

  return (
    <div className="flex flex-col gap-3">
      {paidSeconds != null && Math.abs(paidSeconds - total) >= 60 && (
        <p className="text-xs text-amber-700">Виплачено за {fmt(paidSeconds)}, а в трекері зараз {fmt(total)}: години змінились після підтвердження.</p>
      )}
      {groups.map(g => {
        const share = Math.round((g.seconds / total) * 100)
        return (
          <section key={g.id ?? 'none'} className="bg-white border border-gray-100 rounded-xl px-4 py-3">
            <div className="flex items-baseline gap-3">
              {g.id
                ? <Link href={`/board/${g.id}`} className="text-sm font-semibold text-gray-900 hover:text-teal-600 min-w-0 break-words">{g.name}</Link>
                : <span className="text-sm font-semibold text-gray-900">{g.name}</span>}
              <span className="ml-auto text-xs text-gray-400 tabular-nums">{share}%</span>
              <span className="text-sm font-semibold text-gray-900 tabular-nums whitespace-nowrap">{fmt(g.seconds)}</span>
            </div>
            <div className="h-1 bg-gray-100 rounded-full mt-2 mb-1 overflow-hidden">
              <div className="h-full bg-teal-500 rounded-full" style={{ width: `${Math.max(share, 1)}%` }} />
            </div>
            <ul className="divide-y divide-gray-50">
              {g.tasks.map(t => (
                <li key={t.id} className="py-2">
                  <div className="flex items-baseline gap-3 text-xs">
                    <span className="text-gray-700 min-w-0 break-words">{t.title}</span>
                    <span className="ml-auto text-gray-400 whitespace-nowrap">
                      {t.days.size === 1 ? day(t.first) : `${day(t.first)} – ${day(t.last)} · ${t.days.size} ${daysWord(t.days.size)}`}
                    </span>
                    <span className="text-gray-800 font-medium tabular-nums whitespace-nowrap w-16 text-right">{fmt(t.seconds)}</span>
                  </div>
                  {t.subs.map(s => (
                    <div key={s.id} className="flex items-baseline gap-3 text-[11px] text-gray-400 pl-4 mt-1">
                      <span className="min-w-0 break-words">{s.title}</span>
                      <span className="ml-auto tabular-nums whitespace-nowrap w-16 text-right">{fmt(s.seconds)}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
