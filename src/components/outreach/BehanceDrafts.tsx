'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Ban, Check, ChevronDown, ChevronRight, Copy, ExternalLink, Loader2, MessageSquare, PenLine, RefreshCw, Save, SkipForward, Undo2 } from 'lucide-react'

// Behance letters: the CRM writes one for every account, a person copies it,
// sends it on Behance by hand and marks it here. See lib/outreach/behance.ts.

interface Acc { id: string; platform: string; handle: string; owner_name: string | null; sender_name: string | null; status: string }
interface Letter {
  id: string; brief_id: string; url: string | null; title: string | null; brief: string | null; budget_text: string | null; client_name: string | null
  status: 'new' | 'processing' | 'draft' | 'sent'; account_id: string | null; proposal_id: string | null
  bid_text: string | null; bid_problem: string | null; created_at: string
}
interface Proposal { id: string; status: string; sent_at: string; followup_stage: number; next_followup_at: string | null; client_reply: string | null }
interface Followup { id: string; account_id: string; job_id: string | null; stage: number; text: string }
interface Board { jobs: Letter[]; proposals: Proposal[]; followups: Followup[] }

const input = 'border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white w-full'
const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors disabled:opacity-40'
const dark = `${btn} bg-gray-900 hover:bg-gray-700 text-white`
const light = `${btn} bg-white border border-gray-200 hover:border-gray-300 text-gray-700`
const fmt = (d: string) => new Date(d).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const EMPTY = { url: '', title: '', brief: '', budget: '', client: '' }

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/outreach/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Помилка')
  return data as { warning?: string; ids?: string[]; note?: string }
}

export default function BehanceDrafts({ accounts, toAccounts }: { accounts: Acc[]; toAccounts: () => void }) {
  const accs = useMemo(() => accounts.filter(a => a.platform === 'behance'), [accounts])
  const [board, setBoard] = useState<Board | null>(null)
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [off, setOff] = useState<string[]>([])          // accounts that sit this brief out
  const [busy, setBusy] = useState('')
  const [writing, setWriting] = useState<{ done: number; total: number } | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState('')

  const reload = useCallback(() => setTick(t => t + 1), [])
  useEffect(() => {
    let alive = true
    fetch('/api/outreach/admin?view=behance').then(r => r.json()).then(d => {
      if (!alive) return
      if (d.error) { setMsg(d.error); setBoard(b => b ?? { jobs: [], proposals: [], followups: [] }) } else setBoard(d)
    }).catch(() => { if (alive) setMsg('Немає зв\'язку з CRM') })
    return () => { alive = false }
  }, [tick])
  // letters are being written: here, on another screen or by the background pass
  const pending = !!board?.jobs.some(j => j.status === 'processing')
  useEffect(() => {
    if (!pending) return
    const t = setInterval(reload, 8000)
    return () => clearInterval(t)
  }, [pending, reload])

  const active = accs.filter(a => a.status === 'active')
  const name = (id: string | null) => {
    const a = accs.find(x => x.id === id)
    return a ? `${a.sender_name || a.owner_name || a.handle} · ${a.handle}` : 'акаунт видалено'
  }

  // One by one: every letter has to see the ones written before it
  async function write(ids: string[]) {
    setWriting({ done: 0, total: ids.length })
    let failed = ''
    for (let i = 0; i < ids.length; i++) {
      try { await post({ op: 'behance_write', id: ids[i] }) } catch (e) { failed = (e as Error).message }
      setWriting({ done: i + 1, total: ids.length }); reload()
      if (/^Claude/.test(failed)) break
    }
    setWriting(null)
    if (failed) setMsg(failed)
  }

  async function add(force = false) {
    setBusy('add'); setMsg('')
    try {
      const r = await post({ op: 'behance_add', ...form, accounts: active.filter(a => !off.includes(a.id)).map(a => a.id), force })
      if (r.warning) {
        setBusy('')
        if (confirm(`${r.warning}\n\nВсе одно написати листи?`)) await add(true)
        return
      }
      setForm(EMPTY); setBusy(''); reload()
      if (r.note) setMsg(r.note)
      await write(r.ids ?? [])
    } catch (e) { setMsg((e as Error).message); setBusy('') }
  }

  async function act(op: string, id: string, extra: Record<string, unknown> = {}) {
    setBusy(id + op); setMsg('')
    let ok = true
    try { await post({ op, id, ...extra }) } catch (e) { setMsg((e as Error).message); ok = false }
    setBusy(''); reload()
    return ok
  }
  const dropEdit = (id: string) => setEdits(x => { const n = { ...x }; delete n[id]; return n })
  const changed = (l: Letter) => edits[l.id] != null && edits[l.id].trim() !== (l.bid_text ?? '')
  // what is on the screen is what gets sent, so it is saved first
  async function save(l: Letter) {
    if (!changed(l)) return true
    const ok = await act('behance_save', l.id, { text: edits[l.id] })
    if (ok) dropEdit(l.id)
    return ok
  }
  async function copy(id: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(c => c === id ? '' : c), 2000) }
    catch { setMsg('Браузер не дав скопіювати: виділи текст і скопіюй вручну') }
  }

  if (!board) return <p className="text-xs text-gray-300 py-6">Завантаження...</p>
  if (accs.length === 0) return (
    <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-5 text-sm text-gray-600">
      <p>Акаунтів Behance ще немає. Додай кожен: нік з адреси профілю та ім&apos;я латинкою для підпису. Розширення для них не потрібне.</p>
      <button className={`${dark} mt-3`} onClick={toAccounts}>Додати акаунти</button>
    </div>
  )

  const briefs = new Map<string, Letter[]>()
  for (const j of board.jobs) briefs.set(j.brief_id, [...(briefs.get(j.brief_id) ?? []), j])
  const prop = (l: Letter) => board.proposals.find(p => p.id === l.proposal_id)
  const chosen = active.filter(a => !off.includes(a.id)).length
  const spin = <Loader2 size={12} className="animate-spin" />

  return (
    <div className="flex flex-col gap-3">
      <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-2">
        <p className="text-sm font-semibold text-gray-900">Нова вакансія з Behance</p>
        <p className="text-xs text-gray-500">Встав вакансію, і CRM напише окремий лист для кожного акаунта. Надсилаєш ти сам: Behance забороняє автоматизацію.</p>
        <div className="grid sm:grid-cols-2 gap-2">
          <input className={input} aria-label="Посилання на вакансію" placeholder="Посилання: https://www.behance.net/joblist/…" value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} />
          <input className={input} aria-label="Назва вакансії" placeholder="Назва вакансії" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
          <input className={input} aria-label="Ім'я клієнта" placeholder="Ім'я клієнта або компанія" value={form.client} onChange={e => setForm(f => ({ ...f, client: e.target.value }))} />
          <input className={input} aria-label="Бюджет" placeholder="Бюджет, якщо є" value={form.budget} onChange={e => setForm(f => ({ ...f, budget: e.target.value }))} />
        </div>
        <textarea className={input} rows={5} aria-label="Текст вакансії" placeholder="Повний текст вакансії" value={form.brief} onChange={e => setForm(f => ({ ...f, brief: e.target.value }))} />
        <div className="flex flex-wrap gap-1.5 items-center">
          <span className="text-[11px] text-gray-500 mr-1">Пишуть:</span>
          {active.map(a => {
            const on = !off.includes(a.id)
            return (
              <button key={a.id} aria-pressed={on} onClick={() => setOff(o => on ? [...o, a.id] : o.filter(x => x !== a.id))}
                className={`text-[11px] px-2 py-1 rounded-lg border ${on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'}`}>
                {a.sender_name || a.owner_name || a.handle}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button className={dark} disabled={!!busy || !!writing || chosen === 0 || form.brief.trim().length < 40} onClick={() => add()}>
            {busy === 'add' ? spin : <PenLine size={12} />} Написати листи: {chosen}
          </button>
          {writing && <span className="text-xs text-gray-500 flex items-center gap-1.5">{spin} Пишу листи: {writing.done} з {writing.total}. Готові вже нижче</span>}
        </div>
      </div>

      {msg && <div role="status" className="bg-amber-50 border border-amber-100 text-amber-800 text-xs rounded-xl px-3 py-2">{msg}</div>}

      {board.followups.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-3">
          <p className="text-sm font-semibold text-gray-900">Фолоуапи до надсилання: {board.followups.length}</p>
          {board.followups.map(f => {
            const job = board.jobs.find(j => j.id === f.job_id)
            return (
              <div key={f.id} className="border-t border-gray-50 pt-3">
                <p className="text-xs text-gray-500"><b className="text-gray-800">{name(f.account_id)}</b> · фолоуап {f.stage} · {job?.client_name || job?.title || 'вакансія'}</p>
                <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-xl p-3 mt-1.5">{f.text}</p>
                <div className="flex gap-2 mt-2 flex-wrap">
                  <button className={light} onClick={() => copy(f.id, f.text)}>{copied === f.id ? <Check size={12} /> : <Copy size={12} />} {copied === f.id ? 'Скопійовано' : 'Копіювати'}</button>
                  <button className={dark} disabled={!!busy} onClick={() => act('behance_followup', f.id, { sent: true })}><Check size={12} /> Надіслано</button>
                  <button className={light} disabled={!!busy} onClick={() => act('behance_followup', f.id, { sent: false })}><SkipForward size={12} /> Пропустити</button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {briefs.size === 0 && <p className="text-xs text-gray-400 py-4">Тут з&apos;являться листи для кожної доданої вакансії.</p>}
      {[...briefs.entries()].map(([bid, letters]) => {
        const j = letters.find(l => l.id === bid) ?? letters[0]
        const sent = letters.filter(l => l.status === 'sent').length
        const unwritten = letters.filter(l => l.status === 'new')
        const list = letters.slice().sort((a, b) => accs.findIndex(x => x.id === a.account_id) - accs.findIndex(x => x.id === b.account_id))
        return (
          <section key={bid} aria-label={j.title || 'Вакансія'} className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className="flex items-start gap-3 flex-wrap">
              <div className="min-w-0 flex-1 basis-60">
                <p className="text-sm font-semibold text-gray-900">{j.title || (j.brief ?? '').slice(0, 90)}</p>
                <p className="text-[11px] text-gray-500">{fmt(j.created_at)}{j.client_name && ` · ${j.client_name}`}{j.budget_text && ` · ${j.budget_text}`} · надіслано {sent} з {letters.length}</p>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {j.url && <a className={light} href={j.url} target="_blank" rel="noreferrer noopener"><ExternalLink size={12} /> Вакансія</a>}
                {unwritten.length > 0 && !writing && <button className={dark} onClick={() => write(unwritten.map(l => l.id))}><PenLine size={12} /> Дописати: {unwritten.length}</button>}
                {sent < letters.length && <button className={light} disabled={!!busy} onClick={() => act('behance_skip_brief', bid)}><SkipForward size={12} /> Пропустити</button>}
                {sent === 0 && <button className={`${light} text-red-500`} disabled={!!busy} onClick={() => act('job_scam', bid)}><Ban size={12} /> Скам</button>}
              </div>
            </div>
            <details className="mt-2">
              <summary className="text-[11px] text-gray-500 cursor-pointer">Текст вакансії</summary>
              <p className="text-xs text-gray-600 whitespace-pre-wrap mt-1.5 bg-gray-50 rounded-xl p-3 max-h-64 overflow-y-auto">{j.brief}</p>
            </details>
            <div className="mt-3 flex flex-col">
              {list.map(l => {
                const p = prop(l)
                const text = edits[l.id] ?? l.bid_text ?? ''
                const shown = !!open[l.id]
                const answered = !!p && p.status !== 'sent'
                const state = l.status === 'new' ? 'ще не написано' : l.status === 'processing' ? 'пишеться' : l.status === 'draft' ? (l.bid_text ? 'чернетка' : 'без тексту')
                  : answered ? 'клієнт відповів' : p?.next_followup_at ? `надіслано · фолоуап ${fmt(p.next_followup_at)}` : 'надіслано'
                return (
                  <div key={l.id} className="border-t border-gray-100 py-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button className="flex items-center gap-1.5 text-left min-w-0 flex-1 basis-56" aria-expanded={shown} onClick={() => setOpen(o => ({ ...o, [l.id]: !shown }))}>
                        {shown ? <ChevronDown size={14} className="text-gray-400 shrink-0" /> : <ChevronRight size={14} className="text-gray-400 shrink-0" />}
                        <span className="text-xs font-medium text-gray-900 truncate">{name(l.account_id)}</span>
                        <span className={`text-[11px] shrink-0 ${l.status === 'sent' ? 'text-teal-700' : l.bid_problem ? 'text-amber-700' : 'text-gray-500'}`}>{l.bid_problem && l.status === 'draft' ? 'перевір текст' : state}</span>
                      </button>
                      {l.status === 'processing' && <span className="text-gray-400">{spin}</span>}
                      {l.status === 'draft' && l.bid_text && <>
                        <button className={light} disabled={!!busy} onClick={async () => { await copy(l.id, text); await save(l) }}>
                          {copied === l.id ? <Check size={12} /> : <Copy size={12} />} {copied === l.id ? 'Скопійовано' : 'Копіювати'}
                        </button>
                        <button className={dark} disabled={!!busy} onClick={async () => { if (await save(l)) await act('behance_sent', l.id) }}><Check size={12} /> Надіслано</button>
                      </>}
                    </div>
                    {shown && (
                      <div className="mt-2 sm:pl-5">
                        {l.bid_problem && l.status !== 'sent' && <p className="text-xs text-amber-700 mb-1.5">{l.bid_problem}</p>}
                        {l.status === 'draft' ? <>
                          <textarea className={`${input} leading-relaxed`} aria-label={`Лист: ${name(l.account_id)}`} rows={Math.min(18, Math.max(5, text.split('\n').length + 3))}
                            value={text} onChange={e => setEdits(x => ({ ...x, [l.id]: e.target.value }))} />
                          <div className="flex gap-2 mt-2 flex-wrap">
                            {changed(l) && <button className={light} disabled={!!busy} onClick={() => save(l)}><Save size={12} /> Зберегти</button>}
                            <button className={light} disabled={!!busy} onClick={async () => { if (await act('behance_rewrite', l.id)) dropEdit(l.id) }}>
                              {busy === l.id + 'behance_rewrite' ? spin : <RefreshCw size={12} />} Переписати
                            </button>
                            <button className={light} disabled={!!busy} onClick={() => act('job_skip', l.id)}><SkipForward size={12} /> Без цього акаунта</button>
                          </div>
                        </> : l.bid_text && <p className="text-sm text-gray-700 whitespace-pre-wrap bg-gray-50 rounded-xl p-3">{l.bid_text}</p>}
                        {l.status === 'sent' && p?.client_reply && <p className="text-sm text-gray-800 whitespace-pre-wrap bg-teal-50 rounded-xl p-3 mt-2">{p.client_reply}</p>}
                        {l.status === 'sent' && p && (
                          <div className="mt-2 flex flex-col gap-2">
                            <textarea className={input} rows={2} aria-label="Відповідь клієнта" placeholder="Клієнт відповів? Встав його повідомлення" value={replies[l.id] ?? ''} onChange={e => setReplies(r => ({ ...r, [l.id]: e.target.value }))} />
                            <div className="flex gap-2 flex-wrap">
                              <button className={dark} disabled={!!busy || !(replies[l.id] ?? '').trim()} onClick={async () => {
                                if (await act('behance_reply', l.id, { text: replies[l.id] })) setReplies(r => ({ ...r, [l.id]: '' }))
                              }}><MessageSquare size={12} /> Записати відповідь</button>
                              {!answered && p.followup_stage === 0 && <button className={light} disabled={!!busy} onClick={() => act('behance_unsent', l.id)}><Undo2 size={12} /> Ще не надіслано</button>}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )
      })}
    </div>
  )
}
