import { describe, expect, it } from 'vitest'
import { DEFAULT_OPENAI_IMAGE_MODEL, DEFAULT_OPENAI_TEXT_MODEL, isOpenAiReasoningModel, samplingFor } from '../../api/_models.js'
import { mapOutputSize } from '../../api/_utils.js'

describe('OpenAI model defaults', () => {
  it('uses the current GPT and image models', () => {
    expect(DEFAULT_OPENAI_TEXT_MODEL).toBe('gpt-6.2-sol')
    expect(DEFAULT_OPENAI_IMAGE_MODEL).toBe('gpt-image-2.6-sunburst')
  })

  it('treats GPT-5 and later and the o-series as reasoning models', () => {
    for (const model of ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6-luna', 'gpt-5.5', 'o3', 'o4-mini']) {
      expect(isOpenAiReasoningModel(model)).toBe(true)
    }
    for (const model of ['gpt-4o', 'gpt-4.1', 'gpt-image-2.6-sunburst', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b']) {
      expect(isOpenAiReasoningModel(model)).toBe(false)
    }
  })

  it('sends an effort to reasoning models and a temperature to the rest', () => {
    expect(samplingFor('gpt-6.2-sol', 0.5, 'medium')).toEqual({ reasoning_effort: 'medium' })
    expect(samplingFor('qwen/qwen3.8-27b', 0.5)).toEqual({ temperature: 0.5 })
  })

  it('keeps custom flyer sizes on the 2.6 image models', () => {
    const size = mapOutputSize('', 'Portrait 1024 x 1536', DEFAULT_OPENAI_IMAGE_MODEL, { width: 1080, height: 1350 }, true)
    expect(size).toBe(mapOutputSize('', 'Portrait 1024 x 1536', 'gpt-image-2', { width: 1080, height: 1350 }, true))
  })
})
