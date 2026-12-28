// Several people edit one passport at the same time. A save carries the
// version it started from; when somebody saved in between, both edits are
// merged block by block (every block has its own id) instead of one of them
// being lost.

export interface PNode {
  type: string
  attrs?: Record<string, unknown> | null
  content?: PNode[]
  text?: string
  marks?: unknown[]
}

// Same content whatever the order of keys (the database reorders them)
export function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${canon(o[k])}`).join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}
export const same = (a: unknown, b: unknown) => canon(a) === canon(b)

// Blocks whose children are blocks with ids: two edits inside one of them are
// merged child by child
const CONTAINERS = new Set([
  'doc', 'columns', 'column', 'callout', 'bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem',
  'blockquote', 'details', 'detailsContent',
])

const keyed = (list: PNode[]) => list.map((n, i) => ({ key: String(n.attrs?.id ?? `${n.type}#${i}`), n }))

function mergeAttrs(b: PNode['attrs'], m: PNode['attrs'], t: PNode['attrs']) {
  if (!m && !t) return m
  const out: Record<string, unknown> = {}
  for (const k of new Set([...Object.keys(m ?? {}), ...Object.keys(t ?? {})])) {
    out[k] = same(m?.[k], b?.[k]) ? t?.[k] : m?.[k]
  }
  return out
}

type Loss = (theirs: PNode) => void

function mergeNode(b: PNode | undefined, m: PNode, t: PNode, loss?: Loss): PNode {
  if (same(m, t)) return m
  if (b && same(b, m)) return t
  if (b && same(b, t)) return m
  if (m.type === t.type && CONTAINERS.has(m.type)) {
    return { ...m, attrs: mergeAttrs(b?.attrs, m.attrs, t.attrs), content: mergeList(b?.content ?? [], m.content ?? [], t.content ?? [], loss) }
  }
  // The same paragraph changed by both: mine stays, theirs goes to the history
  loss?.(t)
  return m
}

export function mergeList(base: PNode[], mine: PNode[], theirs: PNode[], loss?: Loss): PNode[] {
  const B = keyed(base), M = keyed(mine), T = keyed(theirs)
  const bm = new Map(B.map(x => [x.key, x.n])), mm = new Map(M.map(x => [x.key, x.n])), tm = new Map(T.map(x => [x.key, x.n]))

  const pick = (key: string): PNode | null => {
    const b = bm.get(key), m = mm.get(key), t = tm.get(key)
    if (m && t) return mergeNode(b, m, t, loss)
    // deleted on one side: gone, unless the other side has just changed it
    if (m) return b && same(b, m) ? null : m
    if (t) return b && same(b, t) ? null : t
    return null
  }

  // Whoever moved blocks sets the order; the other side's new blocks go right
  // after the block they were written under
  const order = (list: { key: string }[]) => list.filter(x => bm.has(x.key) && mm.has(x.key) && tm.has(x.key)).map(x => x.key).join('|')
  const theirsMoved = order(T) !== order(B), mineMoved = order(M) !== order(B)
  const [lead, other] = theirsMoved && !mineMoved ? [T, M] : [M, T]
  const keys = lead.map(x => x.key)
  other.forEach((x, i) => {
    if (keys.includes(x.key)) return
    let at = 0
    for (let j = i - 1; j >= 0; j--) {
      const p = keys.indexOf(other[j].key)
      if (p >= 0) { at = p + 1; break }
    }
    keys.splice(at, 0, x.key)
  })
  return keys.map(pick).filter((n): n is PNode => !!n)
}

export function mergeDocs(base: PNode, mine: PNode, theirs: PNode, loss?: Loss): PNode {
  return { type: 'doc', content: mergeList(base.content ?? [], mine.content ?? [], theirs.content ?? [], loss) }
}

// A container that lost its last block keeps an empty line to write in
const NEEDS_BLOCK = new Set(['doc', 'column', 'callout', 'detailsContent', 'listItem', 'taskItem', 'blockquote', 'tableCell', 'tableHeader'])
export const filled = (n: PNode): PNode => (NEEDS_BLOCK.has(n.type) && !n.content?.length ? { ...n, content: [{ type: 'paragraph' }] } : n)

export const mergeText = (base: string, mine: string, theirs: string) => (mine === base ? theirs : mine)
