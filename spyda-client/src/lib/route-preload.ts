import { projectsReady } from './project-store'

/**
 * Page code, downloaded on demand. One map serves both the router and the
 * navigation, so pointing at a link can start its download early.
 */
/** These read the saved designs as they open. */
const withProjects = <T,>(load: () => Promise<T>) => Promise.all([load(), projectsReady()]).then(([page]) => page)

export const pages = {
  workspace: () => withProjects(() => import('../pages/Workspace')),
  auth: () => import('../pages/Auth'),
  beta: () => import('../pages/Beta'),
  admin: () => import('../pages/Admin'),
  notifications: () => import('../pages/Notifications'),
  editor: () => withProjects(() => import('../pages/Editor')),
  shared: () => withProjects(() => import('../pages/Shared')),
  newCanvas: () => withProjects(() => import('../pages/NewCanvas')),
  canvas: () => withProjects(() => import('../pages/CanvasHome')),
  motion: () => import('../pages/MotionPipeline'),
  video: () => withProjects(() => import('../pages/VideoEditor')),
  studio: () => import('../pages/Studio'),
  drive: () => import('../pages/Drive'),
  docs: () => import('../pages/DocsEditor'),
  sheets: () => import('../pages/SheetsEditor'),
}

export type PageName = keyof typeof pages

/** Starts a page's download without waiting for it. A failure is left for the real visit to report. */
export function preloadPage(name: PageName) {
  void pages[name]().catch(() => undefined)
}

/* ── How many pages are downloading right now, for the progress line ── */

let pending = 0
const listeners = new Set<() => void>()
// Told in a microtask: a lazy page starts loading in the middle of a render.
const announce = () => queueMicrotask(() => listeners.forEach(listener => listener()))

export function trackPage<T>(load: () => Promise<T>): Promise<T> {
  pending += 1
  announce()
  return load().finally(() => { pending -= 1; announce() })
}

export const pagesPending = {
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
  get: () => pending > 0,
}
