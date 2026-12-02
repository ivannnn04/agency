'use client'

import { useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'

// Browser side of «Стратегія». The admin is recognised by the NextAuth cookie;
// a team member by the Supabase access token sent with every request.

export async function sFetch<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (window.location.pathname.startsWith('/team')) {
    const { data } = await supabase.auth.getSession()
    if (data.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`
  }
  const res = await fetch(`/api/strategy/${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `Помилка ${res.status}`)
  return data as T
}

// Live updates. After a change the page sends a short "what changed" signal on
// a broadcast channel; the others reload that part through the API. The signal
// carries no content, so nothing private travels through it.
export type Topic = 'initiatives' | 'okr' | 'kpi' | 'chat' | 'docs' | 'boards' | 'calendar' | 'tags' | `board:${string}` | `doc:${string}`

type Listener = (topic: Topic, from: string) => void
const listeners = new Set<Listener>()
let channel: ReturnType<typeof supabase.channel> | null = null
const selfId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random())

function ensureChannel() {
  if (channel) return channel
  channel = supabase.channel('gudrix-strategy-space', { config: { broadcast: { self: false } } })
  channel.on('broadcast', { event: 'changed' }, ({ payload }) => {
    const p = payload as { topic?: Topic; from?: string }
    if (p?.topic && p.from !== selfId) listeners.forEach(l => l(p.topic as Topic, p.from ?? ''))
  })
  channel.subscribe()
  return channel
}

export function announce(topic: Topic) {
  ensureChannel().send({ type: 'broadcast', event: 'changed', payload: { topic, from: selfId } }).catch(() => {})
}

// Calls `reload` when someone else changed one of the topics; also every
// `pollMs` as a safety net (a missed signal, a sleeping laptop)
export function useLive(topics: Topic[] | ((t: Topic) => boolean), reload: () => void, pollMs = 30_000) {
  const ref = useRef(reload)
  useEffect(() => { ref.current = reload }, [reload])
  const key = typeof topics === 'function' ? 'fn' : topics.join('|')
  const match = useRef(topics)
  useEffect(() => { match.current = topics })
  useEffect(() => {
    ensureChannel()
    const l: Listener = t => {
      const m = match.current
      if (typeof m === 'function' ? m(t) : m.includes(t)) ref.current()
    }
    listeners.add(l)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') ref.current() }, pollMs)
    const onVis = () => { if (document.visibilityState === 'visible') ref.current() }
    document.addEventListener('visibilitychange', onVis)
    return () => { listeners.delete(l); clearInterval(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [key, pollMs])
}
