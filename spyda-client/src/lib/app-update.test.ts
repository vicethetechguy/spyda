import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { findUpdate } from './app-update'

const page = (hash: string) => `<script type="module" crossorigin src="/assets/index-${hash}.js"></script>`
const live = (body: string, ok = true) => vi.stubGlobal('fetch', async () => ({ ok, text: async () => body }))
vi.stubGlobal('document', { scripts: [{ src: 'https://example.com/other.js' }, { src: 'https://example.com/assets/index-Old_1-a.js' }] })

describe('Finding a new version', () => {
  it('reports a newer build, and nothing when this one is current', async () => {
    live(page('New-2'))
    expect(await findUpdate()).toBe('/assets/index-New-2.js')
    live(page('Old_1-a'))
    expect(await findUpdate()).toBeNull()
  })

  it('stays quiet for error pages and when offline', async () => {
    live(page('New-2'), false)
    expect(await findUpdate()).toBeNull()
    live('<h1>Sign in to the wifi</h1>')
    expect(await findUpdate()).toBeNull()
    vi.stubGlobal('fetch', async () => { throw new TypeError('offline') })
    expect(await findUpdate()).toBeNull()
  })
})

describe('Service worker', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('leaves the version check to the network and still serves files from its cache', () => {
    const handlers: Record<string, (event: unknown) => void> = {}
    const self = { location: { origin: 'https://example.com' }, addEventListener: (name: string, run: (event: unknown) => void) => { handlers[name] = run } }
    const caches = { match: async () => 'cached' }
    new Function('self', 'caches', readFileSync('public/sw.js', 'utf8'))(self, caches)
    const answered = (request: object) => {
      const respondWith = vi.fn()
      handlers.fetch({ request: { method: 'GET', mode: 'cors', cache: 'default', ...request }, respondWith })
      return respondWith.mock.calls.length > 0
    }
    expect(answered({ url: 'https://example.com/', cache: 'no-store' })).toBe(false)
    expect(answered({ url: 'https://example.com/assets/a.js' })).toBe(true)
  })
})
