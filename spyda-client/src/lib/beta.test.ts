import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }))
import { DEFAULT_PROGRAM, betaInviteLink, betaJoinPending, captureBetaCode, clearBetaCode, endBetaSignUp, featureKey, joinBeta, pendingBetaCode, rankName, startBetaSignUp } from './beta'
import { supabase } from './supabase'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
})
beforeEach(() => { store.clear(); vi.useRealTimers() })

describe('beta program', () => {
  it('promises what the database pays', () => {
    const sql = readFileSync('supabase/migrations/20270104000000_beta_program.sql', 'utf8')
    expect(sql).toContain(`values (1, ${DEFAULT_PROGRAM.phases[0].credits}, true)`)
    expect(sql).toContain(`as $$ select ${DEFAULT_PROGRAM.referral} $$`)
    expect(DEFAULT_PROGRAM.phases).toHaveLength(4)
  })
  it('keeps the invite through sign-up', () => {
    captureBetaCode(new URL(betaInviteLink('AB12CD34', 'https://example.test')).search)
    captureBetaCode('?join=1')
    expect(pendingBetaCode()).toBe('AB12CD34')
    clearBetaCode()
    expect(pendingBetaCode()).toBeNull()
  })
  it('brings a new account back to the beta page for a day', () => {
    vi.useFakeTimers({ now: 0 })
    expect(betaJoinPending()).toBe(false)
    startBetaSignUp()
    vi.setSystemTime(23 * 3_600_000)
    expect(betaJoinPending()).toBe(true)
    vi.setSystemTime(25 * 3_600_000)
    expect(betaJoinPending()).toBe(false)
    startBetaSignUp(); endBetaSignUp()
    expect(betaJoinPending()).toBe(false)
  })
  it('says so plainly while the database script has not been run', async () => {
    vi.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: { message: 'Could not find the function public.join_beta' } } as never)
    await expect(joinBeta('ada', 'video', null)).rejects.toThrow('not switched on yet')
  })
  it('names ranks and features', () => {
    expect([rankName(null), rankName('senior')]).toEqual(['Not ranked yet', 'Senior Tester'])
    expect(featureKey('  3D Mockups, v2! ')).toBe('3d-mockups-v2')
  })
})
