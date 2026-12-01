'use client'

// The whiteboard itself (Excalidraw). Loaded only on the client and only when
// a board is opened: the library is large.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Excalidraw, convertToExcalidrawElements, reconcileElements, getSceneVersion, CaptureUpdateAction, viewportCoordsToSceneCoords,
} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { ExcalidrawImperativeAPI, BinaryFiles, AppState, BinaryFileData } from '@excalidraw/excalidraw/types'
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { StickyNote, Check, Loader2, AlertTriangle } from 'lucide-react'
import { sFetch, useLive, announce } from '@/lib/strategy/client'
import { sticky, STICKY_COLORS, type Skeleton } from './templates'

interface Board {
  id: string
  title: string
  elements: OrderedExcalidrawElement[]
  files: BinaryFiles
  app_state: Partial<AppState>
  version: number
}

type Remote = Parameters<typeof reconcileElements>[1]

const SAVE_AFTER_MS = 1200

export function skeletonToElements(sk: Skeleton[]) {
  return convertToExcalidrawElements(sk as never, { regenerateIds: true }) as unknown as OrderedExcalidrawElement[]
}

export default function BoardCanvas({ boardId }: { boardId: string }) {
  const [board, setBoard] = useState<Board | null>(null)
  const [err, setErr] = useState('')
  const [state, setState] = useState<'saved' | 'saving' | 'error'>('saved')
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  const lastVersion = useRef(-1)          // scene version we last saved or received
  const sentFiles = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef(false)
  const again = useRef(false)
  const [dark, setDark] = useState(false)
  const colorIdx = useRef(0)

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'))
    sFetch<{ board: Board }>(`boards?id=${boardId}`)
      .then(d => {
        setBoard(d.board)
        Object.keys(d.board.files ?? {}).forEach(f => sentFiles.current.add(f))
        lastVersion.current = getSceneVersion(d.board.elements ?? [])
      })
      .catch(e => setErr((e as Error).message))
  }, [boardId])

  // Bring in what the other person drew; keep what is being drawn here
  const pull = useCallback(async () => {
    const a = api.current
    if (!a) return
    const d = await sFetch<{ board: Board }>(`boards?id=${boardId}`)
    const local = a.getSceneElementsIncludingDeleted()
    const merged = reconcileElements(local as OrderedExcalidrawElement[], d.board.elements as unknown as Remote, a.getAppState())
    const have = a.getFiles()
    const missing = Object.values(d.board.files ?? {}).filter(f => !have[f.id]) as BinaryFileData[]
    if (missing.length) a.addFiles(missing)
    Object.keys(d.board.files ?? {}).forEach(f => sentFiles.current.add(f))
    lastVersion.current = getSceneVersion(merged)
    a.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER })
  }, [boardId])
  useLive(t => t === `board:${boardId}`, () => { if (!saving.current) pull().catch(() => {}) }, 45_000)

  const save = useCallback(async () => {
    const a = api.current
    if (!a) return
    if (saving.current) { again.current = true; return }
    saving.current = true
    setState('saving')
    try {
      const elements = a.getSceneElementsIncludingDeleted()
      const files = a.getFiles()
      const fresh: BinaryFiles = {}
      for (const [id, f] of Object.entries(files)) if (!sentFiles.current.has(id)) fresh[id] = f
      const st = a.getAppState()
      const r = await sFetch<{ elements: OrderedExcalidrawElement[]; version: number; fileIds: string[] }>('boards', {
        method: 'PUT', body: { id: boardId, elements, files: fresh, app_state: { viewBackgroundColor: st.viewBackgroundColor, gridSize: st.gridSize } },
      })
      Object.keys(fresh).forEach(f => sentFiles.current.add(f))
      // the server merged in whatever the other person saved meanwhile
      const local = a.getSceneElementsIncludingDeleted()
      const merged = reconcileElements(local as OrderedExcalidrawElement[], r.elements as unknown as Remote, a.getAppState())
      lastVersion.current = getSceneVersion(merged)
      if (getSceneVersion(local) !== lastVersion.current) a.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER })
      if (r.fileIds.some(f => !a.getFiles()[f])) await pull()
      announce(`board:${boardId}`); announce('boards')
      setState('saved')
    } catch (e) {
      setState('error')
      setErr((e as Error).message)
    } finally {
      saving.current = false
      if (again.current) { again.current = false; save() }
    }
  }, [boardId, pull])

  function onChange(elements: readonly OrderedExcalidrawElement[]) {
    const v = getSceneVersion(elements)
    if (v === lastVersion.current) return
    lastVersion.current = v
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(save, SAVE_AFTER_MS)
  }

  // Leaving the board saves at once
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); save() } }, [save])

  function addSticky() {
    const a = api.current
    if (!a) return
    const st = a.getAppState()
    const c = viewportCoordsToSceneCoords({ clientX: st.offsetLeft + st.width / 2, clientY: st.offsetTop + st.height / 2 }, st)
    const color = STICKY_COLORS[colorIdx.current++ % STICKY_COLORS.length]
    const jitter = () => (Math.random() - 0.5) * 60
    const els = skeletonToElements([sticky(c.x - 100 + jitter(), c.y - 70 + jitter(), '', color)])
    a.updateScene({
      elements: [...a.getSceneElementsIncludingDeleted(), ...els],
      appState: { selectedElementIds: { [els[0].id]: true } } as never,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    })
    // back to the board: Enter now starts typing on the new sticky (not
    // another click on this button)
    ;(document.activeElement as HTMLElement | null)?.blur()
    ;(document.querySelector('.excalidraw') as HTMLElement | null)?.focus()
  }

  if (err && !board) return <div className="p-6 text-sm text-red-600">{err}</div>
  if (!board) return <div className="p-6 text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Відкриваю дошку…</div>

  return (
    <div className="relative w-full h-full">
      <Excalidraw
        excalidrawAPI={a => { api.current = a }}
        initialData={{
          elements: board.elements,
          files: board.files,
          appState: { viewBackgroundColor: dark ? '#121212' : '#ffffff', ...(board.app_state ?? {}), currentItemFontFamily: 2 },
          scrollToContent: true,
        }}
        onChange={onChange}
        langCode="uk-UA"
        theme={dark ? 'dark' : 'light'}
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } }}
        renderTopRightUI={() => (
          <div className="flex items-center gap-2">
            <button onClick={addSticky} className="flex items-center gap-1.5 text-xs font-medium bg-[#fff3bf] text-gray-900 rounded-lg px-2.5 py-2 shadow-sm hover:brightness-95" title="Додати стікер у центр">
              <StickyNote size={14} />Стікер
            </button>
            <span className="flex items-center gap-1 text-xs text-gray-500 bg-white/80 rounded-lg px-2 py-2" title={state === 'error' ? err : ''}>
              {state === 'saving' ? <><Loader2 size={12} className="animate-spin" />Зберігаю</> : state === 'error' ? <><AlertTriangle size={12} className="text-red-500" />Не збережено</> : <><Check size={12} />Збережено</>}
            </span>
          </div>
        )}
      />
    </div>
  )
}
