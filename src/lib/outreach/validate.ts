// Code check of every bid and follow-up BEFORE it can be sent. Claude writes,
// this decides. A failed check → one more attempt with the reason, then a
// Telegram card for the admin.

export interface CaseRef { title: string; client: string | null; fits: string | null; url: string; proof: string | null }

const PLATFORMS = ['wordpress', 'shopify', 'framer', 'webflow', 'wix', 'squarespace', 'bubble', 'tilda', 'elementor', 'hubspot']
const BANNED = [
  "i've built this before", 'i have built this before', 'free to start', 'no commitment', 'no obligation',
  'still thinking about', 'on my mind', 'never heard back', 'free of charge', 'for free',
]
const URL_RE = /https?:\/\/[^\s)>\]]+/gi
const EMOJI_RE = /\p{Extended_Pictographic}/gu

export function words(text: string) {
  return text.replace(URL_RE, 'link').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length
}

const norm = (u: string) => u.replace(/[.,;:!?]+$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase()

export function validateMessage(text: string, opts: {
  kind: 'bid' | 'fu1' | 'fu2' | 'fu3'
  firstName: string
  cases: CaseRef[]
}): { ok: boolean; problems: string[] } {
  const problems: string[] = []
  const t = text.trim()
  const limit = { bid: 75, fu1: 75, fu2: 55, fu3: 28 }[opts.kind]
  const n = words(t)
  if (n > limit) problems.push(`${n} слів, максимум ${limit}`)
  if (!t) problems.push('порожній текст')

  // Greeting: "Hello <first name>!" — never "Hi", never the full name
  const first = t.split('\n')[0].trim()
  const greet = /^Hello\s+([\p{L}'-]+)\s*!/u.exec(first)
  if (!greet) problems.push('немає звертання «Hello <ім\'я>!» (тільки ім\'я, без прізвища)')
  else if (greet[1].toLowerCase() !== opts.firstName.toLowerCase()) problems.push(`звертання не до «${opts.firstName}»`)
  if (/^\s*(hi|hey)\b/i.test(t)) problems.push('«Hi» заборонено — тільки «Hello»')

  // Links: only urls of our cases; follow-up 3 has none
  const caseUrls = new Set(opts.cases.map(c => norm(c.url)))
  const links = [...t.matchAll(URL_RE)].map(m => m[0])
  for (const l of links) if (!caseUrls.has(norm(l))) problems.push(`чуже посилання: ${l}`)
  if (opts.kind === 'fu3' && links.length > 0) problems.push('у третьому фолоуапі не має бути посилань')
  if (opts.kind === 'bid' && links.length < 2) problems.push('потрібні два кейси з посиланнями')

  // Proof lines: exactly one, verbatim, in a bid
  const proofs = opts.cases.map(c => c.proof?.trim()).filter((p): p is string => !!p)
  const usedProofs = proofs.filter(p => t.includes(p))
  if (opts.kind === 'bid' && proofs.length > 0 && usedProofs.length !== 1) {
    problems.push(usedProofs.length === 0 ? 'немає рядка-доказу (дослівно)' : 'більше одного рядка-доказу')
  }

  // Everything below is checked on the text WITHOUT the proof lines (they may hold numbers)
  let rest = t
  for (const p of usedProofs) rest = rest.split(p).join(' ')
  rest = rest.replace(URL_RE, ' ')
  if (/[$€£₴]\s?\d|\d\s?(k\b|usd|eur|dollars?|euros?)\b|\b(price|quote of|rate of|per hour|hourly)\b/i.test(rest)) problems.push('ціна в тексті')
  if (/%|\bpercent\b|\b\d+x\b/i.test(rest)) problems.push('відсотки / множники')
  if (/[\w.+-]+@[\w-]+\.\w+|\+?\d[\d\s().-]{7,}\d|\b(telegram|whatsapp|skype|signal|viber|calendly|linkedin)\b|(^|\s)@\w{3,}/i.test(rest)) {
    problems.push('контакти / месенджери')
  }
  if (/\b(call|calls|zoom|google meet|hop on|jump on|quick chat|schedule a)\b/i.test(rest)) problems.push('прохання про дзвінок')
  const emoji = (t.match(EMOJI_RE) ?? []).length
  if (emoji > 1) problems.push(`${emoji} емодзі, максимум 1`)
  const lower = t.toLowerCase()
  for (const b of BANNED) if (lower.includes(b)) problems.push(`заборонена фраза «${b}»`)

  // A platform name only when one of the used cases mentions it
  const usedCases = opts.cases.filter(c => links.some(l => norm(l) === norm(c.url)))
  const caseText = usedCases.map(c => `${c.title} ${c.client ?? ''} ${c.fits ?? ''}`).join(' ').toLowerCase()
  for (const p of PLATFORMS) {
    if (new RegExp(`\\b${p}\\b`, 'i').test(rest) && !caseText.includes(p)) problems.push(`назва платформи «${p}» без кейса про неї`)
  }

  return { ok: problems.length === 0, problems: [...new Set(problems)] }
}

// First name only, from whatever the page shows ("John D.", "john smith")
export function firstNameOf(full: string | null | undefined): string | null {
  if (!full) return null
  const w = full.trim().split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, '')
  if (!w || w.length < 2) return null
  return w[0].toUpperCase() + w.slice(1)
}
