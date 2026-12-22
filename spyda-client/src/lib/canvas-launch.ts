import { blankBreakdown, CANVAS_PRESETS, type CanvasPreset } from './editor-objects'
import { deleteProject, patchProject, readProjects, saveProject, type StoredProject } from './project-store'

/**
 * Opening Canvas mode goes straight to a canvas: the most recent design that
 * has layers, or a new blank one. Creating other sizes lives behind the
 * canvas's + Create button.
 */

function newProjectId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? `spyda-${crypto.randomUUID()}`
    : `spyda-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** The most recently edited design that can open in the canvas. */
export function latestCanvasProjectId(): string | null {
  const projects = readProjects()
    .filter(project => Boolean(project.breakdown))
    .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt))
  return projects[0]?.id ?? null
}

/** Saves a new blank design and returns its id. */
export function createBlankCanvasProject(preset: CanvasPreset = CANVAS_PRESETS[0]): string {
  const id = newProjectId()
  const now = new Date().toISOString()
  saveProject({
    id,
    name: `Untitled ${preset.name.toLowerCase()}`,
    createdAt: now,
    updatedAt: now,
    referencePreview: null,
    generatedImage: null,
    breakdown: blankBreakdown(preset),
  })
  return id
}

/** Where the Canvas mode button goes: the latest design, or a fresh blank canvas. */
export function canvasModePath() {
  return `/editor/${encodeURIComponent(latestCanvasProjectId() ?? createBlankCanvasProject())}`
}

/**
 * Pages: a design can have several pages of the same size, side by side as
 * tabs. Each page is its own saved project that shares a `pageGroup` with the
 * first one, so it saves, exports and undoes on its own.
 */
export function designPages(projectId: string): StoredProject[] {
  const projects = readProjects()
  const current = projects.find(project => project.id === projectId)
  if (!current) return []
  const group = typeof current.pageGroup === 'string' ? current.pageGroup : null
  if (!group) return [current]
  return projects
    .filter(project => project.pageGroup === group)
    .sort((a, b) => Number(a.pageNumber ?? 1) - Number(b.pageNumber ?? 1))
}

/**
 * Deletes one page of a design and numbers the rest 1, 2, 3… again (renaming
 * pages that still carry their automatic "· Page n" name). Returns the page to
 * open next, or null when `projectId` is the design's only page, which is
 * never deleted here.
 */
export function deleteDesignPage(projectId: string): string | null {
  const pages = designPages(projectId)
  if (pages.length < 2) return null
  const index = pages.findIndex(page => page.id === projectId)
  if (index < 0) return null
  const base = pages[0].name.replace(/ · Page \d+$/, '')
  deleteProject(projectId)
  const rest = pages.filter(page => page.id !== projectId)
  rest.forEach((page, position) => {
    const number = position + 1
    const automatic = page.name === base || / · Page \d+$/.test(page.name)
    const name = automatic ? (number === 1 ? base : `${base} · Page ${number}`) : page.name
    if (Number(page.pageNumber ?? 1) !== number || name !== page.name) patchProject(page.id, { pageNumber: number, name })
  })
  return rest[Math.max(0, index - 1)].id
}

/** Adds a blank page of the same size to the design `projectId` belongs to, and returns its id. */
export function addDesignPage(projectId: string, size: { width: number; height: number }): string | null {
  const current = readProjects().find(project => project.id === projectId)
  if (!current) return null
  const group = typeof current.pageGroup === 'string' ? current.pageGroup : current.id
  if (current.pageGroup !== group) patchProject(current.id, { pageGroup: group, pageNumber: 1 })
  const pages = readProjects().filter(project => project.pageGroup === group)
  const nextNumber = Math.max(1, ...pages.map(page => Number(page.pageNumber ?? 1))) + 1
  const id = newProjectId()
  const now = new Date().toISOString()
  const baseName = current.name.replace(/ · Page \d+$/, '')
  saveProject({
    id,
    name: `${baseName} · Page ${nextNumber}`,
    createdAt: now,
    updatedAt: now,
    referencePreview: null,
    generatedImage: null,
    breakdown: blankBreakdown({ id: 'page', name: 'Page', detail: '', width: Math.round(size.width), height: Math.round(size.height) }),
    pageGroup: group,
    pageNumber: nextNumber,
  })
  return id
}

/** The design's own name, without the "· Page n" its later pages carry. */
export function designBaseName(name: string) {
  return name.replace(/ · Page \d+$/, '')
}

/** Names a design, and every page of it with it. False when nothing was typed or the browser couldn't store it. */
export function renameDesign(projectId: string, typed: string): boolean {
  const name = typed.replace(/\s+/g, ' ').trim().slice(0, 80)
  const pages = designPages(projectId)
  if (!name || !pages.length) return false
  for (const page of pages) {
    const number = Number(page.pageNumber ?? 1)
    const next = number === 1 ? name : `${name} · Page ${number}`
    if (page.name !== next) patchProject(page.id, { name: next })
  }
  return designBaseName(designPages(projectId).find(page => page.id === projectId)?.name ?? '') === name
}

/** A design's name as a file name: as typed, minus the characters Windows and macOS refuse. */
export function designFileName(name: string, fallback: string) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100) || fallback
}
