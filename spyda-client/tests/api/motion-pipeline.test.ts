import { describe, expect, it } from 'vitest'
import {
  PIPELINE_CODE_CONTRACT, STAGE_MODELS, buildClaudeStageRequest, buildGroqStageRequest, buildOpenAiStageRequest,
  buildProductionRequest, readProductionInput, readStageInput, readStageReply, stageJsonSchema,
} from '../../api/_motion-pipeline.js'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const approved = { concept: true, storyboard: true, spec: true }
const context = { brief: { brand: 'Acme' }, concept: { name: 'Pulse' }, script: { hook: 'Hi' }, storyboard: { scenes: [] }, spec: { scenes: [] } }

describe('motion pipeline stages', () => {
  it('uses Claude for discovery, GPT for direction, Groq for the script, Claude for the rest', () => {
    expect(STAGE_MODELS).toEqual({ discovery: 'claude', direction: 'gpt', research: 'claude', script: 'groq', storyboard: 'claude', spec: 'claude', qc: 'claude' })
  })

  it('refuses a stage whose earlier stage is missing', () => {
    expect(() => readStageInput({ stage: 'direction' })).toThrow(/discovery/)
    expect(() => readStageInput({ stage: 'script', context: { brief: 'x' } })).toThrow(/concept/)
    expect(() => readStageInput({ stage: 'spec', context: { script: 'x' } })).toThrow(/storyboard/)
    expect(() => readStageInput({ stage: 'nope' })).toThrow(/Unknown/)
  })

  it('makes strict JSON schemas with no $schema key', () => {
    const schema = stageJsonSchema('spec') as any
    expect(schema.$schema).toBeUndefined()
    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(['overview', 'easing', 'tempo', 'scenes'])
  })

  it('builds each provider request with the stage prompt and images', () => {
    const input = readStageInput({ stage: 'discovery', notes: 'Coffee brand', images: [{ label: 'logo', image: PNG }] })
    const gpt = buildOpenAiStageRequest(input) as any
    expect(gpt.response_format.json_schema.strict).toBe(true)
    expect(gpt.messages[1].content.some((part: any) => part.type === 'image_url')).toBe(true)
    const research = readStageInput({ stage: 'research', images: [{ label: 'Reference 1 at 2s', image: PNG }], context: { concept: { name: 'Pulse' } } })
    const claude = buildClaudeStageRequest(research) as any
    expect(claude.model).toBe('claude-opus-5-5')
    expect(claude.output_config.format.type).toBe('json_schema')
    expect(claude.messages[0].content.at(-1).text).toContain('Stage 3, visual research')
    const groq = buildGroqStageRequest(readStageInput({ stage: 'script', duration: 20, context: { concept: 'x' } })) as any
    expect(groq.response_format).toEqual({ type: 'json_object' })
    expect(groq.messages[1].content).toContain('20-second')
  })

  it('reads replies, strips thinking and clamps numbers', () => {
    const spec = readStageReply('spec', '<think>hmm</think>```json\n{"overview":"o","easing":"e","tempo":"t","scenes":[{"title":"A","start":-2,"end":99,"elements":[],"transitionIn":"cut","camera":"static","soundCues":[{"at":1,"effect":"whoosh","note":""},{"at":40,"effect":"pop","note":""}]}]}\n```', 15)
    expect(spec.scenes[0]).toMatchObject({ start: 0, end: 15 })
    expect(spec.scenes[0].soundCues).toHaveLength(1)
    expect(readStageReply('qc', '{"summary":"ok","score":140,"issues":[]}', 15).score).toBe(100)
    expect(() => readStageReply('qc', '{"summary":"ok"}', 15)).toThrow(/incomplete/)
    expect(() => readStageReply('qc', 'not json', 15)).toThrow(/unreadable/)
  })
})

describe('motion pipeline production', () => {
  it('will not produce until the concept, storyboard and spec are approved', () => {
    expect(() => readProductionInput({ approvals: { concept: true, storyboard: true }, context })).toThrow(/Approve/)
    expect(() => readProductionInput({ approvals: approved, context: { concept: 'x' } })).toThrow(/missing/)
    expect(readProductionInput({ approvals: approved, context }).plan).toContain('Approved motion specification')
  })

  it('sends the assets as labelled images and asks for fixes on a refine', () => {
    const input = readProductionInput({
      approvals: approved, context, duration: 12, fonts: ['Gilroy'],
      assets: [{ name: 'logo.png', kind: 'logo', image: PNG }, { name: 'bad', kind: 'photo', image: 'nope' }],
      previousCode: 'function draw() {}', fixes: 'Scene 2 text overflows',
    })
    expect(input.assets).toHaveLength(1)
    const request = buildProductionRequest(input) as any
    const parts = request.messages[0].content
    expect(parts[0].text).toContain('logo.png')
    expect(parts.at(-1).text).toContain('Scene 2 text overflows')
    expect(parts.at(-1).text).toContain('Gilroy')
    expect(request.system[1].text).toBe(PIPELINE_CODE_CONTRACT)
    expect(PIPELINE_CODE_CONTRACT).toContain('function draw(')
    expect(PIPELINE_CODE_CONTRACT).toContain('assets.images')
  })
})
