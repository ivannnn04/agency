// Gudrix Outreach — background service worker.
//
// One alarm a minute drives everything; the "what is due" times live in
// chrome.storage, so a sleeping / restarted service worker or a Chrome
// restart loses nothing. One action at a time, human pauses between steps,
// one pinned worker tab that Chrome is told not to discard.
//
// Decisions are made by the Gudrix server; this only reads pages and
// presses buttons. It never opens links from briefs or messages: it only
// navigates to the platform's own pages and URLs the platform gave.

const DEFAULT_SERVER = 'https://agency-omega-topaz.vercel.app'
const VERSION = chrome.runtime.getManifest().version
const ALLOWED = /^https:\/\/((www\.)?dribbble\.com|(www\.)?behance\.net)(\/|$)/
const MIN = 60_000

const sleep = ms => new Promise(r => setTimeout(r, ms))
const human = (a = 1200, b = 3500) => sleep(a + Math.random() * (b - a))
const jitter = (base, spread) => base + Math.random() * spread

// ------------------------------------------------------------ storage -----
const get = async k => (await chrome.storage.local.get(k))[k]
const set = (k, v) => chrome.storage.local.set({ [k]: v })

async function log(line, level = 'info') {
  const logs = (await get('logs')) || []
  logs.unshift({ t: new Date().toISOString(), level, line: String(line).slice(0, 700) })
  await set('logs', logs.slice(0, 40))
}

// ------------------------------------------------------------- server -----
async function api(path, body = {}) {
  const server = (await get('server')) || DEFAULT_SERVER
  const token = await get('token')
  // who is logged in in this Chrome profile, as the last platform page showed:
  // the server pauses the account if the login changed or another profile uses it
  const who = await get('who')
  const fresh = who && who.handle && Date.now() - (who.t || 0) < 6 * 3600_000
  const res = await fetch(`${server}/api/outreach/ext/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ version: VERSION, ...(fresh ? { who: { handle: who.handle, logged_in: who.logged_in } } : {}), ...body }),
    signal: AbortSignal.timeout(60_000),
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) {
    await set('token', null)
    await log('Сервер не впізнав ключ — підключи розширення заново кодом з CRM', 'error')
    throw new Error('unpaired')
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

// --------------------------------------------------------- worker tab -----
async function workerTab() {
  const id = await get('workerTabId')
  if (id) {
    try {
      const t = await chrome.tabs.get(id)
      if (t) return t.id
    } catch { /* closed */ }
  }
  const t = await chrome.tabs.create({ url: 'about:blank', active: false, pinned: true })
  await chrome.tabs.update(t.id, { autoDiscardable: false })
  await set('workerTabId', t.id)
  return t.id
}

async function waitComplete(tabId, timeout = 45_000) {
  const started = Date.now()
  await sleep(800)
  while (Date.now() - started < timeout) {
    const t = await chrome.tabs.get(tabId)
    if (t.status === 'complete') return t
    await sleep(500)
  }
  throw new Error('сторінка не завантажилась за 45 с')
}

async function go(url) {
  if (!ALLOWED.test(url)) throw new Error(`адреса поза списком дозволених: ${url}`)
  const tabId = await workerTab()
  await chrome.tabs.update(tabId, { url, autoDiscardable: false })
  const t = await waitComplete(tabId)
  if (!ALLOWED.test(t.url || '')) throw new Error(`сторінка перекинула на ${t.url}`)
  await human(2500, 5000)   // let the page render like a person waiting
  await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] })
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: () => window.__gx?.whoami?.() || null })
    const w = res?.result
    if (w && w.handle) {
      const prev = await get('who')
      if (prev?.handle && prev.handle.toLowerCase() !== w.handle.toLowerCase()) await log(`Увага: у цьому Chrome тепер увійдено як @${w.handle} (було @${prev.handle})`, 'error')
      await set('who', { handle: w.handle, logged_in: w.logged_in, t: Date.now() })
    }
  } catch { /* a page without the helper: nothing to report */ }
  return tabId
}

// Runs a page.js helper. The page may have reloaded (a sent reply reloads the
// thread): then wait for it, inject page.js again and retry once.
async function call(tabId, fn, ...args) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (name, a) => (window.__gx ? window.__gx[name](...a) : '__nogx__'),
      args: [fn, args],
    })
    if (res?.result !== '__nogx__' && res?.result !== undefined) return res.result
    await waitComplete(tabId)
    await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] })
  }
  throw new Error(`сторінка не відповіла (${fn})`)
}

// A stop event pauses only this account: tell the server and stop here
class Stop extends Error { constructor(s) { super(s.message); this.stop = s } }
async function checkStop(tabId, sel) {
  const s = await call(tabId, 'detectStop', sel)
  if (s) {
    await api('stop', s).catch(() => {})
    await set('paused', true)
    await log(`⛔ ${s.message}`, 'error')
    throw new Stop(s)
  }
}

// --------------------------------------------------------------- jobs -----
async function scan(cfg) {
  const sel = cfg.selectors
  if (!sel.card || !sel.board_url) {
    await onceADay('noselectors', () => api('event', { kind: 'config', message: `Для ${cfg.account.platform} ще не задані селектори дошки — зніми розмітку (кнопка в розширенні) і передай в CRM`, urgent: true }))
    return
  }
  const tabId = await go(sel.board_url)
  await checkStop(tabId, sel)
  const r = await call(tabId, 'parseBoard', sel)
  await api('jobs', { jobs: r.jobs, credits: r.credits })
  await log(`Дошка: ${r.cards} карток, кредитів ${r.credits ?? '—'}`)
  if (r.cards === 0) {
    await onceADay('emptyboard', () => api('event', { kind: 'scan_empty', message: 'Дошка прочиталась порожньою — можливо, змінилась розмітка. Зніми розмітку сторінки.', urgent: true }))
  }
}

async function onceADay(key, fn) {
  const day = new Date().toISOString().slice(0, 10)
  if ((await get(`once_${key}`)) === day) return
  await set(`once_${key}`, day)
  await fn().catch(() => {})
}

// ------------------------------------------------------------ actions -----
async function doAction(cfg, action) {
  const sel = cfg.selectors
  const p = action.payload || {}
  const report = r => api('result', { action_id: action.id, ...r })
  let submitted = false
  try {
    if (action.kind === 'detail') {
      const tabId = await go(p.url)
      await checkStop(tabId, sel)
      const d = await call(tabId, 'parseDetail', sel)
      await report({ ok: true, data: d })
      await log(`Сторінка джоби прочитана: ${d.client_name || 'ім\'я не знайдено'}`)
      return
    }

    if (action.kind === 'bid') {
      const id = String(p.external_id), key = p.brief_key || ''
      // the brief's own page when we know its id (any board page); else the board
      const own = /^https:\/\/dribbble\.com\/browse-project-briefs\/\d+$/.test(p.url || '') ? p.url : null
      let page = own || sel.board_url
      let tabId = await go(page)
      await checkStop(tabId, sel)
      let r = await call(tabId, 'prepareIntro', sel, id, p.url || null, key, p.message, p.cost_min, p.cost_max)
      if (!r.ok && !r.already && own && !r.status) {
        // the brief page did not have it: look on the board
        page = sel.board_url
        tabId = await go(page)
        await checkStop(tabId, sel)
        r = await call(tabId, 'prepareIntro', sel, id, p.url || null, key, p.message, p.cost_min, p.cost_max)
      }
      if (r.already) {
        // Dribbble itself says we have already answered this brief
        await report({ ok: false, submitted: false, error: r.error, data: { already: true } })
        await log('Вже подано на цей бриф — пропускаю')
        return
      }
      if (r.status === 429 || r.status === 403) throw new Stop({ kind: r.status === 429 ? 'rate_limited' : 'http_403', message: r.error })
      if (!r.ok) throw new Error(r.error)
      await human(5000, 11000)   // a person reads the brief and types
      submitted = true
      const sent = await call(tabId, 'postIntro', id)
      if (!sent.ok && sent.notPosted) { submitted = false; throw new Error(sent.error) }
      if (sent.status === 429 || sent.status === 403) throw new Stop({ kind: sent.status === 429 ? 'rate_limited' : 'http_403', message: sent.error })
      // the truth is on a freshly loaded page: "Intro message sent" on the card
      let state = 'open', thread = sent.thread_url || null
      for (let i = 0; i < 2 && state === 'open'; i++) {
        await sleep(i ? 6000 : 2500)
        tabId = await go(page)
        const st = await call(tabId, 'cardState', sel, id, p.url || null, key)
        state = st.state
        thread = thread || st.thread_url || null
      }
      if (state === 'sent' || (sent.ok && state === 'missing')) {
        const credits = await call(tabId, 'readCredits', sel)
        await report({ ok: true, credits, data: { thread_url: /^https:\/\/dribbble\.com\/messages\//.test(thread || '') ? thread : null } })
        await log(`✅ Бід надіслано («Intro message sent»), Cost Estimate $${r.min}–${r.max}`)
        return
      }
      if (!sent.ok) { submitted = false; throw new Error(`${sent.error} — на картці немає «Intro message sent», не надіслано`) }
      throw new Error('Dribbble прийняв запит, але на картці немає «Intro message sent» — перевір переписку')
    }

    if (action.kind === 'followup') {
      const tabId = await go(p.thread_url)
      await checkStop(tabId, sel)
      // never twice: if this text is already in the conversation, it went
      if (await call(tabId, 'alreadySent', sel, p.message)) {
        await report({ ok: true })
        await log('Фолоуап уже є в переписці — вдруге не надсилаю')
        return
      }
      const r = await call(tabId, 'sendReply', sel, p.message)
      if (!r.ok) throw new Error(r.error)
      submitted = true
      for (let i = 0; i < 10; i++) {
        await sleep(1500)
        const s = await call(tabId, 'replyState', sel, p.message)
        if (s.sent) {
          await report({ ok: true })
          await log('✅ Фолоуап надіслано')
          return
        }
        if (s.warning && i >= 2) {
          // a real warning on screen: Dribbble held the message back; nothing more is pressed
          await report({ ok: false, submitted: true, error: 'Dribbble показав попередження про контакти — повідомлення не підтверджено' })
          await log('Фолоуап: Dribbble показав попередження про контакти', 'error')
          return
        }
      }
      throw new Error('фолоуап не з\'явився в переписці')
    }

    await report({ ok: false, submitted: false, error: `невідома дія ${action.kind}` })
  } catch (e) {
    if (e instanceof Stop) {
      await report({ ok: false, submitted, error: e.message, stop: e.stop }).catch(() => {})
      return
    }
    await report({ ok: false, submitted, error: String(e.message || e) }).catch(() => {})
    await log(`Дія ${action.kind}: ${e.message || e}`, 'error')
  }
}

// -------------------------------------------------------------- inbox -----
async function inbox(cfg) {
  const sel = cfg.selectors
  if (!sel.inbox_url || !sel.inbox_row) return
  const tabId = await go(sel.inbox_url)
  await checkStop(tabId, sel)
  const rows = await call(tabId, 'parseInbox', sel)
  const { open } = await api('inbox', { rows })
  for (const url of open || []) {
    const row = rows.find(r => r.thread_url === url)
    await human(4000, 9000)
    const t = await go(url)
    await checkStop(t, sel)
    const messages = await call(t, 'parseThread', sel)
    await api('thread', { thread_url: url, time: row?.time, messages })
  }
  await log(`Вхідні: ${rows.length} розмов, відкрито ${open?.length || 0}`)
}

// --------------------------------------------------------- scheduler ------
// One thing at a time. A manual run asked for while busy is remembered and
// runs right after, instead of being dropped.
async function locked(fn, force) {
  const busy = (await chrome.storage.session.get('busy')).busy
  if (busy && Date.now() - busy < 6 * MIN) {
    if (force) await chrome.storage.session.set({ pendingRun: force })
    return false
  }
  await chrome.storage.session.set({ busy: Date.now() })
  try { await fn() } finally { await chrome.storage.session.remove('busy') }
  return true
}

async function runTick(force) {
  if (!(await get('token'))) return
  const ran = await locked(async () => {
    const t = Date.now()
    let cfg = await get('cfg')
    try {
      if (force || !cfg || t >= ((await get('nextHeartbeat')) || 0)) {
        cfg = await api('heartbeat')
        await set('cfg', cfg)
        await set('paused', cfg.account.status !== 'active')
        await set('nextHeartbeat', t + 5 * MIN)
      }
      if (cfg.account.status !== 'active') return
      // 1) approved sends first — they are what the admin is waiting for
      if (force === 'queue' || force === true || t >= ((await get('nextQueue')) || 0)) {
        await set('nextQueue', t + 2 * MIN)
        const { action } = await api('queue')
        if (action) { await doAction(cfg, action); return }
      }
      // 2) the board: every scan_minutes from the CRM (default 15) plus a random spread
      if (force === 'scan' || t >= ((await get('nextScan')) || 0)) {
        const every = Math.max(10, Number(cfg.scan_minutes) || 60)
        await set('nextScan', t + jitter(every * MIN, Math.max(2, every / 5) * MIN))
        await set('lastScan', new Date().toISOString())
        await scan(cfg)
        return
      }
      // 3) the inbox: about every 15 minutes
      if (force === 'inbox' || t >= ((await get('nextInbox')) || 0)) {
        await set('nextInbox', t + jitter(14 * MIN, 4 * MIN))
        await inbox(cfg)
      }
    } catch (e) {
      if (!(e instanceof Stop) && e.message !== 'unpaired') await log(`Помилка: ${e.message || e}`, 'error')
    }
  }, force)
  if (ran) {
    const { pendingRun } = await chrome.storage.session.get('pendingRun')
    if (pendingRun) {
      await chrome.storage.session.remove('pendingRun')
      await runTick(pendingRun)
    }
  }
}

function ensureAlarm() {
  chrome.alarms.get('tick', a => { if (!a) chrome.alarms.create('tick', { periodInMinutes: 1, delayInMinutes: 0.1 }) })
}
chrome.runtime.onInstalled.addListener(ensureAlarm)
chrome.runtime.onStartup.addListener(ensureAlarm)
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'tick') runTick(false) })
ensureAlarm()

// ------------------------------------------------- worker-tab guards ------
// The worker tab left the allowed sites → blank page + urgent message.
// A popup opened from it → closed.
chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!info.url || tabId !== (await get('workerTabId'))) return
  if (info.url === 'about:blank' || ALLOWED.test(info.url)) return
  await chrome.tabs.update(tabId, { url: 'about:blank' })
  await log(`Робоча вкладка пішла на ${info.url} — повернув на порожню`, 'error')
  await api('event', { kind: 'offsite', message: `Робоча вкладка пішла на чужий сайт (${info.url.slice(0, 120)}) — зупинено`, urgent: true }).catch(() => {})
})
chrome.tabs.onCreated.addListener(async tab => {
  const worker = await get('workerTabId')
  if (worker && tab.openerTabId === worker) {
    await chrome.tabs.remove(tab.id).catch(() => {})
    await log('Закрив спливаюче вікно з робочої вкладки', 'error')
  }
})
chrome.tabs.onRemoved.addListener(async tabId => {
  if (tabId === (await get('workerTabId'))) await set('workerTabId', null)
})

// --------------------------------------------------------- popup API ------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.type === 'pair') {
      await set('server', msg.server || DEFAULT_SERVER)
      const r = await api('pair', { code: msg.code })
      await set('token', r.token)
      await set('account', r.account)
      await set('nextScan', 0)   // read the board right away
      await log(`Підключено: ${r.account.platform} · ${r.account.handle}`)
      runTick(true)
      return { ok: true, account: r.account }
    }
    if (msg.type === 'unpair') {
      await chrome.storage.local.clear()
      return { ok: true }
    }
    if (msg.type === 'run') { runTick(msg.what); return { ok: true } }
    if (msg.type === 'snapshot') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (!tab || !ALLOWED.test(tab.url || '')) return { ok: false, error: 'Відкрий сторінку Dribbble / Behance у цій вкладці' }
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['page.js'] })
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__gx.snapshot() })
      return { ok: true, ...res.result }
    }
    return { ok: false }
  })().then(sendResponse, e => sendResponse({ ok: false, error: String(e.message || e) }))
  return true
})
