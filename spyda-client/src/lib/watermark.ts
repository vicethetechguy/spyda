import { useEffect, useState } from 'react'

/**
 * Spyda's preview watermark: the Spyda logo, tiled across flyers and motion
 * previews and baked into their pixels, so a copy pulled from the screen is
 * marked. It clears for a design once its download has been paid for (the
 * download card calls `unlock` with what it saved); downloads themselves are
 * always clean.
 */

const STORE = 'spyda.unlocked.v1'
export const UNLOCK_EVENT = 'spyda:unlocked'
const LOGO = '/assets/spyda-logo.png'

const keyCache = new Map<string, string>()

/** A short, stable key for a source (data URLs are megabytes long). */
export function markKey(source: string): string {
  const hit = keyCache.get(source)
  if (hit) return hit
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995)
  }
  const key = `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${source.length.toString(36)}`
  if (keyCache.size > 400) keyCache.clear()
  keyCache.set(source, key)
  return key
}

/** The key for a motion design: its code. */
export const motionMarkKey = (code: string) => `motion:${code}`

function unlockedSet(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(STORE) || '[]') as string[]) } catch { return new Set() }
}

export function isUnlocked(source?: string | null) {
  return Boolean(source) && unlockedSet().has(markKey(source!))
}

/** Clears the watermark for these sources (after a paid download). */
export function unlock(sources: Array<string | null | undefined>) {
  const set = unlockedSet()
  for (const source of sources) if (source) set.add(markKey(source))
  try { localStorage.setItem(STORE, JSON.stringify([...set].slice(-2000))) } catch { /* storage full or off */ }
  window.dispatchEvent(new CustomEvent(UNLOCK_EVENT))
}

export function useUnlocked(source?: string | null) {
  const [status, setStatus] = useState(() => ({source, open: isUnlocked(source)}))
  useEffect(() => {
    const refresh = () => setStatus({source, open: isUnlocked(source)})
    refresh()
    window.addEventListener(UNLOCK_EVENT, refresh)
    return () => window.removeEventListener(UNLOCK_EVENT, refresh)
  }, [source])
  return status.source === source && status.open
}

let fallback: string | undefined
function fallbackMark() {
  if (fallback) return fallback
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#121212'
  ctx.fillRect(0, 0, 96, 96)
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 74px sans-serif'
  ctx.fillText('S', 23, 75)
  return fallback = canvas.toDataURL()
}

let logo: Promise<{ bitmap: ImageBitmap; dataUrl: string }> | null = null

/** The Spyda logo, decoded once: a bitmap for the page and a data URL for the motion player. */
export function watermarkLogo() {
  logo ??= (async () => {
    const response = await fetch(LOGO)
    if (!response.ok) throw Error('Logo unavailable')
    const blob = await response.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return { bitmap: await createImageBitmap(blob), dataUrl }
  })()
  logo = logo.catch(async () => {
    const dataUrl = fallbackMark()
    return {bitmap: await createImageBitmap(await (await fetch(dataUrl)).blob()), dataUrl}
  })
  logo.catch(() => { logo = null })
  return logo
}

export function useWatermarkLogoUrl(enabled: boolean) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) { setUrl(null); return }
    let active = true
    void watermarkLogo().then(result => { if (active) setUrl(result.dataUrl) }, () => undefined)
    return () => { active = false }
  }, [enabled])
  // The player can initialise before the network logo finishes loading.
  return enabled ? url || fallbackMark() : null
}

/**
 * Paints the watermark over what is on the canvas: a diagonal grid of small
 * Spyda logos with the wordmark, and one larger logo in the middle.
 * Self-contained on purpose: the motion player runs this same function
 * inside its sandbox (as text), so it may not use anything from outside.
 */
export function paintWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, mark: CanvasImageSource) {
  const markWidth = (mark as { width: number }).width || 1
  const markHeight = (mark as { height: number }).height || 1
  const ratio = markWidth / markHeight
  const unit = Math.max(18, Math.min(width, height) * 0.075)
  const logoW = unit * ratio
  const gapX = unit * 4.6
  const gapY = unit * 2.9
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = unit * 0.12
  ctx.translate(width / 2, height / 2)
  ctx.rotate(-Math.PI / 7.5)
  const reach = Math.hypot(width, height) / 2 + unit * 4
  ctx.font = `700 ${Math.round(unit * 0.5)}px "Space Grotesk", system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  // A thin dark outline keeps the white text readable on light designs.
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'
  ctx.lineWidth = Math.max(1, unit * 0.04)
  let row = 0
  for (let y = -reach; y <= reach; y += gapY, row++) {
    for (let x = -reach + (row % 2 ? gapX / 2 : 0); x <= reach; x += gapX) {
      ctx.globalAlpha = 0.34
      ctx.drawImage(mark, x, y - unit / 2, logoW, unit)
      ctx.globalAlpha = 0.3
      ctx.strokeText('SPYDA', x + logoW + unit * 0.22, y)
      ctx.fillText('SPYDA', x + logoW + unit * 0.22, y)
    }
  }
  ctx.restore()
  ctx.save()
  const big = Math.min(width, height) * 0.3
  ctx.globalAlpha = 0.5
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = big * 0.06
  ctx.drawImage(mark, (width - big * ratio) / 2, (height - big) / 2, big * ratio, big)
  ctx.globalAlpha = 0.62
  ctx.font = `700 ${Math.round(big * 0.13)}px "Space Grotesk", system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillStyle = '#ffffff'
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'
  ctx.lineWidth = Math.max(1, big * 0.012)
  ctx.strokeText('PREVIEW · SPYDA', width / 2, (height + big) / 2 + big * 0.06)
  ctx.fillText('PREVIEW · SPYDA', width / 2, (height + big) / 2 + big * 0.06)
  ctx.restore()
}

/** The watermark by itself on a clear canvas, to lay over every frame of a video as it is made. */
export async function watermarkLayer(width: number, height: number) {
  const { bitmap } = await watermarkLogo()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot add the watermark.')
  paintWatermark(ctx, width, height, bitmap)
  return canvas
}

/** A free download: the picture with the watermark baked in, as a PNG (the card converts it to the picked format). */
export async function watermarkImage(blob: Blob): Promise<Blob> {
  const [picture, { bitmap }] = await Promise.all([createImageBitmap(blob), watermarkLogo()])
  const canvas = document.createElement('canvas')
  canvas.width = picture.width
  canvas.height = picture.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot add the watermark.')
  ctx.drawImage(picture, 0, 0)
  picture.close()
  paintWatermark(ctx, canvas.width, canvas.height, bitmap)
  return new Promise((resolve, reject) => canvas.toBlob(out => (out ? resolve(out) : reject(new Error('The watermarked picture could not be made.'))), 'image/png'))
}

const RECORD_TYPES = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']

/**
 * A free download of a video: it is played through once (silently, in real
 * time) with every frame watermarked and re-recorded, sound included.
 */
export async function watermarkVideo(blob: Blob, report: (progress: number) => void): Promise<Blob> {
  const type = typeof MediaRecorder !== 'undefined' ? RECORD_TYPES.find(t => MediaRecorder.isTypeSupported(t)) : undefined
  if (!type) throw new Error('This browser cannot add the watermark to a video.')
  const { bitmap } = await watermarkLogo()
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.src = url
  video.playsInline = true
  video.preload = 'auto'
  let audio: AudioContext | null = null
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve()
      video.onerror = () => reject(new Error('This video could not be opened.'))
    })
    const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight, 1))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale / 2) * 2)
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale / 2) * 2)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot add the watermark.')
    const stream = canvas.captureStream(30)
    // The sound goes to the recording only, so nothing plays out loud.
    try {
      audio = new AudioContext()
      const destination = audio.createMediaStreamDestination()
      audio.createMediaElementSource(video).connect(destination)
      destination.stream.getAudioTracks().forEach(track => stream.addTrack(track))
      await audio.resume()
    } catch { video.muted = true }
    const draw = () => {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      paintWatermark(ctx, canvas.width, canvas.height, bitmap)
    }
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 })
    const chunks: Blob[] = []
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve() })
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
    let running = true
    const paint = () => {
      if (!running) return
      draw()
      if (duration) report(Math.min(0.99, video.currentTime / duration))
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(paint)
      else requestAnimationFrame(paint)
    }
    video.currentTime = 0
    draw()
    recorder.start(500)
    await video.play()
    paint()
    await new Promise<void>((resolve, reject) => {
      video.onended = () => resolve()
      video.onerror = () => reject(new Error('The video stopped while the watermark was added.'))
    })
    running = false
    draw()
    recorder.stop()
    await stopped
    report(1)
    return new Blob(chunks, { type: type.split(';')[0] })
  } finally {
    video.pause()
    URL.revokeObjectURL(url)
    void audio?.close().catch(() => undefined)
  }
}
