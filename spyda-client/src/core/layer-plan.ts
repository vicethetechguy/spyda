export type LayerMode = 'standard' | 'pro' | 'ultra'
export type ProModel = 'auto' | 'gpt' | 'claude'

/** Credits per run, as shown in the app. The database charges them: 20261229000000_magic_layers_prices.sql. */
export const MAGIC_PRICES = { claude: 150, gpt: 300, ultra: 700, repair: 100 } as const

/** What a split costs. Auto can end up on either model, so it is quoted at the dearer one. */
export function magicPrice(mode: LayerMode, model: ProModel): { credits: number; upTo: boolean } {
  if (mode === 'standard') return { credits: 0, upTo: false }
  if (mode === 'ultra') return { credits: MAGIC_PRICES.ultra, upTo: false }
  return model === 'auto' ? { credits: MAGIC_PRICES.gpt, upTo: true } : { credits: MAGIC_PRICES[model], upTo: false }
}
export type LayerHint = {
  kind: 'text' | 'image' | 'logo' | 'icon' | 'qr-code'
  name: string
  text: string
  box: { x: number; y: number; width: number; height: number }
  agreed?: boolean
  conflict?: boolean
  alternate?: string
  single?: boolean
  verified?: boolean
}

export function overlap(a: LayerHint['box'], b: LayerHint['box']) {
  const width = Math.max(0, Math.min(a.x+a.width,b.x+b.width) - Math.max(a.x,b.x))
  const height = Math.max(0, Math.min(a.y+a.height,b.y+b.height) - Math.max(a.y,b.y))
  return width * height / Math.max(0.00001,a.width*a.height+b.width*b.height-width*height)
}

export function readHints(raw: unknown): LayerHint[] {
  if (!raw || typeof raw !== 'object' || !('layers' in raw) || !Array.isArray(raw.layers)) return []
  const hints: LayerHint[] = []
  for (const item of raw.layers.slice(0,100)) {
    if (!item || !['image','logo','icon','qr-code','text'].includes(item.kind)) continue
    const { x,y,width,height } = item
    if (![x,y,width,height].every(Number.isFinite) || x < 0 || y < 0 || width < 0.2 || height < 0.2 ||
        x+width > 101 || y+height > 101 || x >= 100 || y >= 100 || width*height > 8400) continue
    const box = { x,y,width: Math.min(width,100-x),height: Math.min(height,100-y) }
    const text = typeof item.text === 'string' ? item.text.trim().slice(0,300) : ''
    if (item.kind === 'text' && !text) continue
    if (hints.some(h => h.kind === item.kind && overlap(box,h.box) > 0.8)) continue
    const name = typeof item.name === 'string' ? item.name.trim().slice(0,48) : ''
    hints.push({ box, text, name: name || text.slice(0,32) || item.kind, kind: item.kind })
  }
  return hints
}

// Pair the strongest spatial matches first, using each detection only once.
export function reconcileHints(gpt: LayerHint[], claude: LayerHint[]): LayerHint[] {
  const pairs = gpt.flatMap((a,i) => claude.map((b,j) => ({i,j,score:overlap(a.box,b.box)})))
    .filter(({i,j,score}) => score >= (gpt[i].kind===claude[j].kind ? 0.45 : 0.78))
    .sort((a,b)=>b.score-a.score)
  const matched = new Map<number,number>()
  const used = new Set<number>()
  for (const {i,j} of pairs) {
    if (matched.has(i) || used.has(j)) continue
    matched.set(i,j)
    used.add(j)
  }
  const merged: LayerHint[] = gpt.map((a,i) => {
    const j = matched.get(i)
    if (j === undefined) return {...a,single:true}
    const b = claude[j]
    const conflict = a.kind !== b.kind || (a.kind==='text' && a.text.replace(/\s/g,'')!==b.text.replace(/\s/g,''))
    if (conflict) return {...a, conflict:true, alternate:b.text || b.kind}
    const box = {x:(a.box.x+b.box.x)/2,y:(a.box.y+b.box.y)/2,
      width:(a.box.width+b.box.width)/2,height:(a.box.height+b.box.height)/2}
    return {...a,box,agreed:true,conflict:false}
  })
  claude.forEach((h,j)=>{ if (!used.has(j)) merged.push({...h,single:true}) })
  return merged
}

// A fresh reading sees just coordinates and pixels. Missing answers stay flagged.
export function verifyHints(merged: LayerHint[], checks: LayerHint[]) {
  const remaining = new Set(checks)
  return merged.map(h=>{
    if (h.agreed) return h
    const match = [...remaining].sort((a,b)=>overlap(b.box,h.box)-overlap(a.box,h.box))[0]
    if (!match || overlap(match.box,h.box)<0.45) return h
    remaining.delete(match)
    if (match.kind!==h.kind && match.kind!==h.alternate) return h
    if (match.kind==='text' && match.text!==h.text && match.text!==h.alternate) return h
    return {...match, verified:true, conflict:h.conflict, alternate:h.alternate}
  })
}
