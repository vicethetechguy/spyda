import { beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny in-memory window: the project list lives in localStorage.
const store = new Map<string, string>()
vi.stubGlobal('window', {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
  },
  dispatchEvent: () => true,
})
vi.stubGlobal('CustomEvent', class { type: string; constructor(type: string) { this.type = type } })

const { addDesignPage, deleteDesignPage, designFileName, designPages, renameDesign } = await import('./canvas-launch')
const { deleteProject, readProjects, saveProject } = await import('./project-store')

describe('Deleting an artboard', () => {
  beforeEach(() => {
    store.clear()
    readProjects().forEach(project => deleteProject(project.id))
    saveProject({ id: 'first', name: 'Flyer', createdAt: '', updatedAt: '', breakdown: {} })
  })

  it('removes the page, renumbers the rest and opens the one before it', () => {
    const second = addDesignPage('first', { width: 1080, height: 1350 })!
    const third = addDesignPage('first', { width: 1080, height: 1350 })!
    expect(designPages('first').map(page => page.name)).toEqual(['Flyer', 'Flyer · Page 2', 'Flyer · Page 3'])

    expect(deleteDesignPage(second)).toBe('first')
    const pages = designPages('first')
    expect(pages.map(page => page.id)).toEqual(['first', third])
    expect(pages.map(page => [page.name, page.pageNumber])).toEqual([['Flyer', 1], ['Flyer · Page 2', 2]])
  })

  it('opens the new first page when the first is deleted', () => {
    const second = addDesignPage('first', { width: 1080, height: 1350 })!
    expect(deleteDesignPage('first')).toBe(second)
    expect(designPages(second).map(page => page.name)).toEqual(['Flyer'])
  })

  it('never deletes the only page', () => {
    expect(deleteDesignPage('first')).toBeNull()
    expect(designPages('first')).toHaveLength(1)
  })
})

describe('Naming a design', () => {
  beforeEach(() => {
    store.clear()
    readProjects().forEach(project => deleteProject(project.id))
    saveProject({ id: 'first', name: 'Untitled instagram post', createdAt: '', updatedAt: '', breakdown: {} })
  })

  it('names every page, from whichever page is open', () => {
    const second = addDesignPage('first', { width: 1080, height: 1350 })!
    expect(renameDesign(second, '  Praise   Night ')).toBe(true)
    expect(designPages('first').map(page => page.name)).toEqual(['Praise Night', 'Praise Night · Page 2'])
  })

  it('keeps the old name when nothing is typed', () => {
    expect(renameDesign('first', '   ')).toBe(false)
    expect(designPages('first')[0].name).toBe('Untitled instagram post')
  })

  it('downloads under the name as typed, without characters a computer refuses', () => {
    expect(designFileName('YCM Praise Night 5/12: "Live"', 'spyda-design')).toBe('YCM Praise Night 5 12 Live')
    expect(designFileName('???', 'spyda-design')).toBe('spyda-design')
  })
})
