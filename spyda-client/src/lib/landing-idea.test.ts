import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearLandingIdea, readLandingIdea, saveLandingIdea } from './landing-idea'

describe('the idea typed on the landing page', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('waits until it is used, then is gone', () => {
    saveLandingIdea('  A flyer for my shop  ')
    expect(readLandingIdea()).toBe('A flyer for my shop')
    clearLandingIdea()
    expect(readLandingIdea()).toBe('')
  })

  it('is forgotten after a day, and nothing blank is kept', () => {
    vi.useFakeTimers()
    saveLandingIdea('A poster')
    vi.advanceTimersByTime(25 * 60 * 60 * 1000)
    expect(readLandingIdea()).toBe('')
    clearLandingIdea()
    saveLandingIdea('   ')
    expect(readLandingIdea()).toBe('')
  })
})
