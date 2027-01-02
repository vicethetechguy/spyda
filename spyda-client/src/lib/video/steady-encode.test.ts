import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CannotContinue, encodeSteadily } from './steady-encode'

type Init = { output: (chunk: unknown, meta?: unknown) => void; error: (error: Error) => void }
type Frame = { timestamp: number; close: () => void }

/** An encoder that answers at once, and can be taken away after some frames. */
let plan: Array<{ failAfter?: number; muteAfter?: number; setup?: number }> = []
class FakeEncoder extends EventTarget {
  state = 'configured'
  encodeQueueSize = 0
  private made = 0
  private how = plan.shift() ?? {}
  private init: Init
  constructor(init: Init) { super(); this.init = init }
  configure() { /* nothing to set up */ }
  encode(frame: Frame, { keyFrame }: { keyFrame: boolean }) {
    if (this.how.failAfter === this.made) { this.state = 'closed'; this.init.error(new Error('Codec reclaimed')); return }
    if (this.how.muteAfter !== undefined && this.made >= this.how.muteAfter) {
      if (this.made === this.how.muteAfter) { leave('hidden'); leave('visible'); this.made++ }
      return
    }
    this.init.output({ type: keyFrame ? 'key' : 'delta', timestamp: frame.timestamp }, this.made++ ? undefined : { decoderConfig: { description: new Uint8Array([this.how.setup ?? 1]) } })
  }
  async flush() { /* everything is out already */ }
  close() { this.state = 'closed' }
}

const leave = (state: string) => { Object.assign(document, { visibilityState: state }); document.dispatchEvent(new Event('visibilitychange')) }

const run = async (onFrame = (_index: number) => {}) => {
  const written: number[] = [], rewound: number[] = []
  await encodeSteadily({
    config: {} as VideoEncoderConfig, fps: 30, count: 100, keyEvery: 20, queue: 4,
    paint: async () => ({}) as HTMLCanvasElement,
    rewind: index => { rewound.push(index) },
    write: async chunk => { written.push(Math.round((chunk.timestamp * 30) / 1e6)) },
    onFrame,
  })
  return { written, rewound }
}
const all = Array.from({ length: 100 }, (_, index) => index)

describe('a video that is interrupted', () => {
  beforeEach(() => {
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('VideoEncoder', FakeEncoder)
    vi.stubGlobal('VideoFrame', class { timestamp: number; constructor(_: unknown, init: { timestamp: number }) { this.timestamp = init.timestamp } close() { /* freed */ } })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); plan = [] })

  it('carries on from the last whole piece, with every frame once', async () => {
    plan = [{ failAfter: 47 }, { failAfter: 25 }, {}]
    const { written, rewound } = await run()
    expect(rewound).toEqual([40, 60])
    expect(written).toEqual(all)
  })

  it('makes a piece again when frames went missing without an error', async () => {
    plan = [{ muteAfter: 47 }, {}]
    const { written, rewound } = await run()
    expect(rewound).toEqual([40])
    expect(written).toEqual(all)
  })

  it('writes everything in one go when nothing happens', async () => {
    expect(await run()).toEqual({ written: all, rewound: [] })
  })

  it('does not join pieces from an encoder set up in another way', async () => {
    plan = [{ failAfter: 47 }, { setup: 2 }]
    await expect(run()).rejects.toBeInstanceOf(CannotContinue)
  })

  it('stops when the download is cancelled', async () => {
    await expect(run(index => { if (index === 30) throw new Error('cancelled') })).rejects.toThrow('cancelled')
  })
})
