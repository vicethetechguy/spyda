import { describe, expect, it, vi } from 'vitest'
import { MOTION_MODEL, MOTION_TIME_LIMIT_MS, buildMotionRequest, streamWithinLimit, generateMotion, readMotionInput, readMotionReply } from '../../api/_motion.js'
import { MOTION_CODE_CONTRACT } from '../../api/_motion-template.js'

const image = 'data:image/jpeg;base64,AAAA'
const playable = 'TITLE: Grand opening\n```javascript\nfunction draw({ ctx, t }) { ctx.fillRect(0, 0, 10, 10) }\n```'

/** A stand-in Claude: streams the given thinking and text, then ends with final (or fails with error). */
function fakeClient(final: unknown, options: { thinking?: string; text?: string; error?: (params: any) => unknown; hang?: boolean } = {}) {
  const calls: any[] = []
  return {
    calls,
    client: { beta: { messages: { stream: (params: any) => {
      calls.push(params)
      const handlers: Record<string, (text: string) => void> = {}
      let abort: (() => void) | null = null
      return {
        on(event: string, handler: (text: string) => void) { handlers[event] = handler; return this },
        abort() { abort?.() },
        finalMessage: () => new Promise((resolve, reject) => {
          const failure = options.error?.(params)
          if (failure) return reject(failure)
          if (options.hang) { abort = () => reject(new Error('aborted')); return }
          if (options.thinking) handlers.thinking?.(options.thinking)
          if (options.text) handlers.text?.(options.text)
          resolve(final)
        }),
      }
    } } } } as never,
  }
}

describe('motion design', () => {
  it('needs a reference image and clamps the rest', () => {
    expect(() => readMotionInput({ brief: 'x' })).toThrow(/reference/)
    const input = readMotionInput({ image, brief: '  Make it pop  ', format: 'nope', duration: 99 })
    expect(input).toMatchObject({ brief: 'Make it pop', format: 'portrait', duration: 15 })
  })

  it('asks Claude Opus 5.5 with the image, the cached contract and the brief', () => {
    const request = buildMotionRequest(readMotionInput({ image, brief: 'Launch teaser', format: 'story', duration: 6 }))
    expect(request.model).toBe('claude-opus-5-5')
    expect(request.fallbacks).toBe('default')
    expect(request.system[request.system.length - 1]).toMatchObject({ text: MOTION_CODE_CONTRACT, cache_control: { type: 'ephemeral' } })
    const [picture, text] = request.messages[0].content
    expect(picture).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } })
    expect(text).toMatchObject({ type: 'text' })
    expect((text as { text: string }).text).toMatch(/1080 x 1920/)
    expect((text as { text: string }).text).toMatch(/Launch teaser/)
  })

  it('sends the previous version and its error when fixing', () => {
    const request = buildMotionRequest(readMotionInput({ image, brief: '', previousCode: 'function draw(){}', runtimeError: 'x is not defined' }))
    const text = (request.messages[0].content[1] as { text: string }).text
    expect(text).toMatch(/x is not defined/)
    expect(text).toMatch(/function draw\(\)\{\}/)
  })

  it('reads the title and the code', () => {
    expect(readMotionReply(playable)).toEqual({
      title: 'Grand opening',
      code: 'function draw({ ctx, t }) { ctx.fillRect(0, 0, 10, 10) }',
    })
    expect(() => readMotionReply('Sorry, here is a description instead.')).toThrow(/playable/)
  })

  it('streams the reply and turns refusals into a clear error', async () => {
    const ok = fakeClient({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: playable }] })
    await expect(generateMotion(readMotionInput({ image }), ok.client)).resolves.toMatchObject({ title: 'Grand opening' })
    expect(ok.calls[0]).toMatchObject({ model: MOTION_MODEL })

    const refused = fakeClient({ stop_reason: 'refusal', content: [] })
    await expect(generateMotion(readMotionInput({ image }), refused.client)).rejects.toThrow(/declined/)
  })

  it('asks for fast mode, sized to finish inside the server limit', async () => {
    const ok = fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: playable }] })
    await generateMotion(readMotionInput({ image }), ok.client)
    expect(ok.calls[0]).toMatchObject({ speed: 'fast', max_tokens: 32000, output_config: { effort: 'medium' }, thinking: { display: 'summarized' } })
  })

  it('passes Claude\'s plan and code on as it works', async () => {
    const events: any[] = []
    const ok = fakeClient({ stop_reason: 'end_turn', content: [{ type: 'text', text: playable }] }, { thinking: 'Plan: three scenes', text: 'function draw' })
    await streamWithinLimit(ok.client as any, { speed: 'fast' }, event => events.push(event))
    expect(events).toEqual([{ type: 'thinking', text: 'Plan: three scenes' }, { type: 'code', text: 'function draw' }])
  })

  it('falls back to standard speed when fast mode is unavailable', async () => {
    const events: any[] = []
    const busy = fakeClient({ stop_reason: 'end_turn', content: [] }, { error: params => (params.speed === 'fast' ? Object.assign(new Error('rate limited'), { status: 429 }) : null) })
    await expect(streamWithinLimit(busy.client as any, { speed: 'fast', model: 'm' }, event => events.push(event))).resolves.toMatchObject({ stop_reason: 'end_turn' })
    expect(busy.calls.map(call => call.speed)).toEqual(['fast', undefined])
    expect(events[0]).toMatchObject({ type: 'retry' })
  })

  it('stops a run that would pass the time limit, with a clear message', async () => {
    vi.useFakeTimers()
    try {
      const slow = fakeClient({}, { hang: true })
      const running = streamWithinLimit(slow.client as any, { model: 'm' })
      const check = expect(running).rejects.toMatchObject({ status: 504, message: expect.stringMatching(/time limit.*refunded/) })
      await vi.advanceTimersByTimeAsync(MOTION_TIME_LIMIT_MS + 10)
      await check
    } finally {
      vi.useRealTimers()
    }
  })
})
