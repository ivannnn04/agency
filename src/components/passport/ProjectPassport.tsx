'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { EditorContent, useEditor, type Editor, type JSONContent } from '@tiptap/react'
import { AlertCircle, Check, Eye, EyeOff, History, IdCard, Loader2, MoreHorizontal, RotateCcw, Save, Upload, X } from 'lucide-react'
import type { PNode } from '@/lib/passport/merge'
import { EMOJI, PassportContext, passportExtensions } from './blocks'
import { BlockHandle, BlockList, Floating, FormatBar, blockItems, findBlocks, type BlockItem } from './EditorTools'
import { PassportSync, call, normal, type Mode, type Payload } from './sync'

// Паспорт проєкту: one Notion-like page per project. The admin and the team on
// the project edit it together (saves are merged block by block, see
// lib/passport/merge); the client reads the same page in the portal while the
// admin has it switched on.

export default function ProjectPassport({ projectId, mode, portalToken, lang = 'uk' }: {
  projectId: string; mode: Mode; portalToken?: string; lang?: 'en' | 'uk'
}) {
  const readOnly = mode === 'client'
  const url = readOnly ? `/api/portal/project/${projectId}/passport` : `/api/passport/${projectId}`
  const [first, setFirst] = useState<Payload | null>(null)
  const [error, setError] = useState('')
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let alive = true
    call(url, mode, portalToken).then(d => { if (alive) { setFirst(d); setError('') } }, e => { if (alive) setError((e as Error).message) })
    return () => { alive = false }
  }, [url, mode, portalToken, nonce])

  if (error) {
    return (
      <div className="p-8 text-center text-sm text-gray-500">
        <p>{readOnly ? (lang === 'uk' ? 'Паспорт зараз недоступний.' : 'The project passport is not available right now.') : error}</p>
        <button type="button" onClick={() => { setError(''); setNonce(n => n + 1) }} className="mt-3 underline">{lang === 'uk' ? 'Спробувати ще' : 'Try again'}</button>
      </div>
    )
  }
  if (!first) return <div className="p-10 text-center text-sm text-gray-400">{lang === 'uk' ? 'Завантаження…' : 'Loading…'}</div>
  return <Passport key={`${projectId}-${nonce}`} projectId={projectId} mode={mode} token={portalToken} lang={lang} url={url} first={first} />
}

function Passport({ projectId, mode, token, lang, url, first }: {
  projectId: string; mode: Mode; token?: string; lang: 'en' | 'uk'; url: string; first: Payload
}) {
  const readOnly = mode === 'client'
  const [sync] = useState(() => new PassportSync(url, mode, token, first))
  const { title, icon, files, programme, visible, state, note, by, at } = useSyncExternalStore(sync.subscribe, sync.get, sync.get)
  const [uploading, setUploading] = useState<string[]>([])
  const [slash, setSlash] = useState<{ x: number; y: number; from: number; q: string } | null>(null)
  const [active, setActive] = useState(0)
  const [panel, setPanel] = useState<'history' | 'more' | 'icon' | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const ed = useRef<Editor | null>(null)
  const pickerId = `passport-file-${projectId}`

  const upload = useCallback(async (file: File) => {
    setUploading(u => [...u, file.name])
    try { return await sync.upload(file) } finally { setUploading(u => { const i = u.indexOf(file.name); return u.filter((_, n) => n !== i) }) }
  }, [sync])

  // Files from the menu, from the clipboard or dropped on the page
  const addFiles = useCallback(async (list: File[], at?: number) => {
    for (const f of list) {
      try {
        const up = await upload(f)
        const e = ed.current
        if (!e || e.isDestroyed) return
        const node = { type: 'fileBlock', attrs: { ...up } }
        const pos = at !== undefined ? Math.min(at, e.state.doc.content.size) : undefined
        if (pos !== undefined) { e.commands.insertContentAt(pos, node); continue }
        const { $from } = e.state.selection
        const empty = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0 && !/Item$/.test($from.node(-1)?.type.name ?? '')
        if (empty) e.commands.insertContentAt({ from: $from.before(), to: $from.after() }, node)
        else e.commands.insertContentAt($from.depth ? $from.after(1) : e.state.selection.to, node)
      } catch (err) { sync.set({ note: (err as Error).message }) }
    }
  }, [upload, sync])

  const items = useMemo(() => blockItems(() => document.getElementById(pickerId)?.click()), [pickerId])
  const found = slash ? findBlocks(items, slash.q) : []
  const keys = useRef({ found, active, slash })
  useEffect(() => { keys.current = { found, active, slash } })

  const pickSlash = useCallback((i: BlockItem) => {
    const e = ed.current, s = keys.current.slash
    if (!e || !s) return
    setSlash(null)
    e.chain().focus().deleteRange({ from: s.from, to: e.state.selection.from }).run()
    i.run(e)
  }, [])

  const readSlash = (e: Editor) => {
    const { $from, empty } = e.state.selection
    const text = empty && $from.parent.isTextblock && $from.parent.type.name !== 'codeBlock' ? $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc') : ''
    const m = /(?:^|\s)\/([^\s/]*)$/.exec(text)
    if (!m || !e.isFocused) { setSlash(null); return }
    const from = $from.pos - m[1].length - 1
    const c = e.view.coordsAtPos(from)
    setSlash(p => { if (p?.q !== m[1]) setActive(0); return { x: c.left, y: c.bottom + 6, from, q: m[1] } })
  }

  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    extensions: passportExtensions(readOnly),
    content: first.content as JSONContent,
    editorProps: {
      attributes: { class: `rich-text passport-doc focus:outline-none text-[15px] text-gray-700 leading-relaxed ${readOnly ? '' : 'pb-40'}`, spellcheck: 'false' },
      handleClick: (_v, _p, event) => {
        const a = (event.target as HTMLElement).closest('a')
        if (a && !a.closest('[data-node-view-wrapper]') && (readOnly || event.metaKey || event.ctrlKey)) { window.open(a.href, '_blank', 'noopener'); return true }
        return false
      },
      handleKeyDown: (_v, event) => {
        const k = keys.current
        if (!k.slash) return false
        if (event.key === 'Escape') { setSlash(null); return true }
        if (!k.found.length) return false
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          setActive(a => (a + (event.key === 'ArrowDown' ? 1 : -1) + k.found.length) % k.found.length); return true
        }
        if (event.key === 'Enter' || event.key === 'Tab') { pickSlash(k.found[k.active] ?? k.found[0]); return true }
        return false
      },
      handlePaste: (_v, event) => {
        const list = [...(event.clipboardData?.files ?? [])]
        // a copied table or text may carry its picture too: the text wins
        if (!list.length || event.clipboardData?.getData('text/html')) return false
        addFiles(list); return true
      },
      handleDrop: (view, event, _s, moved) => {
        const list = [...((event as DragEvent).dataTransfer?.files ?? [])]
        if (moved || !list.length) return false
        const hit = view.posAtCoords({ left: (event as DragEvent).clientX, top: (event as DragEvent).clientY })
        let at = view.state.doc.content.size
        if (hit) { const $p = view.state.doc.resolve(hit.pos); at = $p.depth ? $p.after(1) : hit.pos }
        event.preventDefault(); addFiles(list, at); return true
      },
    },
    onSelectionUpdate: ({ editor: e }) => { if (!readOnly) readSlash(e) },
    onBlur: () => setTimeout(() => setSlash(null), 150),
    onUpdate: ({ editor: e, transaction }) => {
      if (readOnly) return
      sync.edited(e.getJSON() as PNode, !transaction.getMeta('passportRemote'))
      readSlash(e)
    },
  })
  useEffect(() => { ed.current = editor; if (editor) sync.attach(editor) }, [editor, sync])
  useEffect(() => sync.start(projectId), [sync, projectId])

  const replaceAll = (content: PNode, newTitle?: string | null) => {
    if (!editor) return
    const n = normal(editor.schema, content)
    if (!n) { sync.set({ note: 'Цю версію не вдалося відкрити' }); return }
    editor.view.dispatch(editor.state.tr.replaceWith(0, editor.state.doc.content.size, editor.schema.nodeFromJSON(n).content))
    if (newTitle) sync.setMeta({ title: newTitle })
    setPanel(null); sync.save()
  }
  const fromTemplate = async (l: 'en' | 'uk') => {
    if (!window.confirm('Замінити весь вміст порожнім шаблоном? Теперішній вміст лишиться в історії.')) return
    try { replaceAll((await call(`${url}?template=${l}`, mode, token)).content) } catch (e) { sync.set({ note: (e as Error).message }) }
  }
  const makeTemplate = async (reset: boolean) => {
    if (!window.confirm(reset ? 'Повернути стандартний шаблон для нових паспортів?' : 'Зробити цей паспорт шаблоном для всіх проєктів, де паспорт ще не заповнювали? Файли до шаблону не потраплять.')) return
    try {
      await call(`${url}/template`, mode, token, { method: 'POST', body: reset ? { reset } : { content: editor?.getJSON() } })
      setPanel(null); sync.set({ note: reset ? 'Стандартний шаблон повернуто' : 'Шаблон збережено' })
    } catch (e) { sync.set({ note: (e as Error).message }) }
  }

  const ctx = useMemo(() => ({ files, programme, lang, upload: readOnly ? null : upload }), [files, programme, lang, readOnly, upload])
  const when = at ? new Date(at).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''

  return (
    <PassportContext.Provider value={ctx}>
      <div className="min-h-full bg-white">
        {!readOnly && editor && (
          <div className="sm:sticky top-0 z-30 bg-white border-b border-gray-100 px-4 sm:px-8 py-2 flex items-center gap-x-3 gap-y-2 flex-wrap">
            <FormatBar editor={editor} items={items} />
            <div className="ml-auto flex items-center gap-2 flex-wrap">
              {uploading.length > 0 && <span className="flex items-center gap-1.5 text-xs text-gray-500"><Upload size={13} className="animate-pulse" /> Завантажую {uploading.length === 1 ? uploading[0].slice(0, 28) : `файлів: ${uploading.length}`}</span>}
              <span role="status" className={`flex items-center gap-1.5 text-xs ${state === 'error' ? 'text-red-600' : 'text-gray-400'}`}>
                {state === 'saving' ? <><Loader2 size={13} className="animate-spin" /> Зберігаю</>
                  : state === 'error' ? <><AlertCircle size={13} /> Не збережено</>
                    : state === 'dirty' ? 'Є незбережені зміни'
                      : <><Check size={13} /> {by ? `Збережено · ${by}${when ? `, ${when}` : ''}` : 'Шаблон'}</>}
              </span>
              <button type="button" onClick={() => sync.save()} disabled={state === 'saved' || state === 'saving'} className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-gray-900 text-white disabled:opacity-40"><Save size={13} /> Зберегти</button>
              {mode === 'admin' ? (
                <button type="button" role="switch" aria-checked={visible} aria-label="Клієнт бачить паспорт" onClick={() => sync.toggleVisible()}
                  title={visible ? 'Клієнт бачить цей паспорт і всі зміни в ньому одразу' : 'Клієнт не бачить паспорт'}
                  className="flex items-center gap-2 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-gray-400 text-gray-700">
                  <span className={`relative w-7 h-4 rounded-full transition-colors ${visible ? 'bg-emerald-500' : 'bg-gray-300'}`}><span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-[#fff] transition-transform ${visible ? 'translate-x-3' : ''}`} /></span>
                  {visible ? 'Клієнт бачить' : 'Клієнт не бачить'}
                </button>
              ) : (
                <span className="flex items-center gap-1.5 text-xs text-gray-500" title="Перемикає адмін">{visible ? <><Eye size={13} className="text-emerald-600" /> Клієнт бачить</> : <><EyeOff size={13} /> Клієнт не бачить</>}</span>
              )}
              <button type="button" onClick={() => setPanel(p => (p === 'history' ? null : 'history'))} title="Історія змін" aria-label="Історія змін" className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100"><History size={15} /></button>
              <div className="relative">
                <button type="button" onClick={() => setPanel(p => (p === 'more' ? null : 'more'))} title="Шаблон" aria-label="Шаблон" className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100"><MoreHorizontal size={15} /></button>
                {panel === 'more' && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setPanel(null)} />
                    <div className="absolute z-50 right-0 top-full mt-1 w-72 bg-white border border-gray-200 rounded-xl shadow-lg p-1.5 text-sm text-gray-700">
                      {([['Почати з шаблону українською', () => fromTemplate('uk')], ['Почати з шаблону англійською', () => fromTemplate('en')],
                        ...(mode === 'admin' ? [['Зробити цей паспорт шаблоном', () => makeTemplate(false)], ['Повернути стандартний шаблон', () => makeTemplate(true)]] : [])] as [string, () => void][])
                        .map(([l, f]) => <button key={l} type="button" onClick={f} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-gray-100">{l}</button>)}
                    </div>
                  </>
                )}
              </div>
            </div>
            {note && <p className="w-full text-xs text-gray-700 flex items-center gap-1.5">{note}<button type="button" aria-label="Закрити" onClick={() => sync.set({ note: '' })}><X size={12} /></button></p>}
          </div>
        )}

        <div className="max-w-[1080px] mx-auto px-5 sm:px-14 pt-8 sm:pt-12 pb-12">
          <div className="relative mb-3">
            <button type="button" disabled={readOnly} onClick={() => setPanel('icon')} title={readOnly ? undefined : 'Змінити іконку'} aria-label="Іконка паспорта" className="text-5xl leading-none text-gray-800 rounded-xl enabled:hover:bg-gray-100 p-1 -ml-1 disabled:cursor-default">
              {icon || <IdCard size={48} strokeWidth={1.6} />}
            </button>
            {panel === 'icon' && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPanel(null)} />
                <div className="absolute z-50 top-full left-0 mt-1 w-72 bg-white border border-gray-200 rounded-xl shadow-lg p-2.5">
                  <div className="grid grid-cols-8 gap-0.5">{EMOJI.map(e => <button key={e} type="button" onClick={() => { sync.setMeta({ icon: e }); setPanel(null) }} className="text-xl rounded-md hover:bg-gray-100 p-1">{e}</button>)}</div>
                  <button type="button" onClick={() => { sync.setMeta({ icon: null }); setPanel(null) }} className="mt-2 text-xs text-gray-500 hover:text-gray-900">Стандартна іконка</button>
                </div>
              </>
            )}
          </div>
          {readOnly
            ? <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 tracking-tight mb-8 break-words">{title}</h1>
            : (
              <textarea value={title} rows={1} aria-label="Назва паспорта" placeholder="Без назви"
                onChange={e => sync.setMeta({ title: e.target.value.replace(/\n/g, ' ') })}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus('start') } }}
                className="block w-full resize-none [field-sizing:content] bg-transparent text-3xl sm:text-4xl font-bold text-gray-900 tracking-tight mb-8 placeholder:text-gray-300 focus:outline-none" />
            )}
          <div ref={box} className={readOnly ? '' : 'relative sm:-ml-12 sm:pl-12'}>
            <EditorContent editor={editor} />
            {!readOnly && editor && <BlockHandle editor={editor} box={box} onAdd={() => { editor.commands.insertContent('/') }} />}
          </div>
        </div>

        {slash && <Floating x={slash.x} y={slash.y}><BlockList items={found} active={active} onPick={pickSlash} /></Floating>}
        <input id={pickerId} type="file" multiple hidden onChange={e => { addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
        {panel === 'history' && <HistoryPanel url={url} mode={mode} onClose={() => setPanel(null)} onRestore={replaceAll} />}
      </div>
    </PassportContext.Provider>
  )
}

function HistoryPanel({ url, mode, onClose, onRestore }: { url: string; mode: Mode; onClose: () => void; onRestore: (c: PNode, title: string | null) => void }) {
  const [list, setList] = useState<{ id: string; saved_by_name: string | null; created_at: string }[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    call(`${url}/versions`, mode, undefined).then(d => { if (alive) setList((d as unknown as { versions: { id: string; saved_by_name: string | null; created_at: string }[] }).versions) }, e => { if (alive) setErr((e as Error).message) })
    return () => { alive = false }
  }, [url, mode])
  const restore = async (id: string) => {
    if (!window.confirm('Повернути паспорт до цього стану? Теперішній вміст теж лишиться в історії.')) return
    try { const d = await call(`${url}/versions?v=${id}`, mode, undefined); onRestore(d.content, d.title) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <aside aria-label="Історія змін" className="fixed z-50 right-0 top-0 bottom-0 w-80 max-w-full bg-white border-l border-gray-200 shadow-xl p-4 overflow-y-auto">
        <div className="flex items-center justify-between mb-1"><p className="text-sm font-semibold text-gray-900">Історія змін</p><button type="button" onClick={onClose} aria-label="Закрити" className="p-1 text-gray-400 hover:text-gray-900"><X size={16} /></button></div>
        <p className="text-xs text-gray-400 mb-3">Стани паспорта перед змінами. Будь-який можна повернути.</p>
        {err && <p className="text-xs text-red-600">{err}</p>}
        {!list && !err && <p className="text-xs text-gray-400">Завантаження…</p>}
        {list?.length === 0 && <p className="text-xs text-gray-400">Попередніх станів ще немає</p>}
        {list?.map(v => (
          <div key={v.id} className="flex items-center gap-2 py-2 border-t border-gray-100">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-gray-900">{new Date(v.created_at).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
              <p className="text-xs text-gray-400">{v.saved_by_name ?? 'Шаблон'}</p>
            </div>
            <button type="button" onClick={() => restore(v.id)} className="flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900 border border-gray-200 rounded-lg px-2 py-1"><RotateCcw size={12} /> Повернути</button>
          </div>
        ))}
      </aside>
    </>
  )
}
