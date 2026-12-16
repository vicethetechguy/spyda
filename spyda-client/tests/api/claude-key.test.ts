import { describe, expect, it } from 'vitest'

const { setBillingDb } = await import('../../api/_billing.js')
const { claudeKeyFrom, withClaudeFee } = await import('../../api/_claude.js')

const KEY = 'sk-ant-api03-' + 'a'.repeat(40)
const withKey = { headers: { 'x-spyda-anthropic-key': KEY } }
const noKey = { headers: {} }

/** A stand-in wallet with the migration's prices: 'claude-key' 10, 'motion' 50, 'video-cut' 30. */
function fakeDb(balance: number) {
  const state = { balance, modes: [] as string[], refunds: 0 }
  const prices: Record<string, number> = { 'claude-key': 10, motion: 50, 'video-cut': 30 }
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'reserve_generation_credits') {
        const mode = String(args.p_model_mode)
        state.modes.push(mode)
        const amount = prices[mode]
        if (state.balance < amount) return { data: null, error: { code: 'P0001', message: 'Not enough Spyda credits for this generation.' } }
        state.balance -= amount
        return { data: [{ charge_id: `charge-${state.modes.length}`, credits_charged: amount, tokens_awarded: 0, wallet_balance: state.balance }], error: null }
      }
      if (fn === 'refund_generation_credits') {
        state.refunds += 1
        state.balance += 10
        return { data: [{ refunded: true }], error: null }
      }
      return { data: null, error: { message: `unexpected rpc ${fn}` } }
    },
  }
  return { db, state }
}

describe("Claude on the person's own key", () => {
  it('only accepts keys shaped like Anthropic keys', () => {
    expect(claudeKeyFrom(withKey)).toBe(KEY)
    expect(claudeKeyFrom({ headers: { 'x-spyda-anthropic-key': 'sk-openai-123' } })).toBe('')
    expect(claudeKeyFrom(noKey)).toBe('')
  })

  it('charges the 10-credit fee instead of the normal price', async () => {
    const { db, state } = fakeDb(100)
    setBillingDb(db)
    const { charge } = await withClaudeFee(withKey, 'user-1', 'motion', async () => 'ok')
    expect(state.modes).toEqual(['claude-key'])
    expect(charge?.creditsCharged).toBe(10)
    expect(state.balance).toBe(90)
  })

  it('still runs on their key when the wallet cannot cover the fee', async () => {
    const { db, state } = fakeDb(3)
    setBillingDb(db)
    const { result, charge } = await withClaudeFee(withKey, 'user-1', 'video-cut', async () => 'plan')
    expect(result).toBe('plan')
    expect(charge).toBeNull()
    expect(state.balance).toBe(3)
  })

  it('refunds the fee when Claude fails', async () => {
    const { db, state } = fakeDb(100)
    setBillingDb(db)
    await expect(withClaudeFee(withKey, 'user-1', 'motion', async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(state.refunds).toBe(1)
    expect(state.balance).toBe(100)
  })

  it("uses Spyda's key and the normal price without a key, and needs the credits", async () => {
    const { db, state } = fakeDb(100)
    setBillingDb(db)
    const { charge } = await withClaudeFee(noKey, 'user-1', 'motion', async () => 'ok')
    expect(state.modes).toEqual(['motion'])
    expect(charge?.creditsCharged).toBe(50)

    const poor = fakeDb(5)
    setBillingDb(poor.db)
    await expect(withClaudeFee(noKey, 'user-1', 'motion', async () => 'ok')).rejects.toMatchObject({ status: 402 })
  })
})

describe('what a Claude call costs', async () => {
  const { claudeCostUsd } = await import('../../api/_claude-usage.js')
  it('prices tokens at Claude Opus 5.5 rates', () => {
    // 10,000 read ($0.04) + 20,000 written ($0.40) + 5,000 cached ($0.025) + 8,000 from cache ($0.0016)
    expect(claudeCostUsd('claude-opus-5-5', { input_tokens: 10_000, output_tokens: 20_000, cache_creation_input_tokens: 5_000, cache_read_input_tokens: 8_000 })).toBeCloseTo(0.4666, 6)
    expect(claudeCostUsd('claude-opus-5-5', {})).toBe(0)
  })
})
