'use client'

import { useEffect, useRef, useState } from 'react'
import { Camera, Check, Loader2, Send, Trash2, Undo2, X } from 'lucide-react'
import { CATEGORIES, CURRENCIES, SIGN, type Draft, type Entry } from '@/lib/myMoney'
import Sheet, { Segmented, field, label } from './Sheet'
import { autoAccount, call, money, rememberAccount, toNumber, uploadPhoto, withAccount, type Convert, type Loaded } from './client'

interface Props {
  entry: Draft | Entry
  isNew: boolean
  files?: File[]                       // photos picked before the form opened
  used: Loaded['used']
  links: Record<string, string>
  mine: Loaded['mine']
  convert: Convert
  onClose: () => void
  onSaved: (text: string) => void
  onPost: (e: Entry) => void
}

export default function EntrySheet({ entry, isNew, files, used, links, mine, convert, onClose, onSaved, onPost }: Props) {
  const [e, setE] = useState<Draft>(entry)
  const [amount, setAmount] = useState(entry.amount ? String(entry.amount).replace('.', ',') : '')
  // undefined = nobody chose yet, the usual account is suggested
  const [picked, setPicked] = useState<string | null | undefined>(isNew ? undefined : entry.account_id ?? null)
  const [onAccount, setOnAccount] = useState<string | null>(entry.account_amount ? String(entry.account_amount).replace('.', ',') : null)
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>(entry.photos.map(p => ({ path: p, url: links[p] ?? '' })))
  const [uploading, setUploading] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sure, setSure] = useState(false)
  const added = useRef<string[]>([])
  const closed = useRef(false)
  const posted = !isNew && !!(entry as Entry).transaction_id
  const set = (p: Partial<Draft>) => setE(x => ({ ...x, ...p }))

  const drop = (paths: string[]) => { if (paths.length) call('POST', '', { action: 'drop', paths }).catch(() => {}) }

  async function addFiles(list: File[]) {
    setError('')
    for (const f of list.slice(0, 10 - photos.length)) {
      setUploading(n => n + 1)
      try {
        const path = await uploadPhoto(f)
        if (closed.current) { drop([path]); return }
        added.current.push(path)
        setPhotos(p => [...p, { path, url: URL.createObjectURL(f) }])
      } catch (err) { setError((err as Error).message) } finally { setUploading(n => n - 1) }
    }
  }
  useEffect(() => {
    if (!files?.length) return
    const t = setTimeout(() => addFiles(files), 0)
    return () => clearTimeout(t)
    // only the photos the form was opened with
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function cancel() {
    if (busy) return
    closed.current = true
    drop(added.current)
    onClose()
  }

  const accountId = picked === undefined ? autoAccount(e, mine) : picked
  const account = e.scope === 'personal' ? mine?.find(a => a.id === accountId) : undefined
  const other = account && account.currency !== e.currency ? account : undefined
  const ownSum = onAccount ?? (other ? String(Math.round(convert(toNumber(amount) || 0, e.currency, other.currency) * 100) / 100).replace('.', ',') : '')

  async function run(job: () => Promise<unknown>, done: string) {
    if (busy) return
    setBusy(true); setError('')
    try { await job(); onSaved(done) } catch (err) { setError((err as Error).message); setBusy(false) }
  }

  function save(then?: 'post') {
    const n = toNumber(amount)
    if (!(n > 0)) { setError('Вкажи суму'); return }
    if (other && !(toNumber(ownSum) > 0)) { setError(`Вкажи суму на рахунку «${other.name}»`); return }
    const next = withAccount({ ...e, amount: n, photos: photos.map(p => p.path) }, accountId, mine, convert, other ? toNumber(ownSum) : undefined)
    if (picked && account) rememberAccount(account)
    run(async () => {
      if (isNew) await call('POST', '', { action: 'add', entries: [next] })
      else await call('PATCH', '', next)
      drop(added.current.filter(p => !next.photos.includes(p)))
      if (then) onPost({ ...next, transaction_id: null, created_at: '' })
    }, then ? '' : isNew ? 'Записано' : 'Збережено')
  }

  const options = [...new Set([
    ...used.filter(c => c.type === e.type && c.scope === e.scope).map(c => c.category),
    ...CATEGORIES[e.type],
  ])]
  const shown = options.slice(0, 24)
  if (e.category && !shown.includes(e.category)) shown.unshift(e.category)

  return (
    <Sheet title={isNew ? 'Новий запис' : 'Запис'} onClose={cancel} footer={
      <div className="flex gap-2">
        {!isNew && (
          <button type="button" disabled={busy}
            onClick={() => (sure ? run(() => call('DELETE', `?id=${e.id}`), 'Видалено') : setSure(true))}
            className={`h-12 rounded-xl flex items-center justify-center gap-2 text-sm font-medium ${sure ? 'px-4 bg-red-500 text-white' : 'w-12 bg-gray-100 text-gray-600'}`}
            aria-label={sure ? 'Так, видалити' : 'Видалити запис'}>
            <Trash2 size={18} />{sure && 'Так, видалити'}
          </button>
        )}
        <button type="button" onClick={() => save()} disabled={busy || uploading > 0}
          className="flex-1 h-12 rounded-xl bg-teal-500 text-white font-medium flex items-center justify-center gap-2 disabled:opacity-60">
          {busy || uploading > 0 ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
          {uploading > 0 ? 'Завантажую фото' : 'Зберегти'}
        </button>
      </div>
    }>
      <div className="flex flex-col gap-4 pt-1">
        {posted && (
          <div className="rounded-xl bg-gray-100 px-3.5 py-3 text-sm text-gray-700">
            <p>Проведено в CRM. Сума, валюта й дата закриті, щоб рахунок сходився.{sure && ' Якщо видалити запис, операція в CRM залишиться.'}</p>
            <button type="button" disabled={busy} onClick={() => run(() => call('POST', '', { action: 'unpost', id: e.id }), 'Проведення скасовано, рахунок повернуто')}
              className="mt-2 h-10 px-3 -ml-1 rounded-lg inline-flex items-center gap-2 font-medium text-gray-900 hover:bg-white">
              <Undo2 size={16} /> Скасувати проведення
            </button>
          </div>
        )}

        <Segmented name="Тип" value={e.type} disabled={posted} options={[['expense', 'Витрата'], ['income', 'Дохід']]} onChange={type => set({ type, category: null })} />

        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <label className={label} htmlFor="mm-amount">Сума</label>
            <input id="mm-amount" inputMode="decimal" autoComplete="off" autoFocus={isNew && !files?.length} disabled={posted} value={amount} placeholder="0"
              onChange={x => { setAmount(x.target.value.replace(/[^\d.,\s]/g, '')); setOnAccount(null) }}
              className={`${field} !h-14 !text-2xl font-semibold disabled:opacity-60`} />
          </div>
          <div>
            <span className={label}>Валюта</span>
            <div className="flex h-14 items-center">
              <Segmented name="Валюта" value={e.currency} disabled={posted} options={CURRENCIES.map(c => [c, SIGN[c]])} onChange={currency => { set({ currency }); setOnAccount(null) }} />
            </div>
          </div>
        </div>

        <div>
          <label className={label} htmlFor="mm-note">Нотатка</label>
          <textarea id="mm-note" rows={2} value={e.note ?? ''} maxLength={1000} onChange={x => set({ note: x.target.value })} placeholder="За що або кому"
            className={`${field} !h-auto py-3 resize-none`} />
        </div>

        <div>
          <label className={label} htmlFor="mm-category">Категорія</label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {shown.map(c => (
              <button key={c} type="button" aria-pressed={e.category === c} onClick={() => set({ category: e.category === c ? null : c })}
                className={`h-10 px-3.5 rounded-full text-sm ${e.category === c ? 'bg-teal-500 text-white' : 'bg-gray-100 text-gray-700'}`}>{c}</button>
            ))}
          </div>
          <input id="mm-category" value={e.category ?? ''} maxLength={60} onChange={x => set({ category: x.target.value })} placeholder="Або впиши свою" className={field} />
        </div>

        <div className="flex gap-2 items-end">
          <div className="flex-1 min-w-0">
            <label className={label} htmlFor="mm-day">Дата</label>
            <input id="mm-day" type="date" disabled={posted} value={e.day} onChange={x => x.target.value && set({ day: x.target.value })} className={`${field} disabled:opacity-60`} />
          </div>
          <div className="flex-1">
            <span className={label}>Чиї гроші</span>
            <Segmented name="Чиї гроші" value={e.scope} options={[['personal', 'Особисті'], ['business', 'Бізнес']]} onChange={scope => set({ scope })} />
          </div>
        </div>

        {!posted && e.scope === 'personal' && !!mine?.length && (
          <div>
            <label className={label} htmlFor="mm-account">{e.type === 'income' ? 'Куди прийшли' : 'Звідки гроші'}</label>
            <select id="mm-account" value={account?.id ?? ''} onChange={x => { setPicked(x.target.value || null); setOnAccount(null) }} className={field}>
              <option value="">Не змінювати мої рахунки</option>
              {mine.map(a => <option key={a.id} value={a.id}>{a.name} ({money(Number(a.balance), a.currency)})</option>)}
            </select>
            {other && (
              <div className="mt-3">
                <label className={label} htmlFor="mm-own">Сума на рахунку, {other.currency} (за курсом НБУ, можна змінити)</label>
                <input id="mm-own" inputMode="decimal" autoComplete="off" value={ownSum} onChange={x => setOnAccount(x.target.value.replace(/[^\d.,\s]/g, ''))} className={field} />
              </div>
            )}
          </div>
        )}

        <div>
          <span className={label}>Фото</span>
          <div className="flex flex-wrap gap-2">
            {photos.map(p => (
              <div key={p.path} className="relative">
                <a href={p.url || undefined} target="_blank" rel="noreferrer" aria-label="Відкрити фото">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="Фото до запису" className="w-20 h-20 rounded-xl object-cover bg-gray-100" />
                </a>
                <button type="button" aria-label="Прибрати фото" onClick={() => setPhotos(x => x.filter(y => y.path !== p.path))}
                  className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-gray-900 text-white flex items-center justify-center border-2 border-white"><X size={14} /></button>
              </div>
            ))}
            {photos.length < 10 && (
              <label className="w-20 h-20 rounded-xl bg-gray-100 text-gray-600 flex flex-col items-center justify-center gap-1 text-xs cursor-pointer focus-within:ring-2 focus-within:ring-gray-400">
                {uploading > 0 ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />} Додати
                <input type="file" accept="image/*" multiple className="sr-only" onChange={x => { addFiles([...(x.target.files ?? [])]); x.target.value = '' }} />
              </label>
            )}
          </div>
        </div>

        {!posted && (
          <button type="button" onClick={() => save('post')} disabled={busy || uploading > 0}
            className="h-12 rounded-xl border border-gray-200 text-gray-900 font-medium flex items-center justify-center gap-2 disabled:opacity-60">
            <Send size={16} /> Зберегти і провести в CRM
          </button>
        )}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </Sheet>
  )
}
