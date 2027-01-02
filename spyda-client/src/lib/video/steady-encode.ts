/**
 * Encodes a video so that leaving Spyda does not lose the work. A phone that
 * takes a call may take the encoder, the decoders and the graphics away from a
 * page in the background. The video is made in short pieces that each start on
 * a key frame; a piece is written once it is whole, so after an interruption
 * the work carries on from the last whole piece, not from the beginning.
 */

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/** Waits until Spyda is on screen again. */
export function whenVisible(): Promise<void> {
  if (!hidden()) return Promise.resolve()
  return new Promise(resolve => {
    const back = () => { if (!hidden()) { document.removeEventListener('visibilitychange', back); resolve() } }
    document.addEventListener('visibilitychange', back)
  })
}

/** Tells whether Spyda has been in the background since it was made. */
export function watchLeaving() {
  let left = hidden()
  const note = () => { left ||= hidden() }
  document.addEventListener('visibilitychange', note)
  return { left: () => left, stop: () => document.removeEventListener('visibilitychange', note) }
}

/** Pieces that can't be joined: the work has to be done again. */
export class CannotContinue extends Error {}

export type SteadyEncode = {
  config: VideoEncoderConfig
  fps: number
  count: number
  /** Frames between two key frames: the length of a piece. */
  keyEvery: number
  /** How many frames may wait for the encoder. */
  queue: number
  /** Paints frame `index`. Throwing here counts as an interruption. */
  paint: (index: number) => Promise<CanvasImageSource & (HTMLCanvasElement | OffscreenCanvas)>
  /** Gets ready to paint from frame `index` again, with fresh decoders. */
  rewind: (index: number) => void | Promise<void>
  /** Writes a piece to the file, in order. */
  write: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => Promise<unknown>
  /** After every frame. Throwing here (a cancelled download) stops for good. */
  onFrame: (index: number) => void
  /** How long a frame may take after coming back before the codecs count as gone. */
  patience?: number
}

const sameBytes = (a?: AllowSharedBufferSource, b?: AllowSharedBufferSource) => {
  if (!a || !b) return true
  const bytes = (source: AllowSharedBufferSource) => (ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source))
  const x = bytes(a), y = bytes(b)
  return x.length === y.length && x.every((value, index) => value === y[index])
}

const MOST_TRIES = 5

export async function encodeSteadily(args: SteadyEncode) {
  const { config, fps, count, keyEvery, queue, paint, rewind, write, onFrame, patience = 8000 } = args
  const at = (index: number) => Math.round((index * 1e6) / fps)
  let safe = 0
  let setup: AllowSharedBufferSource | undefined
  let written: Promise<unknown> = Promise.resolve()
  let writeError: unknown = null

  for (let tries = 0; safe < count;) {
    const from = safe
    let lost: unknown = null
    let giveUp: (error: unknown) => void = () => undefined
    // Whoever waits for a codec that is gone would wait forever, so every wait also listens to this.
    const gone = new Promise<never>((_, reject) => { giveUp = error => { lost ??= error; reject(error) } })
    gone.catch(() => undefined)

    let piece: Array<[EncodedVideoChunk, EncodedVideoChunkMetadata | undefined]> = []
    let wentAway = hidden()
    const keep = (next: number) => {
      // A codec that was taken can swallow frames without a word, so a piece that is short is made again.
      if (wentAway && piece.length < next - safe) { giveUp(new Error('Frames went missing while Spyda was in the background.')); return }
      const whole = piece
      piece = []
      safe = next
      for (const [chunk, meta] of whole) written = written.then(() => write(chunk, meta)).catch(error => { writeError ??= error })
    }
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (lost) return
        const description = meta?.decoderConfig?.description
        if (description) {
          if (!sameBytes(setup, description)) { giveUp(new CannotContinue('The encoder changed.')); return }
          setup ??= description
        }
        if (chunk.type === 'key' && piece.length) { keep(Math.round((chunk.timestamp * fps) / 1e6)); if (lost) return }
        piece.push([chunk, meta])
      },
      error: giveUp,
    })

    // Codecs can also go quiet without an error. After coming back, a frame has to follow soon.
    let timer = 0
    let doneSince = false
    const onVisibility = () => {
      window.clearTimeout(timer)
      if (hidden()) { wentAway = true; return }
      doneSince = false
      timer = window.setTimeout(() => { if (!doneSince) giveUp(new Error('The video stopped while Spyda was in the background.')) }, patience)
    }
    document.addEventListener('visibilitychange', onVisibility)

    let stopped: { error: unknown } | null = null
    try {
      encoder.configure(config)
      for (let index = from; index < count; index++) {
        const picture = await Promise.race([paint(index), gone])
        if (lost) throw lost
        const frame = new VideoFrame(picture, { timestamp: at(index), duration: Math.round(1e6 / fps), alpha: 'discard' })
        try { encoder.encode(frame, { keyFrame: index === from || index % keyEvery === 0 }) } finally { frame.close() }
        // Keep a few frames queued so the encoder never waits for the next one.
        while (encoder.encodeQueueSize > queue) await Promise.race([new Promise(resolve => encoder.addEventListener('dequeue', resolve, { once: true })), gone])
        if (lost) throw lost
        doneSince = true
        if (writeError) { stopped = { error: writeError }; break }
        try { onFrame(index) } catch (error) { stopped = { error }; break }
      }
      if (!stopped) {
        doneSince = false
        await Promise.race([encoder.flush(), gone])
        if (lost) throw lost
        keep(count)
        if (lost) throw lost
      }
    } catch (error) {
      lost ??= error
    } finally {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      if (encoder.state !== 'closed') encoder.close()
    }
    if (stopped) throw stopped.error
    if (!lost) break
    if (lost instanceof CannotContinue) throw lost
    tries = safe > from ? 1 : tries + 1
    if (tries > MOST_TRIES) throw lost
    console.warn(`[export] interrupted, carrying on from frame ${safe} of ${count}`, lost)
    await whenVisible()
    await new Promise(resolve => window.setTimeout(resolve, 250 * tries))
    await rewind(safe)
  }
  await written
  if (writeError) throw writeError
}
