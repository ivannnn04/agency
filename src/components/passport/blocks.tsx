'use client'

import { createContext, useContext, useRef, useState } from 'react'
import {
  Extension, Node, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, type NodeViewProps,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import Highlight from '@tiptap/extension-highlight'
import { Placeholder } from '@tiptap/extensions'
import { TableKit } from '@tiptap/extension-table'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import UniqueID from '@tiptap/extension-unique-id'
import { Check, Download, ExternalLink, FileText, Film, Flag, Link2, Loader2, Maximize2, Minimize2, Music, Pencil, Upload } from 'lucide-react'
import { embedInfo, fmtSize, safeUrl } from '@/lib/passport/embeds'

// The blocks of a project passport. Text blocks come from TipTap; here are the
// Notion-like ones: callouts, columns, files, embedded links and the live
// project timeline.

export interface Phase { id: string; title: string; start_date: string | null; end_date: string | null; done: boolean }
export interface Programme { start: string | null; deadline: string | null; phases: Phase[] }
export interface UploadedFile { path: string; name: string; size: number; mime: string }

export const BLOCK_TEXT = {
  en: {
    roadmapEmpty: 'The timeline will appear here once the team plans the phases.', start: 'Start', deadline: 'Deadline', done: 'Done',
    open: 'Open', download: 'Download', noFile: 'The file is not available',
  },
  uk: {
    roadmapEmpty: 'Таймлайн з’явиться тут, коли команда спланує етапи.', start: 'Старт', deadline: 'Дедлайн', done: 'Готово',
    open: 'Відкрити', download: 'Завантажити', noFile: 'Файл недоступний',
  },
}

export interface PassportCtx {
  files: Record<string, string>
  programme: Programme | null
  lang: 'en' | 'uk'
  upload: ((file: File) => Promise<UploadedFile>) | null
}
export const PassportContext = createContext<PassportCtx>({ files: {}, programme: null, lang: 'uk', upload: null })

export const EMOJI = ['👋', '💡', '📌', '⚠️', '✅', '❓', '🎯', '🚀', '📅', '📎', '🔗', '🎨', '💬', '🔑', '💰', '📈', '🧩', '🛠️', '📝', '🏠', '🌍', '👥', '⭐', '🔥']
const TONES: Record<string, { box: string; dot: string; name: string }> = {
  plain: { box: 'border-gray-200 bg-white', dot: 'bg-white border-gray-300', name: 'Без кольору' },
  gray: { box: 'border-gray-100 bg-gray-50', dot: 'bg-gray-300 border-gray-300', name: 'Сірий' },
  green: { box: 'border-emerald-100 bg-emerald-50', dot: 'bg-emerald-400 border-emerald-400', name: 'Зелений' },
  amber: { box: 'border-amber-100 bg-amber-50', dot: 'bg-amber-400 border-amber-400', name: 'Жовтий' },
  blue: { box: 'border-blue-100 bg-blue-50', dot: 'bg-blue-400 border-blue-400', name: 'Синій' },
  red: { box: 'border-red-100 bg-red-50', dot: 'bg-red-400 border-red-400', name: 'Червоний' },
}

// ---------------------------------------------------------------- callout --

function CalloutView({ node, editor, updateAttributes }: NodeViewProps) {
  const [open, setOpen] = useState(false)
  const tone = TONES[node.attrs.tone as string] ?? TONES.plain
  const edit = editor.isEditable
  return (
    <NodeViewWrapper className={`flex gap-3 rounded-xl border px-4 py-3.5 ${tone.box}`}>
      <div className="relative select-none" contentEditable={false}>
        <button type="button" disabled={!edit} onClick={() => setOpen(o => !o)} title={edit ? 'Іконка і колір' : undefined}
          className="text-xl leading-7 rounded-md enabled:hover:bg-gray-200/60 px-0.5 disabled:cursor-default">{node.attrs.icon as string}</button>
        {open && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <div className="absolute z-40 top-9 left-0 w-60 bg-white border border-gray-200 rounded-xl shadow-lg p-2.5">
              <div className="grid grid-cols-8 gap-0.5">
                {EMOJI.map(e => (
                  <button key={e} type="button" onClick={() => { updateAttributes({ icon: e }); setOpen(false) }} className="text-lg rounded-md hover:bg-gray-100 p-0.5">{e}</button>
                ))}
              </div>
              <div className="flex gap-1.5 mt-2 pt-2 border-t border-gray-100">
                {Object.entries(TONES).map(([k, v]) => (
                  <button key={k} type="button" title={v.name} aria-label={v.name} onClick={() => { updateAttributes({ tone: k }); setOpen(false) }}
                    className={`w-6 h-6 rounded-full border ${v.dot} ${node.attrs.tone === k ? 'ring-2 ring-offset-1 ring-gray-500' : ''}`} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
      <NodeViewContent className="passport-inner flex-1 min-w-0" />
    </NodeViewWrapper>
  )
}

const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({
    icon: { default: '💡', parseHTML: el => el.getAttribute('data-icon') || '💡', renderHTML: a => ({ 'data-icon': a.icon }) },
    tone: { default: 'gray', parseHTML: el => el.getAttribute('data-tone') || 'gray', renderHTML: a => ({ 'data-tone': a.tone }) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="callout"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'callout' }), 0],
  addNodeView: () => ReactNodeViewRenderer(CalloutView),
})

// ---------------------------------------------------------------- columns --

export const LAYOUTS: { key: string; label: string; n: number }[] = [
  { key: '1-1', label: '2 рівні', n: 2 }, { key: '2-3', label: 'Вузька + широка', n: 2 }, { key: '3-2', label: 'Широка + вузька', n: 2 }, { key: '1-1-1', label: '3 колонки', n: 3 },
]
const Columns = Node.create({
  name: 'columns', group: 'block', content: 'column{2,3}', defining: true, isolating: true,
  addAttributes: () => ({
    layout: { default: '1-1', parseHTML: el => el.getAttribute('data-layout') || '1-1', renderHTML: a => ({ 'data-layout': a.layout }) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="columns"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'columns' }), 0],
})
const Column = Node.create({
  name: 'column', content: 'block+', defining: true, isolating: true,
  parseHTML: () => [{ tag: 'div[data-type="column"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'column' }), 0],
})

// ------------------------------------------------------------------ files --

const kindOf = (mime: string, name: string) =>
  /^image\//.test(mime) && !/svg/.test(mime) ? 'image' : /^video\//.test(mime) ? 'video' : /^audio\//.test(mime) ? 'audio' : /pdf/.test(mime) || /\.pdf$/i.test(name) ? 'pdf' : 'file'

function FileView({ node, editor, selected, updateAttributes }: NodeViewProps) {
  const { files, lang } = useContext(PassportContext)
  const t = BLOCK_TEXT[lang]
  const a = node.attrs as { path: string | null; name: string; size: number; mime: string; wide: boolean; caption: string }
  const url = a.path ? files[a.path] : undefined
  const kind = kindOf(a.mime || '', a.name || '')
  const edit = editor.isEditable
  const ring = selected && edit ? 'ring-2 ring-gray-400' : ''
  const download = url ? `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(a.name)}` : undefined
  const caption = edit
    ? <input value={a.caption} onChange={e => updateAttributes({ caption: e.target.value })} placeholder="Підпис" className="mt-1.5 w-full bg-transparent text-xs text-gray-500 placeholder:text-gray-300 focus:outline-none" />
    : a.caption ? <p className="mt-1.5 text-xs text-gray-500">{a.caption}</p> : null

  if (kind === 'image' && url) {
    return (
      <NodeViewWrapper className="group/file" contentEditable={false} data-drag-handle>
        <div className={`relative inline-block max-w-full rounded-xl overflow-hidden ${a.wide ? 'w-full' : ''} ${ring}`}>
          {/* A signed link to private storage: next/image cannot cache it */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={a.caption || a.name} className={`block rounded-xl ${a.wide ? 'w-full' : 'max-w-full max-h-[420px]'}`} />
          <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover/file:opacity-100 transition-opacity">
            {edit && (
              <button type="button" onClick={() => updateAttributes({ wide: !a.wide })} title={a.wide ? 'Звичайний розмір' : 'На всю ширину'} className="p-1.5 rounded-lg bg-black/60 text-white">
                {a.wide ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
            )}
            <a href={url} target="_blank" rel="noopener noreferrer" title={t.open} className="p-1.5 rounded-lg bg-black/60 text-white"><ExternalLink size={13} /></a>
          </div>
        </div>
        {caption}
      </NodeViewWrapper>
    )
  }
  const Icon = kind === 'video' ? Film : kind === 'audio' ? Music : FileText
  return (
    <NodeViewWrapper contentEditable={false} data-drag-handle>
      <div className={`rounded-xl border border-gray-200 bg-white overflow-hidden ${ring}`}>
        {kind === 'video' && url && <video src={url} controls preload="metadata" className="w-full max-h-[420px] bg-black" />}
        {kind === 'audio' && url && <audio src={url} controls className="w-full px-3 pt-3" />}
        {kind === 'pdf' && url && a.wide && <iframe src={url} title={a.name} className="w-full h-[560px] border-0" />}
        <div className="flex items-center gap-3 px-3.5 py-3">
          <span className="w-9 h-9 rounded-lg bg-gray-100 text-gray-500 flex items-center justify-center flex-shrink-0"><Icon size={17} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-gray-900 truncate">{a.name}</p>
            <p className="text-xs text-gray-400">{url ? fmtSize(a.size) : t.noFile}</p>
          </div>
          {kind === 'pdf' && url && edit && (
            <button type="button" onClick={() => updateAttributes({ wide: !a.wide })} title={a.wide ? 'Сховати перегляд' : 'Показати на сторінці'} className="p-2 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100">
              {a.wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          )}
          {url && <a href={url} target="_blank" rel="noopener noreferrer" title={t.open} aria-label={t.open} className="p-2 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100"><ExternalLink size={15} /></a>}
          {url && <a href={download} title={t.download} aria-label={t.download} className="p-2 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100"><Download size={15} /></a>}
        </div>
      </div>
      {caption}
    </NodeViewWrapper>
  )
}

const FileBlock = Node.create({
  name: 'fileBlock', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    path: { default: null, parseHTML: el => el.getAttribute('data-path'), renderHTML: a => ({ 'data-path': a.path }) },
    name: { default: '', parseHTML: el => el.getAttribute('data-name') ?? '', renderHTML: a => ({ 'data-name': a.name }) },
    size: { default: 0, parseHTML: el => Number(el.getAttribute('data-size')) || 0, renderHTML: a => ({ 'data-size': a.size }) },
    mime: { default: '', parseHTML: el => el.getAttribute('data-mime') ?? '', renderHTML: a => ({ 'data-mime': a.mime }) },
    wide: { default: false, parseHTML: el => el.hasAttribute('data-wide'), renderHTML: a => (a.wide ? { 'data-wide': '' } : {}) },
    caption: { default: '', parseHTML: el => el.getAttribute('data-caption') ?? '', renderHTML: a => ({ 'data-caption': a.caption }) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="file"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'file' })],
  addNodeView: () => ReactNodeViewRenderer(FileView, { stopEvent: ({ event }) => /^(INPUT|BUTTON|A|VIDEO|AUDIO)$/.test((event.target as HTMLElement)?.tagName) && !/^drag|^drop/.test(event.type) }),
})

// ----------------------------------------------------------------- embeds --

const HEIGHTS = [260, 420, 640]

function EmbedView({ node, editor, selected, updateAttributes, getPos }: NodeViewProps) {
  const { upload, lang } = useContext(PassportContext)
  const a = node.attrs as { url: string | null; title: string; height: number | null; card: boolean; hint: string | null }
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const edit = editor.isEditable
  const info = a.url ? embedInfo(a.url) : null

  const submit = () => {
    const url = safeUrl(draft)
    if (!url) { setErr('Це не схоже на посилання'); return }
    setErr(''); setEditing(false); updateAttributes({ url })
  }
  const take = async (file: File) => {
    if (!upload) return
    setBusy(true); setErr('')
    try {
      const f = await upload(file)
      const pos = getPos()
      if (typeof pos === 'number') {
        const type = editor.schema.nodes.fileBlock
        editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + node.nodeSize, type.create({ id: node.attrs.id, ...f })))
      }
    } catch (e) { setErr((e as Error).message); setBusy(false) }
  }

  if (!info || editing) {
    if (!edit) return <NodeViewWrapper className="hidden" />
    return (
      <NodeViewWrapper contentEditable={false}>
        <div className={`rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4 ${selected ? 'ring-2 ring-gray-400' : ''}`}
          onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
          onDrop={e => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); e.stopPropagation(); take(f) } }}>
          <p className="text-xs text-gray-500 mb-2">{a.hint || 'Посилання: Figma, Google Docs, Loom, YouTube, Miro або будь-який сайт'}</p>
          <form className="flex gap-2 flex-wrap" onSubmit={e => { e.preventDefault(); submit() }}>
            <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="https://…" aria-label="Посилання"
              className="flex-1 min-w-[140px] text-sm bg-white border border-gray-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-gray-400" />
            <button type="submit" disabled={!draft.trim()} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-gray-900 text-white disabled:opacity-40">Вставити</button>
            {upload && (
              <button type="button" disabled={busy} onClick={() => picker.current?.click()} className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-gray-700 hover:border-gray-400">
                {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Файл
              </button>
            )}
            {editing && <button type="button" onClick={() => setEditing(false)} className="text-xs text-gray-500 px-2">Скасувати</button>}
          </form>
          <input ref={picker} type="file" hidden onChange={e => { const f = e.target.files?.[0]; if (f) take(f); e.target.value = '' }} />
          {err && <p className="text-xs text-red-600 mt-2">{err}</p>}
        </div>
      </NodeViewWrapper>
    )
  }

  const framed = !!info.src && !a.card
  const height = a.height ?? (info.tall ? 420 : 0)
  const tool = 'p-1.5 rounded-md text-gray-400 hover:text-gray-900 hover:bg-gray-100'
  return (
    <NodeViewWrapper contentEditable={false} data-drag-handle>
      <div className={`rounded-xl border border-gray-200 bg-white overflow-hidden ${selected && edit ? 'ring-2 ring-gray-400' : ''}`}>
        {framed && (
          <iframe src={info.src!} title={a.title || info.service} loading="lazy" allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-presentation"
            referrerPolicy="strict-origin-when-cross-origin"
            className={`w-full border-0 bg-gray-50 ${height ? '' : 'aspect-video'}`} style={height ? { height } : undefined} />
        )}
        <div className={`flex items-center gap-2.5 px-3.5 py-2.5 ${framed ? 'border-t border-gray-100' : ''}`}>
          <Link2 size={14} className="text-gray-400 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            {edit
              ? <input value={a.title} onChange={e => updateAttributes({ title: e.target.value })} placeholder={info.service} aria-label="Назва посилання" className="w-full bg-transparent text-sm font-medium text-gray-900 placeholder:text-gray-900 focus:outline-none" />
              : <a href={a.url!} target="_blank" rel="noopener noreferrer" className="passport-plain block text-sm font-medium text-gray-900 truncate">{a.title || info.service}</a>}
            <p className="text-xs text-gray-400 truncate">{a.url!.replace(/^https?:\/\/(www\.)?/, '')}</p>
          </div>
          {edit && info.src && (
            <>
              {framed && HEIGHTS.map((h, i) => (
                <button key={h} type="button" onClick={() => updateAttributes({ height: h })} title={`Висота: ${['мала', 'середня', 'велика'][i]}`} className={`${tool} text-[11px] font-semibold ${a.height === h ? 'text-gray-900 bg-gray-100' : ''}`}>{'SML'[i]}</button>
              ))}
              <button type="button" onClick={() => updateAttributes({ card: !a.card })} title={a.card ? 'Показати на сторінці' : 'Лише посилання'} className={tool}>{a.card ? <Maximize2 size={14} /> : <Minimize2 size={14} />}</button>
            </>
          )}
          {edit && <button type="button" onClick={() => { setDraft(a.url ?? ''); setEditing(true) }} title="Змінити посилання" className={tool}><Pencil size={14} /></button>}
          <a href={a.url!} target="_blank" rel="noopener noreferrer" title={BLOCK_TEXT[lang].open} aria-label={BLOCK_TEXT[lang].open} className={tool}><ExternalLink size={14} /></a>
        </div>
      </div>
    </NodeViewWrapper>
  )
}

const Embed = Node.create({
  name: 'embed', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({
    url: { default: null, parseHTML: el => safeUrl(el.getAttribute('data-url')), renderHTML: a => ({ 'data-url': a.url }) },
    title: { default: '', parseHTML: el => el.getAttribute('data-title') ?? '', renderHTML: a => ({ 'data-title': a.title }) },
    height: { default: null, parseHTML: el => Number(el.getAttribute('data-height')) || null, renderHTML: a => (a.height ? { 'data-height': a.height } : {}) },
    card: { default: false, parseHTML: el => el.hasAttribute('data-card'), renderHTML: a => (a.card ? { 'data-card': '' } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="embed"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'embed' })],
  addNodeView: () => ReactNodeViewRenderer(EmbedView, { stopEvent: ({ event }) => /^(INPUT|BUTTON|A|FORM|IFRAME)$/.test((event.target as HTMLElement)?.tagName) && !/^drag|^drop/.test(event.type) }),
})

// --------------------------------------------------------- live programme --

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000)

function ProgrammeView({ editor, selected }: NodeViewProps) {
  const { programme, lang } = useContext(PassportContext)
  const t = BLOCK_TEXT[lang]
  const loc = lang === 'uk' ? 'uk-UA' : 'en-GB'
  const short = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(loc, { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const phases = programme?.phases ?? []
  const days = [programme?.start, programme?.deadline, ...phases.flatMap(p => [p.start_date, p.end_date])].filter((d): d is string => !!d).map(dayOf)
  const from = days.length ? Math.min(...days) : 0, span = days.length ? Math.max(1, Math.max(...days) - from + 1) : 1
  return (
    <NodeViewWrapper contentEditable={false} data-drag-handle>
      <div className={`rounded-xl border border-gray-200 bg-white p-4 ${selected && editor.isEditable ? 'ring-2 ring-gray-400' : ''}`}>
        {(programme?.start || programme?.deadline) && (
          <div className="flex gap-6 text-xs text-gray-500 mb-3 flex-wrap">
            {programme.start && <span>{t.start}: <b className="text-gray-900">{short(programme.start)}</b></span>}
            {programme.deadline && <span className="flex items-center gap-1"><Flag size={12} /> {t.deadline}: <b className="text-gray-900">{short(programme.deadline)}</b></span>}
          </div>
        )}
        {phases.length === 0
          ? <p className="text-sm text-gray-400">{editor.isEditable ? 'Етапів ще немає. Додай їх у вкладці «Програма», і вони з’являться тут самі.' : t.roadmapEmpty}</p>
          : (
            <div className="space-y-2.5">
              {phases.map(p => {
                const a = p.start_date ?? p.end_date, b = p.end_date ?? p.start_date
                const left = a ? ((dayOf(a) - from) / span) * 100 : 0
                const width = a && b ? Math.max(2, ((dayOf(b) - dayOf(a) + 1) / span) * 100) : 0
                return (
                  <div key={p.id} className="grid grid-cols-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-1 items-center">
                    <div className="min-w-0">
                      <p className={`text-sm truncate flex items-center gap-1.5 ${p.done ? 'text-gray-400' : 'text-gray-900'}`}>{p.done && <Check size={13} className="text-emerald-600 flex-shrink-0" aria-label={t.done} />}{p.title}</p>
                      {a && b && <p className="text-xs text-gray-400">{short(a)}{b !== a ? ` – ${short(b)}` : ''}</p>}
                    </div>
                    <div className="relative h-2.5 rounded-full bg-gray-100">
                      {width > 0 && <span className={`absolute inset-y-0 rounded-full ${p.done ? 'bg-emerald-400' : 'bg-gray-900'}`} style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }} />}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
      </div>
    </NodeViewWrapper>
  )
}

const ProgrammeBlock = Node.create({
  name: 'programme', group: 'block', atom: true, draggable: true,
  parseHTML: () => [{ tag: 'div[data-type="programme"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'programme' })],
  addNodeView: () => ReactNodeViewRenderer(ProgrammeView),
})

// ------------------------------------------------------------------- kit ---

// Grey text of an empty template field; the team sees it, the client does not
const Hint = Extension.create({
  name: 'hint',
  addGlobalAttributes: () => [{
    types: ['paragraph', 'embed'],
    attributes: { hint: { default: null, keepOnSplit: false, parseHTML: el => el.getAttribute('data-hint'), renderHTML: a => (a.hint ? { 'data-hint': a.hint } : {}) } },
  }],
})

const WITH_ID = [
  'paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote', 'codeBlock', 'horizontalRule',
  'callout', 'columns', 'column', 'embed', 'fileBlock', 'programme', 'details', 'detailsSummary', 'detailsContent', 'table',
]

export const passportExtensions = (readOnly: boolean) => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
  }),
  Highlight, TaskList, TaskItem.configure({ nested: true }),
  TableKit.configure({ table: { resizable: false } }),
  Details.configure({ persist: true }), DetailsSummary, DetailsContent,
  Callout, Columns, Column, FileBlock, Embed, ProgrammeBlock, Hint,
  UniqueID.configure({ types: WITH_ID, updateDocument: !readOnly }),
  ...(readOnly ? [] : [Placeholder.configure({
    includeChildren: true, showOnlyCurrent: false,
    placeholder: ({ node, hasAnchor }) =>
      node.type.name === 'detailsSummary' ? 'Назва розділу'
        : node.type.name === 'heading' ? 'Заголовок'
          : node.type.name !== 'paragraph' ? ''
            : (node.attrs.hint as string | null) || (hasAnchor ? 'Пиши або натисни «/», щоб додати блок' : ''),
  })]),
]
