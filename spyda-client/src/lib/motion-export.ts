import { motionDocument, playerConfig, type MotionPlayerConfig, type MotionPlayerMessage } from './motion-harness'
import { EXPORT_SAMPLE_RATE, exportBitrate, h264Config } from './video/fast-export'
import { encodeSteadily } from './video/steady-encode'
import { SOUND_EFFECTS, renderSoundEffect } from './video/sound-effects'
import type { SoundCue } from './motion-pipeline'

/**
 * Renders a motion design offline: a hidden sandboxed player draws each frame
 * on request and hands it back as a bitmap, so every frame is exact (no
 * screen recording). The music and the spec's sound cues are mixed offline
 * and muxed in, then the file is opened again and checked.
 */

/** A hidden player that draws the frame at any time on request. */
export class MotionFrames {
  private frame: HTMLIFrameElement
  private waiting = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void }>()
  private ready: Promise<void>
  private count = 0
  private onMessage: (event: MessageEvent<MotionPlayerMessage>) => void

  constructor(config: MotionPlayerConfig) {
    this.frame = document.createElement('iframe')
    this.frame.setAttribute('sandbox', 'allow-scripts')
    this.frame.setAttribute('aria-hidden', 'true')
    const size = playerConfig(config)
    // Off screen but laid out at full size, so the canvas renders normally.
    Object.assign(this.frame.style, { position: 'fixed', left: '-10000px', top: '0', width: `${size.width}px`, height: `${size.height}px`, border: '0', pointerEvents: 'none', opacity: '0' })
    let settle: { resolve: () => void; reject: (error: Error) => void } = { resolve: () => undefined, reject: () => undefined }
    this.ready = new Promise<void>((resolve, reject) => { settle = { resolve, reject } })
    this.onMessage = event => {
      if (event.source !== this.frame.contentWindow || event.data?.source !== 'spyda-motion') return
      const message = event.data
      if (message.type === 'loaded') this.frame.contentWindow?.postMessage({ type: 'init', config: size }, '*')
      else if (message.type === 'ready') { this.frame.contentWindow?.postMessage({ type: 'seek', t: 0 }, '*'); settle.resolve() }
      else if (message.type === 'error') {
        const error = new Error(message.message)
        settle.reject(error)
        for (const waiter of this.waiting.values()) waiter.reject(error)
        this.waiting.clear()
      } else if (message.type === 'frame' || message.type === 'snapshot' || message.type === 'frame-error') {
        const waiter = this.waiting.get(message.id)
        if (!waiter) return
        this.waiting.delete(message.id)
        if (message.type === 'frame-error') waiter.reject(new Error(message.message))
        else waiter.resolve(message.type === 'frame' ? message.bitmap : message.image)
      }
    }
    window.addEventListener('message', this.onMessage)
    this.frame.srcdoc = motionDocument(config)
    document.body.appendChild(this.frame)
  }

  whenReady(timeout = 30_000) {
    return Promise.race([this.ready, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The animation did not start.')), timeout))])
  }

  private ask<T>(message: Record<string, unknown>): Promise<T> {
    const id = `m${++this.count}`
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.frame.contentWindow?.postMessage({ ...message, id }, '*')
    })
  }

  bitmap(t: number) { return this.ask<ImageBitmap>({ type: 'frame', t }) }
  snapshot(t: number, width = 640) { return this.ask<string>({ type: 'snapshot', t, width }) }

  dispose() {
    window.removeEventListener('message', this.onMessage)
    this.frame.remove()
    for (const waiter of this.waiting.values()) waiter.reject(new Error('Stopped.'))
    this.waiting.clear()
  }
}

/* ── the sound ───────────────────────────────────────────────────── */

/** The effect for a cue id, or one whose name matches (models sometimes use names). */
export function effectFor(id: string) {
  const key = id.toLowerCase().trim()
  return SOUND_EFFECTS.find(effect => effect.id === key)
    ?? SOUND_EFFECTS.find(effect => effect.name.toLowerCase().includes(key) || key.includes(effect.id))
}

const effectCache = new Map<string, Promise<ArrayBuffer>>()
async function effectAudio(id: string): Promise<ArrayBuffer | null> {
  const effect = effectFor(id)
  if (!effect) return null
  if (!effectCache.has(effect.id)) effectCache.set(effect.id, renderSoundEffect(effect).then(file => file.arrayBuffer()))
  return (await effectCache.get(effect.id)!).slice(0)
}

/** Music (faded in and out) and the sound cues, mixed to the video's length. */
type OverlayTrack = {src:string;start:number;end:number;offset:number;volume:number;muted:boolean;fade:number;name:string}
export async function mixMotionSound(duration: number, cues: SoundCue[], music: Blob | null, volume = 0.72, loop = false, tracks:OverlayTrack[] = []): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined' || (!music && !cues.length && !tracks.some(t=>!t.muted))) return null
  const context = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(duration * EXPORT_SAMPLE_RATE), sampleRate: EXPORT_SAMPLE_RATE })
  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = -2; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.003; limiter.release.value = 0.15
  limiter.connect(context.destination)

  if (music) {
    const buffer = await context.decodeAudioData(await music.arrayBuffer()).catch(() => null)
    if (loop && !buffer) throw new Error('Cannot decode this soundtrack. Choose a different file.')
    if (buffer) {
      const source = context.createBufferSource()
      source.loop = loop
      source.buffer = buffer
      const gain = context.createGain()
      const fadeOut = Math.min(1.2, duration / 4)
      gain.gain.setValueAtTime(0, 0)
      gain.gain.linearRampToValueAtTime(volume, 0.06)
      gain.gain.setValueAtTime(volume, Math.max(0.07, duration - fadeOut))
      gain.gain.linearRampToValueAtTime(0, duration)
      source.connect(gain); gain.connect(limiter)
      source.start(0, 0, duration)
    }
  }
  for (const track of tracks) {
    if(track.muted)continue
    const bytes=await (await fetch(track.src)).arrayBuffer()
    const clip=await context.decodeAudioData(bytes).catch(()=>null)
    if(!clip||track.offset>=clip.duration)throw new Error('Check the audio file and source offset for '+track.name)
    const start=track.start*duration
    const length=Math.min((track.end-track.start)*duration,clip.duration-track.offset)
    const fade=Math.min(track.fade,length/2)
    const source=context.createBufferSource()
    source.buffer=clip
    const gain=context.createGain()
    gain.gain.setValueAtTime(fade?0:track.volume,start)
    if(fade){
      gain.gain.linearRampToValueAtTime(track.volume,start+fade)
      gain.gain.setValueAtTime(track.volume,start+length-fade)
      gain.gain.linearRampToValueAtTime(0,start+length)
    }
    source.connect(gain);gain.connect(limiter)
    source.start(start,track.offset,length)
  }
  for (const cue of cues) {
    const data = await effectAudio(cue.effect)
    if (!data) continue
    const buffer = await context.decodeAudioData(data).catch(() => null)
    if (!buffer || cue.at >= duration) continue
    const source = context.createBufferSource()
    source.buffer = buffer
    const gain = context.createGain()
    gain.gain.value = 0.85
    source.connect(gain); gain.connect(limiter)
    source.start(Math.max(0, cue.at))
  }
  return context.startRendering()
}

/* ── the picture ─────────────────────────────────────────────────── */

export type RenderResult = { blob: Blob; extension: 'mp4' | 'webm'; checks: string[]; ok: boolean }

/** How much a frame varies: near 0 means a blank (one-colour) frame. */
function frameVariety(bitmap: ImageBitmap | HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  canvas.width = 32; canvas.height = 32
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, 32, 32)
  const { data } = context.getImageData(0, 0, 32, 32)
  let sum = 0, squares = 0
  for (let i = 0; i < data.length; i += 4) { const v = (data[i] + data[i + 1] + data[i + 2]) / 3; sum += v; squares += v * v }
  const n = data.length / 4
  return Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2))
}

export async function renderMotionVideo(args: {
  config: MotionPlayerConfig
  paint?: (context: CanvasRenderingContext2D, width:number, height:number, t:number)=>void
  tracks?: OverlayTrack[]
  volume?: number
  fps?: number
  cues: SoundCue[]
  music: Blob | null
  onProgress: (share: number, label: string) => void
  signal?: AbortSignal
}): Promise<RenderResult> {
  const { config, cues, music, onProgress, signal } = args
  const fps = args.fps ?? 30
  const size = playerConfig(config)
  const duration = config.duration
  const mb = await import('mediabunny')
  const videoCodec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: size.width, height: size.height })
  if (!videoCodec) throw new Error('This browser cannot encode video. Try Chrome or Edge on a computer.')
  const mp4 = videoCodec === 'avc'
  const audioCodec = await mb.getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus'], { numberOfChannels: 2, sampleRate: EXPORT_SAMPLE_RATE })

  onProgress(0, 'Mixing music and sound effects…')
  if (args.paint && !audioCodec && (music || cues.length || args.tracks?.some(t=>!t.muted))) throw new Error('Audio encoding unavailable. Choose a different browser or remove audio.')
  const mix = audioCodec ? await mixMotionSound(duration, cues, music, args.volume, !!args.paint, args.tracks) : null

  onProgress(0.04, 'Starting the animation…')
  const frames = args.paint ? null : new MotionFrames(config)
  try {
    await frames?.whenReady()
    const canvas = document.createElement('canvas')
    canvas.width = size.width; canvas.height = size.height
    const context = canvas.getContext('2d')!
    const output = new mb.Output({
      format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
      target: new mb.BufferTarget(),
    })
    const bitrate = exportBitrate(size.width, size.height, fps, 1.2)
    const direct = videoCodec === 'avc' ? await h264Config(size.width, size.height, fps, bitrate) : null
    const packets = direct ? new mb.EncodedVideoPacketSource('avc') : null
    const source = direct ? null : new mb.CanvasSource(canvas, { codec: videoCodec, bitrate, keyFrameInterval: 2, latencyMode: 'quality' })
    output.addVideoTrack((packets ?? source)!, { frameRate: fps })
    const sound = audioCodec && mix ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: 192_000 }) : null
    if (sound) output.addAudioTrack(sound)
    await output.start()
    if (sound && mix) { await sound.add(mix); sound.close() }

    const total = Math.max(1, Math.round(duration * fps))
    let variety = 0
    const paint = async (index: number) => {
      if (args.paint) args.paint(context,size.width,size.height,index/fps)
      else {
        const bitmap = await frames!.bitmap(index/fps)
        context.drawImage(bitmap,0,0,size.width,size.height)
        bitmap.close()
      }
      if (index % Math.max(1, Math.round(fps)) === 0) variety = Math.max(variety, frameVariety(canvas))
      return canvas
    }
    const onFrame = (index: number) => {
      if (signal?.aborted) throw new Error('Export stopped.')
      if (index % 5 === 0) onProgress(0.06 + (0.88 * index) / total, `Rendering frame ${index + 1} of ${total}…`)
    }
    if (direct && packets) {
      // Leaving for a call does not start it over.
      await encodeSteadily({
        config: direct, fps, count: total, keyEvery: Math.max(1, Math.round(fps * 2)), queue: size.width * size.height > 1920 * 1080 ? 2 : 6,
        paint, rewind: () => undefined, onFrame,
        write: (chunk, meta) => packets.add(mb.EncodedPacket.fromEncodedChunk(chunk), meta),
      })
      packets.close()
    } else {
      for (let index = 0; index < total; index++) { await paint(index); await source!.add(index / fps, 1 / fps); onFrame(index) }
      source!.close()
    }
    onProgress(0.96, 'Finishing the file…')
    await output.finalize()
    const buffer = (output.target as InstanceType<typeof mb.BufferTarget>).buffer
    if (!buffer) throw new Error('The video could not be written.')
    const blob = new Blob([buffer], { type: mp4 ? 'video/mp4' : 'video/webm' })

    onProgress(0.98, 'Checking the file…')
    const { checks, ok } = await verifyVideo(blob, { width: size.width, height: size.height, duration, audio: Boolean(sound), variety })
    return { blob, extension: mp4 ? 'mp4' : 'webm', checks, ok }
  } finally {
    frames?.dispose()
  }
}

/** Opens the finished file and checks what a platform would: size, length, sound, and that the picture is not blank. */
export async function verifyVideo(blob: Blob, expected: { width: number; height: number; duration: number; audio: boolean; variety: number }) {
  const mb = await import('mediabunny')
  const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS })
  const checks: string[] = []
  let ok = true
  const fail = (line: string) => { ok = false; checks.push(`✗ ${line}`) }
  const pass = (line: string) => checks.push(`✓ ${line}`)
  try {
    const video = await input.getPrimaryVideoTrack()
    const duration = await input.computeDuration()
    if (!video) fail('No picture in the file')
    else if (video.displayWidth !== expected.width || video.displayHeight !== expected.height) fail(`Size is ${video.displayWidth}×${video.displayHeight}, expected ${expected.width}×${expected.height}`)
    else pass(`${video.displayWidth}×${video.displayHeight}`)
    if (Math.abs(duration - expected.duration) > 0.25) fail(`Length is ${duration.toFixed(2)} s, expected ${expected.duration} s`)
    else pass(`${duration.toFixed(1)} s long`)
    const audio = await input.getPrimaryAudioTrack().catch(() => null)
    if (expected.audio && !audio) fail('The sound is missing')
    else pass(audio ? 'Sound included' : 'Silent (no music or sound cues)')
    if (expected.variety < 2) fail('The picture looks blank')
    else pass('Picture has content')
    pass(`${(blob.size / 1024 / 1024).toFixed(1)} MB`)
  } catch (error) {
    fail(`The file could not be read back: ${error instanceof Error ? error.message : String(error)}`)
  }
  return { checks, ok }
}
