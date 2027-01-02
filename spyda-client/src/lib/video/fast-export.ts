/**
 * Fast export: the edit is rendered offline, frame by frame, as fast as the
 * machine can decode and encode, instead of being played and screen-recorded
 * in real time.
 *
 * - Each video clip is decoded with WebCodecs (Mediabunny), so every output
 *   frame shows exactly the right source frame: no dropped or repeated frames,
 *   no picture drifting behind the sound.
 * - The editor draws each frame with its own renderer (grade, effects,
 *   transitions, overlays, titles), and the canvas goes straight to the
 *   hardware H.264 encoder at a constant frame rate.
 * - The sound is mixed offline with the same chain as the preview (fades,
 *   ducking, the Sound page's channels, the limiter), then encoded as AAC.
 */
import { CannotContinue, encodeSteadily, watchLeaving, whenVisible } from './steady-encode'
import type { InputAudioTrack, InputVideoTrack, VideoSample } from 'mediabunny'
import { audioFade, channelGain, clipOpacity, duckingAt, sourceTime, withSound, type MediaItem, type Placed, type SoundLane, type VideoProject } from './timeline'

export type FrameSource = { source: TexImageSource; width: number; height: number }

export const EXPORT_SAMPLE_RATE = 48000

/** True when this browser can encode video offline (WebCodecs). */
export function canFastExport() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof AudioEncoder !== 'undefined' && typeof OfflineAudioContext !== 'undefined'
}

/** Bits per second for the picture: about 8 Mbps for 1080p30 at "High". */
export function exportBitrate(width: number, height: number, fps: number, bits: number) {
  return Math.round(width * height * fps * 0.13 * bits)
}

/** The output frame times: a constant frame rate from `from` up to (not including) `to`. */
export function frameTimes(from: number, to: number, fps: number) {
  const count = Math.max(1, Math.round((to - from) * fps))
  return Array.from({ length: count }, (_, index) => from + index / fps)
}

/** Whether a clip shows at `t` (the same rule the preview uses: start inclusive, end exclusive). */
export const onAt = (item: Placed, t: number) => t >= item.start && t < item.end

/* ── opening media ───────────────────────────────────────────────── */

type Opened = { video: InputVideoTrack | null; audio: InputAudioTrack | null; first: number }

async function openMedia(item: MediaItem): Promise<Opened> {
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny')
  const blob = await (await fetch(item.url)).blob()
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  const video = item.kind === 'video' ? await input.getPrimaryVideoTrack().catch(() => null) : null
  const audio = await input.getPrimaryAudioTrack().catch(() => null)
  const first = video ? await video.getFirstTimestamp().catch(() => 0) : 0
  return { video, audio, first }
}

/* ── the sound ───────────────────────────────────────────────────── */

/** Decoded sound, and the moment of the file it starts at. */
export type Sound = { buffer: AudioBuffer; at: number }
type Range = { from: number; to: number }

/** The parts of a file the edit uses, joined where they touch or nearly do. An hour-long recording is only read where it is heard. */
export function joinRanges(ranges: Range[], gap = 5): Range[] {
  const out: Range[] = []
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1]
    if (last && from <= last.to + gap) last.to = Math.max(last.to, to)
    else out.push({ from, to })
  }
  return out
}

/** An audio track decoded from `from` to `to`, at its own sample rate. */
async function decodeAudio(track: InputAudioTrack, from: number, to: number): Promise<Sound | null> {
  const { AudioBufferSink } = await import('mediabunny')
  const sink = new AudioBufferSink(track)
  const pieces: Array<{ buffer: AudioBuffer; timestamp: number }> = []
  for await (const piece of sink.buffers(from > 0 ? from : undefined, to)) pieces.push(piece)
  if (!pieces.length) return null
  const rate = pieces[0].buffer.sampleRate
  const channels = Math.min(2, Math.max(...pieces.map(piece => piece.buffer.numberOfChannels)))
  const start = from > 0 ? pieces[0].timestamp : Math.min(0, pieces[0].timestamp)
  const last = pieces[pieces.length - 1]
  const length = Math.ceil((last.timestamp - start) * rate) + last.buffer.length
  const out = new AudioBuffer({ length: Math.max(1, length), numberOfChannels: channels, sampleRate: rate })
  for (const piece of pieces) {
    const offset = Math.max(0, Math.round((piece.timestamp - start) * rate))
    for (let channel = 0; channel < channels; channel++) {
      const data = piece.buffer.getChannelData(Math.min(channel, piece.buffer.numberOfChannels - 1))
      out.copyToChannel(data.subarray(0, Math.min(data.length, out.length - offset)), channel, offset)
    }
  }
  return { buffer: out, at: start }
}

/**
 * Changes the speed of sound without changing its pitch (WSOLA), the way the
 * preview plays sped-up or slowed-down clips.
 */
export function timeStretch(channels: Float32Array<ArrayBuffer>[], speed: number): Float32Array<ArrayBuffer>[] {
  if (Math.abs(speed - 1) < 1e-3 || !channels.length) return channels
  const frame = 2048, hop = 512, search = 384, step = 4
  const input = channels[0].length
  const outLength = Math.max(1, Math.floor(input / speed))
  const window = new Float32Array(frame).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame))
  const mono: Float32Array = channels.length === 1 ? channels[0] : channels[0].map((value, i) => (value + channels[1][i]) / 2)
  const out = channels.map(() => new Float32Array(outLength + frame))
  const weight = new Float32Array(outLength + frame)
  let previous = 0
  for (let at = 0; at < outLength; at += hop) {
    const ideal = Math.round(at * speed)
    let best = Math.min(Math.max(0, ideal), Math.max(0, input - frame))
    if (at > 0) {
      // Pick the spot near `ideal` that best continues the last piece.
      const natural = previous + hop
      let bestScore = -Infinity
      for (let offset = -search; offset <= search; offset += step) {
        const candidate = ideal + offset
        if (candidate < 0 || candidate + frame >= input || natural + frame >= input) continue
        let score = 0
        for (let i = 0; i < frame; i += step * 2) score += mono[candidate + i] * mono[natural + i]
        if (score > bestScore) { bestScore = score; best = candidate }
      }
    }
    previous = best
    for (let i = 0; i < frame && best + i < input; i++) {
      const w = window[i]
      weight[at + i] += w
      for (let c = 0; c < channels.length; c++) out[c][at + i] += channels[c][best + i] * w
    }
  }
  for (let c = 0; c < out.length; c++) for (let i = 0; i < outLength; i++) if (weight[i] > 1e-3) out[c][i] /= weight[i]
  return out.map(channel => channel.subarray(0, outLength))
}

/** Samples a gain over [start, end) of the output, 100 times a second, as an automation curve. */
function automate(param: AudioParam, start: number, end: number, value: (t: number) => number) {
  const duration = end - start
  if (duration <= 0) return
  const count = Math.max(2, Math.ceil(duration * 100) + 1)
  const curve = new Float32Array(count)
  for (let i = 0; i < count; i++) curve[i] = value(start + (duration * i) / (count - 1))
  param.value = curve[0]
  param.setValueCurveAtTime(curve, Math.max(0, start), duration)
}

/** The part of its file a clip is heard in between two moments of the edit. */
const heard = (item: Placed, start: number, end: number): [number, number] => {
  const first = sourceTime(item, start)
  return [first, Math.min(item.clip.out, first + (end - start) * (item.clip.speed || 1))]
}

/**
 * The edit's sound from `from` to `to`, mixed offline exactly like the
 * preview's live graph: clip sound and tracks into four channels (with voice
 * clean-up, pan, mute and solo), then the master and the limiter.
 */
export async function mixSound(args: {
  project: VideoProject
  clips: Placed[]
  audioOf: (mediaId: string, from: number, to: number) => Promise<Sound | null>
  from: number
  to: number
}): Promise<AudioBuffer> {
  const { project, clips, audioOf, from, to } = args
  const length = Math.max(1, Math.ceil((to - from) * EXPORT_SAMPLE_RATE))
  const context = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: EXPORT_SAMPLE_RATE })
  const sound = withSound(project.sound)
  const master = context.createGain()
  master.gain.value = sound.master
  const limiter = context.createDynamicsCompressor()
  limiter.knee.value = 0; limiter.attack.value = 0.002; limiter.release.value = 0.12
  limiter.threshold.value = sound.limiter ? -1.5 : 0
  limiter.ratio.value = sound.limiter ? 20 : 1
  master.connect(limiter)
  limiter.connect(context.destination)
  const buses = {} as Record<SoundLane, GainNode>
  for (const lane of ['video', 'voice', 'music', 'sfx'] as const) {
    const channel = sound.lanes[lane]
    const input = context.createGain(); input.gain.value = channelGain(sound, lane)
    const highpass = context.createBiquadFilter(); highpass.type = 'highpass'; highpass.frequency.value = channel.enhance ? 90 : 10
    const presence = context.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3200; presence.Q.value = 0.9; presence.gain.value = channel.enhance ? 4 : 0
    const leveller = context.createDynamicsCompressor(); leveller.attack.value = 0.01; leveller.release.value = 0.2
    leveller.ratio.value = channel.enhance ? 3.5 : 1; leveller.threshold.value = channel.enhance ? -24 : 0
    const pan = context.createStereoPanner(); pan.pan.value = channel.pan
    input.connect(highpass); highpass.connect(presence); presence.connect(leveller); leveller.connect(pan); pan.connect(master)
    buses[lane] = input
  }

  /** Plays `buffer` from `offset` (seconds of the buffer) at output time `at` for `duration`, through a gain curve. */
  const place = (buffer: AudioBuffer, at: number, offset: number, duration: number, lane: SoundLane, gainAt: (t: number) => number) => {
    if (duration <= 0 || offset >= buffer.duration) return
    const source = context.createBufferSource()
    source.buffer = buffer
    const gain = context.createGain()
    source.connect(gain); gain.connect(buses[lane])
    automate(gain.gain, at, at + duration, t => gainAt(t + from))
    source.start(Math.max(0, at), offset, duration)
  }

  for (const item of clips) {
    if (item.clip.muted || item.clip.volume <= 0) continue
    const start = Math.max(item.start, from)
    const end = Math.min(item.end, to)
    if (end <= start) continue
    const speed = item.clip.speed || 1
    const sound = await audioOf(item.clip.mediaId, ...heard(item, start, end))
    if (!sound) continue
    const decoded = sound.buffer
    const sourceStart = Math.max(0, sourceTime(item, start) - sound.at)
    const sourceEnd = Math.min(item.clip.out - sound.at, sourceStart + (end - start) * speed)
    let buffer = decoded
    let offset = sourceStart
    if (Math.abs(speed - 1) > 1e-3) {
      // Cut out just this part, then stretch it to the clip's speed with the pitch kept.
      const a = Math.floor(sourceStart * decoded.sampleRate), b = Math.min(decoded.length, Math.ceil(sourceEnd * decoded.sampleRate))
      if (b - a < 16) continue
      const parts = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c).slice(a, b))
      const stretched = timeStretch(parts, speed)
      buffer = new AudioBuffer({ length: stretched[0].length, numberOfChannels: stretched.length, sampleRate: decoded.sampleRate })
      stretched.forEach((data, c) => buffer.copyToChannel(data, c))
      offset = 0
    }
    place(buffer, start - from, offset, end - start, 'video', t => item.clip.volume * clipOpacity(item, t))
  }

  for (const track of project.audio) {
    const lane = track.lane ?? 'music'
    const trackEnd = track.start + track.out - track.in
    const start = Math.max(track.start, from)
    const end = Math.min(trackEnd, to)
    if (end <= start) continue
    const heardFrom = track.in + (start - track.start)
    const sound = await audioOf(track.mediaId, heardFrom, heardFrom + end - start)
    if (!sound) continue
    place(sound.buffer, start - from, Math.max(0, heardFrom - sound.at), end - start, lane,
      t => track.volume * audioFade(track, t - track.start) * (lane === 'music' ? duckingAt(project, t) : 1))
  }

  return context.startRendering()
}

/** The file type a fast export will produce here (MP4 wherever H.264 can be encoded), or null if it can't run. */
export async function fastExportExtension(width: number, height: number): Promise<'mp4' | 'webm' | null> {
  if (!canFastExport()) return null
  const { getFirstEncodableVideoCodec } = await import('mediabunny')
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height }).catch(() => null)
  return codec ? (codec === 'avc' ? 'mp4' : 'webm') : null
}

/** An H.264 encoder setup this browser supports for the size, at a level that covers it. */
export async function h264Config(width: number, height: number, fps: number, bitrate: number): Promise<VideoEncoderConfig | null> {
  const rate = width * height * fps
  const levels = rate <= 1920 * 1088 * 30 ? ['640028', '4d0028', '42e028'] : rate <= 1920 * 1088 * 60 ? ['64002a', '4d002a'] : rate <= 3840 * 2160 * 30 ? ['640033', '4d0033', '640034'] : ['640034', '4d0034']
  for (const level of levels) {
    const config: VideoEncoderConfig = { codec: `avc1.${level}`, width, height, bitrate, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable', avc: { format: 'avc' } }
    const support = await VideoEncoder.isConfigSupported(config).catch(() => null)
    if (support?.supported) return config
  }
  return null
}

/* ── the picture ─────────────────────────────────────────────────── */

/** Decoded frames for one clip, pulled in step with the output frames it appears in. */
class ClipFrames {
  private iterator: AsyncGenerator<VideoSample | null, void, unknown> | null = null
  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null
  private drawn = false
  private track: InputVideoTrack
  private times: number[]
  constructor(track: InputVideoTrack, times: number[]) { this.track = track; this.times = times }

  async next(): Promise<FrameSource | null> {
    if (!this.iterator) {
      const { VideoSampleSink } = await import('mediabunny')
      this.iterator = new VideoSampleSink(this.track).samplesAtTimestamps(this.times)
    }
    const { value } = await this.iterator.next()
    // Closed while it waited: this frame belongs to nobody.
    if (!this.iterator) { value?.close(); return null }
    if (value) {
      const width = value.displayWidth, height = value.displayHeight
      if (!this.canvas || this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height })
      }
      const context = this.canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
      value.draw(context, 0, 0, width, height)
      value.close()
      this.drawn = true
    }
    // A missing frame (a gap in the source) keeps the last one on screen.
    return this.drawn && this.canvas ? { source: this.canvas, width: this.canvas.width, height: this.canvas.height } : null
  }

  async close() {
    const iterator = this.iterator
    this.iterator = null
    this.canvas = null
    await iterator?.return(undefined).catch(() => undefined)
  }
}

export type FastExportArgs = {
  project: VideoProject
  media: MediaItem[]
  /** Main-track clips and overlay clips, placed on the timeline. */
  clips: Placed[]
  from: number
  to: number
  fps: number
  bits: number
  /** The canvas the editor draws a finished frame into (the project's full size). */
  canvas: HTMLCanvasElement
  /** Draws the frame at `t`, using these decoded frames for the video clips. Gives back the canvas it is on: `canvas`, or the renderer's own when nothing goes over the picture. */
  drawFrame: (t: number, frames: Map<string, FrameSource>) => HTMLCanvasElement
  /** Gets the drawing ready again after the page lost its graphics in the background. */
  restore?: () => Promise<void>
  onProgress: (share: number, label: string) => void
}

/** Renders the edit to an MP4 (H.264 + AAC; VP9/Opus WebM where H.264 can't be encoded). */
export async function fastExport(args: FastExportArgs): Promise<{ blob: Blob; extension: 'mp4' | 'webm' }> {
  // Most interruptions are carried on from. When one can't be (the sound's encoder was taken), it is rendered
  // again from here, which is still far quicker than recording it in real time.
  const leaving = watchLeaving()
  let cancelled = false
  const onProgress: FastExportArgs['onProgress'] = (share, label) => { try { args.onProgress(share, label) } catch (error) { cancelled = true; throw error } }
  try {
    for (let again = 0; ; again++) {
      try { return await render({ ...args, onProgress }) } catch (error) {
        if (cancelled || again >= 2 || !(leaving.left() || error instanceof CannotContinue)) throw error
        console.warn('[export] rendering again', error)
        await whenVisible()
        await args.restore?.()
      }
    }
  } finally { leaving.stop() }
}

async function render(args: FastExportArgs): Promise<{ blob: Blob; extension: 'mp4' | 'webm' }> {
  const { project, media, clips, from, to, fps, bits, canvas, drawFrame, onProgress } = args
  const mb = await import('mediabunny')
  const { width, height } = canvas
  const videoCodec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height })
  if (!videoCodec) throw new Error('This browser cannot encode video.')
  const mp4 = videoCodec === 'avc'
  const audioCodec = await mb.getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus'], { numberOfChannels: 2, sampleRate: EXPORT_SAMPLE_RATE })

  // Open every file the edit uses once.
  onProgress(0, 'Getting your clips ready…')
  const used = new Set([...clips.map(item => item.clip.mediaId), ...project.audio.map(track => track.mediaId)])
  const opened = new Map<string, Opened>()
  await Promise.all([...used].map(async id => {
    const item = media.find(entry => entry.id === id)
    if (!item || item.kind === 'image') return
    opened.set(id, await openMedia(item).catch(() => ({ video: null, audio: null, first: 0 })))
  }))

  // Which parts of each file are heard, so only those are decoded, each once.
  const ranges = new Map<string, Range[]>()
  const hear = (id: string, range: Range) => ranges.set(id, [...(ranges.get(id) ?? []), range])
  for (const item of clips) {
    const start = Math.max(item.start, from), end = Math.min(item.end, to)
    if (end <= start || item.clip.muted || item.clip.volume <= 0) continue
    const [first, last] = heard(item, start, end)
    hear(item.clip.mediaId, { from: first, to: last })
  }
  for (const track of project.audio) {
    const start = Math.max(track.start, from), end = Math.min(track.start + track.out - track.in, to)
    if (end > start) hear(track.mediaId, { from: track.in + start - track.start, to: track.in + end - track.start })
  }
  const decoded = new Map<Range, Promise<Sound | null>>()
  for (const [id, list] of ranges) ranges.set(id, joinRanges(list))
  const audioOf = async (id: string, first: number, last: number) => {
    const track = opened.get(id)?.audio
    const range = ranges.get(id)?.find(part => first >= part.from - 1e-6 && last <= part.to + 1e-6)
    if (!track || !range) return null
    if (!decoded.has(range)) decoded.set(range, decodeAudio(track, range.from, range.to).catch(() => null))
    return decoded.get(range)!
  }

  const output = new mb.Output({
    format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
    target: new mb.BufferTarget(),
  })
  // H.264 goes straight to the browser's encoder, several frames in flight, with Mediabunny only writing the file;
  // other codecs use Mediabunny's encoder.
  const bitrate = exportBitrate(width, height, fps, bits)
  const direct = videoCodec === 'avc' ? await h264Config(width, height, fps, bitrate) : null
  const packets = direct ? new mb.EncodedVideoPacketSource('avc') : null
  const canvasSource = direct ? null : new mb.CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2, latencyMode: 'quality' })
  output.addVideoTrack((packets ?? canvasSource)!, { frameRate: fps })
  const sound = audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: 192_000 }) : null
  if (sound) output.addAudioTrack(sound)
  await output.start()

  let failed: unknown = null
  // The sound is mixed while the picture renders, not before it.
  const mixed = sound ? mixSound({ project, clips, audioOf, from, to }).then(async mix => {
    decoded.clear()
    await sound.add(mix)
    sound.close()
  }).catch(error => { failed ??= error }) : null
  // Each video clip's source times, one per output frame it appears in.
  const times = frameTimes(from, to, fps)
  const frames = new Map<string, ClipFrames>()
  /** Decoders for everything from frame `index` on. */
  const open = (index: number) => {
    for (const source of frames.values()) void source.close()
    frames.clear()
    for (const item of clips) {
      const file = opened.get(item.clip.mediaId)
      if (!file?.video) continue
      const own = times.slice(index).filter(t => onAt(item, t)).map(t => Math.max(file.first, sourceTime(item, t)))
      if (own.length) frames.set(item.clip.id, new ClipFrames(file.video, own))
    }
  }
  const shown = new Map<string, FrameSource>()
  const paint = async (index: number) => {
    const t = times[index]
    shown.clear()
    for (const item of clips) {
      const source = frames.get(item.clip.id)
      if (!source) continue
      if (onAt(item, t)) {
        const frame = await source.next()
        if (frame) shown.set(item.clip.id, frame)
      } else if (t >= item.end) {
        // Done with this clip: free its decoder.
        await source.close()
        frames.delete(item.clip.id)
      }
    }
    return drawFrame(t, shown)
  }
  let told = 0
  const onFrame = (index: number) => {
    if (failed) throw failed
    // Telling the screen costs more than drawing a frame, so a few times a second is plenty.
    if (performance.now() - told <= 250) return
    told = performance.now()
    onProgress(0.05 + (0.93 * index) / times.length, 'Rendering your video…')
  }

  try {
    open(0)
    if (direct && packets) {
      await encodeSteadily({
        config: direct, fps, count: times.length, keyEvery: Math.max(1, Math.round(fps * 2)),
        queue: width * height > 1920 * 1080 ? 2 : 6,
        paint,
        rewind: async index => { await args.restore?.(); open(index) },
        write: (chunk, meta) => packets.add(mb.EncodedPacket.fromEncodedChunk(chunk), meta),
        onFrame,
      })
      packets.close()
    } else {
      for (let index = 0; index < times.length; index++) {
        const picture = await paint(index)
        if (picture !== canvas) canvas.getContext('2d')!.drawImage(picture, 0, 0)
        await canvasSource!.add(index / fps, 1 / fps)
        onFrame(index)
      }
      canvasSource!.close()
    }
    await mixed
    if (failed) throw failed
    onProgress(0.99, 'Finishing the file…')
    await output.finalize()
  } catch (error) {
    failed ??= error
    await output.cancel().catch(() => undefined)
    throw error
  } finally {
    for (const source of frames.values()) void source.close()
  }
  const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer
  if (!buffer) throw new Error('The video could not be written.')
  return { blob: new Blob([buffer], { type: mp4 ? 'video/mp4' : 'video/webm' }), extension: mp4 ? 'mp4' : 'webm' }
}
