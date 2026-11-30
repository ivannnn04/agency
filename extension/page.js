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
    if (sel.logged_out && document.querySelector(sel.logged_out) && !document.querySelector('[data-user-id], .nav-v2-avatar, img.avatar, [class*="avatar"]')) {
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
  function briefKey(s) {
    return String(s || '').toLowerCase().replace(/[^a-z]+/g, '').slice(0, 300)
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

  function parseBoard(sel) {
    const cards = sel.card ? [...document.querySelectorAll(sel.card)] : []
    const jobs = cards.map(card => {
      const text = card.innerText || ''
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
      const titleEl = [...card.querySelectorAll('h2, h3, h4, [class*="title"]')]
        .find(el => { const t = (el.innerText || '').trim(); return t.length > 3 && !JUNK_TITLE.test(t) })
      return {
        external_id: String(external_id),
        url: url && /^https:\/\/(www\.)?dribbble\.com\//.test(url) ? url : null,
        title: titleEl ? titleEl.innerText.trim().slice(0, 300) : null,
        brief: brief.slice(0, 12000),
        budget_text,
        client_name: nameEl ? nameEl.innerText.trim().slice(0, 120) : null,
        raw: { text: text.slice(0, 15000), dataset: { ...card.dataset } },
      }
    })
    return { jobs, credits: readCredits(sel), cards: cards.length }
  }

  // Job page → the client's name (and a fuller brief if there is one)
  function parseDetail(sel) {
    const nameEl = deepOne(sel.client_name) ||
      [...document.querySelectorAll('a[href^="/"], span, p, div')].find(el => /^(posted by|client)\b/i.test(el.innerText || '') && (el.innerText || '').length < 60)
    let client_name = nameEl ? (nameEl.innerText || '').replace(/^(posted by|client)\s*:?\s*/i, '').trim() : null
    if (client_name && client_name.length > 60) client_name = null
    const text = document.body?.innerText || ''
    const brief = between(text, sel.brief_start, sel.brief_end)
    return { client_name, brief: brief.length > 60 && brief.length < 12000 ? brief : null }
  }

  // ---- the proposal form on the board -----------------------------------
  function findCard(sel, externalId, url, key) {
    const cards = [...document.querySelectorAll(sel.card)]
    const want = briefKey(key).slice(0, 120)
    return cards.find(c =>
      c.dataset.id === externalId || c.dataset.briefId === externalId ||
      c.getAttribute('data-project-brief-id') === externalId ||
      (url && [...c.querySelectorAll('a[href]')].some(a => absUrl(a.getAttribute('href')) === url)) ||
      (externalId.startsWith('h') && hash((c.innerText || '').slice(0, 400)) === externalId),
    ) || (want.length >= 40
      ? cards.find(c => briefKey(between(c.innerText || '', sel.brief_start, sel.brief_end)).startsWith(want))
      : null)
  }

  // A real mouse press. Dropdowns (Radix and alike) open on pointerdown and
  // ignore a bare element.click(); items select on click.
  function press(el, withClick = true) {
    el.scrollIntoView({ block: 'center' })
    const r = el.getBoundingClientRect()
    const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }
    const P = window.PointerEvent || MouseEvent
    el.dispatchEvent(new P('pointerover', { ...o, pointerType: 'mouse', isPrimary: true }))
    el.dispatchEvent(new P('pointerdown', { ...o, buttons: 1, pointerType: 'mouse', isPrimary: true }))
    el.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }))
    el.focus?.()
    el.dispatchEvent(new P('pointerup', { ...o, pointerType: 'mouse', isPrimary: true }))
    el.dispatchEvent(new MouseEvent('mouseup', o))
    if (withClick) el.dispatchEvent(new MouseEvent('click', o))
  }

  function respondButton(sel, card) {
    return clickable(card, sel.card_menu_text) || (sel.card_menu ? card.querySelector(sel.card_menu) : null)
  }

  // What is on screen right now — for the error message when a step fails
  function onScreen() {
    return [...new Set(deepAll('button, [role="menuitem"], [role="option"], [role="button"], a, li')
      .filter(visible).map(el => (el.innerText || '').trim().split('\n')[0]).filter(t => t && t.length < 40))].slice(0, 25).join(' | ')
  }

  function openForm(sel, externalId, url, key) {
    const card = findCard(sel, externalId, url, key)
    if (!card) return { ok: false, error: 'картку джоби не знайдено на дошці (можливо, вже закрита)' }
    card.scrollIntoView({ block: 'center' })
    card.setAttribute('data-gx-target', '1')
    // Dribbble: "Respond to Brief" on the card opens a menu → "Send a message".
    // A direct item on the card is taken if the menu is already open.
    const direct = clickable(card, sel.form_open_text)
    if (direct) { press(direct); return { ok: true, step: 'direct' } }
    const menu = respondButton(sel, card)
    if (!menu) return { ok: false, error: 'на картці немає кнопки «Respond to Brief»' }
    press(menu, false)   // pointerdown opens the menu; a click after it would close it again
    return { ok: true, step: 'menu', clicked: (menu.innerText || '').trim().slice(0, 40) }
  }

  // The menu may open on pointerdown, on click or on Enter: try them in turn
  function pickFormItem(sel, attempt = 0) {
    const item = clickable(document, sel.form_open_text)
    if (item) { press(item); return { ok: true } }
    const card = document.querySelector('[data-gx-target="1"]')
    const menu = card && respondButton(sel, card)
    if (menu && attempt === 0) { menu.click(); return { ok: false, retry: true } }
    if (menu && attempt === 1) {
      menu.focus()
      for (const type of ['keydown', 'keyup']) menu.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
      return { ok: false, retry: true }
    }
    return { ok: false, error: `меню «Respond to Brief» не відкрилось або в ньому немає «Send Message». На екрані: ${onScreen()}` }
  }

  function formRoot(sel) {
    const ta = deepAll(sel.form_message || 'textarea').filter(visible)[0]
    if (!ta) return null
    let root = ta
    for (let i = 0; i < 8 && root.parentNode; i++) {
      root = root.parentNode instanceof ShadowRoot ? root.parentNode.host : root.parentNode
      if (root.querySelector && (root.querySelector('button') || root.shadowRoot)) break
    }
    return { ta, root }
  }

  // Search the form's own (shadow) tree first, then the whole page
  const scope = f => f.root.shadowRoot || f.root

  function fillForm(sel, message, min, max) {
    const f = formRoot(sel)
    if (!f) return { ok: false, error: `форма Send Message не відкрилась. На екрані: ${onScreen()}` }
    setValue(f.ta, message)
    let minEl = deepOne(sel.form_cost_min, scope(f)) || deepOne(sel.form_cost_min)
    let maxEl = deepOne(sel.form_cost_max, scope(f)) || deepOne(sel.form_cost_max)
    // Cost Estimate without telling names: the two number fields of the form, in order
    if (!minEl || !maxEl || minEl === maxEl) {
      const nums = deepAll('input', scope(f)).filter(visible)
        .filter(el => /^(number|text|tel)?$/i.test(el.getAttribute('type') || '') && el !== f.ta &&
          /min|max|cost|budget|price|estimate|\$|^$/i.test(`${el.name} ${el.placeholder} ${el.getAttribute('aria-label') || ''} ${el.closest('label')?.innerText || ''}`) &&
          (el.getAttribute('type') === 'number' || el.inputMode === 'numeric' || el.inputMode === 'decimal' || /min|max|cost|\$/i.test(`${el.name} ${el.placeholder}`)))
      const pick = list => list.filter(el => el !== f.ta)
      if (nums.length >= 2) { minEl = nums[0]; maxEl = nums[1] } else {
        const all = pick(deepAll('input[type="number"], input[inputmode="numeric"], input[inputmode="decimal"]').filter(visible))
        if (all.length >= 2) { minEl = all[0]; maxEl = all[1] }
      }
    }
    if (!minEl || !maxEl) return { ok: false, error: 'не знайшов поля Cost Estimate (мінімум / максимум)' }
    setValue(minEl, String(min))
    setValue(maxEl, String(max))
    return { ok: true, cost: true }
  }

  function submitForm(sel) {
    const f = formRoot(sel)
    if (!f) return { ok: false, error: 'форма зникла перед відправкою' }
    const btn = clickable(scope(f), sel.form_submit_text) || clickable(document, sel.form_submit_text)
    if (!btn) return { ok: false, error: 'немає кнопки відправки' }
    if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') return { ok: false, error: 'кнопка відправки неактивна (перевір поля Cost Estimate)' }
    // "Message sent" may already sit on other cards: only a NEW one counts
    window.__gxSuccessBefore = successCount(sel)
    press(btn)
    return { ok: true }
  }

  function successCount(sel, t = deepText()) {
    const rx = new RegExp(sel.success_re || (sel.success_text || 'Intro message sent').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    return (t.match(rx) || []).length
  }

  function successShown(sel) {
    const t = deepText()
    const err = /(error|something went wrong|not enough credits|must be (less|greater))/i.exec(t)
    const ok = successCount(sel, t) > (window.__gxSuccessBefore ?? 0)
    return { ok, error: err ? err[0] : null }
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

  function replyState(sel, message) {
    if (sel.contact_warning && document.querySelector(sel.contact_warning)) {
      return { warning: true }
    }
    const last = [...document.querySelectorAll(sel.thread_message)].filter(el => el.classList.contains(sel.thread_us_mod)).pop()
    const lastText = (last?.querySelector(sel.thread_text)?.innerText || '').replace(/\s+/g, ' ').trim()
    const want = message.replace(/\s+/g, ' ').trim()
    return { sent: !!lastText && (lastText === want || lastText.startsWith(want.slice(0, 60))) }
  }

  function snapshot() {
    const clone = document.documentElement.cloneNode(true)
    clone.querySelectorAll('script, noscript, iframe, svg, img, video, link[rel="preload"]').forEach(n => n.remove())
    clone.querySelectorAll('input[type="password"], input[type="hidden"]').forEach(n => n.remove())
    return { url: location.href, html: '<!doctype html>\n' + clone.outerHTML }
  }

  window.__gx = { detectStop, parseBoard, readCredits, parseDetail, openForm, pickFormItem, fillForm, submitForm, successShown, parseInbox, parseThread, sendReply, replyState, snapshot }
})()
