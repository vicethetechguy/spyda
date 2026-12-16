import { describe, expect, it, vi } from 'vitest'

// Claude itself is replaced: production "thinks", writes code, then returns (or fails).
const produceAnimation = vi.fn()
vi.mock('../../api/_motion-pipeline.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../api/_motion-pipeline.js')>()),
  produceAnimation: (...args: unknown[]) => produceAnimation(...args),
}))
process.env.ANTHROPIC_API_KEY = 'sk-ant-test-key-for-spyda-tests-only'

const { setBillingDb } = await import('../../api/_billing.js')
const handler = (await import('../../api/motion.js')).default

function fakeDb() {
  const calls: string[] = []
  return {
    calls,
    db: {
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
      rpc: async (fn: string) => {
        calls.push(fn)
        if (fn === 'reserve_motion_stage') return { data: [{ run_id: 'run-1', charge_id: 'charge-1', wallet_balance: 7000, credits_charged: 3000, tokens_awarded: 0, free_reworks: 2 }], error: null }
        if (fn === 'refund_motion_stage') return { data: [{ refunded: true, wallet_balance: 10000 }], error: null }
        return { data: null, error: { message: `unexpected ${fn}` } }
      },
    },
  }
}

function fakeRes() {
  const res: any = { statusCode: 0, headers: {} as Record<string, string>, chunks: [] as string[], body: undefined as unknown, ended: false }
  res.status = (code: number) => { res.statusCode = code; return res }
  res.json = (body: unknown) => { res.body = body; res.ended = true; return res }
  res.setHeader = (key: string, value: string) => { res.headers[key.toLowerCase()] = value }
  res.write = (chunk: string) => { res.chunks.push(chunk) }
  res.end = () => { res.ended = true }
  return res
}

const body = {
  action: 'produce', stream: true, pipelineId: 'motion-test-1234',
  approvals: { concept: true, storyboard: true, spec: true },
  context: { concept: { name: 'x' }, storyboard: [{ title: 'one' }], spec: { scenes: [] } },
  duration: 10,
}
const request = (extra = {}) => ({ method: 'POST', headers: { authorization: 'Bearer good-jwt' }, body: { ...body, ...extra } })
const events = (res: any) => res.chunks.join('').split('\n').filter((line: string) => line.startsWith('data: ')).map((line: string) => JSON.parse(line.slice(6)))

describe('animation production, streamed live', () => {
  it('sends Claude\'s plan and code as it works, then the finished animation', async () => {
    const { db } = fakeDb()
    setBillingDb(db as never)
    produceAnimation.mockImplementationOnce(async (_input, _client, onEvent) => {
      onEvent({ type: 'thinking', text: 'Three scenes, ' })
      onEvent({ type: 'thinking', text: 'logo last.' })
      onEvent({ type: 'code', text: 'function draw() {}' })
      return { title: 'Launch', code: 'function draw() {}' }
    })
    const res = fakeRes()
    await handler(request(), res)
    expect(res.headers['content-type']).toMatch(/event-stream/)
    expect(res.chunks[0]).toBe(': open\n\n')
    const sent = events(res)
    expect(sent[0]).toMatchObject({ type: 'status' })
    expect(sent).toContainEqual({ type: 'thinking', text: 'Three scenes, logo last.' })
    expect(sent).toContainEqual({ type: 'code', text: 'function draw() {}' })
    expect(sent.at(-1)).toMatchObject({ type: 'done', ok: true, title: 'Launch', code: 'function draw() {}', billing: { creditsCharged: 3000 } })
    expect(res.ended).toBe(true)
  })

  it('refunds and sends a clear error when Claude fails part way', async () => {
    const { db, calls } = fakeDb()
    setBillingDb(db as never)
    produceAnimation.mockImplementationOnce(async (_input, _client, onEvent) => {
      onEvent({ type: 'code', text: 'function dr' })
      throw Object.assign(new Error('Claude needed more than Spyda\'s time limit'), { status: 504 })
    })
    const res = fakeRes()
    await handler(request(), res)
    expect(events(res).at(-1)).toMatchObject({ type: 'error', ok: false })
    expect(calls).toContain('refund_motion_stage')
  })

  it('answers with plain JSON when it is refused before Claude starts', async () => {
    const { db } = fakeDb()
    setBillingDb(db as never)
    const res = fakeRes()
    await handler(request({ approvals: { concept: true, storyboard: false, spec: true } }), res)
    expect(res.statusCode).toBe(409)
    expect(res.body).toMatchObject({ ok: false })
    expect(res.chunks).toHaveLength(0)
  })
})
