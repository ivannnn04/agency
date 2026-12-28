import type { PNode } from './merge'

// What the client gets: the passport without the fields nobody has filled in.
// An empty template line (it carries a hint) disappears, and so does the
// heading above it when nothing else is left under it. Anything the team
// wrote stays, headings without text included.

const isEmptyText = (n: PNode) => (n.type === 'paragraph' || n.type === 'heading') && !n.content?.length

// null: nothing of this block is left for the reader
function prune(n: PNode, hasPhases: boolean): PNode | null {
  if (n.type === 'paragraph') return isEmptyText(n) && n.attrs?.hint ? null : { ...n, attrs: { ...n.attrs, hint: null } }
  if (n.type === 'embed') return n.attrs?.url ? { ...n, attrs: { ...n.attrs, hint: null } } : null
  if (n.type === 'programme') return hasPhases ? n : null
  if (!n.content || n.type === 'heading') return n
  if (n.type === 'columns') {
    const cols = n.content.map(c => ({ ...c, content: pruneList(c.content ?? [], hasPhases) }))
    const blank = (c: PNode) => (c.content ?? []).every(isEmptyText)
    if (cols.every(blank) && !n.content.every(blank)) return null
    if (cols.every((c, i) => !c.content.length && (n.content![i].content ?? []).length > 0)) return null
    return { ...n, content: cols.map(c => (c.content.length ? c : { ...c, content: [{ type: 'paragraph' }] })) }
  }
  const content = pruneList(n.content, hasPhases)
  return content.length ? { ...n, content } : null
}

function pruneList(list: PNode[], hasPhases: boolean): PNode[] {
  const out: { n: PNode; under: 'kept' | 'dropped' | null }[] = []
  // the headings above the current line, outermost first
  let open: number[] = []
  const mark = (v: 'kept' | 'dropped') => { for (const i of open) if (out[i].under !== 'kept') out[i].under = v }
  for (const raw of list) {
    if (raw.type === 'heading') {
      const level = Number(raw.attrs?.level ?? 1)
      open = open.filter(i => Number(out[i].n.attrs?.level ?? 1) < level)
      out.push({ n: raw, under: null })
      open.push(out.length - 1)
      continue
    }
    const n = prune(raw, hasPhases)
    if (!n) { mark('dropped'); continue }
    out.push({ n, under: null })
    if (n.type !== 'horizontalRule' && !isEmptyText(n)) mark('kept')
  }
  // from the end: a subheading that stays keeps the heading above it
  const keep = out.map(x => x.n.type !== 'heading' || x.under !== 'dropped')
  out.forEach((x, i) => {
    if (x.n.type !== 'heading' || !keep[i]) return
    let level = Number(x.n.attrs?.level ?? 1)
    for (let j = i - 1; j >= 0; j--) {
      const p = out[j].n
      if (p.type === 'heading' && Number(p.attrs?.level ?? 1) < level) { keep[j] = true; level = Number(p.attrs?.level ?? 1) }
    }
  })
  const left = out.filter((_, i) => keep[i]).map(x => x.n)
  // no two divider lines in a row, none at the edges
  return left.filter((n, i) => n.type !== 'horizontalRule' || (i > 0 && left.slice(i + 1).some(x => x.type !== 'horizontalRule' && !isEmptyText(x)) && left[i - 1].type !== 'horizontalRule'))
}

export function forReader(doc: PNode, hasPhases: boolean): PNode {
  const content = pruneList(doc.content ?? [], hasPhases)
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}
