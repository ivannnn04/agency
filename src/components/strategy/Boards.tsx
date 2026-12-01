'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useState } from 'react'
import { Plus, PenTool, ChevronLeft, Trash2, Target, Loader2, Maximize2, Minimize2 } from 'lucide-react'
import { sFetch, useLive } from '@/lib/strategy/client'
import { useStrategy } from './store'
import { Modal, Empty, timeAgo, btnPrimary, InlineText } from './ui'
import { BOARD_TEMPLATES } from './templates'

const BoardCanvas = dynamic(() => import('./BoardCanvas'), {
  ssr: false,
  loading: () => <div className="p-6 text-sm text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Завантажую дошку…</div>,
})

interface BoardMeta { id: string; title: string; initiative_id: string | null; updated_at: string; updated_by: string | null; version: number }

export default function Boards({ openId, onOpened }: { openId?: string; onOpened?: () => void }) {
  const { call, initiatives, person, openInitiative } = useStrategy()
  const [boards, setBoards] = useState<BoardMeta[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [picker, setPicker] = useState<{ initiativeId: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [full, setFull] = useState(false)
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    try { setBoards((await sFetch<{ boards: BoardMeta[] }>('boards')).boards); setErr('') } catch (e) { setErr((e as Error).message) }
  }, [])
  useEffect(() => {
    load()
    if (openId?.startsWith('new')) { setPicker({ initiativeId: openId.split(':')[1] ?? null }); onOpened?.() }
    else if (openId) { setActive(openId); onOpened?.() }
  }, [load, openId, onOpened])
  useLive(['boards'], load)

  async function create(key: string, initiativeId: string | null) {
    setBusy(true)
    try {
      const t = BOARD_TEMPLATES.find(x => x.key === key)!
      const { skeletonToElements } = await import('./BoardCanvas')
      const elements = skeletonToElements(t.build())
      const it = initiatives.find(i => i.id === initiativeId)
      const { board } = await call<{ board: BoardMeta }>('boards', 'POST', {
        title: it ? `${t.key === 'blank' ? 'Дошка' : t.title}: ${it.title}` : t.key === 'blank' ? 'Нова дошка' : t.title,
        elements, initiative_id: initiativeId,
      }, 'boards')
      setPicker(null)
      await load()
      setActive(board.id)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const cur = boards.find(b => b.id === active)
  if (active) {
    const it = cur?.initiative_id ? initiatives.find(i => i.id === cur.initiative_id) : null
    return (
      <div className={full ? 'fixed inset-0 z-50 bg-white flex flex-col' : 'flex flex-col h-full min-h-[600px] rounded-2xl border border-gray-200 bg-white overflow-hidden'}>
        <div className="flex items-center gap-2 px-3 h-12 border-b border-gray-100 flex-shrink-0">
          <button onClick={() => { setActive(null); setFull(false); load() }} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 px-1.5 py-1 rounded-lg hover:bg-gray-100"><ChevronLeft size={16} />Дошки</button>
          {cur && <InlineText value={cur.title} onSave={t => t && call('boards', 'PATCH', { id: cur.id, title: t }, 'boards').then(load)} className="text-sm font-semibold text-gray-900" />}
          <select
            value={cur?.initiative_id ?? ''} onChange={e => cur && call('boards', 'PATCH', { id: cur.id, initiative_id: e.target.value || null }, 'boards').then(load)}
            className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-gray-600 max-w-[200px] focus:outline-none ml-2"
          >
            <option value="">Без ініціативи</option>
            {initiatives.map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
          </select>
          {it && <button onClick={() => openInitiative(it.id)} className="p-1 text-gray-400 hover:text-gray-900" title="Відкрити ініціативу"><Target size={14} /></button>}
          <span className="flex-1" />
          <button onClick={() => setFull(f => !f)} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100" title={full ? 'Згорнути' : 'На весь екран'}>
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button
            onClick={async () => { if (!cur || !confirm(`Видалити дошку «${cur.title}»?`)) return; await call('boards', 'DELETE', { id: cur.id }, 'boards'); setActive(null); setFull(false); load() }}
            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600" title="Видалити"
          ><Trash2 size={15} /></button>
        </div>
        <div className="flex-1 min-h-0"><BoardCanvas key={active} boardId={active} /></div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="text-sm text-gray-500">Брейншторми, схеми, роадмапи. Малюйте разом: зміни зʼявляються в обох.</span>
        <button onClick={() => setPicker({ initiativeId: null })} className={`${btnPrimary} ml-auto`}><Plus size={15} />Дошка</button>
      </div>
      {err && <div className="text-sm text-red-600">{err}</div>}
      {!boards.length ? (
        <Empty icon={<PenTool size={22} />} title="Ще немає дошок" hint="Шаблони: брейншторм, SWOT, ретро, роадмап, OKR-дерево. Стікери, стрілки, малювання від руки, картинки." action={<button onClick={() => setPicker({ initiativeId: null })} className={btnPrimary}><Plus size={15} />Перша дошка</button>} />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {boards.map(b => {
            const it = b.initiative_id ? initiatives.find(i => i.id === b.initiative_id) : null
            return (
              <button key={b.id} onClick={() => setActive(b.id)} className="text-left rounded-2xl border border-gray-200 bg-white overflow-hidden hover:border-gray-400 transition-colors">
                <div className="h-28 bg-gray-50 flex items-center justify-center" style={{ backgroundImage: 'radial-gradient(circle, rgba(148,163,184,.35) 1px, transparent 1px)', backgroundSize: '14px 14px' }}>
                  <PenTool size={24} className="text-gray-300" />
                </div>
                <div className="p-3">
                  <div className="text-sm font-medium text-gray-900 truncate">{b.title}</div>
                  <div className="text-[11px] text-gray-400 mt-0.5 truncate">
                    {timeAgo(b.updated_at)}{person(b.updated_by) ? ` · ${person(b.updated_by)!.name.split(' ')[0]}` : ''}{it ? ` · ${it.title}` : ''}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      )}
      {picker && (
        <Modal title="Нова дошка" onClose={() => setPicker(null)} wide>
          <div className="grid sm:grid-cols-3 gap-2">
            {BOARD_TEMPLATES.map(t => (
              <button key={t.key} disabled={busy} onClick={() => create(t.key, picker.initiativeId)} className="text-left rounded-xl border border-gray-200 p-3 hover:border-gray-900 transition-colors disabled:opacity-50">
                <div className="text-sm font-medium text-gray-900">{t.title}</div>
                <div className="text-xs text-gray-500 mt-0.5">{t.hint}</div>
              </button>
            ))}
          </div>
          {busy && <div className="text-sm text-gray-500 mt-3 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Створюю…</div>}
        </Modal>
      )}
    </div>
  )
}
