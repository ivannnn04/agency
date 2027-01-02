'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

// One tap → speak → the text comes back. The browser's own recognition is used
// where it works; elsewhere (an app on the iPhone home screen, Arc, Brave) the
// sound is recorded and turned into text on our server.

interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error?: string }) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

const MODE = 'gudrix:voiceMode'   // shared with the voice control in the top bar
const BLOCKED = ['network', 'service-not-allowed', 'language-not-supported']
const MAX_MS = 60_000

function builtIn(): (new () => Recognition) | null {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true
  try { if (localStorage.getItem(MODE) === 'recorder') return null } catch { /* storage blocked */ }
  return standalone ? null : w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function useVoice(onText: (text: string) => void, onError: (text: string) => void) {
  const [state, setState] = useState<'idle' | 'listening' | 'reading'>('idle')
  const [heard, setHeard] = useState('')
  const stopRef = useRef<(() => void) | null>(null)
  const killRef = useRef<(() => void) | null>(null)
  const cb = useRef({ onText, onError })
  useEffect(() => { cb.current = { onText, onError } })
  useEffect(() => () => killRef.current?.(), [])

  const record = useCallback(async () => {
    setState('listening')
    let stream: MediaStream
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') throw new Error()
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setState('idle')
      cb.current.onError('Немає доступу до мікрофона. Дозволь його для цього сайту в налаштуваннях телефона')
      return
    }
    const type = ['audio/webm;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t))
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
    const parts: Blob[] = []
    const off = () => { clearTimeout(timer); stream.getTracks().forEach(t => t.stop()); stopRef.current = killRef.current = null }
    const stop = () => { if (rec.state !== 'inactive') rec.stop() }
    const timer = setTimeout(stop, MAX_MS)
    rec.ondataavailable = e => { if (e.data.size) parts.push(e.data) }
    rec.onstop = async () => {
      off()
      const blob = new Blob(parts, { type: rec.mimeType || 'audio/webm' })
      if (blob.size < 1500) { setState('idle'); cb.current.onError('Не почув голосу. Спробуй ще раз'); return }
      setState('reading')
      try {
        const form = new FormData()
        form.append('audio', new File([blob], /mp4/.test(blob.type) ? 'voice.mp4' : 'voice.webm', { type: blob.type }))
        const res = await fetch('/api/voice-command/transcribe', { method: 'POST', body: form })
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) throw new Error(data?.error ?? 'Не вдалося розпізнати. Спробуй ще раз')
        if (!data.transcript) throw new Error('Не розчув. Спробуй ще раз')
        cb.current.onText(data.transcript)
      } catch (e) { cb.current.onError((e as Error).message) } finally { setState('idle') }
    }
    stopRef.current = stop
    killRef.current = () => { rec.onstop = null; stop(); off() }
    rec.start()
  }, [])

  const start = useCallback(() => {
    setHeard('')
    const Ctor = builtIn()
    if (!Ctor) { record(); return }
    const rec = new Ctor()
    let text = '', error = ''
    rec.lang = 'uk-UA'
    rec.interimResults = true
    rec.continuous = false
    rec.onresult = e => {
      text = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript).join(' ').replace(/\s+/g, ' ').trim()
      setHeard(text)
    }
    rec.onerror = e => { error = e?.error ?? 'unknown' }
    rec.onend = () => {
      stopRef.current = killRef.current = null
      if (!text && BLOCKED.includes(error)) {
        try { localStorage.setItem(MODE, 'recorder') } catch { /* storage blocked */ }
        record()
        return
      }
      setState('idle')
      if (text) cb.current.onText(text)
      else if (error !== 'aborted') {
        cb.current.onError(error === 'not-allowed'
          ? 'Немає доступу до мікрофона. Дозволь його для цього сайту в налаштуваннях'
          : 'Не почув голосу. Спробуй ще раз')
      }
    }
    stopRef.current = () => rec.stop()
    killRef.current = () => { rec.onend = null; rec.abort() }
    setState('listening')
    try { rec.start() } catch { rec.onend = null; record() }
  }, [record])

  const stop = useCallback(() => stopRef.current?.(), [])
  return { state, heard, start, stop }
}
