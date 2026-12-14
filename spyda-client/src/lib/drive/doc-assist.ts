/**
 * Spyda AI in Docs. The document goes out as HTML with each picture swapped
 * for a short `spyda-img:N` token (pictures can be megabytes of data), and
 * the HTML that comes back gets its pictures put back before the editor
 * sanitises and inserts it.
 */

export type DocEditMode = 'replaceSelection' | 'insert' | 'replaceDocument' | 'append'
export type DocEdit = { mode: DocEditMode; html: string }

const MODES = new Set<DocEditMode>(['replaceSelection', 'insert', 'replaceDocument', 'append'])
const IMG_SRC = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])(.*?)\2/gi

/** Swaps picture sources for tokens; `pictures[N]` is the original source of `spyda-img:N`. */
export function tokenizePictures(html: string, pictures: string[] = []) {
  const out = html.replace(IMG_SRC, (_whole, head: string, quote: string, src: string) => {
    let index = pictures.indexOf(src)
    if (index === -1) { pictures.push(src); index = pictures.length - 1 }
    return `${head}${quote}spyda-img:${index}${quote}`
  })
  return { html: out, pictures }
}

/** Puts pictures back; images with unknown tokens or outside sources are dropped. */
export function restorePictures(html: string, pictures: string[]) {
  return html.replace(/<img\b[^>]*>/gi, tag => {
    const match = /\bsrc\s*=\s*(["'])spyda-img:(\d+)\1/i.exec(tag)
    const src = match ? pictures[Number(match[2])] : undefined
    return src === undefined ? '' : tag.replace(/\bsrc\s*=\s*(["'])spyda-img:\d+\1/i, `src="${src.replace(/"/g, '&quot;')}"`)
  })
}

/**
 * Turns "spyda-ref:N" (the person's picture N, which Spyda AI placed) into a
 * picture token, adding its source to `pictures`. Unknown numbers are left to
 * be dropped by restorePictures.
 */
export function placeReferencePictures(html: string, references: string[], pictures: string[]) {
  return html.replace(/spyda-ref:(\d+)/g, (whole, number: string) => {
    const source = references[Number(number) - 1]
    if (!source) return 'spyda-ref:missing'
    let index = pictures.indexOf(source)
    if (index === -1) { pictures.push(source); index = pictures.length - 1 }
    return `spyda-img:${index}`
  })
}

/** The usable edits in Spyda AI's operations, in order. */
export function readDocEdits(operations: unknown[], hasSelection: boolean) {
  const edits: DocEdit[] = []
  let skipped = 0
  for (const raw of operations) {
    const op = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
    const mode = op?.op as DocEditMode
    if (!op || !MODES.has(mode) || typeof op.html !== 'string' || !op.html.trim()) { skipped++; continue }
    // With nothing selected, "replace the selection" means "put it at the cursor".
    edits.push({ mode: mode === 'replaceSelection' && !hasSelection ? 'insert' : mode, html: op.html })
  }
  return { edits, skipped }
}
