import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }))
import { captureReferral, clearReferral, fetchMyReferral, inviteLink, pendingReferral, readCode } from './referral'
import { supabase } from './supabase'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
})
beforeEach(() => store.clear())

describe('refer a friend', () => {
  it('reads the code back out of the link it makes', () => {
    captureReferral(new URL(inviteLink('AB12CD34', 'https://example.test')).search)
    expect(pendingReferral()).toBe('AB12CD34')
    clearReferral()
    expect(pendingReferral()).toBeNull()
  })
  it('ignores anything that is not a code, and keeps the earlier one', () => {
    captureReferral('?ref=ab12cd34')
    captureReferral('?ref=<script>')
    captureReferral('')
    expect(pendingReferral()).toBe('AB12CD34')
    expect(readCode({})).toBeNull()
  })
  it('forgets the invite after 30 days', () => {
    captureReferral('?ref=AB12CD34', 0)
    expect(pendingReferral(29 * 864e5)).toBe('AB12CD34')
    expect(pendingReferral(31 * 864e5)).toBeNull()
  })
  it('shows nothing until the database script has been run', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: { message: 'missing' } } as never)
    expect(await fetchMyReferral()).toBeNull()
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: [{ code: 'AB12CD34', joined: 2, waiting: 1, earned: 200, reward: 100 }], error: null } as never)
    expect(await fetchMyReferral()).toEqual({ code: 'AB12CD34', joined: 2, waiting: 1, earned: 200, reward: 100 })
  })
})
