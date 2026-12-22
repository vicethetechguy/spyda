import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Stand-ins for the browser: IndexedDB as maps that outlive a reload, and a small localStorage. */
const disk = vi.hoisted(() => ({ stores: new Map<string, Map<string, unknown>>(), fail: false }))
vi.mock('idb-keyval', () => {
  const of = (name: string) => { if (!disk.stores.has(name)) disk.stores.set(name, new Map()); return disk.stores.get(name)! }
  const check = () => { if (disk.fail) throw new Error('QuotaExceededError') }
  return {
    createStore: (name: string) => name,
    get: async (key: string, store: string) => of(store).get(key),
    set: async (key: string, value: unknown, store: string) => { check(); of(store).set(key, structuredClone(value)) },
    del: async (key: string, store: string) => { of(store).delete(key) },
    entries: async (store: string) => [...of(store).entries()],
  }
})

let local: Record<string, string> = {}
let room = Infinity
const storage = new Proxy({} as Record<string, string>, { ownKeys: () => Object.keys(local), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }), get: (_t, key) => ({
  getItem: (name: string) => local[name] ?? null,
  setItem: (name: string, value: string) => { if (value.length > room) throw new Error('QuotaExceededError'); local[name] = value },
  removeItem: (name: string) => { delete local[name] },
} as any)[key] })

const doc = (id: string, title = id, updatedAt = '2026-01-01T00:00:00.000Z') => ({ id, title, kind: 'presentation', size: { id: 'w', name: 'W', width: 1920, height: 1080 }, pages: [{ id: 'p', elements: [] }], createdAt: updatedAt, updatedAt }) as any
/** A fresh page load. */
const open = async () => { vi.resetModules(); const store = await import('./store'); await store.studioReady(); return store }

beforeEach(() => {
  disk.stores.clear(); disk.fail = false; local = {}; room = Infinity
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: storage }))
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('Ebooks and slides are kept', () => {
  it('saves and is there after a reload, with no room in the small storage', async () => {
    room = 10
    const store = await open()
    store.saveDoc(doc('a', 'My deck'))
    await store.docSaved('a')
    expect((await open()).readDoc('a')?.title).toBe('My deck')
  })

  it('writes the newest of several quick changes', async () => {
    const store = await open()
    for (const title of ['one', 'two', 'three']) store.saveDoc(doc('a', title))
    expect(store.saveState('a')).toBe('saving')
    await store.docSaved('a')
    expect(store.saveState('a')).toBe('saved')
    expect((await open()).readDoc('a')?.title).toBe('three')
  })

  it('moves work from the old storage, then frees that storage', async () => {
    local['spyda.studio.v1'] = JSON.stringify([doc('old', 'From before')])
    expect((await open()).readDoc('old')?.title).toBe('From before')
    expect(local['spyda.studio.v1']).toBeUndefined()
    expect((await open()).readDoc('old')?.title).toBe('From before')
  })

  it('leaves old work where it is when it cannot be moved yet', async () => {
    local['spyda.studio.v1'] = JSON.stringify([doc('old')])
    disk.fail = true
    expect((await open()).readDoc('old')).not.toBeNull()
    expect(local['spyda.studio.v1']).toBeDefined()
  })

  it('recovers what a closing page left behind', async () => {
    const store = await open()
    store.saveDoc(doc('a', 'Saved')); await store.docSaved('a')
    disk.fail = true
    store.saveLeaving(doc('a', 'Last words'))
    await store.docSaved('a').catch(() => undefined)
    disk.fail = false
    expect((await open()).readDoc('a')?.title).toBe('Last words')
  })

  it('says so when a save fails, and recovers on the next one', async () => {
    const store = await open()
    disk.fail = true
    store.saveDoc(doc('a'))
    await expect(store.docSaved('a')).rejects.toThrow()
    expect(store.saveState('a')).toBe('error')
    disk.fail = false
    store.saveDoc(doc('a')); await store.docSaved('a')
    expect(store.saveState('a')).toBe('saved')
  })

  it('a deleted document stays deleted, even mid-save', async () => {
    const store = await open()
    store.saveDoc(doc('a'))
    store.deleteDoc('a')
    await new Promise(done => setTimeout(done, 5))
    expect((await open()).readDocs()).toEqual([])
  })
})
