'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowUp, Camera, Check, ChevronLeft, ChevronRight, Download, Loader2, Mic, Plus, Search, Square, X } from 'lucide-react'
import { useRates } from '@/lib/use-rates'
import { CURRENCIES, SIGN, dayOf, type Draft, type Entry, type MyAccount, type Scope } from '@/lib/myMoney'
import type { Currency } from '@/types'
import AccountSheet from './AccountSheet'
import Balance from './Balance'
import EntrySheet from './EntrySheet'
import ExportSheet from './ExportSheet'
import PostSheet from './PostSheet'
import { Segmented } from './Sheet'
import { useVoice } from './useVoice'
import { SetupError, about, autoAccount, blank, call, dayLabel, money, saveCurrency, savedCurrency, withAccount, type Loaded } from './client'

// The owner's private finances (/my-money). Made for the phone: say or type
// «кава 85 грн», and it is saved with a category and today's date.

type Filter = 'all' | Scope
interface Saved { text: string; entries?: Draft[] }

const monthName = (m: string) => {
  const s = new Date(`${m}-01T00:00:00`).toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' }).replace(/\s*р\.$/, '')
  return s[0].toUpperCase() + s.slice(1)
}
const moveMonth = (m: string, by: number) => {
  const [y, n] = m.split('-').map(Number)
  return dayOf(new Date(y, n - 1 + by, 1)).slice(0, 7)
}

// Drawn on the phone only: the month, «today» and the currency are the phone's,
// not the server's
const never = () => () => {}
export default function MyMoney() {
  const here = useSyncExternalStore(never, () => true, () => false)
  return here ? <Screen /> : <div className="h-dvh bg-gray-50" />
}

function Screen() {
  const [month, setMonth] = useState(() => dayOf().slice(0, 7))
  const [filter, setFilter] = useState<Filter>('all')
  const [category, setCategory] = useState<string | null>(null)
  const [currency, setCurrency] = useState<Currency>(savedCurrency)
  const [searching, setSearching] = useState(false)
  const [q, setQ] = useState('')
  const [data, setData] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [setup, setSetup] = useState('')
  const [form, setForm] = useState<{ entry: Draft | Entry; isNew: boolean; files?: File[] } | null>(null)
  const [posting, setPosting] = useState<Entry[] | null>(null)
  const [account, setAccount] = useState<MyAccount | 'new' | null>(null)
  const [exporting, setExporting] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<Saved | null>(null)
  const { rates, toUAH } = useRates()

  const convert = useCallback((n: number, from: Currency, to: Currency) =>
    from === to ? n : toUAH(n, from) / (to === 'UAH' ? 1 : rates[to] || 1), [toUAH, rates])

  const turn = useRef(0)
  const load = useCallback(async () => {
    const mine = ++turn.current
    setLoading(true)
    try {
      const d = await call<Loaded>('GET', q.trim() ? `?q=${encodeURIComponent(q.trim())}` : `?month=${month}`)
      if (mine !== turn.current) return
      setData(d); setError(''); setSetup('')
    } catch (e) {
      if (mine !== turn.current) return
      if (e instanceof SetupError) setSetup(e.message); else setError((e as Error).message)
    } finally { if (mine === turn.current) setLoading(false) }
  }, [month, q])
  useEffect(() => {
    const t = setTimeout(load, q ? 300 : 0)
    return () => clearTimeout(t)
  }, [load, q])

  // Back from another app: the CRM balances may have moved
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load])

  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(null), saved.entries ? 9000 : 3500)
    return () => clearTimeout(t)
  }, [saved])

  // ── Quick note ──
  async function quick(raw: string) {
    const note = raw.trim()
    if (!note || busy) return
    setBusy(true); setError(''); setSaved(null)
    const scope: Scope = filter === 'business' ? 'business' : 'personal'
    try {
      const { drafts } = await call<{ drafts: Partial<Draft>[] }>('POST', '', { action: 'parse', text: note, today: dayOf(), currency, scope })
      if (!drafts.length) {
        // No amount heard: keep the words and let the person add it
        setForm({ entry: { ...blank(scope, currency), note }, isNew: true })
        setText('')
        return
      }
      const mine = data?.mine ?? null
      const entries = drafts.map(d => {
        const e: Draft = { ...blank(scope, currency), ...d }
        return withAccount(e, e.account_id ?? autoAccount(e, mine), mine, convert)
      })
      await call('POST', '', { action: 'add', entries })
      setText('')
      if (filter !== 'all' && entries.some(e => e.scope !== filter)) setFilter('all')
      setCategory(null)
      setSaved({ text: entries.length > 1 ? `Записано: ${entries.length}` : 'Записано', entries })
      load()
    } catch (e) {
      setText(note)
      await load()   // the connection may have dropped after the note was saved
      if (e instanceof SetupError) setSetup(e.message); else setError((e as Error).message)
    } finally { setBusy(false) }
  }
  const voice = useVoice(quick, setError)

  async function undo() {
    const list = saved?.entries ?? []
    setSaved(null)
    try {
      await Promise.all(list.map(e => call('DELETE', `?id=${e.id}`)))
      setSaved({ text: 'Скасовано' })
    } catch (e) { setError((e as Error).message) }
    load()
  }

  // ── Numbers ──
  const inScope = useMemo(() => (data?.entries ?? []).filter(e => filter === 'all' || e.scope === filter), [data, filter])
  const view = useMemo(() => {
    const sum = { income: 0, expense: 0 }
    const cats = new Map<string, number>()
    for (const e of inScope) {
      const v = convert(Number(e.amount), e.currency, currency)
      sum[e.type] += v
      if (e.type === 'expense') cats.set(e.category ?? 'Без категорії', (cats.get(e.category ?? 'Без категорії') ?? 0) + v)
    }
    const list = category ? inScope.filter(e => e.type === 'expense' && (e.category ?? 'Без категорії') === category) : inScope
    const days: [string, Entry[]][] = []
    for (const e of list) {
      const last = days[days.length - 1]
      if (last?.[0] === e.day) last[1].push(e); else days.push([e.day, [e]])
    }
    return { sum, cats: [...cats].sort((a, b) => b[1] - a[1]), days }
  }, [inScope, convert, currency, category])
  const [allCats, setAllCats] = useState(false)
  const catRows = allCats ? view.cats : view.cats.slice(0, 5)
  const top = view.cats[0]?.[1] ?? 0
  const mixed = inScope.some(e => e.currency !== currency)
  const waiting = data?.waiting ?? []

  function go(by: number) { setMonth(m => moveMonth(m, by)); setCategory(null) }
  function closeForm(done?: string) {
    setForm(null)
    if (done !== undefined) { if (done) setSaved({ text: done }); load() }
  }

  const nameOf = (id?: string | null) => data?.mine?.find(a => a.id === id)?.name
  const listening = voice.state !== 'idle'

  return (
    <div className="h-dvh flex flex-col bg-gray-50 text-gray-900">
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="max-w-xl mx-auto px-4 pt-3 pb-8">
          <h1 className="sr-only">Мої фінанси</h1>

          <div className="flex gap-2 mb-3">
            <div className="flex-1 min-w-0">
              <Segmented<Filter> name="Чиї гроші" value={filter} options={[['all', 'Усе'], ['personal', 'Особисті'], ['business', 'Бізнес']]} onChange={f => { setFilter(f); setCategory(null) }} />
            </div>
            <Segmented name="Моя валюта" value={currency} options={CURRENCIES.map(c => [c, SIGN[c]])} onChange={c => { setCurrency(c); saveCurrency(c) }} />
          </div>

          {data && !setup && !searching && (
            <Balance mine={data.mine} business={data.business} filter={filter} currency={currency} convert={convert}
              onAdd={() => setAccount('new')} onEdit={setAccount} />
          )}

          <div className="flex items-center gap-1 h-12 mb-3">
            {searching ? (
              <div className="flex-1 flex items-center gap-2 bg-white border border-gray-200 rounded-xl pl-3.5 pr-1 h-12">
                <Search size={18} className="text-gray-400 flex-shrink-0" />
                <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Шукати за весь час" aria-label="Пошук"
                  className="flex-1 min-w-0 bg-transparent text-base focus:outline-none" />
                <button type="button" aria-label="Закрити пошук" onClick={() => { setSearching(false); setQ('') }} className="w-10 h-10 flex items-center justify-center text-gray-500"><X size={18} /></button>
              </div>
            ) : (
              <>
                <button type="button" aria-label="Попередній місяць" onClick={() => go(-1)} className="w-11 h-11 -ml-2 flex items-center justify-center rounded-full hover:bg-gray-100"><ChevronLeft size={22} /></button>
                <span className="text-lg font-semibold whitespace-nowrap" aria-live="polite">{monthName(month)}</span>
                <button type="button" aria-label="Наступний місяць" onClick={() => go(1)} className="w-11 h-11 flex items-center justify-center rounded-full hover:bg-gray-100"><ChevronRight size={22} /></button>
                {loading && data && <Loader2 size={16} className="animate-spin text-gray-400" />}
                <button type="button" aria-label="Вивантажити в Excel" onClick={() => setExporting(true)} className="ml-auto w-11 h-11 flex items-center justify-center rounded-full hover:bg-gray-100"><Download size={20} /></button>
                <button type="button" aria-label="Пошук" onClick={() => { setSearching(true); setCategory(null) }} className="w-11 h-11 -mr-2 flex items-center justify-center rounded-full hover:bg-gray-100"><Search size={20} /></button>
              </>
            )}
          </div>

          {setup ? (
            <div className="bg-white border border-gray-200 rounded-2xl p-5">
              <p className="font-semibold mb-1">Потрібен один SQL</p>
              <p className="text-sm text-gray-600">{setup}</p>
              <button type="button" onClick={load} className="mt-4 h-11 px-4 rounded-xl bg-teal-500 text-white text-sm font-medium">Готово, перевірити</button>
            </div>
          ) : !data ? (
            error
              ? <button type="button" onClick={load} className="h-11 px-4 rounded-xl bg-gray-100 text-sm font-medium">Спробувати ще раз</button>
              : <p className="flex items-center gap-2 text-sm text-gray-500 py-8 justify-center"><Loader2 size={16} className="animate-spin" /> Відкриваю записи</p>
          ) : (
            <>
              <section aria-label="Підсумок" className="bg-white border border-gray-200 rounded-2xl p-4 mb-4">
                <p className="text-sm text-gray-500">Витрати</p>
                <p className="text-3xl font-semibold tracking-tight tabular-nums mt-0.5">{about(view.sum.expense, currency)}</p>
                <div className="flex gap-6 mt-3 text-sm">
                  <p className="text-gray-500">Доходи <span className="text-gray-900 font-medium tabular-nums">{about(view.sum.income, currency)}</span></p>
                  <p className="text-gray-500">Різниця <span className="text-gray-900 font-medium tabular-nums">{about(view.sum.income - view.sum.expense, currency)}</span></p>
                </div>
                {mixed && <p className="text-xs text-gray-500 mt-2">{rates.date ? `Інші валюти за курсом НБУ на ${rates.date}` : 'Інші валюти за приблизним курсом'}</p>}

                {view.cats.length > 0 && (
                  <ul className="mt-4 pt-3 border-t border-gray-100">
                    {catRows.map(([name, v]) => (
                      <li key={name}>
                        <button type="button" aria-pressed={category === name} onClick={() => setCategory(c => (c === name ? null : name))}
                          className={`w-full text-left py-2 px-2 -mx-2 rounded-lg ${category === name ? 'bg-gray-100' : ''}`} style={{ width: 'calc(100% + 1rem)' }}>
                          <span className="flex justify-between gap-3 text-sm"><span className="truncate">{name}</span><span className="tabular-nums whitespace-nowrap">{about(v, currency)}</span></span>
                          <span className="block h-1.5 rounded-full bg-gray-100 mt-1.5 overflow-hidden"><span className="block h-full rounded-full bg-gray-500" style={{ width: `${top ? Math.max(2, (v / top) * 100) : 0}%` }} /></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {view.cats.length > 5 && (
                  <button type="button" onClick={() => setAllCats(a => !a)} className="h-10 text-sm text-gray-600 underline underline-offset-4">{allCats ? 'Згорнути' : `Ще ${view.cats.length - 5}`}</button>
                )}
              </section>

              {filter === 'business' && !q && waiting.length > 0 && (
                <div className="flex items-center gap-3 bg-white border border-gray-200 rounded-2xl pl-4 pr-2 py-2 mb-4">
                  <p className="flex-1 text-sm text-gray-700">Ще не в CRM: {waiting.length}</p>
                  <button type="button" onClick={() => setPosting(waiting)} className="h-11 px-4 rounded-xl bg-gray-100 text-sm font-medium">Провести</button>
                </div>
              )}

              {category && (
                <button type="button" onClick={() => setCategory(null)} className="h-10 pl-3.5 pr-2.5 mb-2 rounded-full bg-teal-500 text-white text-sm inline-flex items-center gap-1.5">{category}<X size={15} /></button>
              )}

              {view.days.length === 0 && (
                <p className="text-center text-sm text-gray-500 py-8 px-6">
                  {q ? 'Нічого не знайдено' : 'Тут ще порожньо. Напиши внизу, наприклад «Кава 85 грн», або натисни мікрофон і скажи це.'}
                </p>
              )}
              {view.days.map(([day, list]) => (
                <section key={day} className="mb-4">
                  <h2 className="text-sm text-gray-500 px-1 mb-1.5 first-letter:uppercase">{dayLabel(day)}</h2>
                  <ul className="bg-white border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden">
                    {list.map(e => {
                      const thumb = e.photos.map(p => data.photos[p]).find(Boolean)
                      const meta = [e.note ? e.category : null, e.scope === 'business' ? 'Бізнес' : null, nameOf(e.account_id)].filter(Boolean).join(' · ')
                      return (
                        <li key={e.id}>
                          <button type="button" onClick={() => setForm({ entry: e, isNew: false })} className="w-full min-h-16 flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-50">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            {thumb && <img src={thumb} alt="" className="w-11 h-11 rounded-lg object-cover bg-gray-100 flex-shrink-0" />}
                            <span className="flex-1 min-w-0">
                              <span className="block truncate">{e.note || e.category || 'Без нотатки'}</span>
                              {(meta || e.transaction_id) && (
                                <span className="flex items-center gap-1 text-xs text-gray-500 mt-0.5">
                                  <span className="truncate">{meta}</span>
                                  {e.transaction_id && <span className="inline-flex items-center gap-0.5 whitespace-nowrap">{meta && '·'}<Check size={12} /> у CRM</span>}
                                </span>
                              )}
                            </span>
                            <span className={`font-semibold tabular-nums whitespace-nowrap ${e.type === 'income' ? 'text-green-700' : ''}`}>{e.type === 'income' ? '+' : '−'}{money(Number(e.amount), e.currency)}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </>
          )}
        </div>
      </main>

      {/* Quick note */}
      <div className="flex-shrink-0 bg-white border-t border-gray-200" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="max-w-xl mx-auto px-3 py-2.5">
          {error && data && (
            <div role="alert" className="flex items-start gap-2 text-sm text-red-600 pl-1 pb-2">
              <p className="flex-1">{error}</p>
              <button type="button" aria-label="Закрити" onClick={() => setError('')} className="w-8 h-8 -my-1 flex items-center justify-center"><X size={16} /></button>
            </div>
          )}
          {saved && (
            <div role="status" className="rounded-xl bg-gray-100 px-3.5 py-2.5 mb-2">
              {!saved.entries ? <p className="text-sm flex items-center gap-2"><Check size={16} /> {saved.text}</p> : (
                <>
                  {saved.entries.map(e => (
                    <p key={e.id} className="text-sm flex gap-2 py-0.5">
                      <span className="font-semibold whitespace-nowrap">{e.type === 'income' ? '+' : '−'}{money(e.amount, e.currency)}</span>
                      <span className="truncate text-gray-600">{[e.note, e.category, nameOf(e.account_id), dayLabel(e.day)].filter(Boolean).join(' · ')}</span>
                    </p>
                  ))}
                  <div className="flex gap-5 text-sm font-medium">
                    {saved.entries.length === 1 && <button type="button" className="h-9 underline underline-offset-4" onClick={() => { setForm({ entry: { ...saved.entries![0], transaction_id: null, created_at: '' }, isNew: false }); setSaved(null) }}>Змінити</button>}
                    <button type="button" className="h-9 underline underline-offset-4" onClick={undo}>Скасувати</button>
                  </div>
                </>
              )}
            </div>
          )}
          {listening ? (
            <div className="flex items-center gap-3 h-12">
              <p className="flex-1 min-w-0 truncate pl-2 text-gray-600" role="status">
                {voice.state === 'reading' ? 'Розпізнаю…' : voice.heard || 'Слухаю: «таксі 200 гривень»'}
              </p>
              <button type="button" onClick={voice.stop} disabled={voice.state === 'reading'} aria-label="Готово"
                className="w-12 h-12 rounded-full bg-red-500 text-white flex items-center justify-center flex-shrink-0">
                {voice.state === 'reading' ? <Loader2 size={20} className="animate-spin" /> : <Square size={16} fill="currentColor" className="animate-pulse" />}
              </button>
            </div>
          ) : (
            <form className="flex items-center gap-1" onSubmit={e => { e.preventDefault(); quick(text) }}>
              <button type="button" aria-label="Заповнити вручну" onClick={() => setForm({ entry: blank(filter === 'business' ? 'business' : 'personal', currency), isNew: true })} className="w-11 h-12 flex items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 flex-shrink-0"><Plus size={22} /></button>
              <label className="w-11 h-12 flex items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 cursor-pointer flex-shrink-0 focus-within:ring-2 focus-within:ring-gray-400">
                <Camera size={21} /><span className="sr-only">Додати з фото</span>
                <input type="file" accept="image/*" multiple className="sr-only" onChange={e => {
                  const files = [...(e.target.files ?? [])]
                  e.target.value = ''
                  if (files.length) setForm({ entry: { ...blank(filter === 'business' ? 'business' : 'personal', currency), note: text.trim() || null }, isNew: true, files })
                }} />
              </label>
              <input value={text} onChange={e => setText(e.target.value)} disabled={busy} enterKeyHint="done" autoComplete="off" maxLength={1500}
                placeholder="Кава 85 грн" aria-label="Нотатка: що і скільки"
                className="flex-1 min-w-0 h-12 rounded-full bg-gray-100 px-4 text-base focus:outline-none focus:ring-2 focus:ring-gray-400" />
              {text.trim() || busy ? (
                <button type="submit" disabled={busy} aria-label="Записати" className="w-12 h-12 ml-1 rounded-full bg-teal-500 text-white flex items-center justify-center flex-shrink-0">{busy ? <Loader2 size={20} className="animate-spin" /> : <ArrowUp size={20} />}</button>
              ) : (
                <button type="button" onClick={() => { setError(''); setSaved(null); voice.start() }} aria-label="Сказати голосом" className="w-12 h-12 ml-1 rounded-full bg-teal-500 text-white flex items-center justify-center flex-shrink-0"><Mic size={20} /></button>
              )}
            </form>
          )}
        </div>
      </div>

      {form && (
        <EntrySheet key={form.entry.id} entry={form.entry} isNew={form.isNew} files={form.files} used={data?.used ?? []} links={data?.photos ?? {}} mine={data?.mine ?? null} convert={convert}
          onClose={() => closeForm()} onSaved={closeForm} onPost={e => setPosting([e])} />
      )}
      {account && (
        <AccountSheet account={account === 'new' ? null : account} currency={currency} onClose={() => setAccount(null)}
          onSaved={t => { setAccount(null); setSaved({ text: t }); load() }} />
      )}
      {exporting && (
        <ExportSheet month={month} filter={filter} currency={currency} convert={convert} rateDay={rates.date}
          onClose={() => setExporting(false)} onDone={() => { setExporting(false); setSaved({ text: 'Файл готовий' }) }} />
      )}
      {posting && (
        <PostSheet entries={posting} convert={convert} onClose={() => setPosting(null)} onDone={t => { setPosting(null); setSaved({ text: t }); load() }} />
      )}
    </div>
  )
}
