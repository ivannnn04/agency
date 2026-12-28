'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import {
  Bold, CalendarRange, ChevronDown, ChevronRight, Code, Columns2, Columns3, Copy, CornerDownRight, GripVertical, Heading1, Heading2, Heading3, Highlighter, Italic, Link2,
  Link as LinkIcon, List, ListChecks, ListOrdered, Minus, MessageSquareText, MoveDown, MoveUp, Paperclip, Plus, Quote, Redo2, Strikethrough, Table, Trash2, Type, Underline, Undo2,
} from 'lucide-react'
import { LAYOUTS } from './blocks'

// Everything around the text of a passport: the formatting bar, the "/" menu
// of blocks, and the handle on the left of a block (drag, move, delete).

// ------------------------------------------------------- blocks to insert --

export interface BlockItem { key: string; label: string; hint: string; words: string; icon: typeof Type; run: (e: Editor) => void }

const para = (): object => ({ type: 'paragraph' })
const columns = (layout: string, n: number) => ({ type: 'columns', attrs: { layout }, content: Array.from({ length: n }, () => ({ type: 'column', content: [para()] })) })

// A block goes in place of the empty line the cursor is on, or below the
// current block; the cursor lands inside it
function insertBlock(e: Editor, node: object) {
  const { $from } = e.state.selection
  const emptyLine = $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0
  const at = $from.depth === 0 ? e.state.selection.to : emptyLine ? $from.before() : $from.after()
  const to = emptyLine && $from.depth > 0 ? $from.after() : at
  // inside a list item a block goes below the whole list
  let pos = at, end = to
  for (let d = $from.depth; d > 0; d--) if (/List$/.test($from.node(d).type.name)) { pos = end = $from.after(d) }
  e.chain().insertContentAt({ from: pos, to: end }, [node], { updateSelection: false }).command(({ tr, dispatch }) => {
    if (dispatch) {
      const inserted = tr.doc.nodeAt(pos)
      if (inserted && !inserted.isAtom) tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))
      else if (inserted) tr.setSelection(NodeSelection.create(tr.doc, pos))
    }
    return true
  }).focus(undefined, { scrollIntoView: true }).run()
}

export const blockItems = (pickFile: () => void): BlockItem[] => [
  { key: 'text', label: 'Текст', hint: 'Звичайний абзац', words: 'text paragraph текст абзац', icon: Type, run: e => e.chain().focus().setParagraph().run() },
  { key: 'h1', label: 'Великий заголовок', hint: 'Розділ документа', words: 'h1 heading заголовок', icon: Heading1, run: e => e.chain().focus().setHeading({ level: 1 }).run() },
  { key: 'h2', label: 'Заголовок', hint: 'Підрозділ', words: 'h2 heading заголовок', icon: Heading2, run: e => e.chain().focus().setHeading({ level: 2 }).run() },
  { key: 'h3', label: 'Малий заголовок', hint: 'Назва поля', words: 'h3 heading заголовок', icon: Heading3, run: e => e.chain().focus().setHeading({ level: 3 }).run() },
  { key: 'ul', label: 'Список', hint: 'З крапками', words: 'list bullet список', icon: List, run: e => e.chain().focus().toggleBulletList().run() },
  { key: 'ol', label: 'Нумерований список', hint: '1, 2, 3', words: 'list number нумерований список', icon: ListOrdered, run: e => e.chain().focus().toggleOrderedList().run() },
  { key: 'todo', label: 'Чекліст', hint: 'Пункти з галочками', words: 'todo task check чекліст задачі', icon: ListChecks, run: e => e.chain().focus().toggleTaskList().run() },
  { key: 'file', label: 'Файл або картинка', hint: 'PDF, документ, фото, відео до 50 МБ', words: 'file image photo pdf video upload файл картинка фото документ відео', icon: Paperclip, run: () => pickFile() },
  { key: 'link', label: 'Посилання', hint: 'Figma, Google Docs, Loom, сайт', words: 'embed link figma google loom youtube miro посилання вбудувати сайт', icon: LinkIcon, run: e => insertBlock(e, { type: 'embed' }) },
  { key: 'callout', label: 'Виноска', hint: 'Кольоровий блок з іконкою', words: 'callout note виноска нотатка увага', icon: MessageSquareText, run: e => insertBlock(e, { type: 'callout', content: [para()] }) },
  { key: 'toggle', label: 'Розкривний розділ', hint: 'Ховає деталі', words: 'toggle details faq розкривний тогл питання', icon: ChevronRight, run: e => insertBlock(e, { type: 'details', attrs: { open: true }, content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [para()] }] }) },
  { key: 'c2', label: '2 колонки', hint: 'Поруч', words: 'columns колонки дві', icon: Columns2, run: e => insertBlock(e, columns('1-1', 2)) },
  { key: 'c3', label: '3 колонки', hint: 'Поруч', words: 'columns колонки три', icon: Columns3, run: e => insertBlock(e, columns('1-1-1', 3)) },
  {
    key: 'table', label: 'Таблиця', hint: 'Рядки і стовпці', words: 'table таблиця', icon: Table,
    run: e => insertBlock(e, { type: 'table', content: Array.from({ length: 3 }, (_, r) => ({ type: 'tableRow', content: Array.from({ length: 3 }, () => ({ type: r ? 'tableCell' : 'tableHeader', content: [para()] })) })) }),
  },
  { key: 'programme', label: 'Таймлайн проєкту', hint: 'Етапи з «Програми»', words: 'timeline gantt таймлайн етапи програма', icon: CalendarRange, run: e => insertBlock(e, { type: 'programme' }) },
  { key: 'quote', label: 'Цитата', hint: 'Виділений текст', words: 'quote цитата', icon: Quote, run: e => e.chain().focus().toggleBlockquote().run() },
  { key: 'hr', label: 'Роздільник', hint: 'Лінія між розділами', words: 'divider line роздільник лінія', icon: Minus, run: e => insertBlock(e, { type: 'horizontalRule' }) },
  { key: 'code', label: 'Код', hint: 'Блок коду', words: 'code код', icon: Code, run: e => e.chain().focus().toggleCodeBlock().run() },
]
export const findBlocks = (items: BlockItem[], q: string) => {
  const s = q.trim().toLowerCase()
  return s ? items.filter(i => `${i.label} ${i.words}`.toLowerCase().includes(s)) : items
}

export function BlockList({ items, active, onPick }: { items: BlockItem[]; active: number; onPick: (i: BlockItem) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }) }, [active])
  return (
    <div ref={box} role="listbox" aria-label="Блоки" className="w-72 max-h-80 overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-lg p-1.5">
      {items.map((i, n) => (
        <button key={i.key} type="button" role="option" aria-selected={n === active} data-active={n === active}
          onMouseDown={e => e.preventDefault()} onClick={() => onPick(i)}
          className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-left hover:bg-gray-100 ${n === active ? 'bg-gray-100' : ''}`}>
          <span className="w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-600 flex items-center justify-center flex-shrink-0"><i.icon size={15} /></span>
          <span className="min-w-0">
            <span className="block text-sm text-gray-900 truncate">{i.label}</span>
            <span className="block text-xs text-gray-400 truncate">{i.hint}</span>
          </span>
        </button>
      ))}
      {items.length === 0 && <p className="text-xs text-gray-400 px-2 py-2">Такого блоку немає</p>}
    </div>
  )
}

// Keeps a floating menu on the screen
export function Floating({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)),
      top: y + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height - 32) : y,
    })
  }, [x, y])
  return <div ref={ref} className="fixed z-50" style={pos}>{children}</div>
}

// ---------------------------------------------------------------- toolbar --

function Btn({ on, title, onClick, children, disabled }: { on?: boolean; title: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} aria-pressed={on} disabled={disabled} onMouseDown={e => e.preventDefault()} onClick={onClick}
      className={`p-1.5 rounded-md transition-colors disabled:opacity-30 ${on ? 'bg-gray-900 text-white' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-100'}`}>{children}</button>
  )
}

export function FormatBar({ editor, items }: { editor: Editor; items: BlockItem[] }) {
  const [adding, setAdding] = useState(false)
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), highlight: e.isActive('highlight'),
      h2: e.isActive('heading', { level: 2 }), h3: e.isActive('heading', { level: 3 }), ul: e.isActive('bulletList'), ol: e.isActive('orderedList'), task: e.isActive('taskList'),
      link: e.isActive('link'), table: e.isActive('table'), undo: e.can().undo(), redo: e.can().redo(),
    }),
  })
  const c = () => editor.chain().focus()
  const setLink = () => {
    const url = window.prompt('Посилання (порожньо: прибрати)', (editor.getAttributes('link').href as string | undefined) ?? 'https://')
    if (url === null) return
    const clean = url.trim()
    if (!clean || clean === 'https://') { c().extendMarkRange('link').unsetLink().run(); return }
    c().extendMarkRange('link').setLink({ href: /^(https?:|mailto:|tel:)/i.test(clean) ? clean : `https://${clean}` }).run()
  }
  const sep = <span className="w-px h-4 bg-gray-200 mx-0.5" />
  return (
    <div className="flex items-center gap-0.5 flex-wrap">
      <div className="relative">
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => setAdding(a => !a)} className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-gray-900 text-white mr-1">
          <Plus size={13} /> Додати блок <ChevronDown size={12} />
        </button>
        {adding && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setAdding(false)} />
            <div className="absolute z-50 top-full left-0 mt-1"><BlockList items={items} active={-1} onPick={i => { setAdding(false); i.run(editor) }} /></div>
          </>
        )}
      </div>
      <Btn title="Жирний (Ctrl+B)" on={s.bold} onClick={() => c().toggleBold().run()}><Bold size={14} /></Btn>
      <Btn title="Курсив (Ctrl+I)" on={s.italic} onClick={() => c().toggleItalic().run()}><Italic size={14} /></Btn>
      <Btn title="Підкреслений (Ctrl+U)" on={s.underline} onClick={() => c().toggleUnderline().run()}><Underline size={14} /></Btn>
      <Btn title="Закреслений" on={s.strike} onClick={() => c().toggleStrike().run()}><Strikethrough size={14} /></Btn>
      <Btn title="Виділити маркером" on={s.highlight} onClick={() => c().toggleHighlight().run()}><Highlighter size={14} /></Btn>
      <Btn title="Посилання в тексті" on={s.link} onClick={setLink}><Link2 size={14} /></Btn>
      {sep}
      <Btn title="Заголовок" on={s.h2} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 size={14} /></Btn>
      <Btn title="Малий заголовок" on={s.h3} onClick={() => c().toggleHeading({ level: 3 }).run()}><Heading3 size={14} /></Btn>
      <Btn title="Список" on={s.ul} onClick={() => c().toggleBulletList().run()}><List size={14} /></Btn>
      <Btn title="Нумерований список" on={s.ol} onClick={() => c().toggleOrderedList().run()}><ListOrdered size={14} /></Btn>
      <Btn title="Чекліст" on={s.task} onClick={() => c().toggleTaskList().run()}><ListChecks size={14} /></Btn>
      {sep}
      <Btn title="Скасувати (Ctrl+Z)" disabled={!s.undo} onClick={() => c().undo().run()}><Undo2 size={14} /></Btn>
      <Btn title="Повторити" disabled={!s.redo} onClick={() => c().redo().run()}><Redo2 size={14} /></Btn>
      {s.table && (
        <div className="flex items-center gap-1 ml-1 text-xs text-gray-600">
          {([['+ рядок', () => c().addRowAfter().run()], ['+ стовпець', () => c().addColumnAfter().run()], ['− рядок', () => c().deleteRow().run()], ['− стовпець', () => c().deleteColumn().run()]] as const).map(([l, f]) => (
            <button key={l} type="button" onMouseDown={e => e.preventDefault()} onClick={f} className="px-2 py-1 rounded-md bg-gray-100 hover:bg-gray-200">{l}</button>
          ))}
        </div>
      )}
    </div>
  )
}

// ----------------------------------------------------------- block handle --

const PARENTS = new Set(['doc', 'column', 'callout', 'detailsContent'])

// The block under a point: a child of the page, of a column or of a callout
function blockAt(editor: Editor, x: number, y: number): number | null {
  const { view } = editor
  const hit = view.posAtCoords({ left: x, top: y })
  if (!hit) return null
  if (hit.inside >= 0) {
    const n = view.state.doc.nodeAt(hit.inside)
    if (n && (n.isAtom || n.isLeaf) && n.isBlock) return hit.inside
  }
  return unitAt(editor, hit.pos)
}
function unitAt(editor: Editor, pos: number): number | null {
  const $p = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size))
  for (let d = $p.depth; d > 0; d--) if (PARENTS.has($p.node(d - 1).type.name)) return $p.before(d)
  return $p.nodeAfter ? pos : null
}

// Where a dragged block would land: above or below the block under the mouse,
// by the half it points at
function landing(editor: Editor, x: number, y: number) {
  const page = editor.view.dom.getBoundingClientRect()
  const pos = blockAt(editor, Math.max(page.left + 4, Math.min(x, page.right - 4)), y)
  const el = pos == null ? null : editor.view.nodeDOM(pos)
  const node = pos == null ? null : editor.state.doc.nodeAt(pos)
  if (pos == null || !node || !(el instanceof HTMLElement)) return null
  const r = el.getBoundingClientRect(), above = y < r.top + r.height / 2
  return { pos: above ? pos : pos + node.nodeSize, left: r.left, top: above ? r.top - 4 : r.bottom + 3, width: r.width }
}
function moveBlock(editor: Editor, from: number, to: number) {
  const { doc, tr, schema } = editor.state
  const node = doc.nodeAt(from)
  // onto itself, or into its own inside
  if (!node || (to >= from && to <= from + node.nodeSize)) return
  const $to = doc.resolve(to)
  if (!$to.parent.canReplaceWith($to.index(), $to.index(), node.type)) return
  if (doc.resolve(from).parent.childCount === 1) tr.replaceWith(from, from + node.nodeSize, schema.nodes.paragraph.create())
  else tr.delete(from, from + node.nodeSize)
  tr.insert(tr.mapping.map(to), node)
  editor.view.dispatch(tr)
}

export function BlockHandle({ editor, box, onAdd }: { editor: Editor; box: React.RefObject<HTMLDivElement | null>; onAdd: () => void }) {
  const [at, setAt] = useState<{ pos: number; left: number; top: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [line, setLine] = useState<{ left: number; top: number; width: number } | null>(null)
  const dragged = useRef<number | null>(null)
  const menuOpen = useRef(false)
  useEffect(() => { menuOpen.current = !!menu }, [menu])

  useEffect(() => {
    const root = box.current
    if (!root) return
    const place = (pos: number | null) => {
      if (pos == null) { setAt(null); return }
      const dom = editor.view.nodeDOM(pos)
      const el = dom instanceof HTMLElement ? dom : dom?.parentElement
      if (!el) { setAt(null); return }
      const r = el.getBoundingClientRect(), b = root.getBoundingClientRect()
      const line = Math.min(r.height, parseFloat(getComputedStyle(el).lineHeight) || 28)
      setAt({ pos, left: Math.max(0, r.left - b.left - 46), top: r.top - b.top + (line - 24) / 2 })
    }
    const move = (e: MouseEvent) => {
      // a pressed button is a drag starting or text being selected: the handle
      // must stay with the block it was taken by
      if (e.buttons || menuOpen.current || editor.isDestroyed || !editor.isEditable) return
      if ((e.target as HTMLElement).closest?.('[data-block-handle]')) return
      // over the margin on the left, look a little to the right for the block
      const r = editor.view.dom.getBoundingClientRect()
      const x = Math.max(r.left + 4, Math.min(e.clientX, r.right - 4))
      place(blockAt(editor, x, e.clientY) ?? blockAt(editor, x + 24, e.clientY))
    }
    const leave = () => { if (!menuOpen.current) setAt(null) }
    // On a touch screen there is no hover: the handle follows the cursor
    const touch = window.matchMedia('(hover: none)').matches
    const select = () => { if (touch && !menuOpen.current && editor.isFocused) place(unitAt(editor, editor.state.selection.from)) }
    // The page itself also accepts drops (files, text): a dragged block is
    // taken here first
    const over = (e: DragEvent) => {
      if (dragged.current == null) return
      e.preventDefault(); e.stopPropagation()
      const t = landing(editor, e.clientX, e.clientY)
      const b = root.getBoundingClientRect()
      setLine(t && { left: t.left - b.left, top: t.top - b.top, width: t.width })
    }
    const drop = (e: DragEvent) => {
      const from = dragged.current
      if (from == null) return
      e.preventDefault(); e.stopPropagation()
      const t = landing(editor, e.clientX, e.clientY)
      dragged.current = null
      setLine(null); setAt(null)
      if (t) moveBlock(editor, from, t.pos)
    }
    root.addEventListener('dragover', over, true)
    root.addEventListener('drop', drop, true)
    root.addEventListener('mousemove', move)
    root.addEventListener('mouseleave', leave)
    editor.on('selectionUpdate', select)
    const hide = () => { if (!menuOpen.current && !touch) setAt(null) }
    editor.on('update', hide)
    return () => { root.removeEventListener('dragover', over, true); root.removeEventListener('drop', drop, true); root.removeEventListener('mousemove', move); root.removeEventListener('mouseleave', leave); editor.off('selectionUpdate', select); editor.off('update', hide) }
  }, [editor, box])

  const marker = line && <div aria-hidden className="absolute z-20 h-[3px] rounded-full bg-gray-900 pointer-events-none" style={line} />
  if (!at) return marker
  const node = editor.state.doc.nodeAt(at.pos)
  if (!node) return null
  const done = () => { setMenu(null); setAt(null) }

  const shift = (dir: -1 | 1) => {
    const { doc, tr } = editor.state
    const $p = doc.resolve(at.pos), i = $p.index(), parent = $p.parent
    const other = parent.maybeChild(i + dir)
    if (other) {
      const target = dir < 0 ? at.pos - other.nodeSize : at.pos + other.nodeSize
      tr.delete(at.pos, at.pos + node.nodeSize).insert(target, node)
      editor.view.dispatch(tr.scrollIntoView())
    }
    done()
  }
  const remove = () => {
    const parent = editor.state.doc.resolve(at.pos).parent
    const tr = editor.state.tr
    if (parent.childCount === 1) tr.replaceWith(at.pos, at.pos + node.nodeSize, editor.schema.nodes.paragraph.create())
    else tr.delete(at.pos, at.pos + node.nodeSize)
    editor.view.dispatch(tr); done()
  }
  const copy = () => { editor.view.dispatch(editor.state.tr.insert(at.pos + node.nodeSize, node)); done() }
  const add = () => {
    const pos = at.pos + node.nodeSize
    const tr = editor.state.tr.insert(pos, editor.schema.nodes.paragraph.create())
    editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView())
    editor.view.focus()
    setAt(null)
    onAdd()
  }
  const layout = (key: string, n: number) => {
    const kids: typeof node[] = []
    node.forEach(c => { kids.push(c) })
    const type = editor.schema.nodes.column
    while (kids.length < n) kids.push(type.create(null, editor.schema.nodes.paragraph.create()))
    // fewer columns: what was in the last one moves into the one before it
    while (kids.length > n) { const last = kids.pop()!, prev = kids.pop()!; kids.push(type.create(prev.attrs, prev.content.append(last.content))) }
    editor.view.dispatch(editor.state.tr.replaceWith(at.pos, at.pos + node.nodeSize, node.type.create({ ...node.attrs, layout: key }, kids)))
    done()
  }
  const unwrap = () => {
    let content = node.child(0).content
    for (let i = 1; i < node.childCount; i++) content = content.append(node.child(i).content)
    editor.view.dispatch(editor.state.tr.replaceWith(at.pos, at.pos + node.nodeSize, content)); done()
  }
  const row = 'w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-gray-700 hover:bg-gray-100 text-left'
  return (
    <>
      {marker}
      <div data-block-handle className="absolute z-20 flex items-center" style={{ left: at.left, top: at.top }}>
        <button type="button" onClick={add} title="Додати блок нижче" aria-label="Додати блок нижче" className="w-5 h-6 flex items-center justify-center rounded text-gray-400 hover:text-gray-900 hover:bg-gray-100"><Plus size={15} /></button>
        <button type="button" title="Перетягни або натисни" aria-label="Меню блоку" draggable
          onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }) }}
          onDragStart={e => {
            dragged.current = at.pos
            e.dataTransfer.setData('application/x-passport-block', '1')
            e.dataTransfer.effectAllowed = 'move'
            const el = editor.view.nodeDOM(at.pos)
            if (el instanceof Element) e.dataTransfer.setDragImage(el, 0, 0)
          }}
          onDragEnd={() => { dragged.current = null; setLine(null); setAt(null) }}
          className="w-5 h-6 flex items-center justify-center rounded text-gray-400 hover:text-gray-900 hover:bg-gray-100 cursor-grab active:cursor-grabbing"><GripVertical size={15} /></button>
      </div>
      {menu && (
        <>
          <div className="fixed inset-0 z-40" onClick={done} />
          <Floating x={menu.x} y={menu.y}>
            <div className="w-56 bg-white border border-gray-200 rounded-xl shadow-lg p-1.5">
              {node.type.name === 'columns' && (
                <>
                  <p className="text-[11px] text-gray-400 px-2 pt-1 pb-0.5">Колонки</p>
                  {LAYOUTS.map(l => <button key={l.key} type="button" className={`${row} ${node.attrs.layout === l.key ? 'font-semibold text-gray-900' : ''}`} onClick={() => layout(l.key, l.n)}><Columns2 size={14} /> {l.label}</button>)}
                  <button type="button" className={row} onClick={unwrap}><CornerDownRight size={14} /> Без колонок</button>
                  <div className="h-px bg-gray-100 my-1" />
                </>
              )}
              <button type="button" className={row} onClick={() => shift(-1)}><MoveUp size={14} /> Вище</button>
              <button type="button" className={row} onClick={() => shift(1)}><MoveDown size={14} /> Нижче</button>
              <button type="button" className={row} onClick={copy}><Copy size={14} /> Дублювати</button>
              <button type="button" className={`${row} text-red-600`} onClick={remove}><Trash2 size={14} /> Видалити</button>
            </div>
          </Floating>
        </>
      )}
    </>
  )
}
