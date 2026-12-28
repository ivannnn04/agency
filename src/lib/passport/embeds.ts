// Links in a passport: which ones can be shown right on the page (Figma,
// Google Docs, Loom…) and which become a card that opens in a new tab.

export function safeUrl(raw: unknown): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.hostname.includes('.') ? u.href : null
  } catch {
    return null
  }
}

export interface EmbedInfo { service: string; src: string | null; tall?: boolean }

export function embedInfo(raw: unknown): EmbedInfo | null {
  const href = safeUrl(raw)
  if (!href) return null
  const u = new URL(href)
  const host = u.hostname.replace(/^www\./, '')
  const path = u.pathname
  const seg = path.split('/').filter(Boolean)
  const is = (h: string) => host === h || host.endsWith(`.${h}`)
  const id = (s: string | undefined) => (s && /^[\w=-]+$/.test(s) ? s : null)

  if (is('figma.com')) {
    const can = /^\/(file|design|proto|board|slides|deck|make)\//.test(path)
    return { service: 'Figma', src: can ? `https://www.figma.com/embed?embed_host=gudrix&url=${encodeURIComponent(href)}` : null, tall: true }
  }
  if (host === 'youtu.be' || is('youtube.com')) {
    const v = id(host === 'youtu.be' ? seg[0] : u.searchParams.get('v') ?? (['shorts', 'embed', 'live'].includes(seg[0]) ? seg[1] : undefined))
    return { service: 'YouTube', src: v ? `https://www.youtube-nocookie.com/embed/${v}` : null }
  }
  if (is('vimeo.com')) {
    const v = seg.find(s => /^\d+$/.test(s))
    return { service: 'Vimeo', src: v ? `https://player.vimeo.com/video/${v}` : null }
  }
  if (is('loom.com')) {
    const v = ['share', 'embed'].includes(seg[0]) ? id(seg[1]) : null
    return { service: 'Loom', src: v ? `https://www.loom.com/embed/${v}` : null }
  }
  if (host === 'docs.google.com') {
    const kind = { document: 'Google Docs', spreadsheets: 'Google Sheets', presentation: 'Google Slides', forms: 'Google Forms' }[seg[0]]
    const d = seg.indexOf('d')
    const pub = seg[d + 1] === 'e' ? id(seg[d + 2]) : null
    const doc = d >= 0 ? id(seg[d + 1]) : null
    if (!kind || seg[0] === 'forms' || !doc) return { service: kind ?? 'Google', src: null }
    return { service: kind, src: pub ? `https://docs.google.com/${seg[0]}/d/e/${pub}/pub?embedded=true` : `https://docs.google.com/${seg[0]}/d/${doc}/preview`, tall: true }
  }
  if (host === 'drive.google.com') {
    const d = seg.indexOf('d'), f = seg.indexOf('folders')
    const file = d >= 0 ? id(seg[d + 1]) : id(u.searchParams.get('id') ?? undefined)
    const folder = f >= 0 ? id(seg[f + 1]) : null
    return {
      service: 'Google Drive',
      src: folder ? `https://drive.google.com/embeddedfolderview?id=${folder}#list` : file ? `https://drive.google.com/file/d/${file}/preview` : null,
      tall: true,
    }
  }
  if (is('miro.com')) {
    const b = seg.indexOf('board')
    const v = b >= 0 ? id(seg[b + 1]) : null
    return { service: 'Miro', src: v ? `https://miro.com/app/live-embed/${v}/` : null, tall: true }
  }
  if (is('canva.com')) {
    const v = seg[0] === 'design' ? id(seg[1]) : null
    const key = v && seg[2] && !['view', 'edit', 'watch'].includes(seg[2]) ? id(seg[2]) : null
    return { service: 'Canva', src: v ? `https://www.canva.com/design/${v}/${key ? `${key}/` : ''}view?embed` : null, tall: true }
  }
  if (is('relume.io')) return { service: 'Relume', src: null }
  if (is('notion.so') || is('notion.site')) return { service: 'Notion', src: null }
  if (is('dropbox.com')) return { service: 'Dropbox', src: null }
  if (is('github.com')) return { service: 'GitHub', src: null }
  return { service: host, src: null }
}

export function fmtSize(bytes: number | null | undefined): string {
  if (!bytes) return ''
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}
