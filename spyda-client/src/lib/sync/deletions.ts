import { createStore, del, entries, set, type UseStore } from 'idb-keyval'

/**
 * What the person deleted on this device and the account still has to hear
 * about. A project that is merely missing here (storage cleared, a new
 * device) is never taken for a deleted one: only these notes delete.
 */

export type SyncKind = 'flyer' | 'studio' | 'drive' | 'video'
export const SYNC_CHANGED_EVENT = 'spyda-sync-changed'

const notes = new Set<string>()
let database: UseStore | null = null
const store = () => (database ??= createStore('spyda-sync-deleted', 'deleted'))
const usable = () => typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
export const syncKey = (kind: SyncKind, id: string) => `${kind}:${id}`

let quiet = false
/** Takes something off this device without telling the account it was deleted. */
export function quietly<T>(remove: () => T): T {
  quiet = true
  try { return remove() } finally { quiet = false }
}

export function noteDeleted(kind: SyncKind, id: string) {
  if (quiet) return
  const key = syncKey(kind, id)
  notes.add(key)
  if (!usable()) return
  void set(key, Date.now(), store()).catch(() => undefined)
  window.dispatchEvent(new CustomEvent(SYNC_CHANGED_EVENT))
}

export async function loadDeleted() {
  if (usable()) for (const [key] of await entries<string, number>(store()).catch(() => [])) notes.add(key)
}
export const wasDeleted = (key: string) => notes.has(key)
export async function clearDeleted(key: string) {
  if (!notes.delete(key) || !usable()) return
  await del(key, store()).catch(() => undefined)
}
