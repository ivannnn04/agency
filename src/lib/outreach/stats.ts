import supabaseAdmin from '@/lib/supabaseAdmin'
import { CATEGORY_LABEL } from './filter'

// Per-account results of the outreach: what each account sent, who answered,
// what was won, and by kind of brief. Every bid is stored with the account it
// went from, and replies are read from that account's own inbox, so the
// numbers of one account never mix with another's.

export interface AccountStats {
  account_id: string
  sent: number          // bids in the window
  sent_7d: number
  replied: number       // of those, the client answered
  won: number
  reply_rate: number    // replied / sent
  revenue: number       // won CRM leads' amounts (their currency, mostly USD)
  bids_24h: number      // bid actions queued or sent in 24 h (what the daily cap counts)
  queued: number        // waiting for this account's extension
  categories: { key: string; label: string; sent: number; replied: number }[]
}

export async function accountStats(days = 30): Promise<Record<string, AccountStats>> {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  const since7 = Date.now() - 7 * 86400_000
  const day = new Date(Date.now() - 86400_000).toISOString()

  const [{ data: props }, { data: acts }, jobsRes] = await Promise.all([
    supabaseAdmin.from('outreach_proposals').select('account_id, status, replied_at, sent_at, job_id, lead_id')
      .not('account_id', 'is', null).gte('sent_at', since).limit(5000),
    supabaseAdmin.from('outreach_actions').select('account_id, status, created_at')
      .eq('kind', 'bid').in('status', ['pending', 'taken', 'done', 'failed']).gte('created_at', day).limit(5000),
    supabaseAdmin.from('outreach_jobs').select('id, category').eq('status', 'sent').gte('updated_at', since).limit(5000),
  ])
  // before the multi-account migration there is no category column
  const cat = new Map<string, string>()
  if (!jobsRes.error) for (const j of jobsRes.data ?? []) if (j.category) cat.set(j.id, j.category)

  const leadIds = [...new Set((props ?? []).map(p => p.lead_id).filter(Boolean))] as string[]
  const leads = new Map<string, { status: string; amount: number | null }>()
  for (let i = 0; i < leadIds.length; i += 100) {
    const { data } = await supabaseAdmin.from('crm_leads').select('id, status, amount').in('id', leadIds.slice(i, i + 100))
    for (const l of data ?? []) leads.set(l.id, { status: l.status, amount: l.amount })
  }

  const out: Record<string, AccountStats> = {}
  const row = (id: string) => out[id] ??= {
    account_id: id, sent: 0, sent_7d: 0, replied: 0, won: 0, reply_rate: 0, revenue: 0, bids_24h: 0, queued: 0, categories: [],
  }
  const cats = new Map<string, Map<string, { sent: number; replied: number }>>()
  for (const p of props ?? []) {
    const r = row(p.account_id)
    const lead = p.lead_id ? leads.get(p.lead_id) : undefined
    const replied = !!p.replied_at || ['replied', 'won'].includes(p.status) || !!lead
    const won = p.status === 'won' || lead?.status === 'won'
    r.sent++
    if (new Date(p.sent_at).getTime() >= since7) r.sent_7d++
    if (replied) r.replied++
    if (won) { r.won++; r.revenue += Number(lead?.amount ?? 0) }
    const key = (p.job_id && cat.get(p.job_id)) || 'other'
    const m = cats.get(p.account_id) ?? new Map()
    const c = m.get(key) ?? { sent: 0, replied: 0 }
    c.sent++; if (replied) c.replied++
    m.set(key, c); cats.set(p.account_id, m)
  }
  for (const a of acts ?? []) {
    const r = row(a.account_id)
    r.bids_24h++
    if (a.status === 'pending' || a.status === 'taken') r.queued++
  }
  for (const r of Object.values(out)) {
    r.reply_rate = r.sent ? r.replied / r.sent : 0
    r.categories = [...(cats.get(r.account_id) ?? new Map()).entries()]
      .map(([key, v]) => ({ key, label: CATEGORY_LABEL[key] ?? key, ...v }))
      .sort((a, b) => b.sent - a.sent)
  }
  return out
}
