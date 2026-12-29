// Behance helpers, injected after page.js (extension's isolated world).
//
// Behance's class names are generated and change, so nothing here relies on
// them: jobs are found by their links (/joblist/…/<id>/…), the form by its
// labels, field types and the text of its buttons. Same rule as in page.js:
// only read the page and use the controls Behance itself drew.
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
    tab: /^(send a proposal|надіслати пропозицію|отправить предложение)$/i,
    send: /^(send proposal|submit proposal|надіслати пропозицію|відправити пропозицію|отправить предложение)$/i,
    sent: /(proposal (was |has been )?sent|пропозицію( про роботу)? (надіслано|відправлено)|предложение( о работе)? отправлено)/i,
    message: /message|повідомлен|сообщени/i,
    description: /description|опис/i,
    price: /price|amount|budget|ціна|вартість|цена|стоимость|бюджет/i,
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
  const off = el => el.disabled || el.getAttribute('aria-disabled') === 'true'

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
  const budgetIn = t => one(/(?:US)?[$€£]\s?\d[\d,.]*k?\+?(?:\s*[-–—]\s*(?:US)?[$€£]?\s?\d[\d,.]*k?\+?)?/i.exec(t)?.[0]) || null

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
        client_name: client?.name || null,
        responded: L.applied.test(text),
        raw: { client_handle: client?.handle || null },
      })
    }
    return { jobs, cards: seen.size, credits: null }
  }

  // ---- the job page ------------------------------------------------------
  // The job may open as a page or as a dialog over the list
  function jobRoot() {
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
    const brief = text.split('\n').map(s => s.trim()).filter(Boolean).join('\n')
    const head = root.querySelector('h1') || root.querySelector('h2, [role="heading"]')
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
  function form() {
    const boxes = [...document.querySelectorAll('[role="dialog"], dialog[open], form')].filter(visible)
    return boxes.filter(d => [...d.querySelectorAll(FIELD)].some(visible)).sort((a, b) => txt(a).length - txt(b).length).pop() || null
  }
  function pickFields(root) {
    const areas = [...root.querySelectorAll(FIELD)].filter(visible).filter((el, _, all) => !all.some(o => o !== el && o.contains(el)))
    const by = rx => areas.find(el => rx.test(label(el).own)) || areas.find(el => rx.test(label(el).near))
    let message = by(L.message), description = by(L.description)
    if (areas.length === 2 && (!message || !description || message === description)) [description, message] = areas   // the order on Behance
    if (areas.length === 1) { message = areas[0]; description = null }
    const inputs = [...root.querySelectorAll('input')].filter(el => visible(el) && /^(text|number|tel|)$/.test(el.getAttribute('type') || ''))
    const price = inputs.find(el => L.price.test(label(el).own)) || inputs.find(el => L.price.test(label(el).near)) || (inputs.length === 1 ? inputs[0] : null)
    return { areas, message, description, price }
  }
  // What the form looked like, for the log when a step fails. No typed text.
  function outline() {
    const root = form() || jobRoot()
    const fields = [...root.querySelectorAll('textarea, input, select, [contenteditable="true"]')].filter(visible).slice(0, 15)
      .map(el => `${el.tagName.toLowerCase()}[${el.getAttribute('type') || ''}] «${one(`${label(el).own} | ${label(el).near}`).slice(0, 90)}»`)
    const buttons = controls(root).map(el => `${name(el).slice(0, 40)}${off(el) ? ' (неактивна)' : ''}`).filter(Boolean)
    return `Поля: ${fields.join('; ') || 'немає'}. Кнопки: ${[...new Set(buttons)].slice(0, 25).join(' | ')}`.slice(0, 1800)
  }
  const fail = (error, more = {}) => ({ ok: false, error, outline: outline(), ...more })

  // Step 1: open the form and fill it. Nothing is sent, safe to repeat.
  async function beFill(p) {
    window.__gxBe = null
    if (String(p.message || '').length > 1000) return fail('лист довший за 1000 символів, поле Behance його обріже')
    await until(loaded, 15000)
    const root = jobRoot()
    if (jobId(location.href) !== String(p.id)) return fail('відкрилась не та вакансія')
    if (isApplied(root)) return { ok: false, already: true, error: 'на цю вакансію вже подано' }
    const open = ownApply(root)
    if (!open) return fail(`на сторінці немає кнопки «Apply on Behance»: вакансію закрито або подача поза Behance. ${HINT}`, { closed: true })
    open.click()
    await until(() => form() || button(document, L.tab), 15000)
    if (!form()) { button(document, L.tab)?.click(); await until(form, 8000) }
    await sleep(900)
    const box = form()
    if (!box) return fail('форма подачі не відкрилась')
    const f = pickFields(box)
    if (!f.message) return fail(`у формі немає поля повідомлення. ${HINT}`)
    if (!f.price) return fail(`у формі немає поля ціни. ${HINT}`)
    if (f.areas.length > 1 && !f.description) return fail('не зрозуміло, де опис, а де повідомлення клієнту')

    if (f.description) { put(f.description, p.scope); await sleep(700 + Math.random() * 900) }
    put(f.message, p.message)
    await sleep(700 + Math.random() * 900)
    const digits = v => Number(String(v).replace(/[.,]00$/, '').replace(/[^\d]/g, ''))
    put(f.price, String(p.price))
    await sleep(600)
    const share = button(box, /^30\s*%$/)
    if (share && !off(share)) { share.click(); await sleep(500) }

    // read back what the form really holds after it redrew itself
    const now = pickFields(form() || box)
    const same = (el, want) => !!el && one(read(el)) === one(want)
    if (!same(now.message, p.message)) return fail('текст листа не став у поле')
    if (f.description && !same(now.description, p.scope)) return fail('опис не став у поле')
    if (!now.price || digits(read(now.price)) !== Number(p.price)) return fail(`у полі ціни «${now.price ? read(now.price) : ''}» замість ${p.price}`)
    const send = [...controls(form())].filter(el => L.send.test(name(el)) && el.getAttribute('role') !== 'tab').pop()
    if (!send) return fail(`у формі немає кнопки «Send Proposal». ${HINT}`)
    if (off(send)) return fail('кнопка «Send Proposal» неактивна: форма чекає ще чогось')
    window.__gxBe = { id: String(p.id), send, message: p.message, done: false }
    return { ok: true, price: Number(p.price) }
  }

  // Step 2: press the button, once
  async function beSend(id) {
    const it = window.__gxBe
    if (!it || it.id !== String(id) || it.done || !it.send.isConnected || off(it.send)) return fail('форма не готова до відправки', { notSent: true })
    const f = pickFields(form() || document.body)
    if (!f.message || one(read(f.message)) !== one(it.message)) return fail('текст у формі змінився', { notSent: true })
    it.done = true
    it.send.click()
    const seen = await until(() => L.sent.test(document.body.innerText || ''), 25000)
    if (seen) return { ok: true }
    const alert = [...document.querySelectorAll('[role="alert"], [aria-live="assertive"]')].filter(visible).map(txt).filter(Boolean).join(' ')
    return fail(`Behance не підтвердив подачу${alert ? `: ${one(alert).slice(0, 200)}` : ''}`)
  }

  // The truth on a freshly loaded page
  async function beApplied() {
    await until(loaded, 15000)
    const root = jobRoot()
    return { applied: isApplied(root), open: !!ownApply(root) }
  }

  Object.assign(window.__gx, { beStop, beWho, beBoard, beJob, beFill, beSend, beApplied })
})()
