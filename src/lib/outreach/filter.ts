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

// Form range = the client's own budget, never inflated: "$700" → $550–700,
// "$2,000 - $3,000" → $2,000–3,000, "$50" → $40–50. Min strictly below max,
// as the Dribbble form demands. The budget floor only filters briefs out; it
// never raises the price of a brief the admin chose to answer.
export function costRange(budgetUsd: number | null, fallback: { min: number; max: number }, budgetText?: string | null) {
  if (!budgetUsd || budgetUsd <= 0) return fallback
  const max = Math.round(budgetUsd)
  const nums = (budgetText ?? '').replace(/,/g, '').match(/\d+(?:\.\d+)?\s*k?/gi)?.map(n => parseFloat(n) * (/k/i.test(n) ? 1000 : 1)).filter(n => n >= 10) ?? []
  const low = nums.length >= 2 ? Math.min(...nums) : null
  const step = max >= 1000 ? 50 : 10
  let min = low != null && low < max && !/€|eur/i.test(budgetText ?? '') ? Math.round(low) : Math.floor((max * 0.8) / step) * step
  if (min >= max) min = Math.max(1, max - step)
  if (min < 1) min = 1
  return { min, max }
}

// What Gudrix takes on — switched on and off in the CRM settings
export const SERVICES: { key: string; label: string; re: RegExp }[] = [
  { key: 'website', label: 'Сайти, лендинги, редизайн', re: /\b(website|web site|landing|web design|redesign|homepage|webflow|wordpress|framer|site)\b/i },
  { key: 'web_app', label: 'Веб-застосунки, SaaS, дашборди', re: /\b(web ?app|saas|dashboard|web ui|portal|platform|crm|admin panel)\b/i },
  { key: 'ui_ux', label: 'UI/UX дизайн', re: /\b(ui\/ux|ux\/ui|ui design|ux design|user interface|user experience|figma|prototype|wireframes?)\b/i },
  { key: 'mobile_app', label: 'Мобільні застосунки', re: /\b(ios|android|mobile app|app store|flutter|react native|mobile application)\b/i },
  { key: 'branding', label: 'Логотипи й айдентика', re: /\b(logo|logotype|brand identity|branding|visual identity|brand guidelines?)\b/i },
  { key: 'ecommerce', label: 'E-commerce, Shopify-магазини', re: /\b(shopify|e-?commerce|online store|woocommerce)\b/i },
  { key: 'illustration', label: 'Ілюстрації', re: /\b(illustration|illustrator|mascot|character design|children'?s book)\b/i },
  { key: 'video', label: 'Відео й анімація', re: /\b(video editing|video editor|motion graphics|animation|youtube)\b/i },
  { key: 'copywriting', label: 'Копірайтинг', re: /\b(copywriting|copywriter|blog posts?|seo articles)\b/i },
]
export const DEFAULT_SERVICES = ['website', 'web_app', 'ui_ux', 'mobile_app', 'branding', 'ecommerce']

// Work we never take, even when the brief also says "website" somewhere.
// Checked on the title: that is what the client actually asks for.
const OFF_PROFILE: [RegExp, string][] = [
  [/\b3d\b|\b3-d\b|render(ing|s)?\b|blender|cinema ?4d|\bcgi\b|modell?ing/i, '3D'],
  [/\bvideo\b|video ?edit|\bmotion\b|animat(ion|or|ed)|\breels?\b|tiktok|youtube|\bugc\b|explainer/i, 'відео / анімація'],
  [/illustrat|character design|mascot|children'?s book|comic|game art|game design|\bnft\b|pixel art|concept art/i, 'ілюстрація / гейм-арт'],
  [/copywrit|\bblog\b|articles?\b|ghostwrit|translation|voice ?over|transcri/i, 'тексти'],
  [/social media (post|content|design|manager)|instagram (post|content)|carousel|\bads?\b creative|banner ads?|thumbnail/i, 'соцмережі / банери'],
  [/packaging|label design|\bprint\b|flyer|brochure|poster|business cards?|t-?shirt|merch|book cover|menu design/i, 'поліграфія / упаковка'],
  [/pitch deck|presentation|powerpoint|keynote|slides?\b/i, 'презентації'],
  [/photo ?(edit|retouch)|retouch|data entry|virtual assistant|\bseo\b(?! ?friendly)|ads manag|media buy|lead gen/i, 'не дизайн / не розробка'],
]

// Always out, whatever the services
const HARD_NO: [RegExp, string][] = [
  [/\b(dropshipping)\b/i, 'дропшипінг'],
  [/\b(no agencies|agencies need not|freelancers? only|not an agency)\b/i, 'агенціям не писати'],
  [/\b(us|usa|uk|eu)[- ]only\b|\bonly (us|usa|uk)[- ]based\b|\bmust be (based|located) in\b/i, 'гео-обмеження'],
]
const SCAM_HINT: [RegExp, string][] = [
  [/\b(telegram|whatsapp|signal)\b.*\b(contact|message|reach|text)\b|\b(contact|message|reach|text)\b.*\b(telegram|whatsapp|signal)\b/i, 'скам: просить писати в месенджер'],
  [/\b(crypto|usdt|bitcoin) (payment|only)\b|\bpay(ment)? in (crypto|usdt)\b/i, 'скам: оплата криптою'],
  [/\b(check|cashier'?s check|send you (the )?equipment|purchase (the )?software)\b/i, 'скам: чек / купівля обладнання'],
]

// Dribbble's own category of a brief that is never our work
const OFF_CATEGORY = /illustration|animation|motion|video|3d|print|packaging|presentation|social|photo|writing|copy|marketing/i

export function ruleFilter(job: JobLike, opts: { stopTopics: string[]; budgetFloor: number; services?: string[]; bidAll?: boolean; category?: string | null; titleOnly?: boolean }):
  { pass: boolean; reason?: string; scam?: boolean; noBudget?: boolean } {
  const text = `${job.title ?? ''}\n${job.brief ?? ''}`
  if (text.replace(/\s+/g, '').length < 40) return { pass: false, reason: 'сміття: майже немає тексту' }
  for (const [re, why] of SCAM_HINT) if (re.test(text)) return { pass: false, reason: why, scam: true }
  for (const topic of opts.stopTopics) {
    const t = topic.trim()
    if (t && text.toLowerCase().includes(t.toLowerCase())) return { pass: false, reason: `стоп-тема: ${t}` }
  }
  // "Bid on everything": only garbage and scams are kept out
  if (opts.bidAll) return { pass: true, noBudget: parseBudgetUsd(job.budget_text) == null }
  for (const [re, why] of HARD_NO) if (re.test(text)) return { pass: false, reason: why }
  if (opts.category && OFF_CATEGORY.test(opts.category)) return { pass: false, reason: `не наш профіль: категорія ${opts.category}` }
  const on = new Set(opts.services ?? DEFAULT_SERVICES)
  // The title asks for something we don't do and names none of our services
  const title = job.title ?? ''
  // "3D renders for our website": what follows "for" is where it goes, not what is ordered
  const ordered = title.replace(/\s(for|to|on)\s(our|my|the|a|an|their|your)?\b.*$/i, '')
  const titleOurs = SERVICES.some(sv => on.has(sv.key) && sv.re.test(ordered))
  if (!titleOurs) for (const [re, why] of OFF_PROFILE) if (re.test(title)) return { pass: false, reason: `не наш профіль: ${why}` }
  const hits = SERVICES.filter(sv => sv.re.test(text) || (opts.category ? sv.re.test(opts.category) : false))
  // Passes when it asks for at least one thing we do; the rest is judged by Claude
  // (a title alone may simply not say it: then only the title rules above count)
  if (!opts.titleOnly && !hits.some(sv => on.has(sv.key))) {
    return { pass: false, reason: hits.length ? `не наш профіль: ${hits.map(h => h.label.toLowerCase()).join(', ')}` : 'не наш профіль' }
  }
  const budget = parseBudgetUsd(job.budget_text)
  if (budget == null) return { pass: true, noBudget: true }
  if (budget < opts.budgetFloor) return { pass: false, reason: `бюджет $${budget} нижче порога $${opts.budgetFloor}` }
  return { pass: true }
}

// What a brief is about, for sending it to the account that does that work
// and for per-account stats. The title and Dribbble's own category decide;
// the start of the brief only when they say nothing. First match wins, so
// "Pitch deck for a 3D brand" is a deck and "Logo and website" is branding.
export const CATEGORIES: { key: string; label: string; re: RegExp }[] = [
  { key: 'deck', label: 'Презентації / друк', re: /pitch ?deck|presentation|\bdecks?\b|slides?\b|keynote|powerpoint|brochure|collateral|\bprint|flyer|poster|catalog(ue)?|magazine|book (cover|layout|interior)|\bbook\b/i },
  { key: 'brand', label: 'Брендинг / лого', re: /\blogo|logotype|brand(ing)?\b|identity|packaging|label|hang ?tag|mascot|stationery|guidelines/i },
  { key: 'product', label: 'Продукт / дашборди', re: /dashboard|\bsaas\b|web ?app|platform|portal|\bcrm\b|admin panel|ui\/ux|ux\/ui|product design|\bux\b|user experience/i },
  { key: 'app', label: 'Мобільні застосунки', re: /mobile|\bios\b|android|flutter|react native|\bapps?\b|app design/i },
  { key: 'web', label: 'Сайти / лендинги', re: /website|web ?site|landing|web design|homepage|webflow|wordpress|framer|shopify|e-?commerce|online store|\bsite\b|redesign/i },
  { key: 'video', label: '3D / відео', re: /\b3d\b|render|animation|motion|video|cgi|blender/i },
]
export const CATEGORY_LABEL: Record<string, string> = { ...Object.fromEntries(CATEGORIES.map(c => [c.key, c.label])), other: 'Інше' }

export function categorize(title: string | null | undefined, brief: string | null | undefined, platformCategory?: string | null): string {
  const head = `${title ?? ''} ${platformCategory ?? ''}`
  for (const c of CATEGORIES) if (c.re.test(head)) return c.key
  const start = String(brief ?? '').slice(0, 400)
  for (const c of CATEGORIES) if (c.re.test(start)) return c.key
  return 'other'
}

// A platform login as stored and compared: "@Gudrix_Agency", "dribbble.com/gudrix_agency/" → "gudrix_agency"
export function normHandle(h: string | null | undefined): string {
  return String(h ?? '').trim().toLowerCase()
    .replace(/^https?:\/\/(www\.)?[^/]+\//, '').replace(/^@/, '').replace(/[/?#].*$/, '')
}

// The same brief seen again with a new card id (the board has no stable ids):
// letters only, so "posted 5 min ago" or a counter never changes it. The
// extension computes the same key to find the card on the board.
export function briefKey(text: string | null | undefined, max = 300) {
  return String(text ?? '').toLowerCase().replace(/[^a-z]+/g, '').slice(0, max)
}
// Two stored texts describe the same brief. Older jobs kept the whole card
// text (title, "posted…", description); newer ones keep the description only,
// so one may contain the start of the other.
export function sameBrief(a: string | null | undefined, b: string | null | undefined) {
  const ka = briefKey(a, 4000), kb = briefKey(b, 4000)
  if (ka.length < 40 || kb.length < 40) return false
  return ka.slice(0, 160) === kb.slice(0, 160) || ka.includes(kb.slice(0, 80)) || kb.includes(ka.slice(0, 80))
}
export const JUNK_TITLE = /^(verifications?|verified|new|featured|client|budget|posted.*|\$.*)$/i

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
