// Deterministic part of the job filter — runs before Claude, costs nothing.
// Claude only scores what passes here.

export interface JobLike {
  title?: string | null
  brief?: string | null
  budget_text?: string | null
}

// "$700", "$1,500 - $3,000", "€2k", "Under $500" → the top of the range in USD
const EUR_USD = 1.08
export function parseBudgetUsd(text: string | null | undefined): number | null {
  if (!text) return null
  const t = text.replace(/,/g, '').toLowerCase()
  const nums = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(k)?/g)]
    .map(m => Number(m[1]) * (m[2] ? 1000 : 1))
    .filter(n => n >= 50)
  if (nums.length === 0) return null
  let top = Math.max(...nums)
  if (/under|less than|up to|max/.test(t) && nums.length === 1) top = nums[0]
  if (/€|eur/.test(t)) top = Math.round(top * EUR_USD)
  return top
}

// Form range from the job budget: "$700" → $500–700, "$2,000 - $3,000" →
// $2,000–3,000 (min strictly below max, as the Dribbble form demands)
export function costRange(budgetUsd: number | null, fallback: { min: number; max: number }, budgetText?: string | null) {
  if (!budgetUsd || budgetUsd < 100) return fallback
  const max = Math.round(budgetUsd)
  const nums = (budgetText ?? '').replace(/,/g, '').match(/\d+(?:\.\d+)?\s*k?/gi)?.map(n => parseFloat(n) * (/k/i.test(n) ? 1000 : 1)).filter(n => n >= 50) ?? []
  const low = nums.length >= 2 ? Math.min(...nums) : null
  let min = low != null && low < max && !/€|eur/i.test(budgetText ?? '') ? Math.round(low) : Math.floor((max * 0.72) / 50) * 50
  if (min >= max) min = Math.max(50, max - 50)
  return { min, max }
}

// strict: rejects even when the brief also asks for a website
const NOT_WEB: [RegExp, string, boolean][] = [
  [/\b(logo|logotype|brand identity|branding package|visual identity)\b/i, 'логотип / айдентика', false],
  [/\b(illustration|illustrator|mascot|character design|children'?s book)\b/i, 'ілюстрація', false],
  [/\b(video editing|video editor|motion graphics|animation|youtube)\b/i, 'відео / анімація', false],
  [/\b(ios|android|mobile app|app store|flutter|react native)\b/i, 'мобільний застосунок', false],
  [/\b(copywriting|copywriter|blog posts?|seo articles)\b/i, 'копірайтинг', false],
  [/\b(shopify store|e-?commerce store|online store|dropshipping)\b/i, 'e-commerce вітрина', true],
  [/\b(no agencies|agencies need not|freelancers? only|not an agency)\b/i, 'агенціям не писати', true],
  [/\b(us|usa|uk|eu)[- ]only\b|\bonly (us|usa|uk)[- ]based\b|\bmust be (based|located) in\b/i, 'гео-обмеження', true],
]
const WEB_HINT = /\b(website|web site|landing|web ?app|web design|redesign|homepage|webflow|wordpress|framer|site|saas|dashboard|web ui|ui\/ux)\b/i
const SCAM_HINT: [RegExp, string][] = [
  [/\b(telegram|whatsapp|signal)\b.*\b(contact|message|reach|text)\b|\b(contact|message|reach|text)\b.*\b(telegram|whatsapp|signal)\b/i, 'скам: просить писати в месенджер'],
  [/\b(crypto|usdt|bitcoin) (payment|only)\b|\bpay(ment)? in (crypto|usdt)\b/i, 'скам: оплата криптою'],
  [/\b(check|cashier'?s check|send you (the )?equipment|purchase (the )?software)\b/i, 'скам: чек / купівля обладнання'],
]

export function ruleFilter(job: JobLike, opts: { stopTopics: string[]; budgetFloor: number }):
  { pass: boolean; reason?: string; scam?: boolean; noBudget?: boolean } {
  const text = `${job.title ?? ''}\n${job.brief ?? ''}`
  if (text.replace(/\s+/g, '').length < 40) return { pass: false, reason: 'сміття: майже немає тексту' }
  for (const [re, why] of SCAM_HINT) if (re.test(text)) return { pass: false, reason: why, scam: true }
  for (const topic of opts.stopTopics) {
    const t = topic.trim()
    if (t && text.toLowerCase().includes(t.toLowerCase())) return { pass: false, reason: `стоп-тема: ${t}` }
  }
  const web = WEB_HINT.test(text)
  for (const [re, why, strict] of NOT_WEB) {
    // "logo" next to a clear website request is still a website job
    if (re.test(text) && (strict || !web)) return { pass: false, reason: why }
  }
  if (!web) return { pass: false, reason: 'не про сайт' }
  const budget = parseBudgetUsd(job.budget_text)
  if (budget == null) return { pass: true, noBudget: true }
  if (budget < opts.budgetFloor) return { pass: false, reason: `бюджет $${budget} нижче порога $${opts.budgetFloor}` }
  return { pass: true }
}

// --- Scam memory: ≥60% overlap of significant words with a job marked scam ---

const STOP = new Set(('a an the and or for to of in on with at by from is are be we you our your this that it as i me my ' +
  'need looking want will would can could should have has do does project website site design designer web please ' +
  'hello hi thanks thank about who what when how all any more some new').split(' '))

export function significantWords(text: string): Set<string> {
  return new Set(
    text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter(w => w.length > 3 && !STOP.has(w)),
  )
}

export function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let common = 0
  for (const w of a) if (b.has(w)) common++
  return common / Math.min(a.size, b.size)
}

export function scamMatch<T extends { id: string; text: string }>(text: string, scams: T[], threshold = 0.6): T | null {
  const words = significantWords(text)
  for (const s of scams) {
    if (overlap(words, significantWords(s.text)) >= threshold) return s
  }
  return null
}
