import { createStore, del, entries, set } from 'idb-keyval'
import { PROJECTS_UPDATED_EVENT, projectsReady, projectsSaved } from '../project-store'
import { DRIVE_UPDATED_EVENT } from '../drive/store'
import { STUDIO_UPDATED_EVENT, studioReady } from '../studio/store'
import { VIDEO_PROJECTS_EVENT, listVideoProjects } from '../video/video-projects'
import { adapters } from './adapters'
import { NotSetUp, accountCloud } from './cloud'
import { SYNC_CHANGED_EVENT, loadDeleted, noteDeleted } from './deletions'
import { CloudDown, SyncEngine, takeOffDevice, type Base, type Memory } from './engine'
import { setFileSource } from './source'
import { setStatus } from './status'

/** Runs the sync while someone is signed in: on opening Spyda, after changes, on coming back to it, and every minute. */

const store = createStore('spyda-sync', 'agreed')
const memory: Memory = {
  load: async () => new Map(await entries<string, Base>(store)),
  set: (key, base) => set(key, base, store),
  delete: key => del(key, store),
}

const AFTER_CHANGE = 4000
const EVERY = 60_000
const CHANGES = [PROJECTS_UPDATED_EVENT, DRIVE_UPDATED_EVENT, STUDIO_UPDATED_EVENT, VIDEO_PROJECTS_EVENT, SYNC_CHANGED_EVENT]

type Running = { user: string; engine: SyncEngine; stop: () => void }
let running: Running | null = null
let working: Promise<void> | null = null
let again = false

/** One tab at a time, so two open tabs never send the same change twice. */
const alone = <T,>(work: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request('spyda-sync', work) as Promise<T> : work()

async function pass(current: Running) {
  setStatus({ state: 'syncing' })
  try {
    const result = await alone(() => current.engine.pass((done, total) => { if (running === current) setStatus({ state: 'syncing', done, total }) }))
    if (running === current) setStatus({ state: result.failed ? 'partly' : 'synced', at: Date.now(), tooBig: result.tooBig, newer: result.newer, copies: result.copies })
  } catch (error) {
    if (running !== current) return
    if (error instanceof NotSetUp) { current.stop(); running = null; setFileSource(null); setStatus({ state: 'off' }); return }
    if (!(error instanceof CloudDown)) console.warn('Spyda could not sync.', error)
    setStatus({ state: 'offline' })
  }
}

/** Syncs now, and once more when something changed meanwhile. */
export function syncNow(): Promise<void> {
  if (!running) return Promise.resolve()
  if (working) { again = true; return working }
  working = (async () => {
    do { again = false; if (running) await pass(running) } while (again && running)
  })().finally(() => { working = null })
  return working
}

const ready = () => Promise.all([projectsReady(), studioReady(), loadDeleted()])

export async function startSync(user: string) {
  if (running?.user === user) return
  stopSync()
  let timer = 0
  let last = 0
  // Ones pulled in announce themselves too; the extra pass finds nothing to do.
  const changed = () => { window.clearTimeout(timer); timer = window.setTimeout(run, AFTER_CHANGE) }
  const run = () => { last = Date.now(); void syncNow() }
  const back = () => { if (document.visibilityState === 'visible' && Date.now() - last > 10_000) run() }
  // The video list has no delete event of its own.
  let videos = new Set(listVideoProjects().map(item => item.id))
  const videosChanged = () => {
    const next = new Set(listVideoProjects().map(item => item.id))
    const gone = [...videos].filter(id => !next.has(id))
    // People delete one at a time. Several gone at once is a list that could not be read, not a wish.
    if (gone.length === 1) noteDeleted('video', gone[0])
    videos = next
  }
  const every = window.setInterval(back, EVERY)
  const cloud = accountCloud(user)
  const current: Running = {
    user,
    engine: new SyncEngine(user, cloud, memory, adapters),
    stop: () => {
      window.clearTimeout(timer)
      window.clearInterval(every)
      CHANGES.forEach(name => window.removeEventListener(name, changed))
      window.removeEventListener(VIDEO_PROJECTS_EVENT, videosChanged)
      window.removeEventListener('focus', back)
      window.removeEventListener('online', run)
      document.removeEventListener('visibilitychange', back)
    },
  }
  running = current
  setFileSource(name => cloud.getFile(name))
  await ready()
  // Someone else used this device before: their projects go from it once they are safely in their account.
  await alone(async () => {
    const others = new Set([...(await memory.load()).values()].map(base => base.owner).filter(owner => owner !== user))
    for (const owner of others) await takeOffDevice(owner, memory, adapters)
  }).catch(error => console.warn('Spyda could not clear the last account from this device.', error))
  if (running !== current) return
  CHANGES.forEach(name => window.addEventListener(name, changed))
  window.addEventListener(VIDEO_PROJECTS_EVENT, videosChanged)
  window.addEventListener('focus', back)
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', back)
  run()
}

export function stopSync() {
  running?.stop()
  running = null
  setFileSource(null)
  setStatus({ state: 'off' })
}

/** Before signing out: sends what is new, then takes the account's projects off this device. */
export async function leaveDevice() {
  const current = running
  if (!current) return
  current.stop()
  await syncNow()
  if (!running) return
  stopSync()
  await alone(() => takeOffDevice(current.user, memory, adapters))
  await projectsSaved()
}

