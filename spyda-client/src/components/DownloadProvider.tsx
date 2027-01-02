import { unlock, watermarkImage, watermarkVideo } from '../lib/watermark'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Coins, Download, Gift, Gauge, Loader2, X } from './ui/icons'
import { useAuth } from '../lib/AuthContext'
import { supabase } from '../lib/supabase'
import { COMPRESS_PRICE, DOWNLOAD_PRICE, chargeForDownload, isProjectPaid, type DownloadKind } from '../lib/download-charge'
import { canCompressVideo, compressImage, compressVideo, formatBytes } from '../lib/compress'
import { devPreviewEnabled } from '../lib/dev-preview'
import { IMAGE_FORMATS, canWriteWebp, convertImage, formatOfName, type ImageFormat } from '../lib/image-format'
import { MOTION_FORMATS, isMotion, type MotionFormat } from '../lib/animation-export'
import { isFreePeriod } from '../lib/free-period'
import { useSheetDrag } from '../lib/useSheetDrag'

/**
 * Every download in Spyda goes through here: a sheet from the bottom on phones,
 * a card on computers, with the design, its progress and Cancel. It shows the price
 * (100 credits, +50 with the compressor) and the balance; the file is built
 * (and compressed, when the switch is on), then charged, and only saved once
 * the charge succeeds — so nothing is debited for a download that never
 * finished, and nothing is saved without paying. Pictures and videos can
 * also be saved free, with the Spyda watermark baked in. A project is paid for
 * once: after that it downloads free on every device of the account.
 */

export { DOWNLOAD_PRICE, COMPRESS_PRICE }
export type { DownloadKind }

export type DownloadRequest = {
  /** File name, with extension. */
  name: string
  kind: DownloadKind
  /** What is being downloaded, for the card's title. */
  title?: string
  /** Builds the file. `report` updates the card's progress (0..1). `watermark` is only asked of a file that `marksItself`. `show` plays a frame on the card as it is made. */
  produce: (report: (progress: number, label?: string) => void, watermark?: boolean, show?: (frame: HTMLCanvasElement) => void) => Promise<Blob>
  /** `produce` can put the watermark in as it builds the file, so a free video is not made twice. */
  marksItself?: boolean
  /** Offer the compressor (images and video). Defaults to true for those kinds. */
  compressible?: boolean
  /** The project this belongs to, the same on every device (`flyer:<id>`). Once paid for, it downloads free. */
  project?: string
  /** Previews this download unlocks once paid (their watermark clears): sources or motion keys. */
  unlocks?: Array<string | null | undefined>
  /** Pictures: the format to start on. Otherwise the user's last pick. The user can change it on the card. */
  format?: ImageFormat | MotionFormat
  /** Designs that can move: adds MP4 and GIF to the formats. `watermark` marks every frame, for a free download. */
  animation?: { moving: boolean; seconds: number; produce: (format: MotionFormat, report: (progress: number, label?: string) => void, watermark: boolean) => Promise<Blob> }
  /** What the sheet shows while the file is made. Otherwise the file itself, once it is ready. */
  preview?: string | null | (() => string | null)
  /** Always free (subtitles, the beta flyer): no price, it starts right away. */
  gratis?: boolean
  /** Pictures: start with rounded corners on or off. Otherwise the user's last pick. */
  rounded?: boolean
}

const savedFormat = (): ImageFormat | null => {
  try { return formatOfName(`.${window.localStorage.getItem('spyda.downloadFormat') ?? ''}`) } catch { return null }
}

type Phase =
  | { step: 'confirm' }
  | { step: 'working'; label: string; progress: number; charging?: boolean }
  | { step: 'done'; before: number; after: number; compressed: boolean; charged: number; balance: number | null; name: string; free?: boolean; repeat?: boolean }
  | { step: 'error'; message: string }

/** Thrown into the work when the person presses Cancel. */
export class DownloadCancelled extends Error {
  constructor() { super('Download cancelled.'); this.name = 'DownloadCancelled' }
}

type Preview = { url: string; video: boolean }

type Pending = { request: DownloadRequest; resolve: (ok: boolean) => void }

const DownloadContext = createContext<((request: DownloadRequest) => Promise<boolean>) | null>(null)

/** Opens the Spyda download card; resolves true once the file is saved and paid for. */
export function useDownload() {
  const download = useContext(DownloadContext)
  if (!download) throw new Error('useDownload needs a DownloadProvider.')
  return download
}

export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.rel = 'noopener'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** The bytes behind a URL (data:, blob: or a signed link), for the download card. */
export async function fetchBlob(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('This file could not be fetched. Nothing was charged.')
  return response.blob()
}

/** Browsers without MP4 write WebM instead; the name says what the file is. */
const named = (name: string, blob: Blob) => (blob.type === 'video/webm' ? name.replace(/\.mp4$/i, '.webm') : name)

const previewWithoutAccount = () => devPreviewEnabled()

async function chargeDownload(request: DownloadRequest, compressed: boolean, name: string, signedIn: boolean) {
  if (!signedIn && previewWithoutAccount()) return { balance: null, charged: 0 }
  if (!signedIn) throw new Error('Sign in to download.')
  const charge = await chargeForDownload(request.kind, compressed, name, request.project)
  if (charge.balance != null) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: charge.balance } }))
  return charge
}

export function DownloadProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [pending, setPending] = useState<Pending | null>(null)
  const [phase, setPhase] = useState<Phase>({ step: 'confirm' })
  const [compress, setCompress] = useState(() => {
    try { return window.localStorage.getItem('spyda.compressDownloads') === 'true' } catch { return false }
  })
  const [balance, setBalance] = useState<number | null>(null)
  // In the free period every download is free and clean, paid for before or not.
  const gift = isFreePeriod()
  // null while the server is asked whether this project is already paid for.
  const [paidBefore, setPaid] = useState<boolean | null>(false)
  const paid = gift || paidBefore
  const [format, setFormat] = useState<ImageFormat | MotionFormat>('png')
  const [rounded, setRounded] = useState(() => {
    try { return window.localStorage.getItem('spyda.downloadRounded') !== 'false' } catch { return true }
  })
  const toggleRounded = () => setRounded(on => {
    try { window.localStorage.setItem('spyda.downloadRounded', String(!on)) } catch { /* storage off */ }
    return !on
  })
  const closeTimer = useRef(0)
  /** The download being made; Cancel turns it over, and whatever it still finishes is thrown away. */
  const run = useRef({ cancelled: false })
  const [preview, setPreview] = useState<Preview | null>(null)
  // The video plays on the card while it is made: each new frame is painted here, small and not too often.
  const screen = useRef<HTMLCanvasElement | null>(null)
  const painted = useRef(0)
  const [playing, setPlaying] = useState(false)
  const showFrame = useCallback((frame: HTMLCanvasElement) => {
    const canvas = screen.current, now = performance.now()
    if (!canvas || document.hidden || now - painted.current < 50) return
    painted.current = now
    const scale = Math.min(1, 640 / Math.max(frame.width, frame.height))
    const width = Math.max(1, Math.round(frame.width * scale)), height = Math.max(1, Math.round(frame.height * scale))
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
    canvas.getContext('2d')?.drawImage(frame, 0, 0, width, height)
    setPlaying(true)
  }, [])
  const [closing, setClosing] = useState(false)
  const madePreview = useRef('')
  const dropPreview = () => { if (madePreview.current) URL.revokeObjectURL(madePreview.current); madePreview.current = '' }

  const download = useCallback((request: DownloadRequest) => new Promise<boolean>(resolve => {
    window.clearTimeout(closeTimer.current)
    dropPreview()
    let picture: string | null = null
    try { picture = (typeof request.preview === 'function' ? request.preview() : request.preview) || null } catch { /* a design with a picture from another site cannot be read */ }
    setPreview(picture ? { url: picture, video: false } : null)
    setPlaying(false)
    setClosing(false)
    setPhase(request.gratis ? { step: 'working', label: 'Preparing your file…', progress: 0 } : { step: 'confirm' })
    setPaid(request.project && user ? null : false)
    const start = request.format ?? savedFormat() ?? 'png'
    setFormat(start === 'webp' && !canWriteWebp() ? 'png' : start)
    if (request.rounded !== undefined) setRounded(request.rounded)
    else {
      try { setRounded(window.localStorage.getItem('spyda.downloadRounded') !== 'false') } catch { /* storage off */ }
    }
    setPending({ request, resolve })
  }), [user])

  // The balance, for the card.
  useEffect(() => {
    if (!pending || !user || pending.request.gratis) { setBalance(null); return }
    let active = true
    void Promise.resolve(supabase.from('profiles').select('wallet_balance').eq('id', user.id).maybeSingle()).then(({ data }) => {
      if (active) setBalance(data ? Number(data.wallet_balance ?? 0) : null)
    })
    return () => { active = false }
  }, [pending, user])

  useEffect(() => {
    const project = pending?.request.project
    if (!pending || !project || !user) { setPaid(false); return }
    let active = true
    const settle = (value: boolean) => { if (active) { active = false; setPaid(value) } }
    // A slow answer never holds the download up; the charge itself is still free when it should be.
    const timer = window.setTimeout(() => settle(false), 5000)
    void isProjectPaid(project, pending.request.name).then(settle)
    return () => { active = false; window.clearTimeout(timer) }
  }, [pending, user])

  useEffect(() => {
    try { window.localStorage.setItem('spyda.compressDownloads', String(compress)) } catch { /* storage off */ }
  }, [compress])

  /** Slides the sheet away, then lets it go. */
  const dismiss = useCallback((after = 0) => {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => {
      setClosing(true)
      closeTimer.current = window.setTimeout(() => { setPending(null); setClosing(false); setPreview(null); dropPreview() }, 220)
    }, after)
  }, [])
  const finish = useCallback((ok: boolean) => {
    pending?.resolve(ok)
    dismiss()
  }, [dismiss, pending])
  const cancel = () => { run.current.cancelled = true; finish(false) }

  const request = pending?.request
  const isImage = request?.kind === 'image'
  const motion = isImage && request?.animation && isMotion(format) ? { format, ...request.animation } : null
  const formats = [...IMAGE_FORMATS, ...(request?.animation ? MOTION_FORMATS : [])]
  const pickFormat = (next: ImageFormat | MotionFormat) => {
    setFormat(next)
    // An animation is this download's choice, not the usual one for pictures.
    if (isMotion(next)) return
    try { window.localStorage.setItem('spyda.downloadFormat', next) } catch { /* storage off */ }
  }
  const fileName = request ? (isImage ? request.name.replace(/\.[a-z0-9]+$/i, '') + `.${format}` : request.name) : ''
  // PNG is already lossless and PDF wraps the picture, so the compressor is for JPG and WebP.
  const canCompress = Boolean(request && (request.compressible ?? request.kind !== 'file') && (request.kind !== 'video' || canCompressVideo()) && (!isImage || format === 'jpg' || format === 'webp'))
  const useCompressor = canCompress && compress
  const price = paid ? 0 : DOWNLOAD_PRICE + (useCompressor ? COMPRESS_PRICE : 0)
  const short = balance != null && balance < price

  // Pictures and videos can be saved without credits, watermarked.
  const canGoFree = !paid && (request?.kind === 'image' || request?.kind === 'video')

  /** A new piece of work, and the check it makes at every step: after Cancel nothing is charged or saved. */
  const begin = () => {
    const mine = { cancelled: false }
    run.current = mine
    const startedAt = Date.now()
    const check = () => { if (mine.cancelled) throw new DownloadCancelled() }
    return {
      mine,
      check,
      show: (blob: Blob) => {
        check()
        const video = blob.type.startsWith('video/')
        // A finished video takes the place of its still picture, so the card keeps moving.
        if ((preview && !video) || !/^(image|video)\//.test(blob.type)) return
        dropPreview()
        madePreview.current = URL.createObjectURL(blob)
        setPreview({ url: madePreview.current, video: blob.type.startsWith('video/') })
      },
      /** Small files are ready at once; the sheet still stays long enough to be read. */
      settle: async () => { await new Promise(resolve => window.setTimeout(resolve, Math.max(0, 700 - (Date.now() - startedAt)))); check() },
    }
  }

  const startFree = async () => {
    if (!request) return
    const { mine, check, show, settle } = begin()
    try {
      setPhase({ step: 'working', label: request.kind === 'video' ? 'Rendering your video…' : 'Preparing your file…', progress: 0 })
      const report = (progress: number, label?: string) => { check(); setPhase(current => (current.step === 'working' ? { step: 'working', label: label ?? current.label, progress: Math.max(current.progress, progress * 0.4) } : current)) }
      let blob = motion ? await motion.produce(motion.format, (progress, label) => report(progress * 2.4, label), true)
        : request.marksItself ? await request.produce((progress, label) => report(progress * 2.4, label), true, showFrame) : await request.produce(report, false, showFrame)
      check()
      let name = fileName
      if (motion || request.marksItself) name = named(name, blob)
      else if (isImage && !isMotion(format)) {
        setPhase({ step: 'working', label: 'Adding the Spyda watermark…', progress: 0.5 })
        blob = await watermarkImage(blob)
        check()
        setPhase({ step: 'working', label: `Saving as ${format.toUpperCase()}…`, progress: 0.8 })
        blob = await convertImage(blob, format, 0.95, rounded)
      } else {
        setPhase({ step: 'working', label: 'Adding the Spyda watermark — this plays through once…', progress: 0.4 })
        blob = await watermarkVideo(blob, progress => { if (!mine.cancelled) setPhase({ step: 'working', label: 'Adding the Spyda watermark — this plays through once…', progress: 0.4 + progress * 0.58 }) })
        const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
        name = /\.[a-z0-9]+$/i.test(name) ? name.replace(/\.[a-z0-9]+$/i, `.${ext}`) : `${name}.${ext}`
      }
      show(blob)
      await settle()
      saveBlob(blob, name)
      setPhase({ step: 'done', before: blob.size, after: blob.size, compressed: false, charged: 0, balance: null, name, free: true })
      pending?.resolve(true)
      dismiss(3200)
    } catch (error) {
      if (mine.cancelled) return
      setPhase({ step: 'error', message: error instanceof Error ? error.message : 'The download did not finish.' })
    }
  }

  const start = async () => {
    if (!request) return
    const { mine, check, show, settle } = begin()
    try {
      setPhase({ step: 'working', label: request.kind === 'video' ? 'Rendering your video…' : 'Preparing your file…', progress: 0 })
      const report = (progress: number, label?: string) => { check(); setPhase(current => (current.step === 'working' ? { step: 'working', label: label ?? current.label, progress: Math.max(current.progress, useCompressor ? progress * 0.6 : progress) } : current)) }
      let blob = motion ? await motion.produce(motion.format, report, false) : await request.produce(report, false, showFrame)
      check()
      let name = motion ? named(fileName, blob) : fileName
      // The file is made in the picked format, whatever the source was stored as.
      if (isImage && !isMotion(format)) {
        setPhase({ step: 'working', label: `Saving as ${format.toUpperCase()}…`, progress: 0.5 })
        blob = await convertImage(blob, format, 0.95, rounded)
      }
      show(blob)
      const before = blob.size
      let compressed = false
      if (useCompressor) {
        setPhase({ step: 'working', label: request.kind === 'video' ? 'Compressing — keeping every detail…' : 'Compressing — checking every pixel…', progress: 0.6 })
        const result = request.kind === 'video'
          ? await compressVideo(blob, name, progress => { if (!mine.cancelled) setPhase({ step: 'working', label: 'Compressing — keeping every detail…', progress: 0.6 + progress * 0.37 }) })
          : await compressImage(blob, name, isImage && (format === 'jpg' || format === 'webp') ? format : undefined)
        blob = result.blob
        name = result.name
        compressed = result.compressed
      }
      await settle()
      // From here it is being paid for and saved, so it can no longer be cancelled.
      setPhase({ step: 'working', label: 'Saving your file…', progress: 1, charging: true })
      // Charged only now that the file is ready; the compressor is only billed when it saved space.
      const charge = request.gratis ? { balance: null, charged: 0 } : await chargeDownload(motion ? { ...request, kind: 'video' } : request, compressed, name, Boolean(user))
      saveBlob(blob, name)
      if (request.unlocks?.length) unlock(request.unlocks)
      setPhase({ step: 'done', before, after: blob.size, compressed, charged: charge.charged, balance: charge.balance, name, free: request.gratis, repeat: Boolean(user) && charge.charged === 0 })
      pending?.resolve(true)
      dismiss(compressed ? 4200 : 2600)
    } catch (error) {
      if (mine.cancelled) return
      setPhase({ step: 'error', message: error instanceof Error ? error.message : 'The download did not finish. Nothing was charged.' })
    }
  }

  const working = phase.step === 'working'
  const charging = phase.step === 'working' && Boolean(phase.charging)
  const leave = () => { if (working) { if (!charging) cancel() } else finish(phase.step === 'done') }
  const { drag, handle } = useSheetDrag(leave, !charging)

  // Always-free files start by themselves.
  const started = useRef<Pending | null>(null)
  useEffect(() => {
    if (!pending?.request.gratis || started.current === pending) return
    started.current = pending
    void start()
  })

  // A phone that locks its screen stops the work, so the screen stays on while a file is made.
  useEffect(() => {
    if (!working || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null, over = false
    // Leaving Spyda lets go of it, so it is asked for again on every return.
    const hold = () => { if (!document.hidden) void navigator.wakeLock.request('screen').then(held => { if (over) void held.release(); else lock = held }).catch(() => undefined) }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release().catch(() => undefined) }
  }, [working])

  const percent = phase.step === 'working' ? Math.round(phase.progress * 100) : 0

  return (
    <DownloadContext.Provider value={download}>
      {children}
      {pending && request ? (
        <div data-closing={closing || undefined} className="download-sheet fixed inset-0 z-[900] flex items-end justify-center sm:items-center sm:p-4" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') leave() }}>
          <div aria-hidden="true" className="download-sheet__shade absolute inset-0 bg-black/55 backdrop-blur-[3px]" onClick={() => { if (!working) finish(phase.step === 'done') }} />
          <div role="dialog" aria-modal="true" aria-label="Download"
            className="download-sheet__card relative flex max-h-[94dvh] w-full flex-col rounded-t-[26px] bg-[#15161a] text-foreground shadow-[0_-20px_70px_rgba(0,0,0,0.55)] sm:max-w-[440px] sm:rounded-[24px] sm:shadow-[0_30px_80px_rgba(0,0,0,0.6)]"
            style={drag ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined}>
            <div {...handle} className="shrink-0 touch-none select-none px-5 pt-2.5 sm:touch-auto sm:pt-4">
              <span aria-hidden="true" className="mx-auto block h-1 w-11 rounded-full bg-white/25 sm:hidden" />
              <div className="flex items-center gap-3 pb-2 pt-2 sm:pt-0">
                {phase.step === 'done' ? <Check className="h-5 w-5 shrink-0 text-primary" /> : <Download className="h-5 w-5 shrink-0" />}
                <h2 className="min-w-0 flex-1 truncate font-heading text-[17px] font-semibold">{working ? 'Downloading' : phase.step === 'done' ? 'Downloaded' : phase.step === 'error' ? 'Download stopped' : request.title ?? 'Download'}</h2>
                {charging ? null : <button type="button" onClick={leave} aria-label={working ? 'Cancel the download' : 'Close'} className="-mr-2 grid h-10 w-10 place-items-center rounded-full text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"><X className="h-[18px] w-[18px]" /></button>}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto slim-scroll overscroll-contain px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
            <div className={`grid place-items-center overflow-hidden rounded-2xl bg-white/[0.05] p-3 transition-[height] duration-300 motion-reduce:transition-none ${phase.step === 'confirm' ? 'h-[min(17dvh,132px)]' : 'h-[min(34dvh,264px)]'}`}>
              {working || playing ? <canvas ref={screen} aria-hidden="true" className={`h-full min-h-0 max-w-full rounded-lg object-contain ${playing && !preview?.video ? '' : 'hidden'}`} /> : null}
              {playing && !preview?.video ? null : preview?.video ? <video src={preview.url} muted autoPlay loop playsInline className="h-full min-h-0 max-w-full rounded-lg object-contain" />
                : preview ? <img src={preview.url} alt="" className="h-full min-h-0 max-w-full rounded-lg object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.35)]" />
                  : <span className="grid aspect-[4/5] h-full max-h-[150px] place-items-center rounded-xl bg-white/[0.07] font-heading text-[15px] font-semibold uppercase text-muted-foreground">{(fileName.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'File')}</span>}
            </div>
            <p className="mt-3 truncate font-heading text-[15px] font-semibold" title={fileName}>{phase.step === 'done' ? phase.name : fileName}</p>

            {phase.step === 'confirm' ? (
              <>
                {isImage ? (
                  <div className="mt-4">
                    <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Format</p>
                    <div role="radiogroup" aria-label="File format" className={`grid gap-1 rounded-xl bg-white/[0.04] p-1 ${formats.length > 4 ? 'grid-cols-6' : 'grid-cols-4'}`}>
                      {formats.map(option => {
                        const off = option.id === 'webp' && !canWriteWebp()
                        return (
                          <button key={option.id} type="button" role="radio" aria-checked={format === option.id} aria-label={option.label} disabled={off} onClick={() => pickFormat(option.id)} title={off ? 'This browser cannot save WebP' : option.hint}
                            className={`h-8 rounded-lg text-[12px] font-semibold transition-colors disabled:opacity-35 ${format === option.id ? 'bg-primary/[0.15] text-primary' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'}`}>
                            {option.label}
                          </button>
                        )
                      })}
                    </div>
                    <p className="mt-1.5 text-[10px] text-muted-foreground">{formats.find(option => option.id === format)?.hint}.{motion ? (motion.moving ? ` ${Math.round(motion.seconds * 10) / 10} seconds.` : ' Nothing moves in this design yet: add animation on the Animate page first.') : ''}{format === 'png' || format === 'pdf' ? ' The compressor works with JPG and WebP.' : ''}</p>
                    {motion ? null : <button type="button" role="switch" aria-checked={rounded} onClick={toggleRounded} className={`spyda-glass mt-3 flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-colors ${rounded ?'bg-primary/[0.08]':''}`}>
                      <span aria-hidden className={`h-7 w-7 shrink-0 border-2 ${rounded ? 'rounded-lg border-primary' : 'rounded-none border-muted-foreground/60'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] font-semibold">Rounded corners</span>
                        <span className="block text-[10px] text-muted-foreground">{rounded ? (format === 'jpg' ? 'JPG cannot be see-through, so the corners are white. Pick PNG for clear corners.' : 'The corners are cut round and see-through.') : 'Square corners, edge to edge.'}</span>
                      </span>
                      <span aria-hidden className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${rounded ? 'bg-primary' : 'bg-white/15'}`}><span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${rounded ? 'left-3.5' : 'left-0.5'}`} /></span>
                    </button>}
                  </div>
                ) : null}
                {canCompress ? (
                  <button type="button" role="switch" aria-checked={compress} onClick={() => setCompress(value => !value)} className={`spyda-glass mt-4 flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors ${compress ?'bg-primary/[0.08]':''}`}>
                    <Gauge className={`mt-0.5 h-4 w-4 shrink-0 ${compress ? 'text-primary' : 'text-muted-foreground'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between text-[12px] font-semibold">{request.kind === 'video' ? 'Video compressor' : 'Graphics compressor'}<span className="text-[11px] font-medium text-primary">{paid ? 'Free' : `+${COMPRESS_PRICE} credits`}</span></span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-muted-foreground">{request.kind === 'video' ? 'Makes the file smaller, then checks it frame by frame against the original. If any detail would be lost, it keeps your original instead.' + (gift ? '' : ' Charged only if it saves space.') : 'Cuts the file size by up to 90% while keeping it visually identical.' + (gift ? '' : ' Charged only if it saves space.')}</span>
                    </span>
                    <span className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${compress ? 'bg-primary' : 'bg-white/15'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] ${compress ? 'left-[18px]' : 'left-0.5'}`} /></span>
                  </button>
                ) : null}
                {paid ? (
                  <p className="mt-4 flex items-start gap-2.5 rounded-xl bg-primary/[0.07] p-3 text-[12px] leading-5">
                    {gift ? <Gift className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                    {gift ? <span><b className="block font-semibold text-primary">Free all January</b>Every download is free until January 31, with no watermark. No credits are taken.</span>
                      : <span><b className="block font-semibold text-primary">Already paid for</b>You have downloaded this project before, so it is free now, on every device you sign in to.</span>}
                  </p>
                ) : <dl className="mt-4 space-y-1.5 rounded-xl bg-white/[0.03] p-3 text-[12px]">
                  <div className="flex justify-between"><dt className="text-muted-foreground">Download</dt><dd>{DOWNLOAD_PRICE} credits</dd></div>
                  {useCompressor ? <div className="flex justify-between"><dt className="text-muted-foreground">Compressor</dt><dd>{COMPRESS_PRICE} credits</dd></div> : null}
                  <div className="flex justify-between border-t border-white/[0.06] pt-1.5 font-semibold"><dt>Total</dt><dd className="flex items-center gap-1 text-primary"><Coins className="h-3.5 w-3.5" /> {price} credits</dd></div>
                  {balance != null ? <div className="flex justify-between text-[11px]"><dt className="text-muted-foreground">Your balance</dt><dd className={short ? 'text-red-300' : 'text-muted-foreground'}>{balance.toLocaleString()} credits</dd></div> : null}
                </dl>}
                {paid ? null : <p className="mt-2 text-[10px] leading-4 text-muted-foreground">Credits are taken only once your file is ready.{request.project ? ' You pay once per project: after that it downloads free on all your devices.' : ''}</p>}
                {paid === null ? (
                  <button type="button" disabled className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary/50 text-[13px] font-semibold text-primary-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Checking your downloads…</button>
                ) : short ? (
                  <button type="button" onClick={() => { finish(false); navigate('/workspace') }} className="spyda-glass mt-4 h-10 w-full rounded-xl text-[13px] font-semibold hover:bg-white/[0.06]">Not enough credits · Top up</button>
                ) : (
                  <button type="button" onClick={() => { void start() }} className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary text-[13px] font-semibold text-primary-foreground transition-transform active:scale-[0.98]">
                    <Download className="h-4 w-4" /> {paid ? 'Download free' : `Download · ${price} credits`}
                  </button>
                )}
                {canGoFree ? (
                  <>
                    <button type="button" onClick={() => { void startFree() }} className="spyda-glass mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl text-[13px] font-semibold transition-colors hover:bg-white/[0.06] active:scale-[0.98]">
                      <img src="/assets/spyda-logo.png" alt="" className="h-4 w-4 object-contain" /> Download free · with watermark
                    </button>
                    <p className="mt-1.5 text-center text-[10px] leading-4 text-muted-foreground">No credits used. The Spyda logo is added across the {motion ? (motion.format === 'gif' ? 'GIF' : 'video') : request.kind === 'video' ? 'video' : 'picture'}{request.kind === 'video' && !request.marksItself ? ', which plays through once while it is made' : ''}.</p>
                  </>
                ) : null}
              </>
            ) : phase.step === 'working' ? (
              <div className="mt-1">
                <p className="text-[13px] leading-relaxed text-muted-foreground">Your download has started. You can leave for a moment, like for a call: it carries on when you come back. Just don't close Spyda.{gift || request.gratis ? '' : ' Nothing is charged until the file is ready.'}</p>
                <div role="progressbar" aria-label="Download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/10">
                  <div className="download-bar h-full rounded-full text-primary" style={{ width: `${Math.max(7, percent)}%` }} />
                </div>
                <p className="mt-2 flex justify-between gap-3 text-[12px] text-muted-foreground"><span className="truncate">{phase.label}</span><span className="tabular-nums">{percent}%</span></p>
                <button type="button" onClick={cancel} disabled={charging} className="spyda-glass mt-4 h-12 w-full rounded-2xl text-[14px] font-semibold disabled:opacity-40">Cancel</button>
              </div>
            ) : phase.step === 'done' ? (
              <div className="mt-4 space-y-3">
                {phase.compressed ? (
                  <div className="rounded-xl bg-primary/[0.07] p-3">
                    <p className="text-[22px] font-bold text-primary">{Math.round((1 - phase.after / Math.max(1, phase.before)) * 100)}% smaller</p>
                    <p className="text-[11px] text-muted-foreground">{formatBytes(phase.before)} → {formatBytes(phase.after)}, same quality</p>
                  </div>
                ) : useCompressor ? (
                  <p className="rounded-xl bg-white/[0.03] p-3 text-[11px] text-muted-foreground">This file was already as small as it can be without losing quality, so it was kept as it is{gift ? '' : ' and the compressor was not charged'}.</p>
                ) : null}
                <p className="flex items-center gap-2 text-[12px]"><Check className="h-4 w-4 text-primary" /> {request.gratis ? 'Saved to your device' : phase.free ? 'Saved with the Spyda watermark · no credits used' : gift ? 'Free all January · no credits used' : phase.repeat ? 'Free: you already paid for this project' : phase.charged ? `${phase.charged} credits used` : 'Saved (preview: no credits charged)'}{phase.balance != null ? ` · ${phase.balance.toLocaleString()} left` : ''}</p>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="rounded-xl bg-red-500/10 p-3 text-[12px] leading-5 text-red-100">{phase.message}</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => finish(false)} className="spyda-glass h-9 rounded-xl text-[12px] font-semibold hover:bg-white/[0.06]">Close</button>
                  <button type="button" onClick={() => setPhase({ step: 'confirm' })} className="h-9 rounded-xl bg-primary text-[12px] font-semibold text-primary-foreground">Try again</button>
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      ) : null}
    </DownloadContext.Provider>
  )
}
