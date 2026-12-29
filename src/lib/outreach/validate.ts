// Code check of every bid and follow-up BEFORE it can be sent, by the Gudrix
// bidding playbook. Claude writes, this decides. A failed check → one more
// attempt with the reasons, then a Telegram card for the admin.

import { PROFILE_LINE, PROFILE_URL } from './playbook'

export interface CaseRef { code?: string | null; url: string; extra_urls?: string[] | null; platform?: string | null; shots?: { url: string }[] | null }

const URL_RE = /https?:\/\/[^\s)>\]]+/gi
const EMOJI_RE = /\p{Extended_Pictographic}/gu
const BANNED = [
  'concept', 'one quick question', 'one more example', 'did you see my message', 'i hope you are well',
  'my name is', 'i know how to', "i've built this before", 'free to start', 'no commitment',
  'i came across your', "i'd love to help", 'i would love to help', 'look no further', 'cutting-edge', 'cutting edge',
  'tailored solution', 'team of passionate', 'i am confident that',
]

export const words = (text: string) =>
  text.replace(URL_RE, ' ').split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length

const norm = (u: string) => u.replace(/[.,;:!?]+$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase()
// A shot or a Behance project is the same link with or without its title slug
const linkKey = (u: string) => {
  const n = norm(u)
  const d = /^dribbble\.com\/shots\/(\d+)/.exec(n)
  if (d) return `dribbble:${d[1]}`
  const b = /^behance\.net\/gallery\/(\d+)/.exec(n)
  if (b) return `behance:${b[1]}`
  return n
}

// Links a letter on this platform may use: Dribbble — only Dribbble cases;
// Behance — Behance and Dribbble cases
export function allowedCaseUrls(cases: CaseRef[], platform: string) {
  const ok = cases.filter(c => platform === 'behance' || (c.platform ?? 'dribbble') === 'dribbble')
  return new Map(ok.flatMap(c => [c.url, ...(c.extra_urls ?? []), ...(c.shots ?? []).map(x => x.url)].map(u => [linkKey(u), c.code ?? ''] as const)))
}

export function validateMessage(text: string, opts: {
  kind: 'bid' | 'fu'
  platform: string
  cases: CaseRef[]
  usedUrls?: string[]      // a follow-up never repeats a link from the first letter
  sender?: { name: string; profileUrl: string; profileLine: string; lead: boolean }   // who signs; the studio account by default
}): { ok: boolean; problems: string[]; caseCodes: string[] } {
  const problems: string[] = []
  const platform = opts.platform === 'behance' ? 'behance' : 'dribbble'
  const t = text.trim()
  const lines = t.split('\n').map(l => l.trim())
  const nonEmpty = lines.filter(Boolean)

  // Signature: the sender's name, then their profile line
  const sender = opts.sender ?? { name: 'Ivan', profileUrl: PROFILE_URL[platform], profileLine: PROFILE_LINE[platform], lead: true }
  const last = nonEmpty[nonEmpty.length - 1] ?? ''
  const prev = nonEmpty[nonEmpty.length - 2] ?? ''
  if (norm(last) !== norm(sender.profileLine) && !last.toLowerCase().startsWith(`${platform}:`)) {
    problems.push(`останній рядок має бути «${sender.profileLine}»`)
  }
  if (prev !== sender.name) problems.push(`перед профілем має стояти підпис «${sender.name}»`)
  const body = nonEmpty.slice(0, -2).join('\n')
  // a colleague links the studio's cases, so the letter says whose work it is
  if (opts.kind === 'bid' && !sender.lead && !/\bgudrix\b/i.test(body)) problems.push('немає згадки, що автор працює в Gudrix')

  if (platform === 'behance' && t.length > 1000) problems.push(`${t.length} символів разом з посиланнями, а на Behance межа 1000`)
  const n = words(body)
  const [min, max] = opts.kind === 'bid' ? [45, 160] : [25, 95]
  if (n > max) problems.push(`${n} слів, максимум ${max - 10}`)
  if (n < min && opts.kind === 'bid') problems.push(`${n} слів — закоротко, треба ${platform === 'behance' ? '45–65' : '80–150'}`)

  // Opening: the hook, never a greeting card or an introduction
  const first = (nonEmpty[0] ?? '').toLowerCase()
  if (/^(hi|hey|hello|dear|greetings|good (morning|afternoon|evening))\b/.test(first)) problems.push('не починати з привітання — першим іде хук')
  if (first.startsWith(`i'm ${sender.name.toLowerCase()}`) || first.startsWith(`i am ${sender.name.toLowerCase()}`) || /^my name/.test(first)) problems.push('представлення не може бути першим реченням')
  if (/^you want\b/.test(first)) problems.push('не починати з «You want…»')

  if (t.includes('!')) problems.push('знак оклику заборонено')
  if ((t.match(EMOJI_RE) ?? []).length > 0) problems.push('емодзі заборонено')
  if (/^\s*([-•*]|\d+\.)\s/m.test(body)) problems.push('списки заборонено')
  if (t.includes('**')) problems.push('жирний шрифт заборонено')
  // links are not prose: a case URL may contain "concepts"
  const lower = t.replace(URL_RE, ' ').toLowerCase()
  for (const b of BANNED) if (lower.includes(b)) problems.push(`заборонено: «${b}»`)

  // Links: only cases from the library on the allowed platform, plus the profile
  const allowed = allowedCaseUrls(opts.cases, platform)
  const profile = norm(sender.profileUrl)
  const links = [...t.matchAll(URL_RE)].map(m => m[0])
  const caseLinks: string[] = []
  for (const l of links) {
    if (norm(l) === profile) continue
    const k = linkKey(l)
    if (!allowed.has(k)) problems.push(`посилання не з бібліотеки кейсів цієї платформи: ${l}`)
    else caseLinks.push(k)
  }
  // Before each case link: why it matters to this client, not the case name
  for (const line of lines) {
    const m = URL_RE.exec(line); URL_RE.lastIndex = 0
    if (!m || norm(m[0]) === profile || !allowed.has(linkKey(m[0]))) continue
    const lead = line.slice(0, m.index).replace(/[:\-–—\s]+$/, '')
    if (words(lead) < 5) problems.push(`перед посиланням «${lead || '—'}» — напиши коротко, що в цьому кейсі саме для клієнта, а не назву кейсу`)
  }
  const codes = [...new Set(caseLinks.map(k => allowed.get(k) ?? '').filter(Boolean))]
  if (opts.kind === 'bid' && caseLinks.length > 3) problems.push('більше трьох кейсів')
  if (opts.kind === 'bid' && caseLinks.length > 0 && caseLinks.length < 3) problems.push(`кейсів ${caseLinks.length}, треба три`)
  if (opts.kind === 'bid' && codes.length < caseLinks.length) problems.push('два шоти одного кейсу')
  if (opts.kind === 'fu' && caseLinks.length > 1) problems.push('у фоллоуапі максимум один кейс')
  const used = new Set((opts.usedUrls ?? []).map(linkKey))
  for (const k of caseLinks) if (used.has(k)) problems.push('кейс уже був у першому листі')

  // Contacts and other platforms
  let rest = t.replace(URL_RE, ' ')
  if (/[\w.+-]+@[\w-]+\.\w+|\+?\d[\d\s().-]{8,}\d|\b(telegram|whatsapp|skype|signal|viber|calendly|linkedin|e-?mail|phone)\b/i.test(rest)) {
    problems.push('контакти / месенджери')
  }
  if (platform === 'dribbble' && /\bbehance\b/i.test(rest)) problems.push('на Dribbble не можна згадувати Behance')
  if (/figma\.com/i.test(t)) problems.push('посилання на Figma заборонено')

  // Money and numbers
  rest = rest.replace(/inbound inquiries grew by 60%/gi, ' ')
  if (/[$€£₴]\s?\d|\d\s?(k\b|usd|eur|gbp|dollars?|euros?)\b|\b(per hour|hourly|our rate|price is|cost is|quote of)\b/i.test(rest)) problems.push('ціна в тексті')
  if (/%|\bpercent\b|\b\d+x\b/i.test(rest)) problems.push('цифра результату — дозволено лише Croudy +60%')
  if (/60%/.test(t) && !codes.includes('AI-04')) problems.push('+60% можна тільки з кейсом Croudy (AI-04)')

  return { ok: problems.length === 0, problems: [...new Set(problems)], caseCodes: codes }
}

// First name only, from whatever the page shows ("John D.", "john smith")
export function firstNameOf(full: string | null | undefined): string | null {
  if (!full) return null
  const w = full.trim().split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, '')
  if (!w || w.length < 2) return null
  return w[0].toUpperCase() + w.slice(1)
}
