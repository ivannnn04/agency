// Helpers injected into Dribbble / Behance pages (extension's isolated world).
// They only READ the page and fill / press elements the platform itself drew.
// Nothing here ever opens a link: navigation is done by background.js, and
// only to URLs built from platform ids.
(() => {
  if (window.__gx) return

  // querySelectorAll that also looks inside open shadow roots (the Dribbble
  // proposal form is a web component)
  function deepAll(selector, root = document) {
    const out = []
    const visit = node => {
      if (!node) return
      try { node.querySelectorAll(selector).forEach(el => out.push(el)) } catch { return }
      const all = node.querySelectorAll('*')
      for (const el of all) if (el.shadowRoot) visit(el.shadowRoot)
    }
    visit(root)
    return [...new Set(out)]
  }
  const deepOne = (sel, root) => (sel ? deepAll(sel, root)[0] : null) || null

  // innerText does not exist on a ShadowRoot — read its children instead
  function deepText(root = document.body) {
    let t = root instanceof ShadowRoot
      ? [...root.children].map(c => c.innerText || c.textContent || '').join('\n')
      : (root.innerText || '')
    const all = root.querySelectorAll ? root.querySelectorAll('*') : []
    for (const el of all) if (el.shadowRoot) t += '\n' + deepText(el.shadowRoot)
    return t
  }

  const visible = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  const re = s => new RegExp(`^\\s*(${s})\\s*$`, 'i')

  function clickable(root, textRegex) {
    if (!textRegex) return null
    const rx = re(textRegex)
    const label = el => (el.innerText || el.getAttribute('aria-label') || '').trim()
    // real controls first; then any element whose own text is exactly the
    // label (dropdown items are sometimes plain divs) — the deepest one wins
    return deepAll('button, [role="button"], [role="menuitem"], [role="option"], a, li', root)
      .filter(visible).find(el => rx.test(label(el))) ||
      deepAll('div, span, p', root).filter(visible).filter(el => rx.test(label(el))).pop() || null
  }

  // Sets a value so React / web components notice it
  function setValue(el, value) {
    el.focus()
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    if (setter) setter.call(el, value); else el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
    el.blur()
  }

  function absUrl(href) {
    try { return new URL(href, location.origin).href } catch { return null }
  }

  // ---- stop events: verification, rate limit, logged out ---------------
  function detectStop(sel) {
    const text = (document.body?.innerText || '').slice(0, 20000)
    const title = document.title || ''
    if (/human verification|verify you are human|are you a robot|press (and|&) hold|captcha/i.test(text + title) ||
        document.querySelector('iframe[src*="challenges.cloudflare.com"], iframe[src*="captcha"], #challenge-form')) {
      return { kind: 'human_verification', message: 'Майданчик просить перевірку «ви людина»' }
    }
    if (/rate limited|too many requests|slow down/i.test(text + title) || /^\s*429\b/.test(title)) {
      return { kind: 'rate_limited', message: 'Майданчик обмежив частоту (rate limit / 429)' }
    }
    if (/^\s*405\b|405 not allowed/i.test(title + ' ' + text.slice(0, 300))) {
      return { kind: 'http_405', message: 'Майданчик відповів 405' }
    }
    // the site's own flag comes first: the avatar may be drawn later or differently
    if (sel.logged_out && !document.body?.classList.contains('logged-in') && whoami()?.logged_in !== true && document.querySelector(sel.logged_out) && !document.querySelector('[data-user-id], .nav-v2-avatar, img.avatar, [class*="avatar"]')) {
      return { kind: 'logged_out', message: 'Вихід з акаунта — треба увійти руками' }
    }
    return null
  }

  // ---- Dribbble board ---------------------------------------------------
  function hash(s) {
    let h = 0
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
    return 'h' + (h >>> 0).toString(36)
  }

  // Letters only: survives "posted 5 min ago" → "1 h ago", counters, spacing.
  // The server computes the same key from the stored brief (filter.ts briefKey).
  function briefKey(s, max = 300) {
    return String(s || '').toLowerCase().replace(/[^a-z]+/g, '').slice(0, max)
  }
  const JUNK_TITLE = /^(verifications?|verified|new|featured|client|budget|posted.*|\$.*)$/i

  function between(text, start, end) {
    if (!start) return text
    const a = text.indexOf(start)
    if (a < 0) return text
    const from = a + start.length
    const b = end ? text.indexOf(end, from) : -1
    return (b > 0 ? text.slice(from, b) : text.slice(from)).trim()
  }

  function readCredits(sel) {
    const t = document.body?.innerText || ''
    const m = new RegExp(`(\\d[\\d,]*)\\s+${(sel.credits_text || 'credits remaining').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').exec(t)
    return m ? Number(m[1].replace(/,/g, '')) : null
  }

  // Dribbble's own markup (project-board-card). Read from the live site:
  // every card carries the brief id, title, full description and pills.
  const D = sel => ({
    title: sel.card_title || '.project-board-card__title',
    idAttr: sel.card_id_attr || 'data-project-board-listing',
    desc: sel.card_desc || '.project-board-card__description',
    pill: sel.card_pill || '.project-board-card__footer-pill',
    sub: sel.card_sub || '.project-board-card__subtitle',
    category: sel.card_category || '.project-board-card__category-badge',
    sent: sel.card_sent || '.project-board-card__actions-feedback',
    trigger: sel.card_trigger || '.project-board-card__actions-trigger',
    action: sel.card_action || '.project-board-card__action',
    dialog: sel.dialog || 'drb-dialog#message-dialog',
    form: sel.form || '[data-message-dialog-form]',
    message: sel.form_message_input || '#message-dialog-message',
    min: sel.form_min_input || '[data-estimate-min-input], input[name="message[cost_estimate_min]"]',
    max: sel.form_max_input || '[data-estimate-max-input], input[name="message[cost_estimate_max]"]',
    submit: sel.form_submit || '[data-message-dialog-submit], .message-dialog__submit-btn',
    error: sel.form_error || '[data-form-error]',
    success: sel.form_success || '.message-dialog-success, [data-message-success-container]:not([hidden])',
  })
  const txt = el => (el?.innerText || el?.textContent || '').replace(/\s+\n/g, '\n').trim()

  // The brief text of a card: its description without the "View Details" button
  function cardBrief(card, d) {
    const el = card.querySelector(d.desc)
    if (!el) return ''
    const c = el.cloneNode(true)
    c.querySelectorAll('button, a').forEach(n => n.remove())
    return [...c.querySelectorAll('p')].map(p => p.textContent.trim()).filter(Boolean).join('\n\n') || (c.textContent || '').replace(/\s+/g, ' ').trim()
  }
  function cardId(card, d) {
    const t = card.querySelector(d.title)
    return t?.getAttribute(d.idAttr) || /(\d{3,})/.exec(t?.getAttribute('href') || '')?.[1] || null
  }

  function parseBoard(sel) {
    const d = D(sel)
    const cards = sel.card ? [...document.querySelectorAll(sel.card)] : []
    const jobs = cards.map(card => {
      const text = card.innerText || ''
      const titleEl = card.querySelector(d.title)
      const id = cardId(card, d)
      if (titleEl && id) {
        const pills = [...card.querySelectorAll(d.pill)].map(txt).filter(Boolean)
        const budget = pills.find(p => /[$€£]|\d/.test(p) && !/week|day|month|soon|sure|asap/i.test(p)) || null
        const category = txt(card.querySelector(d.category)) || null
        return {
          external_id: String(id),
          url: `https://dribbble.com/browse-project-briefs/${id}`,
          title: txt(titleEl).slice(0, 300),
          brief: cardBrief(card, d).slice(0, 12000),
          budget_text: budget,
          client_name: null,
          responded: !!card.querySelector(d.sent),
          raw: {
            category, timeline: pills.find(p => p !== budget) || null, posted: txt(card.querySelector(d.sub)) || null,
            client_handle: /recipient_id=([^&]+)/.exec(card.querySelector('[data-dialog-open-remote="message-dialog"]')?.getAttribute('data-remote-url') || '')?.[1] || null,
          },
        }
      }
      // unknown markup (or another platform): the generic reading
      const link = sel.card_link ? card.querySelector(sel.card_link) : null
      const url = link ? absUrl(link.getAttribute('href')) : null
      const idFromUrl = url && /(\d{3,})/.exec(url)?.[1]
      const brief = between(text, sel.brief_start, sel.brief_end)
      const key = briefKey(brief)
      const external_id = card.dataset.id || card.dataset.briefId || card.getAttribute('data-project-brief-id') || idFromUrl ||
        (key.length >= 40 ? hash(key) : hash(text.slice(0, 400)))
      const budgetEl = sel.budget ? card.querySelector(sel.budget) : null
      const budget_text = (budgetEl?.innerText || /(?:[$€£]\s?[\d,.]+k?(?:\s*[-–]\s*[$€£]?\s?[\d,.]+k?)?|under\s+[$€£][\d,.]+k?)/i.exec(text)?.[0] || '').trim() || null
      const nameEl = sel.client_name ? card.querySelector(sel.client_name) : null
      const tEl = [...card.querySelectorAll('h2, h3, h4, [class*="title"]')]
        .find(el => { const t = (el.innerText || '').trim(); return t.length > 3 && !JUNK_TITLE.test(t) })
      return {
        external_id: String(external_id),
        url: url && /^https:\/\/(www\.)?dribbble\.com\//.test(url) ? url : null,
        title: tEl ? tEl.innerText.trim().slice(0, 300) : null,
        brief: brief.slice(0, 12000),
        budget_text,
        client_name: nameEl ? nameEl.innerText.trim().slice(0, 120) : null,
        raw: { text: text.slice(0, 15000), dataset: { ...card.dataset } },
      }
    })
    return { jobs, credits: readCredits(sel), cards: cards.length }
  }

  // Brief page → the full description (Dribbble shows no client names)
  function parseDetail(sel) {
    const d = D(sel)
    const card = document.querySelector(sel.card || '.project-board-card')
    const brief = card ? cardBrief(card, d) : ''
    return { client_name: null, brief: brief.length > 60 && brief.length < 12000 ? brief : null }
  }

  // ---- sending a message to a brief --------------------------------------
  // The card: by Dribbble's brief id; for jobs stored before ids were read —
  // by the description text (the stored brief contains it)
  function findCard(sel, externalId, url, key) {
    const d = D(sel)
    const cards = [...document.querySelectorAll(sel.card)]
    const idFromUrl = /browse-project-briefs\/(\d+)/.exec(url || '')?.[1]
    const byId = cards.find(c => { const id = cardId(c, d); return id && (id === externalId || id === idFromUrl) })
    if (byId) return byId
    const want = briefKey(key, 4000)
    if (want.length < 40) return null
    return cards.find(c => {
      const k = briefKey(cardBrief(c, d), 80)
      return k.length >= 40 && want.includes(k)
    }) || cards.find(c => {
      const t = briefKey(txt(c.querySelector(d.title)), 80)
      return t.length >= 12 && want.includes(t)
    }) || null
  }

  // What is on screen right now — for the error message when a step fails
  function onScreen() {
    return [...new Set(deepAll('button, [role="menuitem"], [role="option"], [role="button"], a, li')
      .filter(visible).map(el => (el.innerText || '').trim().split('\n')[0]).filter(t => t && t.length < 40))].slice(-25).join(' | ')
  }
  const isSend = (el, sel) => re(sel.form_open_text || 'Send (a )?message[\\s\\S]*').test(txt(el))
  const plain = html => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

  // Sending a message to a brief.
  //
  // Dribbble's own UI (the "Respond to brief" menu, the message dialog) is
  // driven by CSS transitions and requestAnimationFrame, and Chrome runs
  // neither in a tab nobody is looking at — so clicking through it only works
  // while the tab is on screen. The worker tab is a background tab, so we do
  // what the site's own script does when "Send message" is pressed: load the
  // form the "Send Message" item points to, fill it, and post it.
  //
  // Step 1 (no side effects, safe to repeat): find the card, read the form.
  async function prepareIntro(sel, externalId, url, key, message, min, max) {
    try {
      const d = D(sel)
      window.__gxIntro = null
      const card = findCard(sel, String(externalId), url, key)
      if (!card) return { ok: false, missing: true, error: 'картку джоби не знайдено (можливо, бриф уже закрито)' }
      if (card.querySelector(d.sent)) return { ok: false, already: true, error: 'на цей бриф уже подано («Intro message sent»)' }
      const action = [...card.querySelectorAll('[data-remote-url]')]
        .find(el => el.getAttribute('data-dialog-open-remote') === 'message-dialog' || (el.matches(d.action) && isSend(el, sel)))
      const remote = action?.getAttribute('data-remote-url') || ''
      if (!/^\/messages\/new\?/.test(remote)) {
        return { ok: false, error: `на картці немає дії «Send Message». На картці: ${[...card.querySelectorAll('button, a')].map(e => txt(e).split('\n')[0]).filter(Boolean).join(' | ').slice(0, 250)}` }
      }
      const res = await fetch(remote, { method: 'GET', headers: { 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'same-origin' })
      if (res.status === 429 || res.status === 403) return { ok: false, status: res.status, error: `Dribbble відповів ${res.status} на відкриття форми` }
      if (!res.ok) return { ok: false, error: `форма повідомлення не завантажилась (${res.status})` }
      const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
      doc.querySelectorAll('script, img, iframe, link, style, video').forEach(n => n.remove())
      const found = doc.querySelector(d.form) || [...doc.querySelectorAll('form')].find(f => f.querySelector('textarea'))
      if (!found) return { ok: false, error: `Dribbble не показав форму повідомлення: «${plain(doc.body?.innerHTML).slice(0, 220)}»` }
      // a detached copy in this document: FormData reads it like the real form
      const form = document.importNode(found, true)
      const areas = [...form.querySelectorAll('#message-dialog-message, #message-dialog-details')]
      if (!areas.length) { const t = form.querySelector('textarea'); if (t) areas.push(t) }
      const minEl = form.querySelector(d.min), maxEl = form.querySelector(d.max)
      const names = [...form.querySelectorAll('input, textarea, select')].map(e => e.name || e.id).filter(Boolean)
      if (!areas.length) return { ok: false, error: `у формі немає поля повідомлення. Поля: ${names.join(', ').slice(0, 250)}` }
      if (!minEl || !maxEl) return { ok: false, error: `у формі немає полів Cost Estimate. Поля: ${names.join(', ').slice(0, 250)}` }
      const floor = Number(String(minEl.getAttribute('data-estimate-min-cost') || '').replace(/[^\d.]/g, '')) || 10
      const lo = Math.max(Math.round(Number(min) || 0), floor)
      const hi = Math.max(Math.round(Number(max) || 0), lo + 1)
      areas.forEach(t => { t.value = message })
      minEl.disabled = false; maxEl.disabled = false
      minEl.value = String(lo); maxEl.value = String(hi)
      const action_url = new URL(form.getAttribute('action') || '', location.origin)
      if (action_url.origin !== location.origin) return { ok: false, error: `форма веде на чужу адресу: ${action_url.origin}` }
      const fd = new FormData(form)
      if (![...fd.values()].some(v => v === message)) return { ok: false, error: `текст не потрапив у форму. Поля: ${[...fd.keys()].join(', ').slice(0, 250)}` }
      window.__gxIntro = { id: String(externalId), action: action_url.href, fd, posted: false }
      return { ok: true, min: lo, max: hi, fields: [...new Set(fd.keys())].join(', ').slice(0, 300) }
    } catch (e) {
      return { ok: false, error: `підготовка форми: ${e.message || e}` }
    }
  }

  // Step 2: post it — once. A second call for the same form is refused.
  async function postIntro(externalId) {
    const it = window.__gxIntro
    if (!it || it.id !== String(externalId)) return { ok: false, notPosted: true, error: 'форма не підготовлена' }
    if (it.posted) return { ok: false, unknown: true, error: 'ця форма вже відправлялась' }
    it.posted = true
    try {
      const res = await fetch(it.action, { method: 'POST', body: it.fd, headers: { 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'same-origin' })
      const text = await res.text()
      if (res.ok) {
        // the success screen links to the new conversation
        const path = /data-thread-path="([^"]+)"/.exec(text)?.[1] || /href="(\/messages\/[^"#?]+)"/.exec(text)?.[1] || null
        return { ok: true, status: res.status, thread_url: path ? absUrl(path.replace(/&amp;/g, '&')) : null }
      }
      // 422 = Dribbble checked the form and refused it: nothing was sent
      return { ok: false, status: res.status, notPosted: res.status === 422, error: res.status === 422 ? `Dribbble не прийняв форму: ${plain(text).slice(0, 250)}` : `Dribbble відповів ${res.status}` }
    } catch (e) {
      return { ok: false, unknown: true, error: `мережа під час відправки: ${e.message || e}` }
    }
  }

  // The truth after a reload: does the card say "Intro message sent"?
  function cardState(sel, externalId, url, key) {
    const card = findCard(sel, String(externalId), url, key)
    if (!card) return { state: 'missing' }
    const fb = card.querySelector(D(sel).sent)
    const link = fb ? (fb.closest('a[href]') || fb.querySelector('a[href]') || (fb.matches('a[href]') ? fb : null)) : null
    return { state: fb ? 'sent' : 'open', thread_url: link ? absUrl(link.getAttribute('href')) : null }
  }

  // ---- inbox / threads ---------------------------------------------------
  function parseInbox(sel) {
    return [...document.querySelectorAll(sel.inbox_row)].slice(0, 10).map(row => {
      const href = row.getAttribute('data-thread-url')
      const timeEl = sel.inbox_time ? row.querySelector(sel.inbox_time) : null
      const nameEl = sel.inbox_name ? row.querySelector(sel.inbox_name) : null
      return {
        thread_id: row.getAttribute('data-thread'),
        thread_url: href ? absUrl(href) : null,
        name: nameEl ? (nameEl.getAttribute('data-inbox-user-name') || nameEl.innerText || '').trim() : null,
        time: timeEl ? timeEl.getAttribute('datetime') : null,
        preview: sel.inbox_preview ? (row.querySelector(sel.inbox_preview)?.innerText || '').trim().slice(0, 200) : null,
      }
    }).filter(r => r.thread_url && /^https:\/\/(www\.)?dribbble\.com\//.test(r.thread_url))
  }

  function parseThread(sel) {
    return [...document.querySelectorAll(sel.thread_message)].map(el => {
      const author = el.classList.contains(sel.thread_client_mod) ? 'client'
        : el.classList.contains(sel.thread_us_mod) ? 'us' : null
      const text = (el.querySelector(sel.thread_text)?.innerText || '').trim()
      return author && text ? { author, text } : null
    }).filter(Boolean)
  }

  function sendReply(sel, message) {
    const input = document.querySelector(sel.reply_input)
    const btn = document.querySelector(sel.reply_submit)
    if (!input || !btn) return { ok: false, error: 'немає поля відповіді в переписці' }
    setValue(input, message)
    btn.click()
    return { ok: true }
  }

  // Is this message already in the conversation (sent by us)? Checked first:
  // a message that is there counts as sent, whatever else is on the page
  function alreadySent(sel, message) {
    const want = message.replace(/\s+/g, ' ').trim().slice(0, 60)
    return [...document.querySelectorAll(sel.thread_message)]
      .filter(el => el.classList.contains(sel.thread_us_mod))
      .some(el => (el.querySelector(sel.thread_text)?.innerText || '').replace(/\s+/g, ' ').trim().startsWith(want))
  }

  function replyState(sel, message) {
    if (alreadySent(sel, message)) return { sent: true }
    // Dribbble keeps its contact-details warning in the page, hidden; only a
    // warning that is actually on screen counts
    const warn = sel.contact_warning
      ? [...document.querySelectorAll(sel.contact_warning)].find(el => visible(el) && !el.closest('[hidden]'))
      : null
    return { sent: false, warning: !!warn }
  }

  // ---- who is logged in in this Chrome profile ---------------------------
  // Dribbble writes the visitor into Dribbble.JsConfig (an inline script) and
  // marks the body "logged-in"; the avatar in the site navigation links to the
  // profile. Only the navigation is looked at, never cards or messages, where
  // other people's avatars are.
  const NOT_PROFILE = /^(shots|designers|jobs|projects?|browse-project-briefs|messages|account|session|signups?|search|tags|stories|learn|pro|hiring|instantmatch|following|likes|uploads|teams|settings|notifications|joblist|galleries|onboarding|assets|creative-cloud)$/i
  function whoami() {
    let handle = null
    let loggedIn = document.body ? document.body.classList.contains('logged-in') : null
    for (const s of document.querySelectorAll('script:not([src])')) {
      const t = s.textContent || ''
      const i = t.indexOf('JsConfig')
      if (i < 0 || t.indexOf('user:', i) < 0) continue
      const m = /user:\s*(\{[^\n]*?\})\s*,\s*(\n|hiringProfile)/.exec(t.slice(i, i + 20000))
      if (!m) continue
      try {
        const u = JSON.parse(m[1])
        if (typeof u.isLoggedIn === 'boolean') loggedIn = u.isLoggedIn
        const v = u.username || u.userName || u.login || u.slug
        if (typeof v === 'string' && v) handle = v
      } catch { /* not plain JSON: fall back to the navigation */ }
      break
    }
    if (!handle) {
      const nav = 'header, nav, .site-nav, [class*="site-nav"], [class*="SiteNav"], [class*="Navigation"]'
      const onBehance = /behance\.net$/.test(location.hostname)
      for (const root of document.querySelectorAll(nav)) {
        const links = [...root.querySelectorAll('a[href]')].filter(a =>
          /avatar|profile/i.test(a.className + ' ' + (a.getAttribute('aria-label') || '')) ||
          a.querySelector('img[class*="avatar" i], img[alt*="avatar" i], [class*="avatar" i]'))
        for (const a of links) {
          let u
          try { u = new URL(a.getAttribute('href'), location.origin) } catch { continue }
          if (u.hostname.replace(/^www\./, '') !== location.hostname.replace(/^www\./, '')) continue
          const seg = u.pathname.split('/').filter(Boolean)
          if (seg.length !== 1 || NOT_PROFILE.test(seg[0])) continue
          if (onBehance && /^(search|joblist|galleries|hire|pro|assets)$/i.test(seg[0])) continue
          handle = seg[0]
          break
        }
        if (handle) break
      }
    }
    return { logged_in: loggedIn, handle: handle ? String(handle).slice(0, 60) : null }
  }

  function snapshot() {
    const clone = document.documentElement.cloneNode(true)
    clone.querySelectorAll('script, noscript, iframe, svg, img, video, link[rel="preload"]').forEach(n => n.remove())
    clone.querySelectorAll('input[type="password"], input[type="hidden"]').forEach(n => n.remove())
    return { url: location.href, html: '<!doctype html>\n' + clone.outerHTML }
  }

  window.__gx = { whoami, detectStop, parseBoard, readCredits, parseDetail, prepareIntro, postIntro, cardState, alreadySent, parseInbox, parseThread, sendReply, replyState, snapshot }
})()
