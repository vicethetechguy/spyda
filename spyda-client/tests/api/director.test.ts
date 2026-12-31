import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildDirectorRequest, planDirector, readDirectorInput, readDirectorReply } from '../../api/_video-ai.js'

vi.mock('../../api/_claude-usage.js', async original => ({ ...await original<object>(), recordClaudeUsage: vi.fn() }))
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const body = { request: 'Show the highlights', duration: 12, target: 8, voice: 'amara', clips: [{ name: 'A', start: 0, end: 12 }] }
const shot = { clip: 0, start: -1, end: 8, reason: 'Opening', headline: 'Hello', look: 'warm', motion: 'none', transition: 'cut', effect: 'none' }
const result = { summary: 'One shot', narration: 'Hello there', delivery: 'Warm', shots: [shot] }
const input = readDirectorInput(body)

describe('Director API', () => {
  it('rejects unknown voices, invalid lengths and shots outside the source', () => {
    expect(() => readDirectorInput({ ...body, voice: 'unknown' })).toThrow()
    expect(() => readDirectorInput({ ...body, target: 61 })).toThrow()
    for (const patch of [{ clip: 4 }, { start: 10 }, { end: 12 }]) {
      expect(() => readDirectorReply(JSON.stringify({ ...result, shots: [{ ...shot, ...patch }] }), input)).toThrow()
    }
    expect(readDirectorReply(JSON.stringify(result), input).shots[0].start).toBe(0)
    expect(buildDirectorRequest(input).output_config.format.schema.additionalProperties).toBe(false)
  })
  it('requests speech only for narrated plans, preserving voice and script', async () => {
    const client = { beta: { messages: { stream: () => ({ finalMessage: async () => ({
      content: [{ type: 'text', text: JSON.stringify(result) }]
    }) }) } } } as unknown as Parameters<typeof planDirector>[1]
    vi.stubEnv('VOICESTUDIO_URL','https://studio.example')
    vi.stubEnv('VOICESTUDIO_API_KEY','test-key')
    vi.stubEnv('VOICESTUDIO_VOICES',JSON.stringify({amara:{model:'tts-1',voice:'approved-id'}}))
    const audio='ID3'+'a'.repeat(200)
    const speech = vi.fn(async (_url: string, _options: RequestInit) => new Response(audio))
    vi.stubGlobal('fetch', speech)
    const original = await planDirector(readDirectorInput({ ...body, voice: 'none' }), client)
    expect(original.narration).toBe('')
    expect(speech).not.toHaveBeenCalled()
    const narrated = await planDirector(input, client)
    expect(narrated).toHaveProperty('audio', btoa(audio))
    expect(speech.mock.calls[0][0]).toBe('https://studio.example/v1/audio/speech')
    expect(JSON.parse(String(speech.mock.calls[0][1].body))).toMatchObject({ voice: 'approved-id', input: 'Hello there' })
    speech.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(planDirector(input, client)).rejects.toThrow(/narration/)
  })
})
