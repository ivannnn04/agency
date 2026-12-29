import supabaseAdmin from '@/lib/supabaseAdmin'
import { DEFAULT_SERVICES } from './filter'

// Every threshold and switch of the outreach autopilot. Stored as rows in
// outreach_settings (key → jsonb) so they change from the CRM or Telegram
// without a deploy; anything missing falls back to these defaults.

export interface OutreachSettings {
  auto_enabled: boolean            // global switch (/auto on|off)
  bid_all: boolean                 // bid on every brief: no budget floor, no service filter, Claude does not reject
  every_account: boolean           // every account writes its own letter to every brief; off = one account per brief
  followups_auto: boolean          // follow-ups go out by themselves
  budget_floor_usd: number
  services: string[]               // what we take on (filter.ts SERVICES keys)
  min_score_auto: number           // score only sorts; below this a bid is a card
  min_score_card: number           // below this the brief is dropped quietly (no Telegram card)
  pass_limit: number               // automatic bids per one board pass, per account
  max_failures_24h: number
  repeat_client_days: number
  followup_days: number[]          // FU1, FU2, … — days after the first letter (1/24 = one hour)
  followup_gap_hours: number       // not if our last message is younger
  stop_topics: string[]
  lead_magnets: string[]
  identity: string                 // what we sell and to whom
  no_budget_cost: { min: number; max: number }
  digest_hours: number
  scan_minutes: number             // how often the extension reads the board
  rate_limit_pause_hours: number
  // DOM selectors the extension uses — editable, so a markup change on the
  // platform is fixed here without reinstalling the extension
  selectors: Record<string, Record<string, string>>
}

export const DEFAULT_SELECTORS: OutreachSettings['selectors'] = {
  dribbble: {
    board_url: 'https://dribbble.com/browse-project-briefs',
    card: '.project-board-card',
    card_link: 'a[href*="/project-briefs/"], a[href*="/briefs/"]',
    brief_start: 'Share a full proposal and project cost.',
    brief_end: 'What would this cost?',
    budget: '[class*="budget"]',
    client_name: '[class*="client"] [class*="name"], [data-client-name]',
    credits_text: 'credits remaining',
    card_menu: 'button[aria-haspopup], [class*="actions"] button',
    // the flow: "Respond to Brief" → "Send a message" → message + Cost Estimate → "Send message"
    card_menu_text: 'Respond to (the )?brief[\\s\\S]*',
    // the menu item reads "Send Message" with a line under it ("Introduce yourself…")
    form_open_text: 'Send (a )?message([\\s\\S]*)',
    form_message: 'textarea',
    form_cost_min: 'input[name*="min" i], input[placeholder*="min" i], input[aria-label*="min" i]',
    form_cost_max: 'input[name*="max" i], input[placeholder*="max" i], input[aria-label*="max" i]',
    form_submit_text: 'Send (a )?message',
    success_text: 'Intro message sent',
    success_re: 'intro message sent|message sent|message has been sent|message was sent',
    inbox_url: 'https://dribbble.com/messages',
    inbox_row: '.inbox-item[data-thread]',
    inbox_name: '[data-inbox-user-name]',
    inbox_time: '.inbox-item__date time[datetime]',
    inbox_preview: '.inbox-item__preview',
    thread_message: '.message-container-v2',
    thread_client_mod: 'message-container-v2--recipient',
    thread_us_mod: 'message-container-v2--sender',
    thread_text: '.message-container-v2__content',
    reply_input: 'textarea[data-message-input]',
    reply_submit: 'button[data-message-input-submit]',
    contact_warning: '[data-contact-info-warning-send-btn]',
    logged_out: 'a[href="/session/new"], a[href*="/signup"]',
  },
  // Behance is read by its links, labels and field names (extension/behance.js),
  // not by class names. Its inbox is not read yet: that needs a real snapshot.
  behance: {
    board_url: 'https://www.behance.net/joblist?jobType=freelance',
  },
}

export const DEFAULTS: OutreachSettings = {
  auto_enabled: false,
  bid_all: false,
  followups_auto: true,
  budget_floor_usd: 500,
  services: DEFAULT_SERVICES,
  min_score_auto: 60,
  min_score_card: 40,
  pass_limit: 2,
  max_failures_24h: 3,
  repeat_client_days: 3650,   // the playbook: never write to the same client twice
  followup_days: [1 / 24, 1, 2, 3],  // follow-ups 1 h, 24 h, 48 h and 72 h after the first letter
  followup_gap_hours: 0.5,
  stop_topics: [],
  lead_magnets: [
    'three quick fixes for how the site shows up in Google and ChatGPT',
    'a short page plan in plain text',
    'a one-page plan with dates',
  ],
  identity: 'Gudrix — a UX/UI design and development studio with offices in London and Tallinn. We make websites, platforms and dashboards for real estate, manufacturing and logistics; most often Webflow and CMS websites.',
  no_budget_cost: { min: 1000, max: 2000 },
  digest_hours: 6,
  scan_minutes: 15,
  every_account: true,
  rate_limit_pause_hours: 3,
  selectors: DEFAULT_SELECTORS,
}

export async function getSettings(): Promise<OutreachSettings> {
  const { data } = await supabaseAdmin.from('outreach_settings').select('key, value')
  const out: Record<string, unknown> = { ...DEFAULTS }
  for (const row of data ?? []) {
    if (row.key in DEFAULTS) out[row.key] = row.value
  }
  // Selectors merge per platform, so a single edited field keeps the rest
  const stored = (out.selectors ?? {}) as OutreachSettings['selectors']
  out.selectors = Object.fromEntries(
    Object.keys({ ...DEFAULT_SELECTORS, ...stored }).map(p => [p, { ...(DEFAULT_SELECTORS[p] ?? {}), ...(stored[p] ?? {}) }]),
  )
  return out as unknown as OutreachSettings
}

export async function setSetting(key: string, value: unknown) {
  await supabaseAdmin.from('outreach_settings').upsert({ key, value, updated_at: new Date().toISOString() })
}

// Internal markers (last digest, watchdog alarms) live in the same table
export async function getMarker(key: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from('outreach_settings').select('value').eq('key', `_${key}`).maybeSingle()
  return data ? String(data.value ?? '') : null
}
export async function setMarker(key: string, value: string) {
  await setSetting(`_${key}`, value)
}
