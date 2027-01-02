import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import supabaseAdmin from '@/lib/supabaseAdmin'
import { ownerAccess } from '@/lib/ownerAuth'
import { CATEGORIES, CURRENCIES, dayOf, isDay, isId, isPhoto, parseNote, readFields, type Draft, type Kind, type Scope } from '@/lib/myMoney'
import type { Currency } from '@/types'

// The owner's private finances. Every request is checked against the owner's
// own email; for anyone else this address does not exist.

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const TABLE = 'my_finance'
const BUCKET = 'my-finance'
const PAGE = 1000
const HINT = 'Запусти міграцію supabase/my_finance_migration.sql у Supabase SQL Editor'

const fail = (msg: string, status = 400) => NextResponse.json(
  /my_finance|my-finance|schema cache|does not exist|bucket not found/i.test(msg) ? { error: HINT, setup: true } : { error: msg }, { status })
const gone = () => NextResponse.json({ error: 'Not found' }, { status: 404 })
const isOwner = async () => await ownerAccess() === 'owner'

type Row = Draft & { transaction_id: string | null; created_at: string }

async function rows(build: (from: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const out: Row[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from)
    if (error) throw new Error(error.message)
    const part = (data ?? []) as Row[]
    out.push(...part)
    if (part.length < PAGE) return out
  }
}

async function links(paths: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (let i = 0; i < paths.length; i += 200) {
    const { data } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 200), 6 * 3600)
    for (const f of data ?? []) if (f.path && f.signedUrl) out[f.path] = f.signedUrl
  }
  return out
}

// Categories already used, newest first, so they are offered again
async function usedCategories(): Promise<{ type: Kind; scope: Scope; category: string }[]> {
  const { data } = await supabaseAdmin.from(TABLE).select('type, scope, category')
    .not('category', 'is', null).order('created_at', { ascending: false }).limit(PAGE)
  const seen = new Set<string>()
  return ((data ?? []) as { type: Kind; scope: Scope; category: string }[]).filter(c => {
    const k = `${c.type}|${c.scope}|${c.category}`
    return seen.has(k) ? false : !!seen.add(k)
  })
}

export async function GET(req: NextRequest) {
  if (!await isOwner()) return gone()
  const q = (req.nextUrl.searchParams.get('q') ?? '').replace(/[%*,()"\\]/g, ' ').trim().slice(0, 60)
  const month = req.nextUrl.searchParams.get('month') ?? ''
  if (!q && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail('Не вказано місяць')
  const [y, m] = month.split('-').map(Number)
  const until = q ? '' : m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  try {
    const list = await rows(from => {
      let s = supabaseAdmin.from(TABLE).select('*')
      s = q ? s.or(`note.ilike.%${q}%,category.ilike.%${q}%`) : s.gte('day', `${month}-01`).lt('day', until)
      return s.order('day', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, from + PAGE - 1)
    })
    const [used, photos, waiting] = await Promise.all([
      usedCategories(),
      links(list.flatMap(e => e.photos ?? [])),
      rows(from => supabaseAdmin.from(TABLE).select('*').eq('scope', 'business').is('transaction_id', null)
        .order('day', { ascending: false }).order('id').range(from, from + PAGE - 1)),
    ])
    return NextResponse.json({ entries: list, used, photos, waiting }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) { return fail((e as Error).message, 500) }
}

// ── A spoken or typed note → records ─────────────────────────────────────────

async function readByAI(text: string, base: { today: string; currency: Currency; scope: Scope }) {
  if (!process.env.ANTHROPIC_API_KEY) return null
  const used = await usedCategories()
  const names = (type: Kind) => [...new Set([...used.filter(c => c.type === type).map(c => c.category), ...CATEGORIES[type]])].slice(0, 60).join(', ')
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 12000, maxRetries: 0 })
  const msg = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 2000,
    system: `Ти перетворюєш короткі нотатки власника агенції про його гроші на записи. Нотатки українською, російською або англійською, часто надиктовані голосом.
Сьогодні ${base.today} (${new Date(`${base.today}T00:00:00Z`).toLocaleDateString('uk-UA', { weekday: 'long', timeZone: 'UTC' })}).
Правила:
- Одна покупка або одне надходження = один запис. «Кава 85 і таксі 200» = два записи.
- amount лише з нотатки, нічого не вигадуй. «Дві тисячі» = 2000, «півтори тисячі» = 1500. Якщо суми немає, не створюй запис.
- currency: якщо валюту не названо, став ${base.currency}.
- type: витрата, якщо не сказано, що гроші прийшли.
- scope: «business» для витрат і доходів агенції (команда, підрядники, клієнти, реклама, робочі сервіси), «personal» для особистих. Якщо незрозуміло, став «${base.scope}».
- category: обери найближчу з наявних; нову вигадуй, лише якщо жодна не підходить. Витрати: ${names('expense')}. Доходи: ${names('income')}.
- note: що саме і кому, коротко, словами автора, без суми, валюти й дати.
- day: YYYY-MM-DD; «вчора», «в понеділок», «3 числа» рахуй від сьогодні, у минуле. Якщо дати немає, став сьогодні.`,
    tool_choice: { type: 'tool', name: 'save' },
    tools: [{
      name: 'save',
      description: 'Зберегти записи з нотатки',
      input_schema: {
        type: 'object',
        properties: {
          entries: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['expense', 'income'] },
                scope: { type: 'string', enum: ['personal', 'business'] },
                amount: { type: 'number' },
                currency: { type: 'string', enum: CURRENCIES },
                category: { type: 'string' },
                note: { type: 'string' },
                day: { type: 'string' },
              },
              required: ['type', 'scope', 'amount', 'currency', 'category', 'note', 'day'],
            },
          },
        },
        required: ['entries'],
      },
    }],
    messages: [{ role: 'user', content: text }],
  })
  const use = msg.content.find(b => b.type === 'tool_use')
  const found = use?.type === 'tool_use' ? (use.input as { entries?: unknown }).entries : null
  if (!Array.isArray(found)) return null
  return found.slice(0, 20).map(f => {
    const raw = { ...(f as Record<string, unknown>) }
    if (!isDay(raw.day)) raw.day = base.today
    return readFields(raw)
  }).filter((f): f is Partial<Draft> => typeof f !== 'string' && !!f.amount)
}

async function parse(body: Record<string, unknown>) {
  const text = String(body.text ?? '').trim().slice(0, 1500)
  if (!text) return fail('Порожня нотатка')
  const base = {
    today: isDay(body.today) ? body.today : dayOf(),
    currency: CURRENCIES.includes(body.currency as Currency) ? body.currency as Currency : 'EUR' as Currency,
    scope: (body.scope === 'business' ? 'business' : 'personal') as Scope,
  }
  const ai = await readByAI(text, base).catch(() => null)
  if (ai) return NextResponse.json({ drafts: ai })
  const simple = parseNote(text, base)
  return NextResponse.json({ drafts: simple ? [simple] : [], simple: true })
}

// ── Writing ──────────────────────────────────────────────────────────────────

const removePhotos = async (paths: string[]) => {
  const own = paths.filter(isPhoto)
  if (own.length) await supabaseAdmin.storage.from(BUCKET).remove(own)
}

export async function POST(req: NextRequest) {
  if (!await isOwner()) return gone()
  const body = await req.json().catch(() => ({})) as Record<string, unknown>

  if (body.action === 'parse') return parse(body)

  if (body.action === 'add') {
    const list = Array.isArray(body.entries) ? body.entries as Record<string, unknown>[] : []
    if (!list.length || list.length > 20) return fail('Немає що зберігати')
    const clean: Draft[] = []
    for (const b of list) {
      const f = readFields(b)
      if (typeof f === 'string') return fail(f)
      if (!isId(b.id) || !f.type || !f.scope || !f.amount || !f.currency || !f.day) return fail('Не вистачає даних запису')
      clean.push({ id: b.id, type: f.type, scope: f.scope, amount: f.amount, currency: f.currency, category: f.category ?? null, note: f.note ?? null, day: f.day, photos: f.photos ?? [] })
    }
    // The id comes from the phone: a repeated tap or retry saves nothing twice
    const { error } = await supabaseAdmin.from(TABLE).upsert(clean, { onConflict: 'id', ignoreDuplicates: true })
    return error ? fail(error.message, 500) : NextResponse.json({ ok: true })
  }

  // The browser uploads straight to the storage: our server has a 4.5 MB limit
  if (body.action === 'upload') {
    const ext = String(body.ext ?? '').toLowerCase()
    if (!/^(jpg|jpeg|png|webp|heic|heif|gif)$/.test(ext)) return fail('Додай фото: JPG, PNG, HEIC або WebP')
    const path = `${crypto.randomUUID()}.${ext}`
    const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(path)
    if (error || !data) return fail(error?.message ?? 'Не вдалося почати завантаження', 502)
    return NextResponse.json({ path, token: data.token })
  }

  if (body.action === 'sign') {
    return NextResponse.json({ photos: await links((Array.isArray(body.paths) ? body.paths : []).filter(isPhoto).slice(0, 20)) })
  }

  // Photos taken for a record that was never saved
  if (body.action === 'drop') {
    const paths = (Array.isArray(body.paths) ? body.paths : []).filter(isPhoto).slice(0, 20)
    for (const p of paths) {
      const { data, error } = await supabaseAdmin.from(TABLE).select('id').contains('photos', [p]).limit(1)
      if (!error && !data?.length) await removePhotos([p])
    }
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'refs') {
    const [a, c, p] = await Promise.all([
      supabaseAdmin.from('accounts').select('id, name, currency, balance').order('created_at'),
      supabaseAdmin.from('categories').select('id, name, type').order('name'),
      supabaseAdmin.from('projects').select('id, name').eq('status', 'active').order('name'),
    ])
    const error = a.error ?? c.error ?? p.error
    return error ? NextResponse.json({ error: error.message }, { status: 500 })
      : NextResponse.json({ accounts: a.data, categories: c.data, projects: p.data })
  }

  if (body.action === 'post') {
    const id = body.id, account = body.account_id, amount = Math.round(Number(body.amount) * 100) / 100
    if (!isId(id) || !isId(account)) return fail('Обери рахунок')
    if (!(amount > 0)) return fail('Вкажи суму на рахунку')
    const { data, error } = await supabaseAdmin.rpc('my_finance_post', {
      p_id: id, p_account: account, p_amount: amount,
      p_category: isId(body.category_id) ? body.category_id : null,
      p_project: isId(body.project_id) ? body.project_id : null,
    })
    return error ? fail(error.message) : NextResponse.json({ transaction_id: data })
  }

  if (body.action === 'unpost') {
    if (!isId(body.id)) return fail('Запис не знайдено')
    const { error } = await supabaseAdmin.rpc('my_finance_unpost', { p_id: body.id })
    return error ? fail(error.message) : NextResponse.json({ ok: true })
  }
  return fail('Невідома дія')
}

export async function PATCH(req: NextRequest) {
  if (!await isOwner()) return gone()
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  if (!isId(body.id)) return fail('Запис не знайдено')
  const f = readFields(body)
  if (typeof f === 'string') return fail(f)
  const { data: old, error: readErr } = await supabaseAdmin.from(TABLE).select('*').eq('id', body.id).maybeSingle()
  if (readErr) return fail(readErr.message, 500)
  if (!old) return fail('Запису вже немає', 410)
  const was = old as Row
  // What is posted in the common app must keep matching it
  const moneyChanged = (['type', 'amount', 'currency', 'day'] as const).some(k => k in f && String(f[k]) !== String(was[k]))
  let s = supabaseAdmin.from(TABLE).update({ ...f, updated_at: new Date().toISOString() }).eq('id', body.id)
  if (moneyChanged) s = s.is('transaction_id', null)
  const { data, error } = await s.select('id')
  if (error) return fail(error.message, 500)
  if (!data?.length) return fail('Запис проведено в CRM. Щоб змінити суму, валюту або дату, спершу скасуй проведення', 409)
  if (f.photos) await removePhotos((was.photos ?? []).filter(p => !f.photos!.includes(p)))
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  if (!await isOwner()) return gone()
  const id = req.nextUrl.searchParams.get('id')
  if (!isId(id)) return fail('Запис не знайдено')
  const { data, error } = await supabaseAdmin.from(TABLE).delete().eq('id', id).select('photos')
  if (error) return fail(error.message, 500)
  await removePhotos(((data ?? []) as { photos: string[] }[]).flatMap(r => r.photos ?? []))
  return NextResponse.json({ ok: true })
}
