import { useSyncExternalStore } from 'react'

/** What the sync is doing, for the screens. Kept apart from the sync itself, which loads after signing in. */
export type SyncStatus = {
  state: 'off' | 'syncing' | 'synced' | 'partly' | 'offline'
  done?: number
  total?: number
  /** When everything was last the same in the account. */
  at?: number
  /** Projects with a file that is too large to send. */
  tooBig?: number
  /** Open on this screen and newer in the account ("studio:doc-1"). */
  newer?: string[]
  copies?: number
}

let status: SyncStatus = { state: 'off' }
const listeners = new Set<() => void>()

export function setStatus(next: SyncStatus) {
  // What the last pass found stays known while the next one runs.
  status = next.state === 'off' ? next : { ...status, done: undefined, total: undefined, ...next }
  listeners.forEach(listener => listener())
}

export const useSyncStatus = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => status)
