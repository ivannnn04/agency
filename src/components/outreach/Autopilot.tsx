'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Loader2, Send, RefreshCw, SkipForward, Ban, Plus, Trash2, Copy, Check, Pause, Play, Bot, Save, RotateCcw,
} from 'lucide-react'

// Outreach autopilot in the CRM: decisions queue, rejected jobs with reasons,
// connected accounts (one Chrome extension each), cases, every setting,
// and the log. All reads/writes go through /api/outreach/admin.

interface Account {
  id: string; platform: 'dribbble' | 'behance'; handle: string; owner_name: string | null; sender_name: string | null
  voice: 'we' | 'i'; status: 'active' | 'paused'; pause_reason: string | null; paused_until: string | null
  auto_send: boolean; daily_limit: number; followup_daily_limit: number; min_credits: number; credits: number | null
  test_passed: boolean; ext_version: string | null; last_seen_at: string | null; last_scan_at: string | null; paired: boolean
  specialties?: string[] | null; seen_handle?: string | null; seen_handle_at?: string | null
}
interface AccStats {
  sent: number; sent_7d: number; replied: number; won: number; reply_rate: number; revenue: number; bids_24h: number; queued: number
  categories: { key: string; label: string; sent: number; replied: number }[]
}
interface Job {
  id: string; platform: string; url: string | null; title: string | null; brief: string | null; budget_text: string | null
  client_name: string | null; status: string; reject_reason: string | null; score: number | null; score_reason: string | null
  account_id: string | null; bid_text: string | null; bid_problem: string | null; created_at: string
}
interface CaseRow {
  id: string; account_id: string | null; platform: string | null; code: string | null; label: string | null; industry: string | null
  kind: string | null; title: string; fits: string | null; url: string; extra_urls: string[] | null; proofs: string[] | null; active: boolean
  details?: string | null; shots?: { url: string; title: string; types?: string; summary?: string }[] | null
}
type Settings = Record<string, unknown> & {
  auto_enabled: boolean; bid_all: boolean; every_account: boolean; followups_auto: boolean; budget_floor_usd: number; min_score_auto: number; min_score_card: number; pass_limit: number; scan_minutes: number
  max_failures_24h: number; repeat_client_days: number; stop_topics: string[]; lead_magnets: string[]; identity: string
  services: string[]
  no_budget_cost: { min: number; max: number }; digest_hours: number; rate_limit_pause_hours: number
  selectors: Record<string, Record<string, string>>
}
interface Overview {
  accounts: Account[]; settings: Settings; cases: CaseRow[]
  usage: { purpose: string; model: string; input_tokens: number | null; output_tokens: number | null; ok: boolean }[]
  telegram: { token: boolean; admin: boolean; secret: boolean }; anthropic: boolean
  services: { key: string; label: string }[]
  categories?: { key: string; label: string }[]
  stats?: Record<string, AccStats>
}

const TABS = [
  ['queue', 'Черга рішень'], ['rejected', 'Відсіяні'], ['accounts', 'Акаунти'],
  ['cases', 'Кейси'], ['settings', 'Налаштування'], ['log', 'Журнал'],
] as const
type Tab = typeof TABS[number][0]

const STATUS_LABEL: Record<string, string> = {
  waiting: 'чекає місця в акаунта', new: 'нова', processing: 'обробляється', detail: 'читаю сторінку', card: 'чекає рішення', approved: 'у черзі на відправку',
  failed: 'не надіслано', sent: 'надіслано', rejected: 'відсіяно', scam: 'скам', skipped: 'пропущено',
}
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'
const ago = (d: string | null) => {
  if (!d) return 'ніколи'
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000)
  return m < 1 ? 'щойно' : m < 60 ? `${m} хв тому` : m < 1440 ? `${Math.round(m / 60)} год тому` : `${Math.round(m / 1440)} дн тому`
}

async function admin(body: Record<string, unknown>) {
  const res = await fetch('/api/outreach/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Помилка')
  return data
}

const input = 'border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white w-full'
const btn = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors disabled:opacity-40'
const dark = `${btn} bg-gray-900 hover:bg-gray-700 text-white`
const light = `${btn} bg-white border border-gray-200 hover:border-gray-300 text-gray-700`

export default function Autopilot() {
  const [tab, setTab] = useState<Tab>('queue')
  const [ov, setOv] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [now, setNow] = useState(0)

  const load = useCallback(() => {
    let alive = true
    fetch('/api/outreach/admin?view=overview').then(r => r.json()).then(d => {
      if (!alive) return
      if (d.error) setError(d.error); else { setOv(d); setError('') }
    })
    return () => { alive = false }
  }, [])
  useEffect(() => load(), [load, now])

  if (error) return <div className="bg-red-50 border border-red-100 text-red-600 text-sm rounded-2xl px-4 py-3">{error}</div>
  if (!ov) return <p className="text-xs text-gray-300 py-6">Завантаження...</p>

  const setupMissing = [
    !ov.anthropic && 'ANTHROPIC_API_KEY',
    !ov.telegram.token && 'TELEGRAM_BOT_TOKEN', !ov.telegram.admin && 'TELEGRAM_ADMIN_ID',
    !ov.telegram.secret && 'TELEGRAM_WEBHOOK_SECRET',
  ].filter(Boolean)

  return (
    <div>
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <span className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg ${ov.settings.auto_enabled ? 'bg-teal-50 text-teal-700' : 'bg-gray-100 text-gray-500'}`}>
          <Bot size={13} /> Автопілот {ov.settings.auto_enabled ? 'увімкнено' : 'вимкнено'}
        </span>
        <span className="text-xs text-gray-400">
          {ov.accounts.filter(a => a.paired).length} з {ov.accounts.length} акаунтів підключено · поріг ${ov.settings.budget_floor_usd}
        </span>
        <button className={`${light} ml-auto`} onClick={async () => { await admin({ op: 'tick' }).catch(e => setError(e.message)); setNow(Date.now()) }}>
          <RefreshCw size={12} /> Обробити зараз
        </button>
      </div>
      {setupMissing.length > 0 && (
        <div className="bg-amber-50 border border-amber-100 text-amber-700 text-xs rounded-2xl px-4 py-3 mb-4">
          Не налаштовано у Vercel: {setupMissing.join(', ')}. Додай змінні й зроби Redeploy.
        </div>
      )}

      <div className="flex items-center gap-1.5 mb-4 flex-wrap">
        {TABS.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${tab === k ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'queue' && <Jobs ov={ov} statuses="card,failed,approved,detail,new,processing,waiting" mode="queue" />}
      {tab === 'rejected' && <Jobs ov={ov} statuses="rejected,scam,skipped" mode="rejected" />}
      {tab === 'accounts' && <Accounts ov={ov} reload={() => setNow(Date.now())} />}
      {tab === 'cases' && <Cases ov={ov} reload={() => setNow(Date.now())} />}
      {tab === 'settings' && <SettingsTab ov={ov} reload={() => setNow(Date.now())} />}
      {tab === 'log' && <Log ov={ov} />}
    </div>
  )
}

// ---------------------------------------------------------------- jobs ----

function Jobs({ ov, statuses, mode }: { ov: Overview; statuses: string; mode: 'queue' | 'rejected' }) {
  const [jobs, setJobs] = useState<Job[] | null>(null)
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState<string>('')
  const [msg, setMsg] = useState('')
  const [edits, setEdits] = useState<Record<string, string>>({})

  useEffect(() => {
    let alive = true
    fetch(`/api/outreach/admin?view=jobs&status=${statuses}`).then(r => r.json()).then(d => { if (alive) setJobs(d.jobs ?? []) })
    return () => { alive = false }
  }, [statuses, tick])

  async function act(op: string, id: string, extra: Record<string, unknown> = {}) {
    setBusy(id + op); setMsg('')
    try {
      const r = await admin({ op, id, ...extra })
      if (r.message) setMsg(r.message)
    } catch (e) { setMsg((e as Error).message) }
    setBusy(''); setTick(t => t + 1)
  }

  if (!jobs) return <p className="text-xs text-gray-300 py-6">Завантаження...</p>
  const acc = (id: string | null) => ov.accounts.find(a => a.id === id)

  const reasons = new Map<string, number>()
  if (mode === 'rejected') for (const j of jobs) {
    const k = (j.reject_reason ?? '—').replace(/\$\d+/g, '$…').split(' — ')[0]
    reasons.set(k, (reasons.get(k) ?? 0) + 1)
  }

  return (
    <div className="flex flex-col gap-2">
      {msg && <div className="bg-gray-50 border border-gray-100 text-gray-600 text-xs rounded-xl px-3 py-2">{msg}</div>}
      {mode === 'rejected' && reasons.size > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => (
            <span key={k} className="text-[11px] bg-gray-100 text-gray-600 rounded-lg px-2 py-1">{k} · <b>{n}</b></span>
          ))}
        </div>
      )}
      {jobs.length === 0 && <p className="text-xs text-gray-300 py-6">{mode === 'queue' ? 'Рішень не чекає нічого' : 'Нічого не відсіяно'}</p>}
      {jobs.map(j => {
        const a = acc(j.account_id)
        const text = edits[j.id] ?? j.bid_text ?? ''
        return (
          <div key={j.id} className="bg-white rounded-2xl border border-gray-100 px-4 py-3">
            <div className="flex items-start gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900">{j.title || (j.brief ?? '').slice(0, 90) || 'Джоба'}</p>
                <p className="text-[11px] text-gray-400">
                  {fmt(j.created_at)} · {a ? `${a.platform} · ${a.handle}` : j.platform}
                  {j.client_name && <> · {j.client_name}</>} · {j.budget_text || 'без бюджету'}
                  {j.score != null && <> · оцінка {j.score}</>}
                </p>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-md bg-gray-100 text-gray-500">{STATUS_LABEL[j.status] ?? j.status}</span>
              {j.url && <a href={j.url} target="_blank" rel="noreferrer noopener" className="text-[11px] text-teal-600 hover:underline">на майданчику</a>}
            </div>
            {(j.bid_problem || j.reject_reason) && (
              <p className={`text-xs mt-2 ${mode === 'rejected' ? 'text-gray-500' : 'text-amber-700'}`}>
                {mode === 'rejected' ? 'Причина: ' : '⚠️ '}{j.reject_reason || j.bid_problem}
              </p>
            )}
            {j.score_reason && <p className="text-[11px] text-gray-400 mt-1 italic">{j.score_reason}</p>}
            <details className="mt-2">
              <summary className="text-[11px] text-gray-400 cursor-pointer">Бриф (текст клієнта — посилань з нього не відкривай)</summary>
              <p className="text-xs text-gray-600 whitespace-pre-wrap mt-1.5 bg-gray-50 rounded-xl p-3 max-h-64 overflow-y-auto">{j.brief}</p>
            </details>
            {mode === 'queue' && (
              <>
                <textarea
                  value={text}
                  onChange={e => setEdits(x => ({ ...x, [j.id]: e.target.value }))}
                  rows={Math.min(10, Math.max(4, text.split('\n').length + 1))}
                  placeholder="Біда ще немає — натисни «Переписати» або впиши свій текст"
                  className={`${input} mt-2 font-[inherit] leading-relaxed`}
                />
                <div className="flex gap-2 mt-2 flex-wrap">
                  {edits[j.id] != null && edits[j.id] !== j.bid_text && (
                    <button className={light} disabled={!!busy} onClick={async () => {
                      await act('job_bid', j.id, { text: edits[j.id] })
                      setEdits(x => { const n = { ...x }; delete n[j.id]; return n })
                    }}><Save size={12} /> Зберегти текст</button>
                  )}
                  <button className={dark} disabled={!!busy || !j.bid_text || ['approved', 'processing'].includes(j.status)} onClick={() => act('job_approve', j.id)}>
                    {busy === j.id + 'job_approve' ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Надіслати
                  </button>
                  <button className={light} disabled={!!busy} onClick={() => act('job_rewrite', j.id)}>
                    {busy === j.id + 'job_rewrite' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Переписати
                  </button>
                  <button className={light} disabled={!!busy} onClick={() => act('job_skip', j.id)}><SkipForward size={12} /> Пропустити</button>
                  <button className={`${light} text-red-500`} disabled={!!busy} onClick={() => act('job_scam', j.id)}><Ban size={12} /> Скам</button>
                </div>
              </>
            )}
            {mode === 'rejected' && j.status !== 'scam' && (
              <button className={`${light} mt-2`} disabled={!!busy} onClick={() => act('job_reconsider', j.id)}>
                {busy === j.id + 'job_reconsider' ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} Все ж написати бід
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ------------------------------------------------------------ accounts ----

function Accounts({ ov, reload }: { ov: Overview; reload: () => void }) {
  const [draft, setDraft] = useState({ platform: 'dribbble', handle: '', owner_name: '', sender_name: '', voice: 'we' })
  const [codes, setCodes] = useState<Record<string, { code: string; expires: string }>>({})
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState('')
  const [clock, setClock] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const update = async (id: string, patch: Record<string, unknown>) => {
    try { await admin({ op: 'account_update', id, ...patch }); reload() } catch (e) { setErr((e as Error).message) }
  }

  const stats = ov.stats ?? {}
  const cats = ov.categories ?? []
  const pct = (x: number) => `${Math.round(x * 100)}%`

  return (
    <div className="flex flex-col gap-3">
      {err && <p className="text-xs text-red-500">{err}</p>}
      {ov.accounts.length > 0 && (
        <div className="bg-white rounded-2xl border border-gray-100 overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[11px] text-gray-400 text-left">
                <th className="px-3 py-2 font-medium">Акаунт · 30 днів</th>
                <th className="px-3 py-2 font-medium text-right">Подано</th>
                <th className="px-3 py-2 font-medium text-right">Відповіли</th>
                <th className="px-3 py-2 font-medium text-right">%</th>
                <th className="px-3 py-2 font-medium text-right">Виграно</th>
                <th className="px-3 py-2 font-medium text-right">Сума</th>
                <th className="px-3 py-2 font-medium text-right">За добу / стеля</th>
                <th className="px-3 py-2 font-medium">Вхід у браузері</th>
              </tr>
            </thead>
            <tbody>
              {ov.accounts.slice().sort((x, y) => (stats[y.id]?.sent ?? 0) - (stats[x.id]?.sent ?? 0)).map(a => {
                const st = stats[a.id]
                return (
                  <tr key={a.id} className="border-t border-gray-50">
                    <td className="px-3 py-2 text-gray-800 whitespace-nowrap">{a.platform === 'dribbble' ? 'Dribbble' : 'Behance'} · <b>{a.handle}</b>{a.owner_name ? <span className="text-gray-400"> · {a.owner_name}</span> : null}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{st?.sent ?? 0}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{st?.replied ?? 0}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{st?.sent ? pct(st.reply_rate) : '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{st?.won ?? 0}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{st?.revenue ? `$${Math.round(st.revenue).toLocaleString('en-US')}` : '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{st?.bids_24h ?? 0} / {a.daily_limit}</td>
                    <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{a.seen_handle ? `@${a.seen_handle}` : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="text-[11px] text-gray-400 px-3 pb-2">
            {ov.settings.every_account
              ? 'Кожен акаунт пише свій лист на кожен свіжий бриф зі своєї дошки, у межах своєї денної стелі. Щойно клієнт відповів одному, решта йому більше не пишуть.'
              : 'Кожен бриф бере один акаунт: живий, що подає цей тип робіт, з найбільшим запасом на сьогодні.'} Відповіді рахуються з вхідних того самого акаунта.
          </p>
        </div>
      )}
      {ov.accounts.map(a => {
        const online = a.last_seen_at && clock - new Date(a.last_seen_at).getTime() < 30 * 60_000
        const st = stats[a.id]
        const specs = a.specialties ?? []
        const loginPause = a.status === 'paused' && /^(wrong_account|same_login)/.test(a.pause_reason ?? '')
        return (
          <div key={a.id} className="bg-white rounded-2xl border border-gray-100 p-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`w-2 h-2 rounded-full ${!a.paired ? 'bg-gray-300' : a.status === 'paused' ? 'bg-amber-500' : online ? 'bg-emerald-500' : 'bg-red-500'}`} />
              <p className="text-sm font-semibold text-gray-900">{a.platform === 'dribbble' ? 'Dribbble' : 'Behance'} · {a.handle}</p>
              <span className="text-[11px] text-gray-400">
                {a.paired ? `на зв'язку ${ago(a.last_seen_at)} · дошка ${ago(a.last_scan_at)}${a.platform === 'behance' ? '' : ` · кредитів ${a.credits ?? '—'}`}${a.ext_version ? ` · v${a.ext_version}` : ''}` : 'розширення не підключено'}
              </span>
              <div className="ml-auto flex gap-1.5">
                <button className={light} onClick={async () => {
                  const r = await admin({ op: 'account_pair_code', id: a.id }).catch(e => { setErr(e.message); return null })
                  if (r) { setCodes(c => ({ ...c, [a.id]: { code: r.code, expires: r.expires } })); reload() }
                }}>Код підключення</button>
                {a.status === 'active'
                  ? <button className={light} onClick={() => update(a.id, { status: 'paused' })}><Pause size={12} /> Пауза</button>
                  : <button className={light} onClick={() => update(a.id, { status: 'active' })}><Play size={12} /> Продовжити</button>}
                <button className={`${light} text-red-400`} onClick={async () => {
                  if (!confirm(`Видалити акаунт ${a.handle}? Розширення відключиться.`)) return
                  await admin({ op: 'account_delete', id: a.id }); reload()
                }}><Trash2 size={12} /></button>
              </div>
            </div>
            {a.status === 'paused' && a.pause_reason && (
              <p className="text-xs text-amber-700 mt-2">⏸ {a.pause_reason}{a.paused_until ? ` · продовжить сам ${fmt(a.paused_until)}` : loginPause ? ' · перевір, у який акаунт увійдено в цьому профілі Chrome' : ' · пройди перевірку руками в цьому Chrome і натисни «Продовжити» (або /resume)'}</p>
            )}
            <div className="flex items-center gap-2 flex-wrap mt-2 text-[11px] text-gray-500">
              <span>У браузері увійдено як: <b className="text-gray-800">{a.seen_handle ? `@${a.seen_handle}` : 'ще не видно'}</b>{a.seen_handle_at ? ` · ${ago(a.seen_handle_at)}` : ''}</span>
              {(a.seen_handle || loginPause) && (
                <button className="underline hover:text-gray-800" onClick={async () => {
                  if (!confirm(`Запам'ятати новий вхід для ${a.handle}? Наступна сторінка, яку прочитає розширення, задасть його заново.`)) return
                  try { await admin({ op: 'account_login_reset', id: a.id }); reload() } catch (e) { setErr((e as Error).message) }
                }}>Підтвердити новий вхід</button>
              )}
              {a.paired && !a.ext_version?.match(/^1\.(7|8|9)|^[2-9]\./) && a.platform !== 'behance' && <span className="text-amber-600">онови розширення до 1.7.0, щоб бачити вхід</span>}
              {a.paired && a.platform === 'behance' && !a.ext_version?.match(/^1\.(9|[1-9]\d)|^[2-9]\./) && <span className="text-amber-600">онови розширення до 1.9.0: старіше не вміє Behance</span>}
            </div>
            <div className="mt-2">
              <p className="text-[11px] text-gray-400 mb-1">Що подає {specs.length === 0 && <span>— усе</span>}</p>
              <div className="flex flex-wrap gap-1.5">
                {cats.map(c => {
                  const on = specs.includes(c.key)
                  return (
                    <button key={c.key} onClick={() => update(a.id, { specialties: on ? specs.filter(k => k !== c.key) : [...specs, c.key] })}
                      className={`text-[11px] px-2 py-1 rounded-lg border ${on ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'}`}>
                      {c.label}
                    </button>
                  )
                })}
              </div>
            </div>
            {st && st.sent > 0 && (
              <div className="mt-2 text-[11px] text-gray-500">
                <p>30 днів: подано <b>{st.sent}</b> (за 7 днів {st.sent_7d}) · відповіли <b>{st.replied}</b> ({pct(st.reply_rate)}) · виграно <b>{st.won}</b>{st.queued ? ` · у черзі ${st.queued}` : ''}</p>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {st.categories.map(c => (
                    <span key={c.key} className="bg-gray-50 rounded-md px-2 py-0.5">{c.label}: {c.sent} → {c.replied}</span>
                  ))}
                </div>
              </div>
            )}
            {codes[a.id] && (
              <div className="mt-3 flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2">
                <span className="text-lg font-mono font-bold tracking-widest">{codes[a.id].code}</span>
                <button className="text-gray-400 hover:text-gray-600" onClick={() => { navigator.clipboard.writeText(codes[a.id].code); setCopied(a.id) }}>
                  {copied === a.id ? <Check size={14} /> : <Copy size={14} />}
                </button>
                <span className="text-[11px] text-gray-400">Встав у розширення в Chrome-профілі цього акаунта · діє до {fmt(codes[a.id].expires)}</span>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
              <label className="text-[11px] text-gray-400 flex items-center gap-2 col-span-2 sm:col-span-1">
                <input type="checkbox" checked={a.auto_send} onChange={e => update(a.id, { auto_send: e.target.checked })} />
                Автовідправка
              </label>
              <span className="text-[11px] text-gray-400 flex items-center gap-1">
                Тест: {a.test_passed ? <b className="text-teal-600">пройдено</b> : <b>ще ні</b>}
                {a.test_passed && <button className="underline ml-1" onClick={() => update(a.id, { test_passed: false })}>скинути</button>}
              </span>
              <NumberField label="Автобідів / добу" value={a.daily_limit} onSave={v => update(a.id, { daily_limit: v })} />
              {a.platform !== 'behance' && <NumberField label="Мін. кредитів" value={a.min_credits} onSave={v => update(a.id, { min_credits: v })} />}
              <NumberField label="Фолоуапів / добу" value={a.followup_daily_limit} onSave={v => update(a.id, { followup_daily_limit: v })} />
              <TextField label="Ім'я в бідах (латинкою, підпис листа)" value={a.sender_name ?? ''} onSave={v => update(a.id, { sender_name: v || null })} />
              <label className="text-[11px] text-gray-400">Голос
                <select value={a.voice} onChange={e => update(a.id, { voice: e.target.value })} className={input}>
                  <option value="we">«we» — студія</option><option value="i">«I» — перша особа</option>
                </select>
              </label>
            </div>
          </div>
        )
      })}

      <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-4 flex flex-col gap-2">
        <p className="text-xs font-semibold text-gray-500">Додати акаунт</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <select value={draft.platform} onChange={e => setDraft(d => ({ ...d, platform: e.target.value }))} className={input}>
            <option value="dribbble">Dribbble</option><option value="behance">Behance</option>
          </select>
          <input className={input} placeholder="Нік на платформі" value={draft.handle} onChange={e => setDraft(d => ({ ...d, handle: e.target.value }))} />
          <input className={input} placeholder="Чий акаунт" value={draft.owner_name} onChange={e => setDraft(d => ({ ...d, owner_name: e.target.value }))} />
          <input className={input} placeholder="Ім'я в бідах, латинкою" value={draft.sender_name} onChange={e => setDraft(d => ({ ...d, sender_name: e.target.value }))} />
          <button className={dark} disabled={!draft.handle.trim()} onClick={async () => {
            try { await admin({ op: 'account_create', ...draft, handle: draft.handle.trim() }); setDraft(d => ({ ...d, handle: '', owner_name: '', sender_name: '' })); reload() }
            catch (e) { setErr((e as Error).message) }
          }}><Plus size={12} /> Додати</button>
        </div>
      </div>
    </div>
  )
}

function NumberField({ label, value, onSave }: { label: string; value: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value))
  return (
    <label className="text-[11px] text-gray-400">{label}
      <input className={input} inputMode="numeric" value={v} onChange={e => setV(e.target.value)}
        onBlur={() => { const n = Number(v); if (Number.isFinite(n) && n !== value) onSave(n) }} />
    </label>
  )
}
function TextField({ label, value, onSave, area }: { label: string; value: string; onSave: (v: string) => void; area?: boolean }) {
  const [v, setV] = useState(value)
  const props = { className: input, value: v, onBlur: () => { if (v !== value) onSave(v.trim()) } }
  return (
    <label className="text-[11px] text-gray-400 block">{label}
      {area
        ? <textarea {...props} rows={4} onChange={e => setV(e.target.value)} />
        : <input {...props} onChange={e => setV(e.target.value)} />}
    </label>
  )
}

// --------------------------------------------------------------- cases ----

function Cases({ ov, reload }: { ov: Overview; reload: () => void }) {
  const empty = { platform: 'dribbble', code: '', label: '', title: '', industry: '', kind: '', fits: '', url: '', proof: '' }
  const [draft, setDraft] = useState(empty)
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState<'all' | 'dribbble' | 'behance'>('all')
  const save = async (body: Record<string, unknown>) => {
    setErr('')
    try { await admin({ op: 'case_save', ...body }); reload(); return true } catch (e) { setErr((e as Error).message); return false }
  }
  const list = ov.cases.filter(c => filter === 'all' || (c.platform ?? 'dribbble') === filter)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-gray-400">
        Бібліотека з плейбука. У листі на Dribbble — тільки кейси Dribbble; на Behance — кейси Behance і Dribbble.
        Лист бере 1–2 кейси з галузі клієнта; речення-доказ Claude адаптує під бриф.
      </p>
      <div className="flex gap-1.5">
        {(['all', 'dribbble', 'behance'] as const).map(k => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium ${filter === k ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-500'}`}>
            {k === 'all' ? `Усі · ${ov.cases.length}` : k === 'dribbble' ? `Dribbble · ${ov.cases.filter(c => (c.platform ?? 'dribbble') === 'dribbble').length}` : `Behance · ${ov.cases.filter(c => c.platform === 'behance').length}`}
          </button>
        ))}
      </div>
      {err && <p className="text-xs text-red-500">{err}</p>}
      {list.map(c => (
        <div key={c.id} className={`bg-white rounded-2xl border border-gray-100 p-3 ${c.active ? '' : 'opacity-50'}`}>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border ${c.platform === 'behance' ? 'bg-[#1769ff]/10 text-[#1769ff] border-[#1769ff]/30' : 'bg-[#ea4c89]/10 text-[#ea4c89] border-[#ea4c89]/30'}`}>{c.platform ?? 'dribbble'}</span>
            {c.code && <span className="text-[11px] font-mono font-semibold text-gray-700">{c.code}</span>}
            <span className="text-sm font-medium text-gray-900">{c.title}</span>
            <span className="text-[11px] text-gray-400">{c.industry} · {c.kind}</span>
            <div className="ml-auto flex gap-1.5">
              <button className={light} onClick={() => save({ id: c.id, active: !c.active })}>{c.active ? 'Вимкнути' : 'Увімкнути'}</button>
              <button className={`${light} text-red-400`} onClick={async () => { if (confirm('Видалити кейс?')) { await admin({ op: 'case_delete', id: c.id }); reload() } }}><Trash2 size={12} /></button>
            </div>
          </div>
          <p className="text-[11px] text-gray-500 mt-1">Мітка: <b>{c.label}</b> · <a href={c.url} target="_blank" rel="noreferrer" className="text-teal-600 hover:underline break-all">{c.url}</a>{(c.extra_urls?.length ?? 0) > 0 && ` · +${c.extra_urls!.length} шотів для фоллоуапів`}</p>
          {c.fits && <p className="text-[11px] text-gray-400 mt-0.5">Коли брати: {c.fits}</p>}
          {(c.proofs ?? []).map((p, i) => <p key={i} className="text-[11px] text-gray-600 mt-0.5">• {p}</p>)}
          {(c.details || (c.shots?.length ?? 0) > 0) && (
            <details className="mt-1.5">
              <summary className="text-[11px] text-gray-400 cursor-pointer">Аудит: що робили і {c.shots?.length ?? 0} шотів</summary>
              {c.details && <p className="text-[11px] text-gray-600 mt-1">{c.details}</p>}
              {(c.shots ?? []).map(sh => (
                <p key={sh.url} className="text-[11px] text-gray-600 mt-1">
                  <a href={sh.url} target="_blank" rel="noreferrer" className="text-teal-600 hover:underline">{sh.title}</a>
                  {sh.types ? ` · ${sh.types}` : ''}{sh.summary ? ` — ${sh.summary}` : ''}
                </p>
              ))}
            </details>
          )}
        </div>
      ))}
      <div className="bg-white rounded-2xl border border-dashed border-gray-200 p-3 grid sm:grid-cols-2 gap-2">
        <select className={input} value={draft.platform} onChange={e => setDraft(d => ({ ...d, platform: e.target.value }))}>
          <option value="dribbble">Dribbble</option><option value="behance">Behance</option>
        </select>
        <input className={input} placeholder="Код, напр. RE-15" value={draft.code} onChange={e => setDraft(d => ({ ...d, code: e.target.value }))} />
        <input className={input} placeholder="Назва кейса" value={draft.title} onChange={e => setDraft(d => ({ ...d, title: e.target.value }))} />
        <input className={input} placeholder="Мітка для листа, напр. Manufacturing website" value={draft.label} onChange={e => setDraft(d => ({ ...d, label: e.target.value }))} />
        <input className={input} placeholder="Галузь" value={draft.industry} onChange={e => setDraft(d => ({ ...d, industry: e.target.value }))} />
        <input className={input} placeholder="Тип (сайт, дашборд, застосунок…)" value={draft.kind} onChange={e => setDraft(d => ({ ...d, kind: e.target.value }))} />
        <input className={input} placeholder="https://dribbble.com/shots/… або behance.net/gallery/…" value={draft.url} onChange={e => setDraft(d => ({ ...d, url: e.target.value }))} />
        <input className={input} placeholder="Коли брати" value={draft.fits} onChange={e => setDraft(d => ({ ...d, fits: e.target.value }))} />
        <input className={`${input} sm:col-span-2`} placeholder="Речення-доказ (англійською)" value={draft.proof} onChange={e => setDraft(d => ({ ...d, proof: e.target.value }))} />
        <button className={dark} disabled={!draft.title.trim() || !draft.url.trim()} onClick={async () => {
          const { proof, ...rest } = draft
          if (await save({ ...rest, code: rest.code || null, proofs: proof ? [proof] : [] })) setDraft(empty)
        }}><Plus size={12} /> Додати кейс</button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------ settings ----

function SettingsTab({ ov, reload }: { ov: Overview; reload: () => void }) {
  const s = ov.settings
  const [msg, setMsg] = useState('')
  const [sel, setSel] = useState(JSON.stringify(s.selectors, null, 2))
  const put = async (key: string, value: unknown) => {
    setMsg('')
    try { await admin({ op: 'setting', key, value }); setMsg('Збережено'); reload() } catch (e) { setMsg((e as Error).message) }
  }
  const lines = (v: string) => v.split('\n').map(x => x.trim()).filter(Boolean)
  const tokens = ov.usage.reduce((acc, u) => acc + (u.input_tokens ?? 0) + (u.output_tokens ?? 0), 0)

  return (
    <div className="flex flex-col gap-4">
      {msg && <p className="text-xs text-gray-500">{msg}</p>}
      <div className="bg-white rounded-2xl border border-gray-100 p-4 grid sm:grid-cols-2 gap-3">
        <label className="text-xs text-gray-600 flex items-center gap-2">
          <input type="checkbox" checked={s.auto_enabled} onChange={e => put('auto_enabled', e.target.checked)} />
          Автовідправка біда (глобально, те саме що /auto on)
        </label>
        <label className="text-xs text-gray-600 flex items-center gap-2 sm:col-span-2">
          <input type="checkbox" checked={s.bid_all} onChange={e => put('bid_all', e.target.checked)} />
          <b>Бідатись на все</b> — без порогу бюджету й фільтра послуг (відсіюється тільки скам і порожні брифи)
        </label>
        <label className="text-xs text-gray-600 flex items-center gap-2 sm:col-span-2">
          <input type="checkbox" checked={s.every_account} onChange={e => put('every_account', e.target.checked)} />
          <span><b>Кожен акаунт пише на кожен бриф</b>: усі читають дошку, і кожен надсилає свій, інший лист від свого імені. Вимкнено: один бриф бере один акаунт</span>
        </label>
        <label className="text-xs text-gray-600 flex items-center gap-2">
          <input type="checkbox" checked={s.followups_auto} onChange={e => put('followups_auto', e.target.checked)} />
          Фолоуапи йдуть самі (інакше — картка в Telegram)
        </label>
        <NumberField label="Поріг бюджету, $" value={s.budget_floor_usd} onSave={v => put('budget_floor_usd', v)} />
        <NumberField label="Мін. оцінка для автовідправки (0–100)" value={s.min_score_auto} onSave={v => put('min_score_auto', v)} />
        <NumberField label="Нижче цієї оцінки — тихо відсіяти, без картки (0–100)" value={s.min_score_card} onSave={v => put('min_score_card', v)} />
        <NumberField label="Автобідів за один прохід" value={s.pass_limit} onSave={v => put('pass_limit', v)} />
        <NumberField label="Сканувати дошку кожні, хв (мін. 10)" value={s.scan_minutes} onSave={v => put('scan_minutes', v)} />
        <NumberField label="Невдалих відправок за добу — стоп" value={s.max_failures_24h} onSave={v => put('max_failures_24h', v)} />
        <NumberField label="Не подаватись тому ж клієнту, днів" value={s.repeat_client_days} onSave={v => put('repeat_client_days', v)} />
        <NumberField label="Зведення в Telegram кожні, год" value={s.digest_hours} onSave={v => put('digest_hours', v)} />
        <NumberField label="Пауза після rate limit, год" value={s.rate_limit_pause_hours} onSave={v => put('rate_limit_pause_hours', v)} />
        <div className="grid grid-cols-2 gap-2">
          <NumberField label="Вилка без бюджету: від $" value={s.no_budget_cost.min} onSave={v => put('no_budget_cost', { ...s.no_budget_cost, min: v })} />
          <NumberField label="до $" value={s.no_budget_cost.max} onSave={v => put('no_budget_cost', { ...s.no_budget_cost, max: v })} />
        </div>
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-2">
        <p className="text-xs font-semibold text-gray-600">Що беремо в роботу</p>
        <div className="grid sm:grid-cols-3 gap-2">
          {ov.services.map(sv => (
            <label key={sv.key} className="text-xs text-gray-600 flex items-center gap-2">
              <input type="checkbox" checked={s.services.includes(sv.key)}
                onChange={e => put('services', e.target.checked ? [...s.services, sv.key] : s.services.filter(k => k !== sv.key))} />
              {sv.label}
            </label>
          ))}
        </div>
        <button className={`${light} self-start mt-1`} onClick={async () => {
          setMsg('Переглядаю відсіяні заново…')
          try { const r = await admin({ op: 'reconsider_rejected' }); setMsg(r.message ?? 'Готово') } catch (e) { setMsg((e as Error).message) }
        }}><RotateCcw size={12} /> Переглянути відсіяні за 14 днів заново</button>
        <p className="text-[11px] text-gray-400">Після зміни послуг або порогу бюджету — натисни, і відсіяні джоби пройдуть відбір за новими правилами (скам не чіпаємо).</p>
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-3">
        <TextField label="Хто ми і що продаємо (1–2 речення, англійською)" value={s.identity} onSave={v => put('identity', v)} />
        <TextField area label="Лід-магніти — що реально надсилаємо після відповіді (по рядку)" value={s.lead_magnets.join('\n')} onSave={v => put('lead_magnets', lines(v))} />
        <TextField area label="Стоп-теми — джоба з цими словами відсіюється (по рядку)" value={s.stop_topics.join('\n')} onSave={v => put('stop_topics', lines(v))} />
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-2">
        <p className="text-xs font-semibold text-gray-600">Telegram-бот</p>
        <p className="text-[11px] text-gray-400">
          Токен {ov.telegram.token ? '✓' : '✗'} · ID адміна {ov.telegram.admin ? '✓' : '✗'} · секрет вебхука {ov.telegram.secret ? '✓' : '✗'}
        </p>
        <button className={`${dark} self-start`} onClick={async () => {
          setMsg('')
          try { await admin({ op: 'telegram_webhook' }); setMsg('Вебхук підключено — бот надіслав повідомлення') } catch (e) { setMsg((e as Error).message) }
        }}>Підключити бота до CRM</button>
      </div>
      <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col gap-2">
        <p className="text-xs font-semibold text-gray-600">Claude за 7 днів</p>
        <p className="text-[11px] text-gray-400">
          {ov.usage.length} викликів · {ov.usage.filter(u => !u.ok).length} невдалих · ~{Math.round(tokens / 1000)}k токенів
        </p>
      </div>
      <details className="bg-white rounded-2xl border border-gray-100 p-4">
        <summary className="text-xs font-semibold text-gray-600 cursor-pointer">Селектори сторінок (для розширення)</summary>
        <p className="text-[11px] text-gray-400 my-2">
          Якщо майданчик змінив розмітку — правиться тут, без перевстановлення розширення. Розширення підхоплює зміни за ~5 хв.
        </p>
        <textarea className={`${input} font-mono text-[11px]`} rows={18} value={sel} onChange={e => setSel(e.target.value)} />
        <button className={`${dark} mt-2`} onClick={() => {
          try { put('selectors', JSON.parse(sel)) } catch { setMsg('Це не валідний JSON') }
        }}><Save size={12} /> Зберегти селектори</button>
      </details>
    </div>
  )
}

// ----------------------------------------------------------------- log ----

function Log({ ov }: { ov: Overview }) {
  const [data, setData] = useState<{ events: { id: string; kind: string; message: string; account_id: string | null; created_at: string; data?: { outline?: string } | null }[]; actions: { id: string; kind: string; status: string; approved_via: string | null; error: string | null; created_at: string; account_id: string }[] } | null>(null)
  useEffect(() => {
    let alive = true
    fetch('/api/outreach/admin?view=events').then(r => r.json()).then(d => { if (alive) setData(d) })
    return () => { alive = false }
  }, [])
  if (!data) return <p className="text-xs text-gray-300 py-6">Завантаження...</p>
  const handle = (id: string | null) => ov.accounts.find(a => a.id === id)?.handle ?? ''
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div>
        <p className="text-xs font-semibold text-gray-500 mb-2">Події</p>
        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
          {data.events.map(e => (
            <div key={e.id} className="px-3 py-2 text-xs">
              <span className="text-gray-400">{fmt(e.created_at)} · {handle(e.account_id)} · {e.kind}</span>
              <p className={e.kind === 'stop' || e.kind.includes('fail') || e.kind === 'error' ? 'text-red-500' : 'text-gray-700'}>{e.message}</p>
              {e.data?.outline && (
                <details className="mt-1"><summary className="text-gray-500 cursor-pointer">Що було на сторінці</summary>
                  <p className="text-gray-600 bg-gray-50 rounded-lg p-2 mt-1 break-words">{e.data.outline}</p></details>
              )}
            </div>
          ))}
          {data.events.length === 0 && <p className="px-3 py-4 text-xs text-gray-300">Порожньо</p>}
        </div>
      </div>
      <div>
        <p className="text-xs font-semibold text-gray-500 mb-2">Дії розширення</p>
        <div className="bg-white rounded-2xl border border-gray-100 divide-y divide-gray-50">
          {data.actions.map(a => (
            <div key={a.id} className="px-3 py-2 text-xs">
              <span className="text-gray-400">{fmt(a.created_at)} · {handle(a.account_id)}</span>
              <p className="text-gray-700">{a.kind} · {a.status}{a.approved_via ? ` · ${a.approved_via}` : ''}{a.error ? ` — ${a.error}` : ''}</p>
            </div>
          ))}
          {data.actions.length === 0 && <p className="px-3 py-4 text-xs text-gray-300">Порожньо</p>}
        </div>
      </div>
    </div>
  )
}
