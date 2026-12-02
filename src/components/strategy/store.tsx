'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { sFetch, useLive, announce, type Topic } from '@/lib/strategy/client'
import { STATUSES } from '@/lib/strategy/shared'
import type { Person } from './ui'

export interface Initiative {
  id: string
  title: string
  description_text: string | null
  status: 'idea' | 'plan' | 'doing' | 'review' | 'done'
  priority: 'low' | 'medium' | 'high' | 'critical'
  owner: string | null
  start_date: string | null
  due_date: string | null
  kr_id: string | null
  color: string | null
  tags: string[]
  sort: number
  created_at: string
  updated_at: string
  checklist_total: number
  checklist_done: number
  links: number
  messages: number
  docs: number
  boards: number
}
export interface Objective { id: string; title: string; description: string | null; quarter: string; owner: string | null; color: string | null; sort: number }
export interface KeyResult {
  id: string; objective_id: string; title: string; start_value: number; target_value: number; current_value: number
  unit: string; owner: string | null; confidence: number | null; sort: number; updated_at: string
}
export interface Checkin { id: string; kr_id: string; value: number; confidence: number | null; note: string | null; author: string | null; created_at: string }
export interface Kpi { id: string; title: string; unit: string; target: number | null; direction: 'up' | 'down'; period: 'week' | 'month'; owner: string | null; sort: number }
export interface Tag { id: string; name: string; color: string; sort: number }
export interface KpiValue { id: string; kpi_id: string; period_start: string; value: number; note: string | null }

interface Me extends Person { isAdmin: boolean }

interface Store {
  me: Me | null
  people: Person[]
  person: (key: string | null | undefined) => Person | undefined
  unreadChat: number
  initiatives: Initiative[]
  okr: { objectives: Objective[]; key_results: KeyResult[]; checkins: Checkin[]; quarters: string[] }
  kpis: { kpis: Kpi[]; values: KpiValue[] }
  tags: Tag[]
  tagOf: (id: string) => Tag | undefined
  // a task's colour: its first tag, else its own colour, else its status
  colorFor: (x: { tags?: string[] | null; color?: string | null; status?: string | null }) => string
  error: string
  loading: boolean
  reload: (what?: ('me' | 'initiatives' | 'okr' | 'kpi' | 'tags')[]) => Promise<void>
  // writes + live signal to the other people
  call: <T = unknown>(path: string, method: string, body?: unknown, topic?: Topic) => Promise<T>
  openInitiative: (id: string | null) => void
  openedInitiative: string | null
  goto: (tab: Tab, opts?: { docId?: string; boardId?: string }) => void
}

export type Tab = 'overview' | 'okr' | 'kpi' | 'initiatives' | 'calendar' | 'chat' | 'docs' | 'boards' | 'access'

const Ctx = createContext<Store | null>(null)
export const useStrategy = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('useStrategy outside StrategyProvider')
  return c
}

export function StrategyProvider({ children, goto }: { children: React.ReactNode; goto: Store['goto'] }) {
  const [me, setMe] = useState<Me | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [unreadChat, setUnread] = useState(0)
  const [initiatives, setInitiatives] = useState<Initiative[]>([])
  const [okr, setOkr] = useState<Store['okr']>({ objectives: [], key_results: [], checkins: [], quarters: [] })
  const [kpis, setKpis] = useState<Store['kpis']>({ kpis: [], values: [] })
  const [tags, setTags] = useState<Tag[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [openedInitiative, openInitiative] = useState<string | null>(null)

  const reload = useCallback(async (what: ('me' | 'initiatives' | 'okr' | 'kpi' | 'tags')[] = ['me', 'initiatives', 'okr', 'kpi', 'tags']) => {
    try {
      await Promise.all([
        what.includes('me') && sFetch<{ me: Me; people: Person[]; unreadChat: number }>('me').then(d => { setMe(d.me); setPeople(d.people); setUnread(d.unreadChat) }),
        what.includes('initiatives') && sFetch<{ initiatives: Initiative[] }>('initiatives').then(d => setInitiatives(d.initiatives)),
        what.includes('okr') && sFetch<Store['okr']>('okr').then(setOkr),
        what.includes('kpi') && sFetch<Store['kpis']>('kpis').then(setKpis),
        // tags arrived with a later migration: without them the rest still works
        what.includes('tags') && sFetch<{ tags: Tag[] }>('tags').then(d => setTags(d.tags)).catch(() => setTags([])),
      ])
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { reload() }, [reload])
  useLive(['initiatives'], () => reload(['initiatives']))
  useLive(['okr'], () => reload(['okr']))
  useLive(['kpi'], () => reload(['kpi']))
  useLive(['tags'], () => reload(['tags', 'initiatives']))
  useLive(['chat'], () => reload(['me']), 60_000)

  const call = useCallback(async <T,>(path: string, method: string, body?: unknown, topic?: Topic) => {
    const r = await sFetch<T>(path, { method, body: body ?? {} })
    if (topic) announce(topic)
    return r
  }, [])

  const person = useCallback((key: string | null | undefined) => people.find(p => p.key === key), [people])
  const tagOf = useCallback((id: string) => tags.find(t => t.id === id), [tags])
  const colorFor = useCallback((x: { tags?: string[] | null; color?: string | null; status?: string | null }) => {
    const t = (x.tags ?? []).map(id => tags.find(tg => tg.id === id)).find(Boolean)
    return t?.color || x.color || STATUSES.find(st => st.key === x.status)?.color || '#64748b'
  }, [tags])

  return (
    <Ctx.Provider value={{ me, people, person, unreadChat, initiatives, okr, kpis, tags, tagOf, colorFor, error, loading, reload, call, openInitiative, openedInitiative, goto }}>
      {children}
    </Ctx.Provider>
  )
}
