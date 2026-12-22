/**
 * Spyda Drive: the file list behind Drive, Docs, Sheets and Slides.
 *
 * The index (names, folders, stars, trash) is small JSON in localStorage so
 * every screen can read it synchronously. Contents are bigger and live in
 * IndexedDB: a Doc's HTML, a Sheet's workbook, an uploaded file's bytes.
 * Slides and ebooks are Studio documents; the Drive item only points at one.
 */
import { createStore, del, get, set } from 'idb-keyval'
import { noteDeleted } from '../sync/deletions'
import { fetchFromAccount } from '../sync/source'
import { deleteDoc as deleteStudioDoc, readDoc as readStudioDoc, readDocs as readStudioDocs, saveDoc as saveStudioDoc, newStudioId, studioLoaded, studioReadable } from '../studio/model'

export type DriveKind = 'folder' | 'doc' | 'sheet' | 'slides' | 'ebook' | 'file'

export type DriveItem = {
  id: string
  kind: DriveKind
  name: string
  parentId: string | null
  starred: boolean
  trashedAt: string | null
  createdAt: string
  updatedAt: string
  openedAt?: string | null
  /** Bytes, for uploaded files (and an estimate for Docs and Sheets). */
  size?: number
  mime?: string
  /** Studio document behind Slides and ebooks. */
  studioId?: string
  /** A few lines of text for the card preview (Docs). */
  preview?: string
  /** The top-left corner of the first sheet, for the card preview (Sheets). */
  grid?: string[][]
}

export const DRIVE_KEY = 'spyda.drive.v1'
export const DRIVE_UPDATED_EVENT = 'spyda-drive-updated'
/** Trashed items are deleted for good after this many days. */
export const TRASH_DAYS = 30

const contents = createStore('spyda-drive', 'contents')

export const newDriveId = (prefix = 'd') => newStudioId(prefix)

const now = () => new Date().toISOString()

/** The list as it should be while localStorage is too full to keep it: ebooks and slides are saved elsewhere, so they must still be listed. */
let unwritten: DriveItem[] | null = null

export function readDrive(): DriveItem[] {
  if (typeof window === 'undefined') return []
  if (unwritten) return unwritten
  try {
    const raw = window.localStorage.getItem(DRIVE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(item => item && typeof item.id === 'string' && typeof item.kind === 'string') : []
  } catch {
    return []
  }
}

function writeDrive(items: DriveItem[]) {
  window.localStorage.setItem(DRIVE_KEY, JSON.stringify(items))
  unwritten = null
  window.dispatchEvent(new CustomEvent(DRIVE_UPDATED_EVENT))
}

export function getItem(id: string) {
  return readDrive().find(item => item.id === id) ?? null
}

export function addItem(fields: Partial<DriveItem> & Pick<DriveItem, 'kind' | 'name'>): DriveItem {
  const stamp = now()
  const item: DriveItem = { id: newDriveId(fields.kind === 'folder' ? 'fld' : fields.kind), parentId: null, starred: false, trashedAt: null, createdAt: stamp, updatedAt: stamp, openedAt: null, ...fields }
  writeDrive([item, ...readDrive()])
  return item
}

export function updateItem(id: string, patch: Partial<DriveItem>, touch = true) {
  let updated: DriveItem | null = null
  const items = readDrive().map(item => {
    if (item.id !== id) return item
    updated = { ...item, ...patch, id, ...(touch ? { updatedAt: now() } : {}) }
    return updated
  })
  if (!updated) return null
  writeDrive(items)
  const result = updated as DriveItem
  // Slides and ebooks keep their Studio title in step with the Drive name.
  if (patch.name && result.studioId) {
    const doc = readStudioDoc(result.studioId)
    if (doc && doc.title !== patch.name) saveStudioDoc({ ...doc, title: patch.name })
  }
  return result
}

export function markOpened(id: string) {
  updateItem(id, { openedAt: now() }, false)
}

/** Every item inside a folder, at any depth. */
export function descendants(items: DriveItem[], folderId: string) {
  const out: DriveItem[] = []
  const walk = (parent: string) => {
    for (const item of items) {
      if (item.parentId === parent) { out.push(item); if (item.kind === 'folder') walk(item.id) }
    }
  }
  walk(folderId)
  return out
}

/** The folder chain from the root down to (and including) a folder. */
export function pathTo(items: DriveItem[], folderId: string | null) {
  const chain: DriveItem[] = []
  const seen = new Set<string>()
  let current = folderId ? items.find(item => item.id === folderId) ?? null : null
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    chain.unshift(current)
    current = current.parentId ? items.find(item => item.id === current!.parentId) ?? null : null
  }
  return chain
}

export function trashItems(ids: string[]) {
  const stamp = now()
  const set = new Set(ids)
  writeDrive(readDrive().map(item => (set.has(item.id) ? { ...item, trashedAt: stamp } : item)))
}

export function restoreItems(ids: string[]) {
  const items = readDrive()
  const set = new Set(ids)
  writeDrive(items.map(item => {
    if (!set.has(item.id)) return item
    // A file whose folder is gone (or still in the trash) comes back to My Drive.
    const parent = item.parentId ? items.find(other => other.id === item.parentId) : null
    const parentId = parent && !parent.trashedAt ? parent.id : parent && set.has(parent.id) ? parent.id : null
    return { ...item, trashedAt: null, parentId }
  }))
}

async function dropContents(item: DriveItem) {
  if (item.kind === 'doc') await del(`doc:${item.id}`, contents)
  if (item.kind === 'sheet') await del(`sheet:${item.id}`, contents)
  if (item.kind === 'file') await del(`file:${item.id}`, contents)
  if (item.studioId) deleteStudioDoc(item.studioId)
}

/** Deletes items (and everything inside folders) for good. */
export async function deleteForever(ids: string[]) {
  const items = readDrive()
  const doomed = new Set<string>()
  for (const id of ids) {
    doomed.add(id)
    for (const child of descendants(items, id)) doomed.add(child.id)
  }
  writeDrive(items.filter(item => !doomed.has(item.id)))
  for (const item of items) if (doomed.has(item.id)) noteDeleted('drive', driveItemKey(item))
  for (const item of items) if (doomed.has(item.id)) await dropContents(item).catch(() => undefined)
}

/** Empties trash items older than TRASH_DAYS. */
export async function purgeOldTrash() {
  const cutoff = Date.now() - TRASH_DAYS * 86_400_000
  const old = readDrive().filter(item => item.trashedAt && Date.parse(item.trashedAt) < cutoff).map(item => item.id)
  if (old.length) await deleteForever(old)
}

export function moveItems(ids: string[], parentId: string | null) {
  const items = readDrive()
  const blocked = new Set<string>()
  // A folder cannot move into itself or one of its own subfolders.
  if (parentId) for (const id of ids) { if (id === parentId || descendants(items, id).some(child => child.id === parentId)) blocked.add(id) }
  const set = new Set(ids.filter(id => !blocked.has(id)))
  writeDrive(items.map(item => (set.has(item.id) ? { ...item, parentId, updatedAt: now() } : item)))
  return set.size
}

/* ── contents ──────────────────────────────────────────────────────── */

export async function readDocHtml(id: string) {
  return (await get<string>(`doc:${id}`, contents)) ?? ''
}

export async function writeDocHtml(id: string, html: string) {
  await set(`doc:${id}`, html, contents)
}

export async function readSheetData<T>(id: string) {
  return (await get<T>(`sheet:${id}`, contents)) ?? null
}

export async function writeSheetData<T>(id: string, data: T) {
  await set(`sheet:${id}`, data, contents)
}

export async function readFileBlob(id: string) {
  const here = await readLocalFile(id)
  if (here) return here
  const sent = await fetchFromAccount(`drive-${id}`)
  if (sent) await writeFileBlob(id, sent).catch(error => console.warn('Spyda could not keep a file on this device.', error))
  return sent
}

/** The file as this device has it. */
export async function readLocalFile(id: string) {
  return (await get<Blob>(`file:${id}`, contents)) ?? null
}
export const dropDriveFile = (id: string) => del(`file:${id}`, contents)

/* ── the person's account (lib/sync) ───────────────────────────────── */

/** One name on every device: the entry for an ebook or deck is made separately on each. */
export const driveItemKey = (item: DriveItem) => (item.studioId ? `studio:${item.studioId}` : item.id)

/** A Doc's HTML or a Sheet's workbook; other files travel on their own. */
export type DriveContent = unknown
export async function readDriveContent(item: DriveItem): Promise<DriveContent> {
  return item.kind === 'doc' ? readDocHtml(item.id) : item.kind === 'sheet' ? readSheetData(item.id) : null
}

/** Puts an item from the account in the list, exactly as it is there. False when its ebook or deck has not arrived. */
export async function putSyncedItem(item: DriveItem, content: DriveContent) {
  if (item.studioId && !readStudioDoc(item.studioId)) return false
  if (item.kind === 'doc') await writeDocHtml(item.id, String(content ?? ''))
  if (item.kind === 'sheet') await writeSheetData(item.id, content)
  const items = readDrive()
  const current = items.find(entry => driveItemKey(entry) === driveItemKey(item))
  const next = current ? { ...item, id: current.id, openedAt: current.openedAt } : item
  writeDrive(current ? items.map(entry => (entry === current ? next : entry)) : [next, ...items])
  return true
}

/** Deleted on another device. */
export async function removeSyncedItem(key: string) {
  const item = readDrive().find(entry => driveItemKey(entry) === key)
  if (!item) return
  writeDrive(readDrive().filter(entry => entry.id !== item.id))
  // Its ebook or deck is a project of its own.
  if (!item.studioId) await dropContents(item)
}

export async function writeFileBlob(id: string, blob: Blob) {
  await set(`file:${id}`, blob, contents)
}

/* ── creating ──────────────────────────────────────────────────────── */

export function createFolder(name: string, parentId: string | null) {
  return addItem({ kind: 'folder', name: name.trim() || 'Untitled folder', parentId })
}

export async function createDoc(name: string, parentId: string | null, html = '') {
  const item = addItem({ kind: 'doc', name: name || 'Untitled document', parentId, size: html.length, preview: textPreview(html) })
  await writeDocHtml(item.id, html)
  return item
}

export async function createSheet<T>(name: string, parentId: string | null, data: T, grid?: string[][]) {
  const item = addItem({ kind: 'sheet', name: name || 'Untitled spreadsheet', parentId, size: JSON.stringify(data).length, grid })
  await writeSheetData(item.id, data)
  return item
}

export async function createFile(file: File | Blob, name: string, parentId: string | null) {
  const item = addItem({ kind: 'file', name, parentId, size: file.size, mime: file.type || guessMime(name) })
  await writeFileBlob(item.id, file)
  return item
}

/** Links a Studio document (already saved) into Drive. */
export function addStudioItem(studioId: string, parentId: string | null) {
  const doc = readStudioDoc(studioId)
  if (!doc) return null
  return addItem({ kind: doc.kind === 'ebook' ? 'ebook' : 'slides', name: doc.title, parentId, studioId, createdAt: doc.createdAt, updatedAt: doc.updatedAt })
}

/**
 * Studio documents made outside Drive show up in My Drive, Drive names follow
 * Studio titles, and items whose Studio document was deleted there go away.
 */
export function syncStudio() {
  // Before the documents are read, every one of them would look deleted.
  if (!studioLoaded() || !studioReadable()) return
  const items = readDrive()
  const docs = readStudioDocs()
  const byId = new Map(docs.map(doc => [doc.id, doc]))
  const linked = new Set(items.map(item => item.studioId).filter(Boolean) as string[])
  let changed = false
  const next: DriveItem[] = []
  for (const item of items) {
    if (!item.studioId) { next.push(item); continue }
    const doc = byId.get(item.studioId)
    if (!doc) { changed = true; continue }
    if (doc.title !== item.name || doc.updatedAt !== item.updatedAt) { changed = true; next.push({ ...item, name: doc.title, updatedAt: doc.updatedAt > item.updatedAt ? doc.updatedAt : item.updatedAt }) } else next.push(item)
  }
  for (const doc of docs) {
    if (linked.has(doc.id)) continue
    changed = true
    next.push({ id: `studio-${doc.id}`, kind: doc.kind === 'ebook' ? 'ebook' : 'slides', name: doc.title, parentId: null, starred: false, trashedAt: null, createdAt: doc.createdAt, updatedAt: doc.updatedAt, openedAt: null, studioId: doc.id })
  }
  if (!changed && !unwritten) return
  try { writeDrive(next) } catch (error) {
    console.warn('This browser is full, so Spyda Drive could not keep its list.', error)
    unwritten = next
    if (changed) window.dispatchEvent(new CustomEvent(DRIVE_UPDATED_EVENT))
  }
}

/** A copy next to the original, named "Copy of …". */
export async function copyItem(id: string) {
  const item = getItem(id)
  if (!item || item.kind === 'folder') return null
  const name = `Copy of ${item.name}`
  if (item.kind === 'doc') return createDoc(name, item.parentId, await readDocHtml(item.id))
  if (item.kind === 'sheet') return createSheet(name, item.parentId, await readSheetData(item.id), item.grid)
  if (item.kind === 'file') { const blob = await readFileBlob(item.id); return blob ? createFile(blob, name, item.parentId) : null }
  if (item.studioId) {
    const doc = readStudioDoc(item.studioId)
    if (!doc) return null
    const copy = saveStudioDoc({ ...structuredClone(doc), id: newStudioId('doc'), title: name, createdAt: now() })
    return addStudioItem(copy.id, item.parentId)
  }
  return null
}

/* ── helpers ───────────────────────────────────────────────────────── */

export function textPreview(html: string) {
  if (!html) return ''
  const text = html
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/div|\/tr|\/blockquote)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  return text.split('\n').map(line => line.trim()).filter(Boolean).join('\n').slice(0, 400)
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
  txt: 'text/plain', md: 'text/markdown', json: 'application/json', csv: 'text/csv', zip: 'application/zip', html: 'text/html',
}

export function extension(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name)
  return match ? match[1].toLowerCase() : ''
}

export function guessMime(name: string) {
  return MIME[extension(name)] ?? 'application/octet-stream'
}

export function formatSize(bytes?: number) {
  if (bytes == null) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function kindLabel(item: Pick<DriveItem, 'kind' | 'mime' | 'name'>) {
  switch (item.kind) {
    case 'folder': return 'Folder'
    case 'doc': return 'Spyda Docs'
    case 'sheet': return 'Spyda Sheets'
    case 'slides': return 'Spyda Slides'
    case 'ebook': return 'Ebook'
    default: {
      const mime = item.mime ?? ''
      if (mime === 'application/pdf') return 'PDF'
      if (mime.startsWith('image/')) return 'Image'
      if (mime.startsWith('video/')) return 'Video'
      if (mime.startsWith('audio/')) return 'Audio'
      const ext = extension(item.name)
      return ext ? `${ext.toUpperCase()} file` : 'File'
    }
  }
}

/** Where an item opens. Files open in Drive's own preview, so they have none. */
export function editorPath(item: DriveItem) {
  if (item.kind === 'doc') return `/docs/${item.id}`
  if (item.kind === 'sheet') return `/sheets/${item.id}`
  if (item.studioId) return `/studio/${item.studioId}?from=drive`
  return null
}
