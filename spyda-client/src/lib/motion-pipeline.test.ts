import { describe, expect, it } from 'vitest'
import { invalidateFrom, newPipeline, productionUnlocked, qcTimes, sceneTimes, stageStatus, type Pipeline } from './motion-pipeline'
import { effectFor } from './motion-export'

const ready = (): Pipeline => {
  const p = newPipeline()
  p.discovery.brief = { brand: 'B', audience: '', purpose: '', message: '', emotion: '', tone: '', palette: [], keywords: [] }
  p.direction = { notes: '', concepts: [{ name: 'A', idea: '', artDirection: '', visualStyle: '', animationLanguage: '', typography: '', palette: [] }], chosen: 0, approved: true }
  p.script.script = { hook: '', narrative: '', cta: '', scenes: [] }
  p.storyboard = { message: '', scenes: [{ title: 'S', visual: '', action: '', onScreenText: '', seconds: 3 }], approved: true }
  p.spec = { notes: '', spec: { overview: '', easing: '', tempo: '', scenes: [] }, approved: true }
  return p
}

describe('the review gate', () => {
  it('keeps production locked until the concept, storyboard and spec are all approved', () => {
    const p = newPipeline()
    expect(productionUnlocked(p)).toBe(false)
    expect(stageStatus(p, 'production')).toBe('locked')
    const all = ready()
    expect(productionUnlocked(all)).toBe(true)
    for (const unset of [
      (q: Pipeline) => { q.direction.approved = false },
      (q: Pipeline) => { q.direction.chosen = undefined },
      (q: Pipeline) => { q.storyboard.approved = false },
      (q: Pipeline) => { q.spec.approved = false },
    ]) {
      const q = ready(); unset(q)
      expect(productionUnlocked(q)).toBe(false)
    }
  })

  it('withdraws later approvals when an earlier stage changes', () => {
    const afterConcept = invalidateFrom(ready(), 'direction')
    expect(afterConcept.storyboard.approved).toBe(false)
    expect(afterConcept.spec.approved).toBe(false)
    const afterBoard = invalidateFrom(ready(), 'storyboard')
    expect(afterBoard.storyboard.approved).toBe(true)
    expect(afterBoard.spec.approved).toBe(false)
  })

  it('locks QC and delivery until there is an animation', () => {
    const p = ready()
    expect(stageStatus(p, 'qc')).toBe('locked')
    p.production.code = 'function draw(){}'
    expect(stageStatus(p, 'qc')).toBe('ready')
    expect(stageStatus(p, 'delivery')).toBe('ready')
  })
})

describe('timing', () => {
  it('scales scene lengths to fill the video, back to back', () => {
    expect(sceneTimes([{ seconds: 1 }, { seconds: 3 }], 8)).toEqual([{ start: 0, end: 2 }, { start: 2, end: 8 }])
  })

  it('picks two inspection frames per scene, inside the video', () => {
    const times = qcTimes({ overview: '', easing: '', tempo: '', scenes: [{ title: 'A', start: 0, end: 5, elements: [], transitionIn: '', camera: '', soundCues: [] }, { title: 'B', start: 5, end: 10, elements: [], transitionIn: '', camera: '', soundCues: [] }] }, 10)
    expect(times).toHaveLength(4)
    expect(times.every(point => point.t >= 0 && point.t < 10)).toBe(true)
    expect(times.map(point => point.scene)).toEqual(['A', 'A', 'B', 'B'])
  })

  it('finds sound effects by id or by name', () => {
    expect(effectFor('whoosh')?.id).toBe('whoosh')
    expect(effectFor('Bubble pop')?.id).toBe('pop')
    expect(effectFor('nonsense-sound')).toBeUndefined()
  })
})

import { isMotionMention, lengthFromText, partialMotionMention } from './motion-pipeline'

describe('@motion design in the chat', () => {
  it('spots the mention in any spelling', () => {
    expect(isMotionMention('@motion design a launch video for Brewlab')).toBe(true)
    expect(isMotionMention('make this @Motion-Design')).toBe(true)
    expect(isMotionMention('@motiondesign')).toBe(true)
    expect(isMotionMention('motion design please')).toBe(false)
    expect(isMotionMention('email me@motiondesign.com')).toBe(false)
  })

  it('offers to complete a partly typed mention', () => {
    expect(partialMotionMention('Hi @')).toBe('')
    expect(partialMotionMention('@mot')).toBe('mot')
    expect(partialMotionMention('@motion d')).toBe('motion d')
    expect(partialMotionMention('@flyer')).toBeNull()
    expect(partialMotionMention('@motion design')).toBeNull()
    expect(partialMotionMention('no mention')).toBeNull()
  })
})

describe('length from the message', () => {
  it('reads seconds and minutes and snaps to the lengths on offer', () => {
    expect(lengthFromText('a 20 second launch video')).toBe(20)
    expect(lengthFromText('make it 12s')).toBe(10)
    expect(lengthFromText('one 1 minute film')).toBe(60)
    expect(lengthFromText('no length here')).toBeNull()
  })
})

import { MOTION_TOTAL_CREDITS, STAGE_PRICES, countRun, creditsSpent, freeReworksLeft, stageCost } from './motion-pipeline'

describe('motion studio pricing', () => {
  it('splits 6,500 credits across the AI stages', () => {
    expect(Object.values(STAGE_PRICES).reduce((sum, price) => sum + price, 0)).toBe(MOTION_TOTAL_CREDITS)
  })

  it('charges the first run of a stage, then gives two free reworks', () => {
    let p = newPipeline()
    expect(stageCost(p, 'research')).toBe(800)
    p = countRun(p, 'research')
    expect(stageCost(p, 'research')).toBe(0)
    expect(freeReworksLeft(p, 'research')).toBe(2)
    p = countRun(p, 'research')
    expect(freeReworksLeft(p, 'research')).toBe(1)
    p = countRun(p, 'research')
    expect(stageCost(p, 'research')).toBe(800)
    expect(creditsSpent(p)).toBe(800)
    p = countRun(p, 'research')
    expect(creditsSpent(p)).toBe(1600)
  })

  it('a full run of every stage once costs exactly 6,500', () => {
    let p = newPipeline()
    for (const stage of Object.keys(STAGE_PRICES) as Array<keyof typeof STAGE_PRICES>) p = countRun(p, stage)
    expect(creditsSpent(p)).toBe(6500)
  })
})
