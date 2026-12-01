'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { MessageSquare, CornerDownRight, Pin, Pencil, Trash2, X, Target, Send, PinOff } from 'lucide-react'
import { sFetch, useLive } from '@/lib/strategy/client'
import { linkKind } from '@/lib/strategy/shared'
import { useStrategy } from './store'
import { Avatar, LinkChip, timeAgo, Empty } from './ui'
import { useCreateInitiative } from './Initiatives'

interface Msg {
  id: string
  initiative_id: string | null
  parent_id: string | null
  author: string
  author_name: string | null
  content: string
  pinned: boolean
  edited_at: string | null
  created_at: string
  thread?: { count: number; last_at: string; authors: string[] } | null
}

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g

function Body({ text }: { text: string }) {
  const parts = text.split(URL_RE)
  const links = [...new Set(text.match(URL_RE) ?? [])].filter(u => linkKind(u).key !== 'link')
  return (
    <>
      <div className="text-sm text-gray-800 whitespace-pre-wrap break-words leading-relaxed">
        {parts.map((p, i) => i % 2
          ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 text-gray-900 break-all">{p}</a>
          : <Fragment key={i}>{p}</Fragment>)}
      </div>
      {links.length > 0 && <div className="mt-2 grid gap-2 max-w-md">{links.map(u => <LinkChip key={u} url={u} />)}</div>}
    </>
  )
}

function Composer({ onSend, placeholder, autoFocus }: { onSend: (t: string) => Promise<void>; placeholder: string; autoFocus?: boolean }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(200, el.scrollHeight)}px` }
  }, [text])
  async function send() {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true)
    try { await onSend(t); setText('') } finally { setBusy(false); ref.current?.focus() }
  }
  return (
    <div className="flex items-end gap-2 rounded-2xl border border-gray-200 bg-white px-3 py-2 focus-within:border-gray-400">
      <textarea
        ref={ref} rows={1} value={text} autoFocus={autoFocus} placeholder={placeholder}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }}
        className="flex-1 resize-none bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none py-1"
      />
      <button onClick={send} disabled={!text.trim() || busy} className="p-1.5 rounded-lg bg-gray-900 text-white disabled:opacity-30" title="Надіслати (Enter)">
        <Send size={15} />
      </button>
    </div>
  )
}

function MessageRow({ m, onThread, onChanged, inThread, showAuthor }: {
  m: Msg; onThread?: (m: Msg) => void; onChanged: () => void; inThread?: boolean; showAuthor: boolean
}) {
  const { person, me, call, openInitiative } = useStrategy()
  const create = useCreateInitiative()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(m.content)
  const author = person(m.author) ?? { key: m.author, name: m.author_name ?? '—', color: '#94a3b8', avatar_url: null }
  const mine = m.author === me?.key

  async function act(body: Record<string, unknown>, method = 'PATCH') {
    await call('messages', method, { id: m.id, ...body }, 'chat')
    onChanged()
  }
  async function toInitiative() {
    const firstLine = m.content.split('\n')[0].replace(URL_RE, '').trim().slice(0, 120) || 'Ініціатива з чату'
    const it = await create({ title: firstLine, status: 'idea', description_text: m.content }, false)
    // the initiative's description carries the message; a reply in the thread links back
    await call('initiatives', 'PATCH', { id: it.id, description_html: `<p>${m.content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '</p><p>')}</p>` })
    if (!m.parent_id) await call('messages', 'POST', { parent_id: m.id, content: `→ Створено ініціативу «${firstLine}»` }, 'chat')
    onChanged()
    openInitiative(it.id)
  }

  return (
    <div className={`group relative flex gap-3 px-4 ${showAuthor ? 'pt-3' : 'pt-0.5'} pb-0.5 hover:bg-gray-50 ${m.pinned ? 'bg-amber-50/50' : ''}`}>
      <div className="w-8 flex-shrink-0">{showAuthor && <Avatar person={author} size={32} />}</div>
      <div className="min-w-0 flex-1">
        {showAuthor && (
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-gray-900">{author.name}</span>
            <span className="text-xs text-gray-400">{timeAgo(m.created_at)}</span>
            {m.pinned && <Pin size={11} className="text-amber-500" />}
          </div>
        )}
        {editing ? (
          <div className="mt-1">
            <textarea
              autoFocus value={draft} onChange={e => setDraft(e.target.value)} rows={3}
              onKeyDown={async e => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setEditing(false); if (draft.trim() && draft !== m.content) await act({ content: draft }) }
                if (e.key === 'Escape') { setEditing(false); setDraft(m.content) }
              }}
              className="w-full text-sm bg-white border border-gray-300 rounded-lg px-2 py-1.5 focus:outline-none"
            />
            <div className="text-[11px] text-gray-400">Enter — зберегти, Esc — скасувати</div>
          </div>
        ) : (
          <>
            <Body text={m.content} />
            {m.edited_at && <span className="text-[11px] text-gray-400">(змінено)</span>}
          </>
        )}
        {!inThread && m.thread && m.thread.count > 0 && (
          <button onClick={() => onThread?.(m)} className="mt-1.5 inline-flex items-center gap-2 text-xs font-medium text-gray-700 hover:bg-white border border-transparent hover:border-gray-200 rounded-lg px-1.5 py-1 -ml-1.5">
            <span className="flex -space-x-1.5">{m.thread.authors.slice(0, 3).map(a => <Avatar key={a} person={person(a)} size={18} ring />)}</span>
            {m.thread.count} {m.thread.count === 1 ? 'відповідь' : m.thread.count < 5 ? 'відповіді' : 'відповідей'}
            <span className="text-gray-400 font-normal">· {timeAgo(m.thread.last_at)}</span>
          </button>
        )}
      </div>
      {!editing && (
        <div className="absolute right-3 -top-3 hidden group-hover:flex items-center bg-white border border-gray-200 rounded-lg shadow-sm z-10">
          {!inThread && onThread && <button onClick={() => onThread(m)} title="Відповісти в треді" className="p-1.5 text-gray-500 hover:text-gray-900"><MessageSquare size={14} /></button>}
          {!m.initiative_id && !m.parent_id && <button onClick={toInitiative} title="Зробити стратегічним завданням" className="p-1.5 text-gray-500 hover:text-gray-900"><Target size={14} /></button>}
          {!m.parent_id && <button onClick={() => act({ pinned: !m.pinned })} title={m.pinned ? 'Відкріпити' : 'Закріпити'} className="p-1.5 text-gray-500 hover:text-gray-900">{m.pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>}
          {mine && <button onClick={() => { setDraft(m.content); setEditing(true) }} title="Редагувати" className="p-1.5 text-gray-500 hover:text-gray-900"><Pencil size={14} /></button>}
          {(mine || me?.isAdmin) && <button onClick={() => { if (confirm('Видалити повідомлення?')) act({}, 'DELETE') }} title="Видалити" className="p-1.5 text-gray-500 hover:text-red-600"><Trash2 size={14} /></button>}
        </div>
      )}
    </div>
  )
}

const sameGroup = (a: Msg | undefined, b: Msg) =>
  !!a && a.author === b.author && new Date(b.created_at).getTime() - new Date(a.created_at).getTime() < 5 * 60_000 && !a.pinned && !b.pinned

function Thread({ root, onClose, onChanged }: { root: Msg; onClose: () => void; onChanged: () => void }) {
  const { call } = useStrategy()
  const [data, setData] = useState<{ root: Msg | null; replies: Msg[] }>({ root, replies: [] })
  const bottom = useRef<HTMLDivElement>(null)
  const load = useCallback(async () => {
    const d = await sFetch<{ root: Msg | null; replies: Msg[] }>(`messages?parent_id=${root.id}`)
    setData(d)
    sFetch('reads', { body: { scope: `thread:${root.id}` } }).catch(() => {})
  }, [root.id])
  useEffect(() => { load() }, [load])
  useLive(['chat'], load, 20_000)
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }) }, [data.replies.length])
  if (!data.root) return null
  return (
    <div className="flex flex-col h-full border-l border-gray-200 bg-white w-full sm:w-[380px] flex-shrink-0">
      <div className="flex items-center justify-between px-4 h-12 border-b border-gray-100">
        <div className="flex items-center gap-2 text-sm font-semibold text-gray-900"><CornerDownRight size={15} />Тред</div>
        <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100"><X size={16} /></button>
      </div>
      <div className="flex-1 overflow-y-auto py-2">
        <MessageRow m={data.root} inThread showAuthor onChanged={() => { load(); onChanged() }} />
        <div className="flex items-center gap-2 px-4 py-2 text-xs text-gray-400">
          <span>{data.replies.length} {data.replies.length === 1 ? 'відповідь' : 'відповідей'}</span><span className="flex-1 h-px bg-gray-100" />
        </div>
        {data.replies.map((m, i) => <MessageRow key={m.id} m={m} inThread showAuthor={!sameGroup(data.replies[i - 1], m)} onChanged={() => { load(); onChanged() }} />)}
        <div ref={bottom} />
      </div>
      <div className="p-3 border-t border-gray-100">
        <Composer autoFocus placeholder="Відповісти в треді…" onSend={async t => { await call('messages', 'POST', { parent_id: root.id, content: t }, 'chat'); await load(); onChanged() }} />
      </div>
    </div>
  )
}

export default function Chat({ initiativeId, compact }: { initiativeId?: string; compact?: boolean }) {
  const { call, reload } = useStrategy()
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [thread, setThread] = useState<Msg | null>(null)
  const [error, setError] = useState('')
  const [onlyPinned, setOnlyPinned] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const lastCount = useRef(0)

  const load = useCallback(async () => {
    try {
      const d = await sFetch<{ messages: Msg[] }>(`messages${initiativeId ? `?initiative_id=${initiativeId}` : ''}`)
      setMsgs(d.messages)
      setError('')
      if (!initiativeId) { sFetch('reads', { body: { scope: 'chat' } }).then(() => reload(['me'])).catch(() => {}) }
    } catch (e) { setError((e as Error).message) }
  }, [initiativeId, reload])
  useEffect(() => { load() }, [load])
  useLive(['chat'], load, 20_000)
  useEffect(() => {
    if (msgs.length !== lastCount.current) { bottom.current?.scrollIntoView({ block: 'end' }); lastCount.current = msgs.length }
  }, [msgs.length])

  const shown = onlyPinned ? msgs.filter(m => m.pinned) : msgs
  const pinnedCount = msgs.filter(m => m.pinned).length

  return (
    <div className={`flex h-full min-h-0 ${compact ? '' : 'rounded-2xl border border-gray-200 bg-white overflow-hidden'}`}>
      <div className={`flex flex-col flex-1 min-w-0 ${thread ? 'hidden sm:flex' : ''}`}>
        {!compact && (
          <div className="flex items-center gap-2 px-4 h-12 border-b border-gray-100">
            <span className="text-sm font-semibold text-gray-900"># стратегія</span>
            <span className="text-xs text-gray-400 hidden sm:inline">Плани, ідеї, рішення. Наведи на повідомлення: тред, закріпити, зробити завданням.</span>
            {pinnedCount > 0 && (
              <button onClick={() => setOnlyPinned(v => !v)} className={`ml-auto flex items-center gap-1 text-xs px-2 py-1 rounded-md ${onlyPinned ? 'bg-amber-100 text-amber-800' : 'text-gray-500 hover:bg-gray-100'}`}>
                <Pin size={12} />{pinnedCount}
              </button>
            )}
          </div>
        )}
        <div className="flex-1 overflow-y-auto py-2 min-h-[200px]">
          {error && <div className="mx-4 text-sm text-red-600">{error}</div>}
          {!shown.length && !error && (
            <Empty icon={<MessageSquare size={22} />} title={initiativeId ? 'Обговорення ще порожнє' : 'Почни розмову'} hint={initiativeId ? 'Питання, рішення, посилання на таблиці — усе по цій ініціативі тут.' : 'Кидай ідеї, посилання на Google Таблиці, обговорюйте в тредах. Будь-яке повідомлення можна одним кліком перетворити на стратегічне завдання.'} />
          )}
          {shown.map((m, i) => <MessageRow key={m.id} m={m} onThread={setThread} onChanged={load} showAuthor={!sameGroup(shown[i - 1], m)} />)}
          <div ref={bottom} />
        </div>
        <div className="p-3 border-t border-gray-100">
          <Composer placeholder={initiativeId ? 'Написати в обговорення…' : 'Повідомлення в #стратегія…'} onSend={async t => { await call('messages', 'POST', { content: t, initiative_id: initiativeId ?? null }, 'chat'); await load() }} />
        </div>
      </div>
      {thread && <Thread key={thread.id} root={thread} onClose={() => setThread(null)} onChanged={load} />}
    </div>
  )
}
