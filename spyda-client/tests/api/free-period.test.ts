import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FREE_AI_PER_DAY, FREE_UNTIL, creditLabel, isFreePeriod, setFreeClock } from '../../src/lib/free-period.js'
import { refundGenerationCredits, reserveGenerationCredits, setBillingDb, withGenerationCharge, withMotionStageCharge } from '../../api/_billing.js'
import { reserveStudioCredits } from '../../api/_studio-build.js'

const rpc = vi.fn()

type Row = Record<string, any>
/** Enough of Supabase's table calls for the free path, on plain arrays. */
function tables(rows: Record<string, Row[]>) {
  let next = 1
  return (name: string) => {
    let mode = 'select', added: Row | null = null
    const tests: Array<(row: Row) => boolean> = []
    const run = () => {
      const all = rows[name] ??= []
      if (mode === 'insert') { all.push(added = { id: `id-${next++}`, status: 'active', created_at: new Date().toISOString(), ...added }); return [added] }
      const hit = all.filter(row => tests.every(test => test(row)))
      if (mode === 'delete') rows[name] = all.filter(row => !hit.includes(row))
      return hit
    }
    const one = async () => ({ data: run()[0] ?? null, error: null })
    const query: any = {
      select: () => query, insert: (row: Row) => { mode = 'insert'; added = row; return query }, delete: () => { mode = 'delete'; return query },
      eq: (key: string, value: unknown) => { tests.push(row => row[key] === value); return query },
      like: (key: string, value: string) => { tests.push(row => String(row[key]).startsWith(value.replace('%', ''))); return query },
      gte: (key: string, value: string) => { tests.push(row => row[key] >= value); return query },
      maybeSingle: one, single: one,
      then: (done: any, failed: any) => Promise.resolve({ data: run(), error: null }).then(done, failed),
    }
    return query
  }
}

let rows: Record<string, Row[]>
beforeEach(() => {
  rows = { profiles: [{ id: 'u', wallet_balance: 0 }, { id: 'v', wallet_balance: 40 }], generation_charges: [], motion_pipeline_runs: [] }
  rpc.mockReset()
  setBillingDb({ from: tables(rows), rpc } as any)
  setFreeClock(() => FREE_UNTIL - 1)
})
afterAll(() => { setBillingDb(null); setFreeClock(() => FREE_UNTIL) })

const motion = (stage: any, run = async () => 'ok') => withMotionStageCharge('u', 'motion-abcd', stage, run)

describe('the Christmas gift', () => {
  it('ends by itself at midnight after January 1 in Lagos', () => {
    expect(new Date(FREE_UNTIL).toISOString()).toBe('2027-01-01T23:00:00.000Z')
    expect([isFreePeriod(), creditLabel(700)]).toEqual([true, 'Free'])
    setFreeClock(() => FREE_UNTIL)
    expect([isFreePeriod(), creditLabel(1500)]).toEqual([false, '1,500 credits'])
  })
  it('lets an empty wallet use AI, takes nothing and awards nothing', async () => {
    const { charge } = await withGenerationCharge('u', 'openai', false, async () => 'picture')
    expect(charge).toMatchObject({ creditsCharged: 0, tokensAwarded: 0, walletBalance: 0 })
    expect((await reserveGenerationCredits('v', 'magic-ultra', false)).walletBalance).toBe(40)
    expect((await reserveStudioCredits('v', 'claude-expert', 3)).creditsCharged).toBe(0)
    expect(rpc).not.toHaveBeenCalled()
    // Settled rows: a refund by the database can never pay them out.
    expect(rows.generation_charges.map(row => [row.amount, row.status])).toEqual([[30, 'refunded'], [700, 'refunded'], [255, 'refunded']])
  })
  it('knows every price the app sells', async () => {
    for (const mode of ['motion', 'video-cut', 'video-assist', 'magic-claude', 'magic-gpt', 'magic-repair', 'openai-astra', 'groq', 'claude-key']) await reserveGenerationCredits('u', mode, false)
    await expect(reserveGenerationCredits('u', 'nonsense', false)).rejects.toMatchObject({ status: 400 })
  })
  it('stops one account at the daily limit, not the others, and reopens a day later', async () => {
    rows.generation_charges.push({ user_id: 'u', model_mode: 'free:motion', amount: FREE_AI_PER_DAY - 20, created_at: new Date().toISOString() })
    await reserveGenerationCredits('u', 'groq', false)
    await expect(reserveGenerationCredits('u', 'groq', false)).rejects.toMatchObject({ status: 429 })
    await reserveGenerationCredits('v', 'groq', false)
    await reserveGenerationCredits('u', 'openai', true) // their own key costs Spyda nothing
    for (const row of rows.generation_charges) row.created_at = new Date(Date.now() - 90_000_000).toISOString()
    await reserveGenerationCredits('u', 'groq', false)
  })
  it('does not count work that failed', async () => {
    await expect(withGenerationCharge('u', 'openai', false, async () => { throw new Error('broken') })).rejects.toThrow('broken')
    expect(rows.generation_charges).toEqual([])
    expect(await refundGenerationCredits('')).toBe(false)
    expect(rpc).not.toHaveBeenCalled()
  })
  it('keeps the motion review gate and writes runs down', async () => {
    await expect(motion('production')).rejects.toMatchObject({ status: 409 })
    for (const stage of ['direction', 'storyboard', 'spec']) await motion(stage)
    expect((await motion('production')).charge).toMatchObject({ creditsCharged: 0, freeReworks: 2 })
    expect((await motion('production')).charge.freeReworks).toBe(1)
    await expect(motion('qc', async () => { throw new Error('broken') })).rejects.toThrow('broken')
    expect(rows.motion_pipeline_runs.map(row => row.stage)).toEqual(['direction', 'storyboard', 'spec', 'production', 'production'])
  })
  it('charges through the database again when it is over', async () => {
    setFreeClock(() => FREE_UNTIL)
    rpc.mockResolvedValue({ data: [{ charge_id: 'c1', wallet_balance: 5, credits_charged: 30 }], error: null })
    expect((await reserveGenerationCredits('u', 'openai', false)).creditsCharged).toBe(30)
    expect(rpc).toHaveBeenLastCalledWith('reserve_generation_credits', { p_user_id: 'u', p_model_mode: 'openai', p_byok: false })
    expect(rows.generation_charges).toEqual([])
  })
})
