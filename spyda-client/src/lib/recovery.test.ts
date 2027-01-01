import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLink } from './recovery'

/** Just enough of a browser page, opened at this address. */
function openPage(path: string, hash: string) {
  const kept = new Map<string, string>()
  const page = {
    location: { pathname: path, hash },
    history: {
      state: null,
      replaceState: (_state: unknown, _title: string, url: string) => {
        const [pathname, rest] = url.split('#')
        page.location = { pathname, hash: rest ? `#${rest}` : '' }
      },
    },
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => { kept.set(key, value) },
      removeItem: (key: string) => { kept.delete(key) },
    },
  }
  vi.stubGlobal('window', page)
  vi.resetModules()
  return page
}

describe('links from emails', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('tells a password reset from other links', () => {
    expect(readLink('#access_token=a&refresh_token=b&type=recovery')).toBe('recovery')
    expect(readLink('#access_token=a&type=signup')).toBeNull()
    expect(readLink('#type=recovery')).toBeNull()
    expect(readLink('#error=access_denied&error_code=otp_expired&error_description=x')).toBe('expired')
    expect(readLink('#pricing')).toBeNull()
  })

  it('takes a reset that opened on the home page to the sign-in page, until it is finished', async () => {
    const page = openPage('/', '#access_token=a&type=recovery')
    const recovery = await import('./recovery')
    // The token stays in the address for the client to sign in with.
    expect(page.location).toEqual({ pathname: '/auth', hash: '#access_token=a&type=recovery' })
    expect(recovery.recoveryPending()).toBe(true)
    // A refresh, with the address already cleared, still asks for the new password.
    page.location = { pathname: '/auth', hash: '' }
    vi.resetModules()
    const refreshed = await import('./recovery')
    expect(refreshed.recoveryPending()).toBe(true)
    refreshed.finishRecovery()
    expect(refreshed.recoveryPending()).toBe(false)
  })

  it('takes a dead link to the sign-in page and drops the error from the address', async () => {
    const page = openPage('/', '#error=access_denied&error_code=otp_expired')
    const recovery = await import('./recovery')
    expect(page.location).toEqual({ pathname: '/auth', hash: '' })
    expect(recovery.linkExpired()).toBe(true)
    expect(recovery.recoveryPending()).toBe(false)
  })

  it('leaves every other page alone', async () => {
    const page = openPage('/', '#pricing')
    const recovery = await import('./recovery')
    expect(page.location).toEqual({ pathname: '/', hash: '#pricing' })
    expect(recovery.recoveryPending()).toBe(false)
  })
})
