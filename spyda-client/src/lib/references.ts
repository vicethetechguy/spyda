/**
 * "@Project name" in any Spyda AI prompt: the person's Docs, Sheets, slides,
 * ebooks and uploaded files (PDF, Word, PowerPoint, Excel, text) become
 * reference material Spyda AI reads and builds from.
 *
 * Mentions are plain text: "@" followed by an item's name. The name match is
 * the longest one that fits, case-insensitive, so names with spaces work
 * whether they were picked from the menu or typed by hand.
 */

import { DRIVE_UPDATED_EVENT, extension, readDocHtml, readDrive, readFileBlob, readSheetData, type DriveItem } from './drive/store'
import { readDoc as readStudioDoc, readDocs as readStudioDocs, studioReady, type StudioDoc } from './studio/model'

export type ReferenceKind = 'doc' | 'sheet' | 'slides' | 'ebook' | 'pdf' | 'word' | 'powerpoint' | 'excel' | 'text' | 'image'
export type ReferenceItem = { key: string; name: string; kind: ReferenceKind; updatedAt: string; driveId?: string; studioId?: string; fileName?: string }
/** `image`: a picture as a JPEG data URL, for a model that can see. */
export type Reference = { name: string; kind: ReferenceKind; text: string; image?: string; truncated?: boolean; error?: string }

export const REFERENCE_KIND_LABEL: Record<ReferenceKind, string> = {
  doc: 'Doc', sheet: 'Sheet', slides: 'Slides', ebook: 'Ebook', pdf: 'PDF', word: 'Word', powerpoint: 'PowerPoint', excel: 'Excel', text: 'Text', image: 'Picture',
}

/** Characters of one item's text sent to Spyda AI, and of all of them together. */
export const MAX_PER_REFERENCE = 60000
export const MAX_ALL_REFERENCES = 150000

const PICTURE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif'])
/** Pictures are sent at most this many pixels on the long edge. */
const PICTURE_EDGE = 1280

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'html', 'htm', 'xml', 'rtf'])

/** What kind of document a file is, or null when Spyda AI cannot read it. */
export function fileKind(name: string, mime = ''): ReferenceKind | null {
  const ext = extension(name)
  if (PICTURE_EXTENSIONS.has(ext) || /^image\/(png|jpe?g|webp|gif)$/.test(mime)) return 'image'
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (ext === 'docx') return 'word'
  if (ext === 'pptx') return 'powerpoint'
  if (ext === 'xlsx') return 'excel'
  if (TEXT_EXTENSIONS.has(ext) || mime.startsWith('text/')) return 'text'
  return null
}

/** Everything that can be mentioned, newest first. */
export function listReferenceItems(): ReferenceItem[] {
  const items: ReferenceItem[] = []
  const linkedStudio = new Set<string>()
  for (const item of readDrive()) {
    if (item.trashedAt || item.kind === 'folder') continue
    if (item.studioId) linkedStudio.add(item.studioId)
    const kind: ReferenceKind | null = item.kind === 'file' ? fileKind(item.name, item.mime) : item.kind
    if (!kind) continue
    items.push({ key: `drive:${item.id}`, name: displayName(item), kind, updatedAt: item.updatedAt, driveId: item.id, studioId: item.studioId, fileName: item.name })
  }
  // Ebooks and decks made in Studio before Drive knew about them.
  for (const doc of readStudioDocs()) {
    if (linkedStudio.has(doc.id)) continue
    items.push({ key: `studio:${doc.id}`, name: doc.title, kind: doc.kind === 'ebook' ? 'ebook' : 'slides', updatedAt: doc.updatedAt, studioId: doc.id })
  }
  return items.filter(item => item.name.trim()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** Uploaded files are mentioned without their extension: "@Brief" for Brief.pdf. */
function displayName(item: DriveItem) {
  return item.kind === 'file' ? item.name.replace(/\.[a-z0-9]{2,5}$/i, '') : item.name
}

/** Fires when what can be mentioned may have changed. */
export const REFERENCES_EVENT = DRIVE_UPDATED_EVENT

/* ── mentions in text ─────────────────────────────────────────────── */

const boundary = (char: string | undefined) => char === undefined || !/[\p{L}\p{N}_]/u.test(char)

/** The items mentioned in the text, in order, each once. */
export function findMentions<T extends { name: string }>(text: string, items: T[]): T[] {
  const byLength = [...items].sort((a, b) => b.name.length - a.name.length)
  const found: T[] = []
  const lower = text.toLowerCase()
  for (let at = lower.indexOf('@'); at !== -1; at = lower.indexOf('@', at + 1)) {
    if (!boundary(text[at - 1]) || /^@brand\//i.test(text.slice(at))) continue
    const rest = lower.slice(at + 1)
    const hit = byLength.find(item => {
      const name = item.name.toLowerCase().trim()
      return name && rest.startsWith(name) && boundary(rest[name.length])
    })
    if (hit && !found.includes(hit)) found.push(hit)
  }
  return found
}

/** The mention being typed at the end of a draft ("@", "@Mar", "@Market plan"), or null. */
export function partialMention(text: string): { start: number; query: string } | null {
  const match = /(^|\s)@([^@\n/]{0,60})$/.exec(text)
  if (!match) return null
  const query = match[2]
  if (/\s{2,}$/.test(query) || /^\s/.test(query)) return null
  return { start: text.length - query.length - 1, query }
}

/** Replaces the mention being typed with "@<name> ". */
export function completeMention(text: string, name: string) {
  const partial = partialMention(text)
  const start = partial ? partial.start : text.length
  return `${text.slice(0, start)}@${name} `
}

/** Items matching what has been typed after "@", best matches first. */
export function matchItems(items: ReferenceItem[], query: string, limit = 6) {
  const q = query.trim().toLowerCase()
  if (!q) return items.slice(0, limit)
  const starts = items.filter(item => item.name.toLowerCase().startsWith(q))
  const contains = items.filter(item => !starts.includes(item) && item.name.toLowerCase().includes(q))
  return [...starts, ...contains].slice(0, limit)
}

/* ── reading the material ─────────────────────────────────────────── */

function studioText(doc: StudioDoc) {
  return doc.pages.map((page, index) => {
    const texts = page.elements.filter(element => element.type === 'text' && element.text.trim()).map(element => element.text.trim())
    const media = page.elements.filter(element => element.type === 'image' || element.type === 'video' || element.type === 'audio').map(element => `[${element.type}: ${element.name}]`)
    return [`--- ${doc.kind === 'ebook' ? 'Page' : 'Slide'} ${index + 1} ---`, ...texts, ...media, ...(page.notes.trim() ? [`Notes: ${page.notes.trim()}`] : [])].join('\n')
  }).join('\n\n')
}

async function workbookText(book: import('./drive/sheet-engine').Workbook) {
  const { Evaluator, toCSV } = await import('./drive/sheet-engine')
  const evaluator = new Evaluator(book)
  return book.sheets.map(sheet => `--- Sheet: ${sheet.name} ---\n${toCSV(sheet, evaluator)}`).join('\n\n')
}

async function pdfText(blob: Blob) {
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise
  const pages: string[] = []
  let total = 0
  for (let number = 1; number <= pdf.numPages && total < MAX_PER_REFERENCE; number++) {
    const page = await pdf.getPage(number)
    const content = await page.getTextContent()
    let line = ''
    const lines: string[] = []
    for (const part of content.items) {
      if (!('str' in part)) continue
      line += part.str
      if (part.hasEOL) { lines.push(line); line = '' }
    }
    if (line) lines.push(line)
    const text = lines.join('\n').replace(/[ \t]+\n/g, '\n').trim()
    pages.push(`--- Page ${number} ---\n${text}`)
    total += text.length
  }
  await pdf.destroy()
  if (!pages.some(page => page.replace(/^--- Page \d+ ---\n?/, '').trim())) throw new Error('This PDF has no readable text (it may be scanned pictures).')
  return pages.join('\n\n')
}

async function blobText(blob: Blob, kind: ReferenceKind, name: string) {
  if (kind === 'pdf') return pdfText(blob)
  if (kind === 'text') return blob.text()
  const office = await import('./drive/office')
  const { htmlToMarkdown } = await import('./drive/sanitize')
  const buffer = await blob.arrayBuffer()
  if (kind === 'word') return htmlToMarkdown(await office.docxToHtml(buffer))
  if (kind === 'excel') return workbookText(office.xlsxToWorkbook(buffer))
  if (kind === 'powerpoint') return studioText(await office.pptxToStudio(buffer, name))
  throw new Error('Spyda AI cannot read this kind of file yet.')
}

async function fileText(item: ReferenceItem) {
  const blob = item.driveId ? await readFileBlob(item.driveId) : null
  if (!blob) throw new Error('The file could not be opened.')
  return blobText(blob, item.kind, item.name)
}

async function pictureReference(blob: Blob, name: string): Promise<Reference> {
  const { prepareImage } = await import('./chat')
  const prepared = await prepareImage(new File([blob], name, { type: blob.type || 'image/png' }), PICTURE_EDGE, 0.85)
  return { name, kind: 'image', text: '', image: prepared.dataUrl }
}

function finish(name: string, kind: ReferenceKind, raw: string): Reference {
  const text = raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (!text) return { name, kind, text: '', error: 'It is empty.' }
  const truncated = text.length > MAX_PER_REFERENCE
  return { name, kind, text: truncated ? text.slice(0, MAX_PER_REFERENCE) : text, ...(truncated ? { truncated } : {}) }
}

/** Files from the device larger than this are not read. */
export const MAX_DEVICE_FILE_BYTES = 30 * 1024 * 1024
/** What the device file picker offers besides pictures. */
export const DOCUMENT_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,.pdf,.docx,.pptx,.xlsx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.xml,application/pdf,text/plain,text/markdown,text/csv'

/** The text of a file picked from the device, ready for Spyda AI. */
export async function readDeviceFile(file: File): Promise<Reference> {
  const kind = fileKind(file.name, file.type)
  const name = file.name
  if (!kind) return { name, kind: 'text', text: '', error: 'Spyda AI can use pictures and PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx) and text files.' }
  if (file.size > MAX_DEVICE_FILE_BYTES) return { name, kind, text: '', error: 'It is larger than 30 MB.' }
  try {
    if (kind === 'image') return await pictureReference(file, name)
    return finish(name, kind, await blobText(file, kind, name))
  } catch (error) {
    return { name, kind, text: '', error: error instanceof Error ? error.message : 'It could not be read.' }
  }
}

/** The text of one item, ready for Spyda AI. */
export async function readReference(item: ReferenceItem): Promise<Reference> {
  try {
    let text: string
    if (item.kind === 'doc') {
      const { htmlToMarkdown } = await import('./drive/sanitize')
      text = htmlToMarkdown(await readDocHtml(item.driveId!))
    } else if (item.kind === 'sheet') {
      const book = await readSheetData<import('./drive/sheet-engine').Workbook>(item.driveId!)
      text = book?.sheets?.length ? await workbookText(book) : ''
    } else if (item.kind === 'slides' || item.kind === 'ebook') {
      await studioReady()
      const doc = item.studioId ? readStudioDoc(item.studioId) : null
      if (!doc) throw new Error('The ebook or slides could not be found.')
      text = studioText(doc)
    } else if (item.kind === 'image') {
      const blob = item.driveId ? await readFileBlob(item.driveId) : null
      if (!blob) throw new Error('The picture could not be opened.')
      return await pictureReference(blob, item.name)
    } else {
      text = await fileText(item)
    }
    return finish(item.name, item.kind, text)
  } catch (error) {
    return { name: item.name, kind: item.kind, text: '', error: error instanceof Error ? error.message : 'It could not be read.' }
  }
}

/** Reads everything the text mentions, keeping the total within what one request can carry. */
export async function referencesIn(text: string, attached: Reference[] = []): Promise<Reference[]> {
  if (text.includes('@')) await studioReady()
  const mentioned = text.includes('@') ? findMentions(text, listReferenceItems()) : []
  const read = [...(await Promise.all(mentioned.map(readReference))), ...attached]
  if (!read.length) return []
  let room = MAX_ALL_REFERENCES
  return read.slice(0, 8).map(reference => {
    if (reference.text.length <= room) { room -= reference.text.length; return reference }
    const cut = { ...reference, text: reference.text.slice(0, Math.max(0, room)), truncated: true }
    room = 0
    return cut
  })
}
