import { createStore, del, entries, set, type UseStore } from 'idb-keyval'
import { noteDeleted } from './sync/deletions'

/**
 * The saved designs that the library, Canvas and the editor all read.
 *
 * Each design is its own record in IndexedDB, with a copy in memory so every
 * screen can read it at once (pages wait for `projectsReady`, see
 * route-preload.ts). They used to share about 5 MB of localStorage with the
 * rest of Spyda and only the newest 24 were kept. Layer pixels never go here:
 * an `asset:` reference points into the asset store instead.
 */

const LEGACY_KEY = 'spyda.savedProjects.v1'
const LEAVING_PREFIX = 'spyda.project.leaving.'
export const PROJECTS_UPDATED_EVENT = 'spyda-projects-updated'
export const MAX_PROJECTS = 1000

export type StoredProject = {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  referencePreview?: string | null
  generatedImage?: string | null
  breakdown?: unknown
  [key: string]: unknown
}

/** Newest addition first, as the library lists them. */
let projects: StoredProject[] = []
let ready: Promise<void> | null = null
/** False when the browser would not open its storage: what is in memory is not everything. */
let readable = true
const unwritten = new Set<string>()
let writing: Promise<void> | null = null

let database: UseStore | null = null
const hasDatabase = () => typeof indexedDB !== 'undefined'
const store = () => (database ??= createStore('spyda-projects', 'projects'))
const isProject = (value: unknown): value is StoredProject => Boolean(value && typeof (value as StoredProject).id === 'string')
const time = (project: StoredProject) => Date.parse(project.updatedAt || project.createdAt) || 0
const announce = () => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PROJECTS_UPDATED_EVENT)) }

let channel: BroadcastChannel | null = null
function otherTabs() {
  if (channel || typeof BroadcastChannel === 'undefined') return channel
  channel = new BroadcastChannel('spyda-projects')
  channel.onmessage = event => {
    const { project, deleted } = event.data ?? {}
    if (isProject(project)) put(project)
    if (typeof deleted === 'string') projects = projects.filter(item => item.id !== deleted)
    announce()
  }
  return channel
}

/** In place, or at the front when it is new. */
function put(project: StoredProject) {
  projects = projects.some(item => item.id === project.id)
    ? projects.map(item => (item.id === project.id ? project : item))
    : [project, ...projects]
}

/* ── loading ───────────────────────────────────────────────────────── */

function parsed(key: string): unknown {
  try { return JSON.parse(window.localStorage.getItem(key) || 'null') } catch { return null }
}

async function load() {
  if (typeof window === 'undefined' || !hasDatabase()) return
  otherTabs()
  const kept = new Map<string, StoredProject>()
  try {
    for (const [, project] of await entries<string, StoredProject>(store())) if (isProject(project)) kept.set(project.id, project)
  } catch (error) {
    readable = false
    console.warn('Spyda could not read the saved designs.', error)
  }
  // Designs from before, and any a closing page left behind, move in when they are newer.
  const legacy = parsed(LEGACY_KEY)
  const notes = Object.keys(window.localStorage).filter(key => key.startsWith(LEAVING_PREFIX))
  const moving = [...(Array.isArray(legacy) ? legacy : []), ...notes.map(parsed)].filter(isProject)
  const fresh = new Set<string>()
  for (const project of moving) {
    const current = kept.get(project.id)
    if (!current || time(project) > time(current)) { kept.set(project.id, project); fresh.add(project.id) }
  }
  // Anything saved while loading is newer still.
  for (const project of projects) kept.set(project.id, project)
  projects = [...kept.values()].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
  if (readable) {
    try {
      for (const id of fresh) await set(id, kept.get(id), store())
      // Only once they are safely in the new place, so the small storage gets its room back.
      window.localStorage.removeItem(LEGACY_KEY)
      notes.forEach(key => window.localStorage.removeItem(key))
    } catch (error) { console.warn('Spyda could not move the older designs yet.', error) }
  }
  window.addEventListener('pagehide', leaving)
  announce()
}

/** Resolves once saved designs can be read. */
export const projectsReady = () => (ready ??= load())
export const projectsReadable = () => readable

/* ── saving ────────────────────────────────────────────────────────── */

async function drain() {
  while (unwritten.size) {
    const id = unwritten.values().next().value as string
    unwritten.delete(id)
    const project = projects.find(item => item.id === id)
    try {
      if (project) { await set(id, project, store()); otherTabs()?.postMessage({ project }) }
      else { await del(id, store()); otherTabs()?.postMessage({ deleted: id }) }
    } catch (error) { console.warn('Spyda could not save this design.', error) }
  }
}

function keep(id: string) {
  announce()
  if (typeof window === 'undefined' || !hasDatabase()) return
  unwritten.add(id)
  writing ??= Promise.resolve().then(drain).finally(() => { writing = null })
}

/** A page that closes before the write lands leaves a note, picked up on the next visit. */
function leaving() {
  for (const id of unwritten) {
    const project = projects.find(item => item.id === id)
    try { if (project) window.localStorage.setItem(LEAVING_PREFIX + id, JSON.stringify(project)) } catch { /* full: the write may still land */ }
  }
}

/** Resolves when everything saved so far is on the device. */
export async function projectsSaved() { while (writing) await writing }

/* ── the list ──────────────────────────────────────────────────────── */

export function readProjects(): StoredProject[] {
  return projects
}

export function readProject(id: string): StoredProject | null {
  return projects.find(project => project.id === id) ?? null
}

/** Replaces a project in place, or puts a new one at the front. */
export function saveProject(project: StoredProject) {
  put(project)
  keep(project.id)
}

/** Removes a project here and, when signed in, from the account. */
export function deleteProject(id: string) {
  if (!readProject(id)) return
  projects = projects.filter(project => project.id !== id)
  noteDeleted('flyer', id)
  keep(id)
}

/** Merges fields into an existing project, keeping everything else intact. */
export function patchProject(id: string, updates: Partial<StoredProject>): StoredProject | null {
  const target = readProject(id)
  if (!target) return null
  const merged: StoredProject = { ...target, ...updates, id, updatedAt: new Date(Math.max(Date.now(), time(target) + 1)).toISOString() }
  saveProject(merged)
  return merged
}
