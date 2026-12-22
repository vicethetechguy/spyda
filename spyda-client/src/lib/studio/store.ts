import { createStore, del, entries, get, set, type UseStore } from 'idb-keyval'
import type { StudioDoc } from './model'
import { noteDeleted } from '../sync/deletions'

/**
 * Where ebooks and presentations are kept.
 *
 * They used to share localStorage (about 5 MB for the whole app) with every
 * flyer and draft. Once that filled up each save failed without a word and the
 * work was gone on leaving. Now each document is its own record in IndexedDB,
 * which holds hundreds of megabytes, with a copy in memory so every screen can
 * still read it at once (after `studioReady`). A failed save is reported, never
 * hidden, and a document being left is also noted in localStorage until its
 * record is written, in case the page closes first.
 */

const LEGACY_KEY = 'spyda.studio.v1'
const LEAVING_PREFIX = 'spyda.studio.leaving.'
export const STUDIO_UPDATED_EVENT = 'spyda-studio-updated'

export type SaveState = 'saved' | 'saving' | 'error'

const docs = new Map<string, StudioDoc>()
const states = new Map<string, SaveState>()
const waiting = new Set<string>()
const writing = new Map<string, Promise<void>>()
let loaded = false
let readable = true
let ready: Promise<void> | null = null

const hasStorage = () => typeof window !== 'undefined'
let docStore: UseStore | null = null
let chatStore: UseStore | null = null
const store = () => (docStore ??= createStore('spyda-studio', 'docs'))
const chats = () => (chatStore ??= createStore('spyda-studio-chat', 'chats'))

const isDoc = (value: unknown): value is StudioDoc => {
  const doc = value as StudioDoc | null
  return Boolean(doc && typeof doc.id === 'string' && Array.isArray(doc.pages))
}
const newer = (a: StudioDoc, b: StudioDoc | undefined) => !b || String(a.updatedAt) > String(b.updatedAt)
const announce = (id: string, remote = false) => {
  if (hasStorage()) window.dispatchEvent(new CustomEvent(STUDIO_UPDATED_EVENT, { detail: { id, remote } }))
}

/* ── other tabs ────────────────────────────────────────────────────── */

let channel: BroadcastChannel | null = null
function otherTabs() {
  if (channel || typeof BroadcastChannel === 'undefined') return channel
  channel = new BroadcastChannel('spyda-studio')
  channel.onmessage = event => {
    const { doc, deleted } = event.data ?? {}
    if (isDoc(doc) && newer(doc, docs.get(doc.id))) { docs.set(doc.id, doc); announce(doc.id, true) }
    if (typeof deleted === 'string' && docs.delete(deleted)) announce(deleted, true)
  }
  return channel
}

/* ── loading ───────────────────────────────────────────────────────── */

function legacyDocs(): StudioDoc[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(LEGACY_KEY) || '[]')
    return Array.isArray(list) ? list.filter(isDoc) : []
  } catch { return [] }
}

function leavingDocs(): StudioDoc[] {
  const out: StudioDoc[] = []
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(LEAVING_PREFIX)) continue
      try { const doc = JSON.parse(window.localStorage.getItem(key) || 'null'); if (isDoc(doc)) out.push(doc) } catch { /* a cut-off note */ }
    }
  } catch { /* storage off */ }
  return out
}

async function load() {
  if (!hasStorage()) { loaded = true; return }
  otherTabs()
  const kept = new Map<string, StudioDoc>()
  try {
    for (const [, doc] of await entries<string, StudioDoc>(store())) if (isDoc(doc)) kept.set(doc.id, doc)
  } catch (error) {
    readable = false
    console.warn('Spyda could not read the saved ebooks and slides.', error)
  }
  // Documents from before, and any a closing page left behind, move in when they are newer.
  const moving = [...legacyDocs(), ...leavingDocs()]
  const fresh = new Set<string>()
  for (const doc of moving) if (newer(doc, kept.get(doc.id))) { kept.set(doc.id, doc); fresh.add(doc.id) }
  // Anything saved while loading is newer still.
  for (const [id, doc] of kept) if (newer(doc, docs.get(id))) docs.set(id, doc)
  loaded = true
  if (moving.length && readable) {
    try {
      for (const id of fresh) await set(id, docs.get(id), store())
      // Only once they are safely in the new place, so the small storage gets its room back.
      window.localStorage.removeItem(LEGACY_KEY)
      for (const doc of moving) window.localStorage.removeItem(LEAVING_PREFIX + doc.id)
    } catch (error) { console.warn('Spyda could not move the older ebooks and slides yet.', error) }
  }
  announce('')
}

/** Resolves once saved documents can be read. Read nothing before it. */
export function studioReady() {
  return (ready ??= load())
}
export const studioLoaded = () => loaded
/** False when the browser refused to open its storage: what is in memory is not everything. */
export const studioReadable = () => readable

/* ── reading ───────────────────────────────────────────────────────── */

export function readDocs(): StudioDoc[] {
  return [...docs.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

export function readDoc(id: string) {
  return docs.get(id) ?? null
}

/* ── saving ────────────────────────────────────────────────────────── */

function setState(id: string, state: SaveState) {
  if (states.get(id) === state) return
  states.set(id, state)
  announce(id)
}
export const saveState = (id: string): SaveState => states.get(id) ?? 'saved'

async function drain(id: string) {
  while (waiting.has(id)) {
    waiting.delete(id)
    const doc = docs.get(id)
    if (!doc) break
    try {
      await set(id, doc, store())
      otherTabs()?.postMessage({ doc })
      if (!waiting.has(id)) {
        try { window.localStorage.removeItem(LEAVING_PREFIX + id) } catch { /* storage off */ }
        setState(id, 'saved')
      }
    } catch (error) {
      console.warn('Spyda could not save this document.', error)
      setState(id, 'error')
      throw error
    }
  }
}

/** Keeps the document (at once in memory, then on the device) and returns it. */
export function saveDoc(doc: StudioDoc): StudioDoc {
  // Always later than the version before it, even within one millisecond, so the newest one wins.
  const before = Date.parse(docs.get(doc.id)?.updatedAt ?? '') || 0
  const next = { ...doc, updatedAt: new Date(Math.max(Date.now(), before + 1)).toISOString() }
  docs.set(next.id, next)
  if (!hasStorage()) return next
  void askToKeep()
  waiting.add(next.id)
  setState(next.id, 'saving')
  if (!writing.has(next.id)) {
    const work = drain(next.id).finally(() => writing.delete(next.id))
    work.catch(() => undefined)
    writing.set(next.id, work)
  }
  return next
}

/** A version from the account: kept exactly as it is, dates included. */
export async function putSyncedDoc(doc: StudioDoc) {
  await writing.get(doc.id)?.catch(() => undefined)
  docs.set(doc.id, doc)
  await set(doc.id, doc, store())
  states.set(doc.id, 'saved')
  otherTabs()?.postMessage({ doc })
  announce(doc.id, true)
}

/** Resolves when the newest version is on the device; rejects when it could not be written. */
export async function docSaved(id: string) {
  await writing.get(id)
  if (saveState(id) === 'error') throw new Error('Your browser would not save this document.')
}

/** For a page that may be closing: also leaves a note that survives if the record is cut off. */
export function saveLeaving(doc: StudioDoc) {
  const next = saveDoc(doc)
  try { window.localStorage.setItem(LEAVING_PREFIX + next.id, JSON.stringify(next)) } catch { /* full: the record is on its way */ }
  return next
}

export function deleteDoc(id: string) {
  if (docs.has(id)) { noteDeleted('studio', id); noteDeleted('drive', `studio:${id}`) }
  docs.delete(id)
  states.delete(id)
  waiting.delete(id)
  if (!hasStorage()) return
  try { window.localStorage.removeItem(LEAVING_PREFIX + id) } catch { /* storage off */ }
  // After any write in progress, so it cannot come back.
  void (writing.get(id) ?? Promise.resolve()).catch(() => undefined)
    .then(() => (docs.has(id) ? undefined : Promise.all([del(id, store()), del(id, chats())])))
    .catch(error => console.warn('Spyda could not delete this document.', error))
  otherTabs()?.postMessage({ deleted: id })
  announce(id)
}

/** Asks the browser not to clear Spyda's files when the disk runs low (Firefox would show a prompt, so not there). */
let asked = false
async function askToKeep() {
  if (asked) return
  asked = true
  try { if (!/firefox/i.test(navigator.userAgent)) await navigator.storage?.persist?.() } catch { /* not offered */ }
}

/* ── the Spyda AI chat of each document ────────────────────────────── */

export async function readChat<T>(id: string): Promise<T | null> {
  if (!hasStorage()) return null
  return (await get<T>(id, chats()).catch(() => undefined)) ?? null
}
export async function writeChat(id: string, chat: unknown) {
  if (hasStorage()) await set(id, chat, chats()).catch(error => console.warn('Spyda could not save this chat.', error))
}
