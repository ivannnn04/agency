'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, Search, FileText, Trash2, Link2, RefreshCw, Target, ChevronLeft } from 'lucide-react'
import RichDescription from '@/components/RichDescription'
import { sFetch, useLive, announce } from '@/lib/strategy/client'
import { useStrategy } from './store'
import { LinkChip, Modal, Empty, timeAgo, btnPrimary } from './ui'
import { DOC_TEMPLATES } from './templates'

interface DocMeta { id: string; title: string; emoji: string | null; initiative_id: string | null; updated_at: string; updated_by: string | null; content_text?: string }
interface DocFull extends DocMeta { content_html: string | null; content_text: string }

const EMOJIS = ['📄', '🧭', '🎯', '🔁', '🧩', '🗓️', '💡', '📈', '💰', '🚀', '🤝', '⚙️', '📣', '🧪', '🏁']

export default function Docs({ openId, onOpened }: { openId?: string; onOpened?: () => void }) {
  const { call, initiatives, me, person, openInitiative } = useStrategy()
  const [docs, setDocs] = useState<DocMeta[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [full, setFull] = useState<{ doc: DocFull; links: { id: string; url: string; title: string | null }[] } | null>(null)
  const [stale, setStale] = useState(false)
  const [q, setQ] = useState('')
  const [picker, setPicker] = useState(false)
  const [newLink, setNewLink] = useState('')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [saved, setSaved] = useState('')
  const [rev, setRev] = useState(0)   // bumps only when the doc is (re)loaded: remounts the editor
  const lastSaveAt = useRef(0)

  const loadList = useCallback(async () => {
    const d = await sFetch<{ docs: DocMeta[] }>('docs')
    setDocs(d.docs)
    return d.docs
  }, [])
  const loadDoc = useCallback(async (id: string) => {
    const d = await sFetch<{ doc: DocFull; links: { id: string; url: string; title: string | null }[] }>(`docs?id=${id}`)
    setFull(d); setStale(false); setRev(r => r + 1)
  }, [])

  useEffect(() => {
    loadList().then(list => {
      if (openId === 'new') { setPicker(true); onOpened?.() }
      else if (openId) { setActive(openId); onOpened?.() }
      else if (list[0] && window.innerWidth >= 768) setActive(list[0].id)
    })
  }, [loadList, openId, onOpened])
  useEffect(() => { if (active) loadDoc(active); else setFull(null) }, [active, loadDoc])

  useLive(['docs'], loadList)
  // Someone else saved the open doc: offer to reload instead of overwriting
  useLive(t => t === `doc:${active}`, async () => {
    if (!active || Date.now() - lastSaveAt.current < 1500) return
    const d = await sFetch<{ doc: DocFull }>(`docs?id=${active}`)
    if (full && d.doc.updated_at !== full.doc.updated_at && d.doc.updated_by !== me?.key) setStale(true)
  })

  async function create(t: typeof DOC_TEMPLATES[number]) {
    const { doc } = await call<{ doc: DocMeta }>('docs', 'POST', { title: t.key === 'blank' ? 'Без назви' : t.title, emoji: t.emoji, content_html: t.html }, 'docs')
    setPicker(false)
    await loadList()
    setActive(doc.id)
  }
  async function patch(fields: Record<string, unknown>) {
    if (!full) return
    lastSaveAt.current = Date.now()
    const { doc } = await call<{ doc: DocMeta }>('docs', 'PATCH', { id: full.doc.id, ...fields })
    announce(`doc:${full.doc.id}`); announce('docs')
    setFull(f => f ? { ...f, doc: { ...f.doc, ...fields, updated_at: doc.updated_at } as DocFull } : f)
    setDocs(list => list.map(x => x.id === doc.id ? { ...x, ...doc } : x))
    setSaved('Збережено'); setTimeout(() => setSaved(''), 1200)
  }

  const shown = docs.filter(d => !q || d.title.toLowerCase().includes(q.toLowerCase()) || (d.content_text ?? '').toLowerCase().includes(q.toLowerCase()))
  const initiative = full?.doc.initiative_id ? initiatives.find(i => i.id === full.doc.initiative_id) : null

  return (
    <div className="flex h-full min-h-[560px] rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className={`w-full md:w-[270px] flex-shrink-0 border-r border-gray-100 flex flex-col ${active ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 space-y-2 border-b border-gray-100">
          <button onClick={() => setPicker(true)} className={`${btnPrimary} w-full`}><Plus size={15} />Документ</button>
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Пошук по тексту" className="w-full text-sm bg-gray-50 border border-gray-200 rounded-lg pl-8 pr-3 py-1.5 focus:outline-none focus:border-gray-400" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {shown.map(d => (
            <button key={d.id} onClick={() => setActive(d.id)} className={`w-full text-left rounded-lg px-2.5 py-2 mb-0.5 ${active === d.id ? 'bg-gray-100' : 'hover:bg-gray-50'}`}>
              <div className="flex items-center gap-2">
                <span className="text-base w-5 text-center">{d.emoji || '📄'}</span>
                <span className="text-sm font-medium text-gray-900 truncate flex-1">{d.title}</span>
              </div>
              <div className="text-[11px] text-gray-400 mt-0.5 pl-7 truncate">{timeAgo(d.updated_at)}{person(d.updated_by) ? ` · ${person(d.updated_by)!.name.split(' ')[0]}` : ''}</div>
            </button>
          ))}
          {!docs.length && <div className="text-sm text-gray-400 text-center py-8 px-4">Стратегії, плани, протоколи зустрічей — усе тут</div>}
        </div>
      </div>

      <div className={`flex-1 min-w-0 flex flex-col ${active ? 'flex' : 'hidden md:flex'}`}>
        {!full ? (
          <Empty icon={<FileText size={22} />} title="Обери або створи документ" hint="Шаблони: стратегія на квартал, планування OKR, ретро, SWOT, зустріч 1:1." action={<button onClick={() => setPicker(true)} className={btnPrimary}><Plus size={15} />Документ</button>} />
        ) : (
          <>
            <div className="flex items-center gap-2 px-4 h-12 border-b border-gray-100 flex-shrink-0">
              <button onClick={() => setActive(null)} className="md:hidden p-1 -ml-1 text-gray-500"><ChevronLeft size={18} /></button>
              <select
                value={full.doc.initiative_id ?? ''} onChange={e => patch({ initiative_id: e.target.value || null })}
                className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-gray-600 max-w-[220px] focus:outline-none"
                title="До якої ініціативи належить"
              >
                <option value="">Без ініціативи</option>
                {initiatives.map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
              </select>
              {initiative && <button onClick={() => openInitiative(initiative.id)} className="p-1 text-gray-400 hover:text-gray-900" title="Відкрити ініціативу"><Target size={14} /></button>}
              <span className="text-xs text-gray-400 ml-2">{saved || `${timeAgo(full.doc.updated_at)}${person(full.doc.updated_by) ? ` · ${person(full.doc.updated_by)!.name.split(' ')[0]}` : ''}`}</span>
              <button
                onClick={async () => { if (!confirm(`Видалити «${full.doc.title}»?`)) return; await call('docs', 'DELETE', { id: full.doc.id }, 'docs'); setActive(null); await loadList() }}
                className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-red-600" title="Видалити"
              ><Trash2 size={15} /></button>
            </div>
            {stale && (
              <button onClick={() => loadDoc(full.doc.id)} className="flex items-center justify-center gap-2 text-sm bg-amber-50 text-amber-800 py-2 border-b border-amber-100">
                <RefreshCw size={14} />Документ щойно змінила інша людина — оновити
              </button>
            )}
            <div className="flex-1 overflow-y-auto">
              <div className="max-w-3xl mx-auto px-6 py-8">
                <div className="relative">
                  <button onClick={() => setEmojiOpen(v => !v)} className="text-4xl hover:bg-gray-100 rounded-xl px-1">{full.doc.emoji || '📄'}</button>
                  {emojiOpen && (
                    <div className="absolute z-10 top-14 left-0 bg-white border border-gray-200 rounded-xl shadow-lg p-2 grid grid-cols-5 gap-1">
                      {EMOJIS.map(e => <button key={e} onClick={() => { setEmojiOpen(false); patch({ emoji: e }) }} className="text-2xl hover:bg-gray-100 rounded-lg p-1">{e}</button>)}
                    </div>
                  )}
                </div>
                <input
                  key={`t-${full.doc.id}-${rev}`}
                  defaultValue={full.doc.title}
                  onBlur={e => { const t = e.target.value.trim(); if (t && t !== full.doc.title) patch({ title: t }) }}
                  onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                  className="w-full text-3xl font-bold text-gray-900 bg-transparent focus:outline-none mt-2 mb-4"
                  placeholder="Без назви"
                />
                <RichDescription
                  key={`${full.doc.id}-${rev}`}
                  html={full.doc.content_html} text={full.doc.content_text}
                  placeholder="Пиши… Заголовки, списки, чеклісти, посилання — у панелі зверху"
                  onSave={v => patch({ content_html: v.html, content_text: v.text })}
                />
                <div className="mt-8">
                  <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Повʼязані таблиці й посилання</div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {full.links.map(l => <LinkChip key={l.id} url={l.url} title={l.title} onRemove={async () => { await call('links', 'DELETE', { id: l.id }); loadDoc(full.doc.id) }} />)}
                  </div>
                  <form className="flex items-center gap-2 mt-2" onSubmit={async e => { e.preventDefault(); if (!newLink.trim()) return; try { await call('links', 'POST', { doc_id: full.doc.id, url: newLink }); setNewLink(''); loadDoc(full.doc.id) } catch (x) { alert((x as Error).message) } }}>
                    <Link2 size={15} className="text-gray-400" />
                    <input value={newLink} onChange={e => setNewLink(e.target.value)} placeholder="Встав посилання на Google Таблицю і натисни Enter" className="flex-1 text-sm bg-transparent focus:outline-none placeholder:text-gray-400 py-1" />
                  </form>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {picker && (
        <Modal title="Новий документ" onClose={() => setPicker(false)} wide>
          <div className="grid sm:grid-cols-3 gap-2">
            {DOC_TEMPLATES.map(t => (
              <button key={t.key} onClick={() => create(t)} className="text-left rounded-xl border border-gray-200 p-3 hover:border-gray-900 transition-colors">
                <div className="text-2xl">{t.emoji}</div>
                <div className="text-sm font-medium text-gray-900 mt-1">{t.title}</div>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
