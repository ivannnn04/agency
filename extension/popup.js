const DEFAULT_SERVER = 'https://agency-omega-topaz.vercel.app'
const $ = id => document.getElementById(id)
const send = msg => chrome.runtime.sendMessage(msg)
const fmt = t => t ? new Date(t).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'
const escapeHtml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

async function render() {
  const st = await chrome.storage.local.get(['token', 'account', 'server', 'cfg', 'lastScan', 'nextScan', 'logs', 'paused', 'who'])
  $('server').value = st.server || DEFAULT_SERVER
  if (!st.token) {
    $('pair').classList.remove('hidden')
    $('main').classList.add('hidden')
    return
  }
  $('pair').classList.add('hidden')
  $('main').classList.remove('hidden')
  const acc = st.cfg?.account || st.account || {}
  $('sub').textContent = `${acc.platform === 'behance' ? 'Behance' : 'Dribbble'} · ${acc.handle || ''}`
  const paused = st.paused || acc.status === 'paused'
  $('status').innerHTML =
    `<div><span class="dot" style="background:${paused ? '#e67e22' : '#27ae60'}"></span><b>${paused ? 'На паузі' : 'Працює'}</b></div>` +
    (paused && acc.pause_reason ? `<div style="color:#c0392b;font-size:12px;margin-top:4px">${escapeHtml(acc.pause_reason)}<br>${/wrong_account|same_login/.test(acc.pause_reason) ? 'Перевір, у який акаунт увійдено в цьому профілі Chrome, потім CRM → Акаунти → «Підтвердити новий вхід».' : 'Пройди перевірку руками, потім /resume у Telegram.'}</div>` : '') +
    `<div style="color:#666;font-size:12px;margin-top:4px">У ${acc.platform === 'behance' ? 'Behance' : 'Dribbble'} увійдено як: <b>${st.who?.handle ? '@' + escapeHtml(st.who.handle) : 'ще не видно'}</b></div>` +
    `<div style="color:#666;font-size:12px;margin-top:4px">Дошка: ${fmt(st.lastScan)} · наступна ≈ ${fmt(st.nextScan)}</div>`
  $('logs').innerHTML = (st.logs || []).map(l =>
    `<div class="${l.level}">${fmt(l.t)} · ${escapeHtml(l.line)}</div>`).join('') || '<div>Журнал порожній</div>'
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
  render()
}

document.querySelectorAll('[data-run]').forEach(b => {
  b.onclick = async () => { b.disabled = true; await send({ type: 'run', what: b.dataset.run }); setTimeout(() => { b.disabled = false; render() }, 1500) }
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

$('unpair').onclick = async () => {
  if (!confirm('Відключити розширення від CRM?')) return
  await send({ type: 'unpair' })
  render()
}

chrome.storage.onChanged.addListener(render)
render()
