import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Pause, Play } from '../ui/icons'
import { paintWatermark, useUnlocked, watermarkLogo } from '../../lib/watermark'

/**
 * Flyers and videos drawn onto a <canvas> instead of <img> and <video>.
 *
 * Image and video downloader extensions collect what the page shows by
 * scanning <img>, <video>, <source>, srcset, CSS background images and links
 * to media files. Canvas reduces simple DOM discovery. It cannot secure a network response. The picture is decoded
 * off the page (fetch + createImageBitmap, or a detached Image), and a video
 * plays in a detached <video> element whose frames are painted onto the
 * canvas. Right-click "Save image as" and dragging are blocked as well.
 */

const MAX_EDGE = 2400
const cache = new Map<string, Promise<ImageBitmap | HTMLImageElement>>()

function decode(src: string): Promise<ImageBitmap | HTMLImageElement> {
  const hit = cache.get(src)
  if (hit) return hit
  const job = (async () => {
    try {
      const response = await fetch(src, { credentials: 'same-origin' })
      if (!response.ok) throw new Error(String(response.status))
      return await createImageBitmap(await response.blob())
    } catch {
      // Cross-origin without CORS: a detached image draws fine (it is never in the page).
      return await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image()
        image.decoding = 'async'
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('The picture could not be loaded.'))
        image.src = src
      })
    }
  })()
  cache.set(src, job)
  job.catch(() => cache.delete(src))
  if (cache.size > 80) cache.delete(cache.keys().next().value as string)
  return job
}

const block = (event: MouseEvent) => event.preventDefault()

type SecureImageProps = {
  src?: string | null
  alt?: string
  className?: string
  style?: CSSProperties
  onLoad?: () => void
  onClick?: (event: MouseEvent<HTMLCanvasElement>) => void
  /** Caps the canvas size. */
  maxEdge?: number
  /** The person's own picture (an upload, a draft they are editing): no watermark. */
  clean?: boolean
  /** What a paid download unlocks this picture by; defaults to `src`. */
  unlockKey?: string
  /** Shown in the picture's place when it can't be loaded. */
  missing?: ReactNode
}

/** Use like <img>: same classes (object-fit works on a canvas too). */
export function SecureImage({ src, alt = '', className = '', style, onLoad, onClick, maxEdge = MAX_EDGE, clean, unlockKey, missing }: SecureImageProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const unlocked = useUnlocked(clean ? null : unlockKey ?? src)
  const marked = !clean && !unlocked

  useEffect(() => {
    setReady(false)
    setFailed(false)
    if (!src) return
    let active = true
    Promise.all([decode(src), marked ? watermarkLogo() : null]).then(([picture, logo]) => {
      const node = canvas.current
      if (!active || !node) return
      const width = 'naturalWidth' in picture ? picture.naturalWidth : picture.width
      const height = 'naturalHeight' in picture ? picture.naturalHeight : picture.height
      const scale = Math.min(1, (marked ? Math.min(960, maxEdge) : maxEdge) / Math.max(width, height, 1))
      node.width = Math.max(1, Math.round(width * scale))
      node.height = Math.max(1, Math.round(height * scale))
      const context = node.getContext('2d')
      if (!context) return
      context.imageSmoothingQuality = 'high'
      const buffer = document.createElement('canvas')
      buffer.width = node.width
      buffer.height = node.height
      const ctx = buffer.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(picture, 0, 0, node.width, node.height)
      // Baked into the pixels: a copy taken from the screen carries it too.
      if (logo) paintWatermark(ctx, node.width, node.height, logo.bitmap)
      context.drawImage(buffer, 0, 0)
      setReady(true)
      onLoad?.()
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [src, maxEdge, marked]) // eslint-disable-line react-hooks/exhaustive-deps

  if (missing && (failed || !src)) {
    return <div role="img" aria-label={alt || undefined} className="flex h-full w-full flex-col items-center justify-center gap-2 text-[11px] text-muted-foreground">{missing}</div>
  }

  return (
    <canvas
      ref={canvas}
      width={1}
      height={1}
      role="img"
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
      onContextMenu={block}
      onDragStart={block}
      onClick={onClick}
      className={`select-none transition-opacity duration-200 ${ready ? 'opacity-100' : 'opacity-0'} ${className}`}
      style={{ WebkitTouchCallout: 'none', ...style } as CSSProperties}
    />
  )
}

export type SecureVideoHandle = { video: HTMLVideoElement | null }

type SecureVideoProps = {
  src: string
  className?: string
  autoPlay?: boolean
  controls?: boolean
  loop?: boolean
  muted?: boolean
  onPlay?: () => void
  onPause?: () => void
  onEnded?: () => void
  onClick?: () => void
}

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * A video whose <video> element never enters the page: it plays detached and
 * each frame is painted onto a canvas. The handle exposes the element so
 * callers can play, pause and seek it as before.
 */
export const SecureVideo = forwardRef<SecureVideoHandle, SecureVideoProps>(function SecureVideo(
  { src, className = '', autoPlay, controls, loop, muted, onPlay, onPause, onEnded, onClick },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const handlers = useRef({ onPlay, onPause, onEnded })
  handlers.current = { onPlay, onPause, onEnded }

  useImperativeHandle(ref, () => ({ get video() { return videoRef.current } }), [])

  useEffect(() => {
    const video = document.createElement('video')
    video.playsInline = true
    video.preload = 'auto'
    video.loop = Boolean(loop)
    video.muted = Boolean(muted)
    videoRef.current = video
    let frame = 0
    let stopped = false
    const paint = () => {
      const node = canvas.current
      if (!node || !video.videoWidth) return
      if (node.width !== video.videoWidth || node.height !== video.videoHeight) { node.width = video.videoWidth; node.height = video.videoHeight }
      node.getContext('2d')?.drawImage(video, 0, 0, node.width, node.height)
      setTime(video.currentTime)
    }
    const loopPaint = () => {
      if (stopped) return
      paint()
      if (!video.paused && !video.ended) {
        frame = 'requestVideoFrameCallback' in video
          ? (video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(loopPaint)
          : window.requestAnimationFrame(loopPaint)
      }
    }
    const listeners: Array<[string, () => void]> = [
      ['loadedmetadata', () => setDuration(video.duration || 0)],
      ['loadeddata', paint],
      ['seeked', paint],
      ['play', () => { setPlaying(true); handlers.current.onPlay?.(); loopPaint() }],
      ['pause', () => { setPlaying(false); handlers.current.onPause?.() }],
      ['ended', () => { setPlaying(false); handlers.current.onEnded?.() }],
    ]
    for (const [name, fn] of listeners) video.addEventListener(name, fn)
    video.src = src
    if (autoPlay) void video.play().catch(() => undefined)
    return () => {
      stopped = true
      window.cancelAnimationFrame(frame)
      for (const [name, fn] of listeners) video.removeEventListener(name, fn)
      video.pause()
      video.removeAttribute('src')
      video.load()
      videoRef.current = null
    }
  }, [src]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (videoRef.current) videoRef.current.muted = Boolean(muted) }, [muted])

  const toggle = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play().catch(() => undefined)
    else video.pause()
  }, [])

  return (
    <div className={`relative ${controls ? 'group' : ''} ${className}`} onContextMenu={block}>
      <canvas ref={canvas} width={16} height={9} onClick={onClick ?? (controls ? toggle : undefined)} onDragStart={block}
        className="block h-full max-h-[inherit] w-full max-w-[inherit] select-none object-contain" style={{ WebkitTouchCallout: 'none' } as CSSProperties} />
      {controls ? (
        <div className="absolute inset-x-2 bottom-2 flex items-center gap-2.5 rounded-full bg-black/60 px-2 py-1.5 backdrop-blur transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
          <button type="button" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-black">
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 translate-x-[1px]" />}
          </button>
          <input type="range" min={0} max={duration || 0} step={0.01} value={Math.min(time, duration || 0)} aria-label="Seek"
            onChange={event => { const video = videoRef.current; if (video) video.currentTime = Number(event.target.value) }}
            className="h-1 min-w-0 flex-1 cursor-pointer accent-[#9dfab0]" />
          <span className="shrink-0 pr-1.5 font-mono text-[11px] tabular-nums text-white/80">{clock(time)} / {clock(duration)}</span>
        </div>
      ) : null}
    </div>
  )
})
