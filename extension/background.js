// Gudrix Outreach — background service worker.
//
// One alarm a minute drives everything; the "what is due" times live in
// chrome.storage, so a sleeping / restarted service worker or a Chrome
// restart loses nothing. One action at a time, human pauses between steps,
// one pinned worker tab that Chrome is told not to discard.
//
// One Chrome profile = one person: their Dribbble account and their Behance
// account, each paired with its own code. Everything that belongs to an
// account (key, schedule, login, pause) lives in conns[platform].
//
// Decisions are made by the Gudrix server; this only reads pages and
// presses buttons. It never opens links from briefs or messages: it only
// navigates to the platform's own pages and URLs the platform gave.

const DEFAULT_SERVER = 'https://agency-omega-topaz.vercel.app'
const VERSION = chrome.runtime.getManifest().version
const ALLOWED = /^https:\/\/((www\.)?dribbble\.com|(www\.)?behance\.net)(\/|$)/
const MIN = 60_000
const NAME = { dribbble: 'Dribbble', behance: 'Behance' }

const sleep = ms => new Promise(r => setTimeout(r, ms))
const human = (a = 1200, b = 3500) => sleep(a + Math.random() * (b - a))
const jitter = (base, spread) => base + Math.random() * spread

// ------------------------------------------------------------ storage -----
const get = async k => (await chrome.storage.local.get(k))[k]
const set = (k, v) => chrome.storage.local.set({ [k]: v })

const PLATFORMS = ['dribbble', 'behance']
const conns = async () => (await get('conns')) || {}
const conn = async p => (await conns())[p] || null
// changes to one account never wait on or overwrite the other one's
let writing = Promise.resolve()
function patch(p, change) {
  const job = writing.then(async () => {
    const all = await conns()
    if (change === null) delete all[p]
    else all[p] = { ...(all[p] || {}), ...change }
    await set('conns', all)
  })
  writing = job.catch(() => {})
  return job
}
// Up to 1.7 the extension held a single account at the top of the storage
const OLD = ['token', 'account', 'cfg', 'who', 'paused', 'lastScan', 'nextScan', 'nextQueue', 'nextInbox', 'nextHeartbeat']
let ready = null
const migrate = () => ready ||= (async () => {
  const old = await chrome.storage.local.get(OLD)
  if (old.token && old.account?.platform && !(await get('conns'))) await patch(old.account.platform, old)
  await chrome.storage.local.remove(OLD)
})()

async function log(p, line, level = 'info') {
  // each site has its own journal: a busy one never pushes out the other's lines
  const all = [{ t: new Date().toISOString(), level, p, line: String(line).slice(0, 700) }, ...((await get('logs')) || [])]
  const n = {}
  await set('logs', all.filter(l => (n[l.p || ''] = (n[l.p || ''] || 0) + 1) <= 40))
}

// ------------------------------------------------------------- server -----
async function api(p, path, body = {}) {
  const server = (await get('server')) || DEFAULT_SERVER
  const { token, who } = (p && await conn(p)) || {}
  // who is logged in in this Chrome profile, as the last platform page showed:
  // the server pauses the account if the login changed or another profile uses it
  const fresh = who && who.handle && Date.now() - (who.t || 0) < 6 * 3600_000
  const res = await fetch(`${server}/api/outreach/ext/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ version: VERSION, ...(fresh ? { who: { handle: who.handle, logged_in: who.logged_in } } : {}), ...body }),
    signal: AbortSignal.timeout(60_000),
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) {
    if (p) await patch(p, null)
    await log(p, `Сервер не впізнав ключ — підключи заново кодом з CRM`, 'error')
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

const FILES = ['page.js', 'behance.js']

async function go(p, url) {
  if (!ALLOWED.test(url)) throw new Error(`адреса поза списком дозволених: ${url}`)
  const tabId = await workerTab()
  await chrome.tabs.update(tabId, { url, autoDiscardable: false })
  const t = await waitComplete(tabId)
  if (p === 'behance' && /^https:\/\/([\w-]+\.)*adobe(login)?\.com\//.test(t.url || '')) {
    await stopHere(p, { kind: 'logged_out', message: 'Behance просить увійти в Adobe: увійди руками в цьому профілі Chrome' })
  }
  if (!ALLOWED.test(t.url || '')) throw new Error(`сторінка перекинула на ${t.url}`)
  await human(2500, 5000)   // let the page render like a person waiting
  await chrome.scripting.executeScript({ target: { tabId }, files: FILES })
  if (p === 'dribbble') await noteLogin(p, tabId, 'whoami')
  return tabId
}

// Which login this profile shows on the platform's own pages
async function noteLogin(p, tabId, helper) {
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: h => window.__gx?.[h]?.() || null, args: [helper] })
    const w = res?.result
    if (w && w.handle) {
      const prev = (await conn(p))?.who
      if (prev?.handle && prev.handle.toLowerCase() !== w.handle.toLowerCase()) await log(p, `Увага: у ${NAME[p]} тепер увійдено як @${w.handle} (було @${prev.handle})`, 'error')
      await patch(p, { who: { handle: w.handle, logged_in: w.logged_in, t: Date.now() } })
    }
  } catch { /* a page without the helper: nothing to report */ }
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
    await chrome.scripting.executeScript({ target: { tabId }, files: FILES })
  }
  throw new Error(`сторінка не відповіла (${fn})`)
}

// A stop event pauses only this account: tell the server and stop here
class Stop extends Error { constructor(s) { super(s.message); this.stop = s } }
async function checkStop(p, tabId, sel) {
  const s = p === 'behance' ? await call(tabId, 'beStop') : await call(tabId, 'detectStop', sel)
  if (s) await stopHere(p, s)
}
async function stopHere(p, s) {
  await api(p, 'stop', s).catch(() => {})
  // the popup shows the reason and the button at once, not after the next heartbeat
  const cfg = (await conn(p))?.cfg
  await patch(p, { paused: true, ...(cfg ? { cfg: { ...cfg, account: { ...cfg.account, status: 'paused', pause_reason: `${s.kind}: ${s.message}` } } } : {}) })
  await log(p, `⛔ ${s.message}`, 'error')
  throw new Stop(s)
}

// --------------------------------------------------------------- jobs -----
async function scan(p, cfg) {
  if (p === 'behance') return scanBehance(cfg)
  const sel = cfg.selectors
  if (!sel.card || !sel.board_url) {
    await onceADay('noselectors', () => api(p, 'event', { kind: 'config', message: `Для ${cfg.account.platform} ще не задані селектори дошки — зніми розмітку (кнопка в розширенні) і передай в CRM`, urgent: true }))
    return
  }
  const tabId = await go(p, sel.board_url)
  await checkStop(p, tabId, sel)
  const r = await call(tabId, 'parseBoard', sel)
  await api(p, 'jobs', { jobs: r.jobs, credits: r.credits })
  await log(p, `Дошка: ${r.cards} карток, кредитів ${r.credits ?? '—'}`)
  if (r.cards === 0) {
    await onceADay('emptyboard', () => api(p, 'event', { kind: 'scan_empty', message: 'Дошка прочиталась порожньою — можливо, змінилась розмітка. Зніми розмітку сторінки.', urgent: true }))
  }
}

async function scanBehance(cfg) {
  const p = 'behance', set_url = cfg.selectors?.board_url || ''
  const tabId = await go(p, /jobType=freelance/.test(set_url) ? set_url : 'https://www.behance.net/joblist?jobType=freelance')
  await checkStop(p, tabId)
  const r = await call(tabId, 'beBoard')
  await noteLogin(p, tabId, 'beWho')
  // about 20 jobs a page: read them all, the newest are not always on the first
  let pages = 1
  for (const seen = new Set(r.jobs.map(j => j.external_id)); pages < 5; pages++) {
    await human(2000, 5000)
    // no answer (not false) = the site loaded the next page as a new document
    const [m] = await chrome.scripting.executeScript({ target: { tabId }, func: () => window.__gx.beNext() }).catch(() => [])
    if (m?.result === false) break
    await waitComplete(tabId)
    const more = await call(tabId, 'beBoard')
    const fresh = more.jobs.filter(j => !seen.has(j.external_id))
    if (!fresh.length) break
    fresh.forEach(j => { seen.add(j.external_id); r.jobs.push(j) })
    r.cards += more.cards
  }
  await api(p, 'jobs', { jobs: r.jobs, credits: null })
  await log(p, `Дошка: ${r.jobs.length} фриланс-вакансій, сторінок ${pages}`)
  if (r.cards === 0) {
    await onceADay('emptybehance', () => api(p, 'event', { kind: 'scan_empty', message: 'Список вакансій Behance прочитався порожнім. Відкрий його, натисни «Зняти розмітку цієї сторінки» і передай файл.', urgent: true }))
  }
}

async function onceADay(key, fn) {
  const day = new Date().toISOString().slice(0, 10)
  if ((await get(`once_${key}`)) === day) return
  await set(`once_${key}`, day)
  await fn().catch(() => {})
}

// ------------------------------------------------------------ actions -----
async function doAction(plat, cfg, action) {
  if (plat === 'behance') return behanceAction(cfg, action)
  const sel = cfg.selectors
  const p = action.payload || {}
  const report = r => api(plat, 'result', { action_id: action.id, ...r })
  let submitted = false
  try {
    if (action.kind === 'detail') {
      const tabId = await go(plat, p.url)
      await checkStop(plat, tabId, sel)
      const d = await call(tabId, 'parseDetail', sel)
      await report({ ok: true, data: d })
      await log(plat, `Сторінка джоби прочитана: ${d.client_name || 'ім\'я не знайдено'}`)
      return
    }

    if (action.kind === 'bid') {
      const id = String(p.external_id), key = p.brief_key || ''
      // the brief's own page when we know its id (any board page); else the board
      const own = /^https:\/\/dribbble\.com\/browse-project-briefs\/\d+$/.test(p.url || '') ? p.url : null
      let page = own || sel.board_url
      let tabId = await go(plat, page)
      await checkStop(plat, tabId, sel)
      let r = await call(tabId, 'prepareIntro', sel, id, p.url || null, key, p.message, p.cost_min, p.cost_max)
      if (!r.ok && !r.already && own && !r.status) {
        // the brief page did not have it: look on the board
        page = sel.board_url
        tabId = await go(plat, page)
        await checkStop(plat, tabId, sel)
        r = await call(tabId, 'prepareIntro', sel, id, p.url || null, key, p.message, p.cost_min, p.cost_max)
      }
      if (r.already) {
        // Dribbble itself says we have already answered this brief
        await report({ ok: false, submitted: false, error: r.error, data: { already: true } })
        await log(plat, 'Вже подано на цей бриф — пропускаю')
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
        tabId = await go(plat, page)
        const st = await call(tabId, 'cardState', sel, id, p.url || null, key)
        state = st.state
        thread = thread || st.thread_url || null
      }
      if (state === 'sent' || (sent.ok && state === 'missing')) {
        const credits = await call(tabId, 'readCredits', sel)
        await report({ ok: true, credits, data: { thread_url: /^https:\/\/dribbble\.com\/messages\//.test(thread || '') ? thread : null } })
        await log(plat, `✅ Бід надіслано («Intro message sent»), Cost Estimate $${r.min}–${r.max}`)
        return
      }
      if (!sent.ok) { submitted = false; throw new Error(`${sent.error} — на картці немає «Intro message sent», не надіслано`) }
      throw new Error('Dribbble прийняв запит, але на картці немає «Intro message sent» — перевір переписку')
    }

    if (action.kind === 'followup') {
      const tabId = await go(plat, p.thread_url)
      await checkStop(plat, tabId, sel)
      // never twice: if this text is already in the conversation, it went
      if (await call(tabId, 'alreadySent', sel, p.message)) {
        await report({ ok: true })
        await log(plat, 'Фолоуап уже є в переписці — вдруге не надсилаю')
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
          await log(plat, '✅ Фолоуап надіслано')
          return
        }
        if (s.warning && i >= 2) {
          // a real warning on screen: Dribbble held the message back; nothing more is pressed
          await report({ ok: false, submitted: true, error: 'Dribbble показав попередження про контакти — повідомлення не підтверджено' })
          await log(plat, 'Фолоуап: Dribbble показав попередження про контакти', 'error')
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
    await log(plat, `Дія ${action.kind}: ${e.message || e}`, 'error')
  }
}

// A page draws menus and dialogs only while it is on screen: the worker tab
// comes to the front of its window for the send, then the old tab is back
async function onScreen(tabId, fn) {
  const tab = await chrome.tabs.get(tabId)
  const [before] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
  await chrome.tabs.update(tabId, { active: true })
  try { return await fn() } finally {
    if (before && before.id !== tabId) await chrome.tabs.update(before.id, { active: true }).catch(() => {})
  }
}

async function behanceAction(cfg, action) {
  const plat = 'behance', p = action.payload || {}
  const report = r => api(plat, 'result', { action_id: action.id, ...r })
  let submitted = false, outline = null
  const need = r => { outline = r.outline || null; return new Error(r.error) }
  try {
    if (!/^https:\/\/www\.behance\.net\/joblist\//.test(p.url || '')) throw new Error('немає адреси вакансії')
    const tabId = await go(plat, p.url)
    await checkStop(plat, tabId)

    if (action.kind === 'detail') {
      const d = await call(tabId, 'beJob')
      await report({ ok: true, data: d })
      await log(plat, `Вакансію прочитано: ${d.title || 'без назви'}`)
      return
    }
    if (action.kind !== 'bid') { await report({ ok: false, submitted: false, error: `на Behance ще не вмію: ${action.kind}` }); return }

    await onScreen(tabId, async () => {
      const r = await call(tabId, 'beFill', { id: p.external_id, message: p.message })
      if (r.already) {
        await report({ ok: false, submitted: false, error: r.error, data: { already: true } })
        await log(plat, 'На цю вакансію вже подано — пропускаю')
        return
      }
      if (!r.ok) throw need(r)
      await human(5000, 11000)
      // from here on the letter may be with the client: never repeated blindly.
      // Not call(): that one runs a helper again when the page changes
      submitted = true
      const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: id => window.__gx.beSend(id), args: [String(p.external_id)] }).catch(() => [])
      const s = res?.result
      if (s?.notSent) { submitted = false; throw need(s) }
      let how = s?.ok ? s.how : null
      if (!s) {
        // the site moved on to another page: is the letter in the chat there?
        await waitComplete(tabId)
        await sleep(3000)
        if (await call(tabId, 'beHas', p.message).catch(() => false)) how = 'лист видно в переписці'
      }
      if (!how) {
        await sleep(4000)
        await go(plat, p.url)
        await checkStop(plat, tabId)
        const st = await call(tabId, 'beApplied')
        if (st.applied) how = 'вакансія позначена як подана'
        else throw s ? need(s) : new Error('сторінка змінилась під час відправки, підтвердження не видно')
      }
      const url = (await chrome.tabs.get(tabId)).url || ''
      await report({ ok: true, data: { how, outline: s?.outline, thread_url: /^https:\/\/www\.behance\.net\/inbox\/./.test(url) ? url : null } })
      await log(plat, `✅ Лист надіслано: ${how}`)
    })
  } catch (e) {
    const data = outline ? { outline } : undefined
    if (e instanceof Stop) { await report({ ok: false, submitted, error: e.message, stop: e.stop, data }).catch(() => {}); return }
    await report({ ok: false, submitted, error: String(e.message || e), data }).catch(() => {})
    await log(plat, `${action.kind === 'bid' ? (submitted ? 'Відправку не підтверджено, перевір на Behance' : 'Лист не надіслано') : 'Сторінку не прочитано'}: ${e.message || e}`, 'error')
  }
}

// -------------------------------------------------------------- inbox -----
async function inbox(p, cfg) {
  const sel = cfg.selectors
  if (!sel.inbox_url || !sel.inbox_row) return
  const tabId = await go(p, sel.inbox_url)
  await checkStop(p, tabId, sel)
  const rows = await call(tabId, 'parseInbox', sel)
  const { open } = await api(p, 'inbox', { rows })
  for (const url of open || []) {
    const row = rows.find(r => r.thread_url === url)
    await human(4000, 9000)
    const t = await go(p, url)
    await checkStop(p, t, sel)
    const messages = await call(t, 'parseThread', sel)
    await api(p, 'thread', { thread_url: url, time: row?.time, messages })
  }
  await log(p, `Вхідні: ${rows.length} розмов, відкрито ${open?.length || 0}`)
}

// --------------------------------------------------------- scheduler ------
// One thing at a time. A manual run asked for while busy is remembered and
// runs right after, instead of being dropped.
async function locked(fn, force, only) {
  const busy = (await chrome.storage.session.get('busy')).busy
  if (busy && Date.now() - busy < 6 * MIN) {
    if (force) await chrome.storage.session.set({ pendingRun: { force, only } })
    return false
  }
  await chrome.storage.session.set({ busy: Date.now() })
  try { await fn() } finally { await chrome.storage.session.remove('busy') }
  return true
}

async function runTick(force, only = null) {
  await migrate()
  const ran = await locked(async () => {
    // both accounts of this person get their turn; whoever waited goes first
    const all = await conns()
    const last = await get('lastPlatform')
    const list = PLATFORMS.filter(p => all[p]?.token && (!only || p === only)).sort((a, b) => Number(a === last) - Number(b === last))
    const started = Date.now()
    for (const p of list) {
      if (Date.now() - started > 100_000) break   // the other one: next minute
      await chrome.storage.session.set({ busy: Date.now() })
      await set('lastPlatform', p)
      await tickOne(p, force)
    }
  }, force, only)
  if (ran) {
    const { pendingRun } = await chrome.storage.session.get('pendingRun')
    if (pendingRun) {
      await chrome.storage.session.remove('pendingRun')
      await runTick(pendingRun.force, pendingRun.only)
    }
  }
}

async function tickOne(p, force) {
  const t = Date.now()
  const c = await conn(p)
  if (!c?.token) return
  let cfg = c.cfg
  try {
    if (force || !cfg || t >= (c.nextHeartbeat || 0)) {
      cfg = await api(p, 'heartbeat')
      await patch(p, { cfg, paused: cfg.account.status !== 'active', nextHeartbeat: t + 5 * MIN })
    }
    if (cfg.account.status !== 'active') {
      if (typeof force === 'string') await log(p, `На паузі: ${cfg.account.pause_reason || ''}`, 'error')
      return
    }
    // 1) approved sends first — they are what the admin is waiting for
    if (force === 'queue' || force === true || t >= (c.nextQueue || 0)) {
      await patch(p, { nextQueue: t + 2 * MIN })
      const { action } = await api(p, 'queue')
      if (action) {
        await doAction(p, cfg, action)
        // job pages are short reads: a few in a row, at a person's pace
        for (let n = 1, last = action; last?.kind === 'detail' && n < 4 && Date.now() - t < 75_000; n++) {
          await human(4000, 9000)
          last = (await api(p, 'queue')).action
          if (last) await doAction(p, cfg, last)
        }
        return
      }
    }
    // 2) the board: every scan_minutes from the CRM (default 15) plus a random spread
    if (force === 'scan' || t >= (c.nextScan || 0)) {
      const every = Math.max(10, Number(cfg.scan_minutes) || 60)
      await patch(p, { nextScan: t + jitter(every * MIN, Math.max(2, every / 5) * MIN), lastScan: new Date().toISOString() })
      await scan(p, cfg)
      return
    }
    // 3) the inbox: about every 15 minutes
    if (force === 'inbox' || t >= (c.nextInbox || 0)) {
      await patch(p, { nextInbox: t + jitter(14 * MIN, 4 * MIN) })
      await inbox(p, cfg)
    }
  } catch (e) {
    if (!(e instanceof Stop) && e.message !== 'unpaired') await log(p, `${e.message || e}`, 'error')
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
  await log(p, `Робоча вкладка пішла на ${info.url} — повернув на порожню`, 'error')
  const p = (await get('lastPlatform')) || 'dribbble'
  await api(p, 'event', { kind: 'offsite', message: `Робоча вкладка пішла на чужий сайт (${info.url.slice(0, 120)}) — зупинено`, urgent: true }).catch(() => {})
})
chrome.tabs.onCreated.addListener(async tab => {
  const worker = await get('workerTabId')
  if (worker && tab.openerTabId === worker) {
    await chrome.tabs.remove(tab.id).catch(() => {})
    await log((await get('lastPlatform')) || 'dribbble', 'Закрив спливаюче вікно з робочої вкладки', 'error')
  }
})
chrome.tabs.onRemoved.addListener(async tabId => {
  if (tabId === (await get('workerTabId'))) await set('workerTabId', null)
})

// --------------------------------------------------------- popup API ------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.type === 'pair') {
      await migrate()
      await set('server', msg.server || DEFAULT_SERVER)
      const r = await api(null, 'pair', { code: msg.code })
      // a new key starts clean and reads the board right away
      await patch(r.account.platform, null)
      await patch(r.account.platform, { token: r.token, account: r.account, nextScan: 0 })
      await log(r.account.platform, `Підключено: ${r.account.handle}`)
      runTick(true, r.account.platform)
      return { ok: true, account: r.account }
    }
    if (msg.type === 'resume' && PLATFORMS.includes(msg.platform)) {
      const r = await api(msg.platform, 'resume')
      if (!r.ok) return r
      await log(msg.platform, 'Паузу знято, перевіряю вхід')
      await patch(msg.platform, { paused: false, nextHeartbeat: 0, nextScan: 0 })
      runTick('scan', msg.platform)
      return { ok: true }
    }
    if (msg.type === 'unpair') {
      if (PLATFORMS.includes(msg.platform)) await patch(msg.platform, null)
      return { ok: true }
    }
    if (msg.type === 'decisions') return { ok: true, ...(await api(msg.platform, 'decisions')) }
    if (msg.type === 'state') { await migrate(); return { ok: true } }
    if (msg.type === 'run') { runTick(msg.what, PLATFORMS.includes(msg.platform) ? msg.platform : null); return { ok: true } }
    if (msg.type === 'snapshot') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (!tab || !ALLOWED.test(tab.url || '')) return { ok: false, error: 'Відкрий сторінку Dribbble / Behance у цій вкладці' }
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: FILES })
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__gx.snapshot() })
      return { ok: true, ...res.result }
    }
    return { ok: false }
  })().then(sendResponse, e => sendResponse({ ok: false, error: String(e.message || e) }))
  return true
})
