const DEFAULT_SERVER = 'https://agency-omega-topaz.vercel.app'
const $ = id => document.getElementById(id)
const send = msg => chrome.runtime.sendMessage(msg)
const fmt = t => t ? new Date(t).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'
const escapeHtml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

const NAME = { dribbble: 'Dribbble', behance: 'Behance' }

function accountCard(p, c) {
  if (!c?.token) return `<div class="status"><b>${NAME[p]}</b> <span style="color:#888">не підключено</span></div>`
  const acc = c.cfg?.account || c.account || {}
  const paused = c.paused || acc.status === 'paused'
  const why = paused && acc.pause_reason
    ? `<div style="color:#c0392b;font-size:12px;margin-top:4px">${escapeHtml(acc.pause_reason)}<br>${/wrong_account|same_login/.test(acc.pause_reason) ? 'Перевір, у який акаунт увійдено в цьому профілі Chrome, потім CRM → Акаунти → «Підтвердити новий вхід».' : /^(logged_out|human_verification|http_405)/.test(acc.pause_reason)
        ? `Увійди або пройди перевірку в цьому Chrome і натисни кнопку.</div><button data-resume="${p}" style="width:100%;margin-top:8px">Я увійшов, продовжити</button><div style="display:none">`
        : 'Паузу знімають у CRM → Аутріч → Автопілот → Акаунти.'}</div>` : ''
  return `<div class="status">
    <div><span class="dot" style="background:${paused ? '#e67e22' : '#27ae60'}"></span><b>${NAME[p]} · ${escapeHtml(acc.handle || '')}</b> ${paused ? 'на паузі' : 'працює'}
      <a href="#" data-unpair="${p}" style="float:right;color:#888;font-size:11px">відключити</a></div>${why}
    <div style="color:#666;font-size:12px;margin-top:4px">Увійдено як: <b>${c.who?.handle ? '@' + escapeHtml(c.who.handle) : 'ще не видно'}</b></div>
    <div style="color:#666;font-size:12px;margin-top:4px">Дошка: ${fmt(c.lastScan)} · наступна ≈ ${fmt(c.nextScan)}</div>
  </div>`
}

// lines written before 1.9 carry no site
const siteOf = l => l.p || (/behance/i.test(l.line) ? 'behance' : 'dribbble')

async function render() {
  const { conns = {}, logs = [], server, tab } = await chrome.storage.local.get(['conns', 'logs', 'server', 'tab'])
  if (document.activeElement !== $('server')) $('server').value = server || DEFAULT_SERVER
  const on = ['dribbble', 'behance'].filter(p => conns[p]?.token)
  $('accounts').innerHTML = ['dribbble', 'behance'].map(p => accountCard(p, conns[p])).join('')
  $('pair').classList.toggle('hidden', on.length === 2)
  $('main').classList.toggle('hidden', on.length === 0)
  const site = conns[tab]?.token ? tab : on[0] || 'dribbble'
  document.querySelectorAll('[data-site]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.site === site)))
  document.querySelectorAll('[data-run]').forEach(b => { b.dataset.for = site })
  // the Behance inbox is not read yet
  document.querySelector('[data-run="inbox"]').classList.toggle('hidden', site === 'behance')
  showDecisions(conns[site]?.token ? site : null, server || DEFAULT_SERVER)
  $('logs').innerHTML = logs.filter(l => siteOf(l) === site).map(l =>
    `<div class="${l.level}">${fmt(l.t)} · ${escapeHtml(l.line)}</div>`).join('') || `<div>${conns[site]?.token ? 'Журнал порожній' : `${NAME[site]} не підключено`}</div>`
}

// What the CRM decided about each job it was given
let asked = { site: null, t: 0 }
async function showDecisions(site, server) {
  if (asked.site === site && Date.now() - asked.t < 5000) return
  if (asked.site !== site) $('crm').classList.add('hidden')
  asked = { site, t: Date.now() }
  if (!site) return
  const r = await send({ type: 'decisions', platform: site }).catch(() => null)
  if (!r?.ok || !r.items || asked.site !== site) return
  const c = r.counts
  $('headline').classList.toggle('hidden', !r.headline)
  $('headline').innerHTML = r.headline ? `${escapeHtml(r.headline)}. <a href="${escapeHtml(server)}/outreach" target="_blank">Відкрити CRM</a>` : ''
  $('counts').textContent = `За 3 дні: ще не прочитано ${c.unread} · у роботі ${c.waiting} · чекає тебе ${c.card} · надіслано ${c.sent} · не підходить ${c.rejected}`
  $('items').innerHTML = r.items.map(i => `<div class="item"><b>${escapeHtml(i.title)}</b><span class="tone-${i.tone}">${escapeHtml(i.text)}</span></div>`).join('') || '<div>CRM ще нічого не вирішила</div>'
  $('crm').classList.remove('hidden')
}

document.querySelectorAll('[data-site]').forEach(b => { b.onclick = () => chrome.storage.local.set({ tab: b.dataset.site }) })

$('accounts').onclick = async e => {
  const back = e.target.dataset?.resume
  if (back) {
    e.target.disabled = true
    const r = await send({ type: 'resume', platform: back })
    if (!r?.ok) alert(r?.error || 'Не вдалося')
    return render()
  }
  const p = e.target.dataset?.unpair
  if (!p) return
  e.preventDefault()
  if (!confirm(`Відключити ${NAME[p]} від CRM у цьому профілі?`)) return
  await send({ type: 'unpair', platform: p })
  render()
}

$('pairBtn').onclick = async () => {
  $('pairErr').textContent = ''
  const server = ($('server').value || DEFAULT_SERVER).trim().replace(/\/+$/, '')
  if (server !== DEFAULT_SERVER) {
    const granted = await chrome.permissions.request({ origins: [`${server}/*`] })
    if (!granted) { $('pairErr').textContent = 'Без доступу до адреси сервера не підключити'; return }
  }
  $('pairBtn').disabled = true
  const r = await send({ type: 'pair', code: $('code').value.trim(), server })
  $('pairBtn').disabled = false
  if (!r?.ok) { $('pairErr').textContent = r?.error || 'Не вдалося'; return }
  $('code').value = ''
  render()
}

document.querySelectorAll('[data-run]').forEach(b => {
  b.onclick = async () => { b.disabled = true; await send({ type: 'run', what: b.dataset.run, platform: b.dataset.for }); setTimeout(() => { b.disabled = false; render() }, 1500) }
})

$('snap').onclick = async () => {
  $('snapMsg').textContent = 'Знімаю…'
  const r = await send({ type: 'snapshot' })
  if (!r?.ok) { $('snapMsg').textContent = r?.error || 'Не вдалося'; return }
  const blob = new Blob([r.html], { type: 'text/html' })
  const a = document.createElement('a')
  const host = new URL(r.url).hostname.replace(/^www\./, '').split('.')[0]
  a.href = URL.createObjectURL(blob)
  a.download = `snapshot-${host}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.html`
  a.click()
  $('snapMsg').textContent = 'Файл збережено в Завантаження — передай його мені в чат.'
}

chrome.storage.onChanged.addListener(render)
send({ type: 'state' }).finally(render)
