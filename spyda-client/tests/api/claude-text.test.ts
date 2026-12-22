import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** What Claude is asked, and what it answers next. */
const claude = vi.hoisted(() => ({ asked: [] as any[], answers: [] as any[] }))
vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }
  class APIUserAbortError extends APIError {}
  class Anthropic {
    static APIError = APIError
    static APIUserAbortError = APIUserAbortError
    apiKey: string
    constructor(options?: { apiKey?: string }) { this.apiKey = options?.apiKey ?? 'spyda-key' }
    beta = { messages: { stream: (body: any) => ({ finalMessage: async () => {
      claude.asked.push({ ...body, apiKey: this.apiKey })
      const answer = claude.answers.shift()
      if (answer instanceof Error) throw answer
      return { model: body.model, usage: {}, stop_reason: 'end_turn', content: [{ type: 'text', text: '' }], ...answer }
    } }) } }
  }
  return { default: Anthropic }
})

const { setBillingDb } = await import('../../api/_billing.js')
const { toClaudeMessages } = await import('../../api/_claude-text.js')
const { applyFixes } = await import('../../api/_review.js')
const { replyWithClaude } = await import('../../api/_chat.js')
const { assistWithClaude, readAssistInput } = await import('../../api/_assist.js')
const { planOutline, readBuildInput, writePages } = await import('../../api/_studio-build.js')

const PRICES: Record<string, number> = { standard: 5, advanced: 20, expert: 35, 'claude-standard': 40, 'claude-advanced': 55, 'claude-expert': 85, 'review-standard': 10, 'review-advanced': 15, 'review-expert': 60 }
function wallet(balance = 10_000) {
  const state = { balance, reserved: [] as string[], refunded: [] as string[] }
  const taken: number[] = []
  const reserve = (name: string, amount: number) => {
    if (state.balance < amount) return { data: null, error: { code: 'P0001', message: 'Not enough' } }
    state.balance -= amount; state.reserved.push(name); taken.push(amount)
    return { data: [{ charge_id: String(taken.length - 1), credits_charged: amount, tokens_awarded: 0, wallet_balance: state.balance }], error: null }
  }
  setBillingDb({
    from: () => ({ insert: async () => ({ error: null }) }),
    rpc: async (fn: string, args: any) => {
      if (fn === 'reserve_studio_build_credits') return reserve(`${args.p_level}x${args.p_pages}`, PRICES[args.p_level] * args.p_pages)
      if (fn === 'reserve_generation_credits') return reserve(args.p_model_mode, 10)
      if (fn === 'refund_generation_credits') { state.balance += taken[Number(args.p_charge_id)]; state.refunded.push(state.reserved[Number(args.p_charge_id)]); return { data: [{ refunded: true }], error: null } }
      throw new Error(fn)
    },
  } as any)
  return state
}
function gpt(...contents: Array<string | number>) {
  const calls: any[] = []
  vi.stubGlobal('fetch', async (_url: string, init: any) => {
    calls.push(JSON.parse(init.body))
    const next = contents.shift() ?? 500
    return typeof next === 'number' ? new Response('{}', { status: next }) : new Response(JSON.stringify({ choices: [{ message: { content: next } }] }), { status: 200 })
  })
  return calls
}
const says = (value: unknown) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] })
const page = (title: string) => ({ op: 'addPage', ref: title, elements: [{ kind: 'text', set: { text: title } }] })
const outline = { title: 'Coffee', look: 'warm', pages: [{ title: 'One', brief: 'a' }, { title: 'Two', brief: 'b' }] }
const batch = (engine: string, level = 'advanced') => readBuildInput({ level, engine, topic: 'Coffee', kind: 'presentation', phase: 'pages', outline, from: 1, to: 2 }) as any

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); vi.spyOn(console, 'warn').mockImplementation(() => undefined); vi.spyOn(console, 'error').mockImplementation(() => undefined) })
afterEach(() => { claude.asked = []; claude.answers = []; setBillingDb(null); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Claude gets the same brief as GPT', () => {
  it('turns chat messages and pictures into Claude\'s shape', () => {
    const { system, turns } = toClaudeMessages([
      { role: 'system', content: 'Rules' },
      { role: 'assistant', content: 'left over from a trimmed chat' },
      { role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url: 'data:image/jpg;base64,AAAA' } }] },
    ])
    expect(system).toBe('Rules')
    expect(turns).toEqual([{ role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } }] }])
  })
})

describe('Ebooks and slides by Claude', () => {
  it('plans and writes with Claude alone at Claude\'s price', async () => {
    const db = wallet()
    const calls = gpt()
    claude.answers = [says(outline), says({ reply: 'ok', operations: [page('One'), { op: 'deletePage', page: 'x' }, page('Two')] })]
    const plan = await planOutline(readBuildInput({ ...batch('claude', 'expert'), phase: 'outline', pages: 2 }) as any, '', async () => '')
    expect(plan.outline?.pages).toHaveLength(2)
    const { result, charge } = await writePages('u', batch('claude', 'expert'), '')
    expect(result.operations).toHaveLength(2)
    expect(charge?.creditsCharged).toBe(170)
    expect(db.reserved).toEqual(['claude-expertx2'])
    expect(claude.asked[1]).toMatchObject({ model: 'claude-opus-5-6', output_config: { effort: 'high' } })
    expect(calls).toHaveLength(0)
  })

  it('together: GPT plans, Claude writes, GPT\'s corrections go in, one receipt', async () => {
    const db = wallet()
    const calls = gpt(JSON.stringify(outline), JSON.stringify({ fixes: [{ index: 2, operation: { ...page('Two, corrected'), ref: 'renamed' } }] }))
    await planOutline(readBuildInput({ ...batch('duo'), phase: 'outline', pages: 2 }) as any, 'key', async () => '')
    expect(calls).toHaveLength(1)
    claude.answers = [says({ reply: 'ok', operations: [page('One'), page('Two')] })]
    const { result, charge } = await writePages('u', batch('duo'), 'key')
    expect(result.reviewed).toBe(true)
    expect((result.operations[1] as any).elements[0].set.text).toBe('Two, corrected')
    expect((result.operations[1] as any).ref).toBe('Two')
    expect(charge?.creditsCharged).toBe(140)
    expect(db.reserved).toEqual(['claude-advancedx2', 'review-advancedx2'])
    expect(db.refunded).toEqual([])
  })

  it('keeps Claude\'s pages and gives back only the check when the check fails', async () => {
    const db = wallet()
    gpt(500)
    claude.answers = [says({ reply: 'ok', operations: [page('One')] })]
    const { result, charge } = await writePages('u', batch('duo'), 'key')
    expect(result.operations).toHaveLength(1)
    expect(result.reviewed).toBe(false)
    expect(charge?.creditsCharged).toBe(110)
    expect(db.refunded).toEqual(['review-advancedx2'])
  })

  it('refunds everything when Claude fails, stops short or sends half a reply', async () => {
    for (const answer of [Object.assign(new Error('overloaded'), { status: 529 }), { stop_reason: 'max_tokens' }, says('{"reply": "ok", "operations": [ {"op" }')]) {
      const db = wallet()
      gpt()
      claude.answers = [answer]
      await expect(writePages('u', batch('duo'), 'key')).rejects.toThrow(/refunded/)
      expect(db.balance).toBe(10_000)
      expect(db.refunded).toHaveLength(2)
    }
  })

  it('takes nothing when the wallet covers the pages but not the check', async () => {
    const db = wallet(120)
    await expect(writePages('u', batch('duo'), 'key')).rejects.toThrow(/Not enough/)
    expect(db.balance).toBe(120)
    expect(claude.asked).toHaveLength(0)
  })

  it('on the person\'s own key takes only the fee', async () => {
    const db = wallet()
    const own = `sk-ant-api03-${'a'.repeat(40)}`
    claude.answers = [says({ reply: 'ok', operations: [page('One')] })]
    const { charge } = await writePages('u', batch('claude'), '', { headers: { 'x-spyda-anthropic-key': own } })
    expect(charge?.creditsCharged).toBe(10)
    expect(db.reserved).toEqual(['claude-key'])
    expect(claude.asked[0].apiKey).toBe(own)
  })

  it('says which prices are missing before the migration is run', async () => {
    setBillingDb({ rpc: async () => ({ data: null, error: { code: '22023', message: 'Unknown writing level.' } }) } as any)
    await expect(writePages('u', batch('claude'), '')).rejects.toThrow(/not switched on yet/)
  })
})

describe('Corrections', () => {
  it('ignores ones for missing operations or of another kind', () => {
    const { operations, fixed } = applyFixes([page('One')], JSON.stringify({ fixes: [{ index: 4, operation: page('x') }, { index: 1, operation: { op: 'deletePage' } }] }))
    expect(fixed).toBe(0)
    expect(operations).toEqual([page('One')])
    expect(() => applyFixes([], '{"ok":true}')).toThrow()
  })
})

describe('Edits and chat', () => {
  const edit = readAssistInput({ surface: 'doc', instruction: 'Shorten it', document: { html: '<p>Hi</p>' } })
  const turns = [{ role: 'user' as const, text: 'Make it blue' }]

  it('names who did the work, and lets GPT stand in when Claude is down', async () => {
    wallet()
    gpt(JSON.stringify({ reply: 'By GPT', operations: [] }))
    claude.answers = [says({ reply: 'Done', operations: [] }), Object.assign(new Error('down'), { status: 500 })]
    expect(await assistWithClaude('claude', edit, { openai: 'k' })).toMatchObject({ reply: 'Done', by: 'Claude Opus 5.6' })
    expect(await assistWithClaude('claude', edit, { openai: 'k' })).toMatchObject({ reply: 'By GPT', by: 'GPT-6.3 Astra' })
  })

  it('together, GPT corrects an edit', async () => {
    wallet()
    gpt(JSON.stringify({ fixes: [{ index: 1, operation: { op: 'append', html: '<p>Fixed</p>' } }] }))
    claude.answers = [says({ reply: 'Done', operations: [{ op: 'append', html: '<p>Fxied</p>' }] })]
    expect(await assistWithClaude('duo', edit, { openai: 'k' })).toMatchObject({ operations: [{ html: '<p>Fixed</p>' }], by: 'Claude Opus 5.6 + GPT-6.3 Astra' })
  })

  it('in the chat, Claude improves GPT\'s draft and can propose the edit', async () => {
    wallet()
    gpt('A draft')
    claude.answers = [{ content: [{ type: 'text', text: 'Better' }, { type: 'tool_use', name: 'propose_flyer_edit', input: { instruction: 'Make it blue', summary: 'Blue' } }] }]
    const reply = await replyWithClaude('duo', turns, { openai: 'k' })
    expect(reply).toMatchObject({ reply: 'Better', edit: { instruction: 'Make it blue' }, by: 'GPT-6.3 Astra + Claude Opus 5.6' })
    expect(claude.asked[0].system[0].text).toContain('A draft')
  })

  it('in the chat, GPT\'s draft is used when Claude cannot answer', async () => {
    wallet()
    gpt('A draft')
    claude.answers = [Object.assign(new Error('down'), { status: 500 })]
    expect(await replyWithClaude('duo', turns, { openai: 'k' })).toMatchObject({ reply: 'A draft', by: 'GPT-6.3 Astra' })
  })
})
