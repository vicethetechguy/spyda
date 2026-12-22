// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudDown } from './engine'

const account = vi.hoisted(() => ({ ready: false, asked: 0 }))
vi.mock('./adapters', () => ({ adapters: [] }))
vi.mock('idb-keyval', () => ({ createStore: () => ({}), entries: async () => [], set: async () => undefined, del: async () => undefined }))
vi.mock('../project-store', () => ({ PROJECTS_UPDATED_EVENT: 'p', projectsReady: async () => undefined, projectsSaved: async () => undefined }))
vi.mock('../drive/store', () => ({ DRIVE_UPDATED_EVENT: 'd' }))
vi.mock('../studio/store', () => ({ STUDIO_UPDATED_EVENT: 's', studioReady: async () => undefined }))
vi.mock('../video/video-projects', () => ({ VIDEO_PROJECTS_EVENT: 'v', listVideoProjects: () => [] }))
vi.mock('./cloud', () => ({
  accountCloud: () => ({ list: async () => { account.asked += 1; if (!account.ready) throw new CloudDown('no table yet'); return [] }, getFile: async () => null }),
}))
const states: string[] = []
vi.mock('./status', () => ({ setStatus: (next: { state: string }) => { states.push(next.state) } }))

describe('running the sync', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('document', page)
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval }))
    vi.stubGlobal('navigator', {})
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('keeps trying in a page opened before the account was set up, without a reload', async () => {
    const { startSync, stopSync } = await import('./index')
    await startSync('me')
    await vi.advanceTimersByTimeAsync(100)
    expect(states.at(-1)).toBe('offline')
    account.ready = true
    await vi.advanceTimersByTimeAsync(61_000)
    expect(account.asked).toBe(2)
    expect(states.at(-1)).toBe('synced')
    stopSync()
  })
})
