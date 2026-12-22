import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAGIC_PRICES, magicPrice } from '../../src/core/layer-plan.js'

const { claude, gpt } = vi.hoisted(() => ({ claude: vi.fn(), gpt: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: claude } } }))
vi.mock('../../api/_utils.js', () => ({ analyzeDesignWithOpenAI: gpt, requestOpenAiImageEdit: vi.fn(), analyzeDesign: vi.fn() }))
vi.mock('../../api/_claude-usage.js', () => ({ recordClaudeUsage: vi.fn() }))
vi.mock('../../api/_ocr_service.js', () => ({ runOcr: vi.fn() }))
const { setBillingDb } = await import('../../api/_billing.js')
const analyze = (await import('../../api/analyze.js')).default

const sql = readFileSync('supabase/migrations/20261229000000_magic_layers_prices.sql', 'utf8')
const dbPrice = (mode: string) => Number(sql.match(new RegExp(`p_model_mode = '${mode}' then (\\d+)`))?.[1])
const layers = [{ kind: 'image', x: 30, y: 30, width: 20, height: 30, name: 'Cup' }]
const fromClaude = { content: [{ type: 'text', text: JSON.stringify({ layers }) }] }

let balance = 0
let migrated = true
async function split(body: object, token = 'good') {
  let status = 0, json: any
  const res = { status(code: number) { status = code; return this }, json(value: unknown) { json = value; return this } }
  await analyze({ method: 'POST', headers: { authorization: `Bearer ${token}` }, body: { action: 'magic-plan', base64Image: 'data:image/jpeg;base64,AAAA', ...body } }, res)
  return { status, json }
}

beforeEach(() => {
  balance = 1000
  migrated = true
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  vi.stubEnv('OPENAI_API_KEY', 'test')
  let taken = 0
  setBillingDb({
    auth: { getUser: async jwt => ({ data: { user: jwt === 'good' ? { id: 'user' } : null }, error: null }) },
    rpc: async (fn, args) => {
      if (fn === 'refund_generation_credits') { balance += taken; taken = 0; return { data: [{ refunded: true }], error: null } }
      const amount = migrated ? dbPrice(String(args.p_model_mode)) : NaN
      if (!amount) return { data: null, error: { code: '22023', message: 'Unknown generation model.' } }
      if (balance < amount) return { data: null, error: { code: 'P0001', message: 'Not enough' } }
      balance -= amount
      taken = amount
      return { data: [{ charge_id: 'c', credits_charged: amount, tokens_awarded: 0, wallet_balance: balance }], error: null }
    },
  })
})
afterEach(() => { setBillingDb(null); vi.unstubAllEnvs(); vi.resetAllMocks() })

describe('Magic Layers credits', () => {
  it('shows the prices the database charges', () => {
    expect(MAGIC_PRICES).toEqual({ claude: dbPrice('magic-claude'), gpt: dbPrice('magic-gpt'), ultra: dbPrice('magic-ultra'), repair: dbPrice('magic-repair') })
    expect(magicPrice('standard', 'auto')).toEqual({ credits: 0, upTo: false })
    expect(magicPrice('pro', 'auto')).toEqual({ credits: 300, upTo: true })
    expect(magicPrice('pro', 'claude')).toEqual({ credits: 150, upTo: false })
  })

  it('takes the credits for a split that worked', async () => {
    claude.mockResolvedValueOnce(fromClaude)
    expect(await split({ mode: 'pro', model: 'claude' })).toMatchObject({ status: 200, json: { billing: { creditsCharged: 150, walletBalance: 850 } } })
  })

  it('refunds Ultra when either model fails', async () => {
    claude.mockResolvedValueOnce(fromClaude)
    gpt.mockRejectedValueOnce(new Error('down'))
    const reply = await split({ mode: 'ultra' })
    expect(reply.status).toBe(503)
    expect(reply.json.error).toContain('refunded')
    expect(balance).toBe(1000)
  })

  it('never calls a model for someone who cannot pay, or before the prices exist', async () => {
    balance = 299
    expect((await split({ mode: 'pro', model: 'gpt' })).status).toBe(402)
    balance = 1000
    migrated = false
    expect((await split({ mode: 'ultra' })).status).toBe(503)
    expect((await split({ mode: 'ultra' }, 'stranger')).status).toBe(401)
    expect(claude).not.toHaveBeenCalled()
    expect(gpt).not.toHaveBeenCalled()
  })
})
