// Behance helpers, injected after page.js (extension's isolated world).
//
// Read from a real snapshot of the site (Dec 2026). Class names there end in
// generated letters, so the code leans on links (/joblist/…/<id>/…), roles and
// the text of the buttons; a class prefix is used only where nothing else tells
// the job pane from the list beside it. Same rule as in page.js: only read the
// page and use the controls Behance itself drew.
//
// A letter goes out as the site shows it to a person: «Apply on Behance» →
// «Ask a question» → «Your Message» → «Send Message».
(() => {
  if (!window.__gx || window.__gx.beBoard) return
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const visible = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  const txt = el => (el?.innerText || el?.textContent || '').trim()
  const one = s => String(s || '').replace(/\s+/g, ' ').trim()

  // English, Ukrainian and Russian interface
  const L = {
    apply: /^(apply( on behance| now)?|(подати|надіслати) заявку( на behance)?|подати(ся)?( на behance)?|відгукнутися( на behance)?|(подать|отправить) заявку( на behance)?|откликнуться( на behance)?)$/i,
    // with a date or a full phrase: a lone "Applied" is a tab of the site
    applied: /(^|\n)\s*(applied on\b.+|you('ve| have)? applied\b.*|(заявку )?подано \d.*|ви подали заявку.*|заявка (подана|отправлена).*|вы подали заявку.*)/i,
    ask: /^(ask a question|send a message|задать вопрос|поставити (за)?питання)$/i,
    send: /^(send message|отправить сообщение|надіслати повідомлення)$/i,
    sent: /((message|question) (was |has been )?(successfully )?sent|сообщение отправлено|повідомлення надіслано)/i,
    login: /^(log ?in|sign ?in|sign ?up|увійти|зареєструватися|войти|зарегистрироваться)$/i,
  }
  const HINT = 'Якщо інтерфейс Behance не англійською, перемкни його на English'

  const jobId = href => {
    try { return /\/joblist\/(?:[a-z][a-z_-]*\/)?(\d{3,})/i.exec(new URL(href, location.origin).pathname)?.[1] || null } catch { return null }
  }
  const jobKind = href => /\/joblist\/([a-z][a-z_-]*)\/\d/i.exec(href)?.[1]?.toLowerCase() || null
  const jobLinks = root => [...root.querySelectorAll('a[href*="/joblist/"]')].filter(a => jobId(a.getAttribute('href')))
  const controls = root => [...root.querySelectorAll('button, [role="button"], [role="tab"], [role="radio"], a, label, input[type="submit"]')]
    .filter(visible)
  const name = el => one(txt(el) || el.value || el.getAttribute('aria-label'))
  const button = (root, rx) => controls(root).find(el => rx.test(name(el))) || null
  const off = el => el.disabled || el.getAttribute('aria-disabled') === 'true' || /(^|[\s-])disabled(-|\s|$)/i.test(el.className)

  async function until(fn, ms) {
    const end = Date.now() + ms
    for (;;) {
      const v = fn()
      if (v) return v
      if (Date.now() > end) return null
      await sleep(400)
    }
  }

  // The card of a job: the largest block that holds links to this job only
  function cardOf(link, id) {
    let el = link
    while (el.parentElement && !/^(MAIN|BODY|HTML)$/.test(el.parentElement.tagName)) {
      const up = el.parentElement
      if (jobLinks(up).some(a => jobId(a.getAttribute('href')) !== id) || txt(up).length > 6000) break
      el = up
    }
    return el
  }
  // US$1,000-2,500 · $500 · €1k–2k
  const budgetIn = t => one(/(?:US)?[$€£]\s{0,3}\d[\d,.]*k?\+?(?:\s*[-–—]\s*(?:US)?[$€£]?\s?\d[\d,.]*k?\+?)?/i.exec(t)?.[0]) || null

  // Somebody's profile inside a block: the client
  const NOT_USER = /^(joblist|search|galleries|gallery|hire|pro|assets|inbox|about|blog|onboarding|misc|careers|dev|live|for_you|notifications|account|collection|adobe|terms|privacy)$/i
  function clientIn(root, skip = []) {
    for (const a of root.querySelectorAll('a[href]')) {
      if (skip.some(c => c.contains(a))) continue
      let u
      try { u = new URL(a.getAttribute('href'), location.origin) } catch { continue }
      const seg = u.pathname.split('/').filter(Boolean)
      if (!/(^|\.)behance\.net$/.test(u.hostname) || seg.length !== 1 || NOT_USER.test(seg[0])) continue
      if (a.closest('nav, footer')) continue
      const t = one(txt(a) || a.getAttribute('aria-label') || a.querySelector('img')?.alt)
      if (t && t.length <= 60 && /\p{L}/u.test(t) && !/^(view|follow|message|see)\b/i.test(t)) return { name: t, handle: seg[0] }
    }
    return null
  }

  // ---- stop events -------------------------------------------------------
  function beStop() {
    const text = document.body?.innerText || '', title = document.title || ''
    // a check page is short; the same words in a client's brief mean nothing
    const page = title + (text.length < 3000 ? '\n' + text : '')
    const frame = [...document.querySelectorAll('iframe[src*="captcha"], iframe[src*="challenges.cloudflare.com"], iframe[src*="arkoselabs"]')]
      .some(f => { const r = f.getBoundingClientRect(); return visible(f) && r.width > 200 && r.height > 70 })
    if (frame || /human verification|verify (that )?you are human|are you a robot|press (and|&) hold|unusual traffic/i.test(page)) {
      return { kind: 'human_verification', message: 'Behance просить перевірку «ви людина»' }
    }
    if (/rate limited|too many requests/i.test(page) || /^\s*429\b/.test(title)) return { kind: 'rate_limited', message: 'Behance обмежив частоту (429)' }
    if (/(^|\.)adobe(login)?\.com$/.test(location.hostname) || controls(document).some(el => L.login.test(name(el)) && el.getBoundingClientRect().top < 160)) {
      return { kind: 'logged_out', message: 'Вихід з акаунта Behance: треба увійти руками' }
    }
    return null
  }

  // Who is logged in: only the top navigation of the job list, never cards
  function beWho() {
    const nav = document.querySelector('nav, header')
    if (!nav) return null
    for (const a of nav.querySelectorAll('a[href]')) {
      const looks = /avatar|profile/i.test(`${a.className} ${a.getAttribute('aria-label') || ''}`) || a.querySelector('img[class*="avatar" i], [class*="avatar" i]')
      if (!looks) continue
      let u
      try { u = new URL(a.getAttribute('href'), location.origin) } catch { continue }
      const seg = u.pathname.split('/').filter(Boolean)
      if (/(^|\.)behance\.net$/.test(u.hostname) && seg.length === 1 && !NOT_USER.test(seg[0])) return { handle: seg[0].slice(0, 60), logged_in: true }
    }
    return null
  }

  // ---- the list ----------------------------------------------------------
  async function beBoard() {
    await until(() => jobLinks(document).length > 0, 20000)
    await sleep(1500)   // the rest of the cards
    const seen = new Map()
    for (const a of jobLinks(document)) {
      const href = a.getAttribute('href'), id = jobId(href)
      if (seen.has(id)) { seen.get(id).links.push(a); continue }
      seen.set(id, { links: [a], url: new URL(href, location.origin), kind: jobKind(href) })
    }
    const jobs = []
    for (const [id, j] of seen) {
      if (j.kind && j.kind !== 'freelance') continue   // full-time posts lead off Behance
      const card = cardOf(j.links[0], id)
      const text = txt(card)
      const head = card.querySelector('h1, h2, h3, h4, h5, [role="heading"]')
      const label = j.links.map(a => one(a.getAttribute('aria-label') || a.title || txt(a).split('\n')[0])).filter(t => t.length > 3).sort((a, b) => b.length - a.length)[0]
      const client = clientIn(card)
      jobs.push({
        external_id: id,
        url: `https://www.behance.net${j.url.pathname}`,
        title: (one(txt(head)) || label || '').slice(0, 300) || null,
        brief: text.split('\n').map(s => s.trim()).filter(s => s && !L.apply.test(s)).join('\n').slice(0, 12000),
        budget_text: budgetIn(text),
        client_name: client?.name || one(txt(card.querySelector('[class*="companyName"]'))).slice(0, 80) || null,
        responded: L.applied.test(text),
        raw: { client_handle: client?.handle || null },
      })
    }
    return { jobs, cards: seen.size, credits: null }
  }

  const nextButton = () => document.querySelector('button[aria-label*="next page" i]') ||
    [...document.querySelectorAll('[class*="PaginationButtons-root"] button')].pop() || null
  // The next page of the list. false = that was the last one
  async function beNext() {
    const ids = () => jobLinks(document).map(a => jobId(a.getAttribute('href'))).join()
    const btn = nextButton(), before = ids()
    if (!btn || off(btn)) return false
    btn.click()
    return !!(await until(() => { const now = ids(); return now && now !== before }, 10000))
  }

  // ---- the job page ------------------------------------------------------
  // The job itself. The list of other jobs is drawn on the same page beside it
  function jobRoot() {
    const pane = [...document.querySelectorAll('[class^="JobDetails-root"], [class*=" JobDetails-root"]')].find(visible)
    if (pane) return pane
    const dialog = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter(visible).find(d => txt(d).length > 300)
    return dialog || document.querySelector('main') || document.body
  }
  // Cards of other jobs shown next to this one: their text, buttons and
  // "Applied on …" labels say nothing about the job itself
  function others(root) {
    const mine = jobId(location.href), out = new Set()
    for (const a of jobLinks(root)) {
      const id = jobId(a.getAttribute('href'))
      if (id === mine) continue
      const card = cardOf(a, id)
      if (card !== root && !card.querySelector('h1')) out.add(card)
    }
    return [...out]
  }
  function ownText(root, extra = []) {
    let text = txt(root)
    for (const el of [...others(root), ...extra]) { const t = txt(el); if (t) text = text.replace(t, '\n') }
    return text
  }
  const isApplied = root => L.applied.test(ownText(root))
  const ownApply = root => {
    const cards = others(root)
    const mine = controls(root).filter(el => !cards.some(c => c.contains(el)))
    return mine.find(el => /^apply on behance$/i.test(name(el))) || mine.find(el => L.apply.test(name(el))) || null
  }
  const loaded = () => { const root = jobRoot(); return txt(root).length > 200 && (ownApply(root) || isApplied(root)) }

  async function beJob() {
    await until(loaded, 15000)
    const root = jobRoot()
    const text = ownText(root, [...root.querySelectorAll('nav, footer, button, [role="button"]')])
    const brief = text.split('\n').map(s => s.trim())
      .filter(s => s && !/^pro$|exclusive access to this freelance job/i.test(s)).join('\n')
    const head = root.querySelector('[class*="JobDetails-jobTitle"]') || root.querySelector('h1') || root.querySelector('h2, [role="heading"]')
    const client = clientIn(root, others(root))
    const applied = isApplied(root)
    return {
      title: one(txt(head)).slice(0, 300) || null, brief: brief.slice(0, 12000), budget_text: budgetIn(brief),
      client_name: client?.name || null, client_handle: client?.handle || null,
      applied, closed: !applied && brief.length > 200 && !ownApply(root),
    }
  }

  // ---- the form ----------------------------------------------------------
  const FIELD = 'textarea, [contenteditable="true"], [role="textbox"]'
  function label(el) {
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => txt(document.getElementById(id)))
    const own = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.name, el.id, ...by, ...[...(el.labels || [])].map(txt)]
    let near = ''
    // the nearest text above the field, while the block has only this field
    for (let up = el.parentElement, i = 0; up && i < 5 && !near; up = up.parentElement, i++) {
      if (up.querySelectorAll('textarea, input, [contenteditable="true"]').length > 1) break
      near = one(txt(up)).slice(0, 160)
    }
    return { own: own.filter(Boolean).join(' '), near }
  }
  const read = el => 'value' in el ? el.value : txt(el)
  function put(el, value) {
    el.focus()
    if ('value' in el) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    } else {
      document.getSelection().selectAllChildren(el)
      document.execCommand('insertText', false, value)
    }
    el.blur()
  }
  // «Ask a question»: a tab, a button, or just a piece of text with a handler
  function askTab() {
    const hit = button(document, L.ask)
    if (hit) return hit
    return [...document.querySelectorAll('main *, [role="dialog"] *')].filter(el => visible(el) && !el.children.length && L.ask.test(one(txt(el))))[0] || null
  }
  // The message field and the «Send Message» button that belongs to it. Without
  // the tab beside it this is some other field: the chat window, for one
  function question() {
    if (!askTab()) return null
    for (const field of [...document.querySelectorAll(FIELD)].filter(visible)) {
      for (let up = field.parentElement, i = 0; up && up !== document.body && i < 8; up = up.parentElement, i++) {
        const send = controls(up).find(el => L.send.test(name(el)))
        if (send) return { field, send }
      }
    }
    return null
  }
  const alerts = () => one([...document.querySelectorAll('[role="alert"], [aria-live="assertive"]')].filter(visible).map(txt).filter(Boolean).join(' ')).slice(0, 200)
  // What was on the page, for the log. No typed text.
  function outline() {
    const root = document.querySelector('main') || document.body
    const cards = others(root)
    const fields = [...root.querySelectorAll('textarea, input, select, [contenteditable="true"]')].filter(visible).slice(0, 15)
      .map(el => `${el.tagName.toLowerCase()}[${el.getAttribute('type') || ''}] «${one(`${label(el).own} | ${label(el).near}`).slice(0, 90)}»`)
    const buttons = controls(root).filter(el => !cards.some(c => c.contains(el))).map(el => `${name(el).slice(0, 40)}${off(el) ? ' (неактивна)' : ''}`).filter(Boolean)
    const heads = [...root.querySelectorAll('h1, h2, h3, [role="heading"]')].filter(el => visible(el) && !cards.some(c => c.contains(el))).map(el => one(txt(el)).slice(0, 80)).filter(Boolean)
    return `Заголовки: ${[...new Set(heads)].slice(0, 6).join(' | ') || 'немає'}. Поля: ${fields.join('; ') || 'немає'}. Кнопки: ${[...new Set(buttons)].slice(0, 25).join(' | ')}${alerts() ? `. Повідомлення: ${alerts()}` : ''}`.slice(0, 1800)
  }
  const fail = (error, more = {}) => ({ ok: false, error, outline: outline(), ...more })

  // Step 1: open the form and write the letter. Nothing is sent, safe to repeat.
  async function beFill(p) {
    window.__gxBe = null
    const message = String(p.message || '')
    if (!message.trim()) return fail('лист порожній')
    await until(loaded, 15000)
    const root = jobRoot()
    if (jobId(location.href) !== String(p.id)) return fail('відкрилась не та вакансія')
    if (isApplied(root)) return { ok: false, already: true, error: 'на цю вакансію вже подано' }
    const open = ownApply(root)
    if (!open) return fail(`на сторінці немає кнопки «Apply on Behance»: вакансію закрито, вона лише для Pro або подача поза Behance. ${HINT}`)
    open.click()
    const tab = await until(askTab, 15000)
    if (!tab) return fail(`форма відкрилась без вкладки «Ask a question». ${HINT}`)
    await sleep(700 + Math.random() * 600)
    if (!question()) { (askTab() || tab).click(); await until(question, 8000) }
    await sleep(500)
    const q = question()
    if (!q) return fail(`на вкладці «Ask a question» немає поля «Your Message» або кнопки «Send Message». ${HINT}`)
    if (q.field.maxLength > 0 && message.length > q.field.maxLength) return fail(`лист має ${message.length} символів, а поле вміщує ${q.field.maxLength}`)
    put(q.field, message)
    await sleep(800 + Math.random() * 900)
    // read back what the form really holds after it redrew itself
    const now = await until(() => { const x = question(); return x && !off(x.send) ? x : null }, 4000) || question()
    if (!now || one(read(now.field)) !== one(message)) return fail('текст листа не став у поле')
    if (off(now.send)) return fail('кнопка «Send Message» неактивна: форма чекає ще чогось')
    window.__gxBe = { id: String(p.id), ...now, message, done: false }
    return { ok: true }
  }

  // The letter itself is on the page, outside of any field: it is in the chat
  function beHas(message) {
    const want = one(message).slice(0, 80)
    return want.length > 20 && one(document.body.innerText).includes(want)
  }

  // Step 2: press the button, once
  async function beSend(id) {
    const it = window.__gxBe
    if (!it || it.id !== String(id) || it.done || !it.send.isConnected || off(it.send)) return fail('форма не готова до відправки', { notSent: true })
    if (one(read(it.field)) !== one(it.message)) return fail('текст у формі змінився', { notSent: true })
    const said = L.sent.test(document.body.innerText || '')
    it.done = true
    it.send.click()
    const how = () => {
      if (!said && L.sent.test(document.body.innerText || '')) return 'Behance написав, що повідомлення надіслано'
      if (beHas(it.message)) return 'лист видно в переписці'
      // the site empties or closes the form only after it has taken the message
      if (!alerts() && (!it.field.isConnected || !visible(it.field) || !read(it.field).trim())) return 'форма прийняла лист і очистилась'
      return null
    }
    let seen = await until(how, 25000)
    if (seen) { await sleep(1500); seen = how() || (alerts() ? null : seen) }
    return seen ? { ok: true, how: seen, outline: outline() } : fail(`Behance не підтвердив відправку${alerts() ? `: ${alerts()}` : ''}`)
  }

  // The truth on a freshly loaded page
  async function beApplied() {
    await until(loaded, 15000)
    const root = jobRoot()
    return { applied: isApplied(root), open: !!ownApply(root) }
  }

  Object.assign(window.__gx, { beStop, beWho, beBoard, beNext, beJob, beFill, beSend, beHas, beApplied })
})()
