import { useCallback, useEffect, useRef, useState } from 'react'
import EditorDialog, { ui } from '../editor/EditorDialog'
import { Check, Loader2, Mic, Pause, Play, RotateCcw, Square } from '../ui/icons'
import PremiumNarration from './PremiumNarration'
import { toWav } from '../../lib/video/voice-styles'
import { formatTime } from '../../lib/video/timeline'
import { denoiseBuffer } from '../../lib/video/denoise'
type Phase = { step: 'ready' } | { step: 'countdown'; left: number } | { step: 'recording' } | { step: 'review'; take: AudioBuffer }
const MAX_SECONDS = 600
/**
 * A live copy of the editor's video picture, so you can watch the video while
 * you talk. The editor keeps drawing its preview canvas even when its page is
 * hidden; this redraws it here every frame.
 */
function VideoMirror({ source, time, recording }: { source: HTMLCanvasElement | null; time: string; recording: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    let frame = 0
    const draw = () => {
      const target = ref.current
      if (source && target && source.width && source.height) {
        const scale = Math.min(1, 960 / source.width)
        const width = Math.round(source.width * scale), height = Math.round(source.height * scale)
        if (target.width !== width || target.height !== height) { target.width = width; target.height = height }
        target.getContext('2d')?.drawImage(source, 0, 0, width, height)
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [source])
  return (
    <div className={`relative mx-auto flex max-h-[38dvh] w-full items-center justify-center overflow-hidden rounded-2xl bg-black ring-1 ${recording ? 'ring-red-500/60' : 'ring-white/[0.08]'}`} style={source ? { aspectRatio: `${source.width} / ${source.height}` } : undefined}>
      <canvas ref={ref} className="block h-full max-h-[38dvh] w-full object-contain" aria-label="Your video" />
      <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] text-white/90">{time}</span>
    </div>
  )
}

export default function VoiceStudio({ at, onClose, onAdd, onPlayVideo, onStopVideo, onSeekVideo, videoSource, videoTime, hasVideo = false }: {
  /** Where the take goes on the Voice track, in seconds. */
  at: number
  onClose: () => void
  onAdd: (file: File, at: number) => Promise<void> | void
  onPlayVideo?: () => void
  onStopVideo?: () => void
  /** Moves the editor's playhead (the video starts from `at` when you record). */
  onSeekVideo?: (time: number) => void
  /** The editor's preview canvas, shown live while you record. */
  videoSource?: HTMLCanvasElement | null
  /** The editor's playhead, so the time on the video is live while it plays. */
  videoTime?: number
  /** Whether the edit has any clips to watch. */
  hasVideo?: boolean
}) {
  const [phase, setPhase] = useState<Phase>({ step: 'ready' })
  const [error, setError] = useState<string | null>(null)
  const [countIn, setCountIn] = useState(true)
  const [playAlong, setPlayAlong] = useState(hasVideo)
  const [withVideo, setWithVideo] = useState(hasVideo)
  const [elapsed, setElapsed] = useState(0)
  const [premium,setPremium]=useState(true)
  const [playing, setPlaying] = useState(false)
  const [adding, setAdding] = useState(false)
  /** Repair microphone audio locally. */
  const [tooLoud, setTooLoud] = useState(false)
  const [denoiseOn, setDenoiseOn] = useState(true)
  const [cleanTake, setCleanTake] = useState<{ of: AudioBuffer; buffer: AudioBuffer } | null>(null)
  const [cleaning, setCleaning] = useState<number | null>(null)

  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const analyser = useRef<AnalyserNode | null>(null)
  const meterCtx = useRef<AudioContext | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const startedAt = useRef(0)
  const player = useRef<{ ctx: AudioContext; source: AudioBufferSourceNode } | null>(null)

  const videoPlaying = useRef(false)
  const stopPlayback = useCallback(() => {
    if (player.current) { try { player.current.source.stop() } catch { /* already stopped */ } void player.current.ctx.close(); player.current = null }
    if (videoPlaying.current) { videoPlaying.current = false; onStopVideo?.() }
    setPlaying(false)
  }, [onStopVideo])

  const release = useCallback(() => {
    stream.current?.getTracks().forEach(track => track.stop())
    stream.current = null
    void meterCtx.current?.close().catch(() => undefined)
    meterCtx.current = null
    analyser.current = null
  }, [])
  useEffect(() => () => { release(); stopPlayback(); if (recorder.current?.state === 'recording') recorder.current.stop() }, [release, stopPlayback])

  // The live waveform while recording, and a still one of the take.
  useEffect(() => {
    if (phase.step !== 'recording' && phase.step !== 'countdown') return
    let frame = 0, warnUntil = 0
    const draw = () => {
      const node = analyser.current, element = canvas.current
      if (node && element) {
        const context = element.getContext('2d')!
        const data = new Uint8Array(node.fftSize)
        node.getByteTimeDomainData(data)
        if (data.some(sample => sample <= 3 || sample >= 252)) warnUntil = performance.now() + 1400
        setTooLoud(performance.now() < warnUntil)
        const { width, height } = element
        context.clearRect(0, 0, width, height)
        context.strokeStyle = phase.step === 'recording' ? '#9dfab0' : 'rgba(255,255,255,0.35)'
        context.lineWidth = 2
        context.beginPath()
        for (let i = 0; i < data.length; i++) {
          const x = (i / (data.length - 1)) * width, y = (data[i] / 255) * height
          if (i) context.lineTo(x, y); else context.moveTo(x, y)
        }
        context.stroke()
      }
      if (phase.step === 'recording') {
        const seconds = (performance.now() - startedAt.current) / 1000
        setElapsed(seconds)
        if (seconds >= MAX_SECONDS) { stopRecording(); return }
      }
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
    // stopRecording only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase.step])

  const begin = () => {
    const media = stream.current
    if (!media) return
    chunks.current = []
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find(candidate => MediaRecorder.isTypeSupported(candidate))
    const next = new MediaRecorder(media, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 160000 })
    next.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data) }
    next.onstop = async () => {
      release()
      onStopVideo?.()
      const blob = new Blob(chunks.current, { type: next.mimeType || 'audio/webm' })
      try {
        const ctx = new AudioContext()
        const take = await ctx.decodeAudioData(await blob.arrayBuffer())
        void ctx.close()
        if (take.duration < 0.3) { setError('That take was too short. Try again.'); setPhase({ step: 'ready' }); return }
        setPhase({ step: 'review', take })
      } catch {
        setError('The recording could not be read. Try again, or use another browser.')
        setPhase({ step: 'ready' })
      }
    }
    recorder.current = next
    next.start(250)
    startedAt.current = performance.now()
    setElapsed(0)
    if (playAlong) { onSeekVideo?.(at); onPlayVideo?.() }
    setPhase({ step: 'recording' })
  }

  const start = async () => {
    setError(null)
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) { setError('This browser cannot record sound. Try Chrome, Edge or Safari.'); return }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: playAlong, noiseSuppression: false, autoGainControl: false } })
    } catch {
      setError('Spyda needs your microphone. Allow it in the browser\'s address bar, then try again.')
      return
    }
    const ctx = new AudioContext()
    const node = ctx.createAnalyser()
    node.fftSize = 1024
    ctx.createMediaStreamSource(stream.current).connect(node)
    meterCtx.current = ctx
    analyser.current = node
    if (!countIn) { begin(); return }
    for (let left = 3; left > 0; left--) {
      setPhase({ step: 'countdown', left })
      await new Promise(resolve => window.setTimeout(resolve, 800))
      if (!stream.current) return
    }
    begin()
  }

  function stopRecording() {
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }
  const cancel = () => {
    if (recorder.current?.state === 'recording') { recorder.current.onstop = null; recorder.current.stop() }
    release()
    onStopVideo?.()
    setPhase({ step: 'ready' })
  }

  const rawTake = phase.step === 'review' ? phase.take : null
  useEffect(() => {
    if (!rawTake || !denoiseOn || cleanTake?.of === rawTake) return
    const controller = new AbortController()
    setCleaning(0)
    denoiseBuffer(rawTake, { strength: 0.6, signal: controller.signal, onProgress: setCleaning })
      .then(buffer => setCleanTake({ of: rawTake, buffer }))
      .catch(caught => { if ((caught as Error)?.name !== 'AbortError') { setDenoiseOn(false); setError('The noise could not be removed from this take. You can still use it as it is.') } })
      .finally(() => { if (!controller.signal.aborted) setCleaning(null) })
    return () => { controller.abort(); setCleaning(null) }
  }, [cleanTake, denoiseOn, rawTake])
  /** Wait for repair to finish before allowing playback or import. */
  const take = !rawTake ? null : denoiseOn ? (cleanTake?.of === rawTake ? cleanTake.buffer : null) : rawTake
  const listen = () => {
    stopPlayback()
    if (!take) return
    try {
      const buffer = take
      const ctx = new AudioContext()
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      source.onended = () => { if (player.current?.source === source) stopPlayback() }
      if (withVideo && hasVideo) { onSeekVideo?.(at); onPlayVideo?.(); videoPlaying.current = true }
      source.start()
      player.current = { ctx, source }
      setPlaying(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This voice could not be made.')
    }
  }

  const add = async () => {
    stopPlayback()
    setAdding(true)
    try {
      if(!take)return
      const buffer = take
      await onAdd(new File([toWav(buffer)], `Voice-over · ${denoiseOn?'Repaired':'Original'}.wav`, { type: 'audio/wav' }), at)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The voice-over could not be added.')
    } finally {
      setAdding(false)
    }
  }

  const busy = phase.step === 'recording' || phase.step === 'countdown' || adding

  const footer = phase.step === 'review' ? (
    <div className="flex w-full flex-wrap items-center gap-2">
      <button type="button" className={`${ui.secondary} w-full sm:mr-auto sm:w-auto`} onClick={() => { stopPlayback(); setPhase({ step: 'ready' }) }} disabled={adding}><RotateCcw className="h-3.5 w-3.5" /> Record again</button>
      <button type="button" className={`${ui.primary} w-full sm:w-auto`} onClick={() => { void add() }} disabled={adding || !take}>
        {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
        Add to the Voice track at {formatTime(at)}
      </button>
    </div>
  ) : null

  return (
    <EditorDialog icon={Mic} title="Voice studio" description={phase.step === 'review' ? 'Listen to your take and add it to your video.' : `It goes on the Voice track at ${formatTime(at)} (the playhead).`} width={720} busy={busy} onClose={onClose} footer={footer}>
      {error ? <p role="alert" className="mb-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-100">{error}</p> : null}

      {phase.step==='ready'&&<div className="mb-4 flex gap-2">
        <button type="button" className={ui.chip} disabled={busy} aria-pressed={premium} onClick={()=>setPremium(true)}>Premium voices</button>
        <button type="button" className={ui.chip} disabled={busy} aria-pressed={!premium} onClick={()=>setPremium(false)}>Record microphone</button>
      </div>}
      {premium?<PremiumNarration at={at} onAdd={onAdd} onClose={onClose} busy={busy} setBusy={setAdding}/>:phase.step !== 'review' ? (
        <div className="flex flex-col items-center gap-4 py-2">
          {hasVideo && videoSource ? <VideoMirror source={videoSource} recording={phase.step === 'recording'} time={formatTime(phase.step === 'recording' && playAlong ? videoTime ?? at + elapsed : at)} /> : null}
          {tooLoud && phase.step !== 'ready' && <p role="status" className="text-xs text-amber-300">Mic level high. Move back slightly or lower the input gain.</p>}
          <div className={`relative w-full overflow-hidden rounded-2xl bg-black/40 ring-1 ${phase.step === 'recording' ? 'ring-primary/40' : 'ring-white/[0.06]'}`}>
            <canvas ref={canvas} width={640} height={hasVideo && videoSource ? 64 : 120} className={`block w-full ${hasVideo && videoSource ? 'h-16' : 'h-[120px]'}`} />
            {phase.step === 'ready' ? <p className="absolute inset-0 flex items-center justify-center text-[12px] text-muted-foreground">Your voice will show here</p> : null}
            {phase.step === 'countdown' ? <p key={phase.left} className="rail-tool--pop absolute inset-0 flex items-center justify-center font-heading text-[44px] font-bold text-primary">{phase.left}</p> : null}
            {phase.step === 'recording' ? (
              <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-red-500/90 px-2.5 py-1 text-[11px] font-semibold text-white">
                <span className="h-2 w-2 animate-pulse rounded-full bg-white" /> REC {formatTime(elapsed)}
              </span>
            ) : null}
          </div>

          {phase.step === 'recording' ? (
            <div className="flex items-center gap-3">
              <button type="button" onClick={cancel} className={ui.secondary}>Cancel</button>
              <button type="button" onClick={stopRecording} aria-label="Stop recording" className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 text-white shadow-[0_0_0_6px_rgba(239,68,68,0.2)] transition-transform active:scale-95"><Square className="h-6 w-6 fill-current" /></button>
              <span className="w-[72px] text-[11px] text-muted-foreground">Up to {MAX_SECONDS / 60} min</span>
            </div>
          ) : (
            <button type="button" onClick={() => { void start() }} disabled={phase.step === 'countdown'} aria-label="Start recording" className="group flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_0_24px_rgba(157,250,176,0.35)] transition-transform hover:scale-105 active:scale-95 disabled:opacity-60">
              <Mic className="h-7 w-7 transition-transform group-hover:-rotate-12" />
            </button>
          )}

          {phase.step === 'ready' ? (
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" aria-pressed={countIn} onClick={() => setCountIn(on => !on)} className={ui.chip}>3-second count-in</button>
              {onPlayVideo && hasVideo ? <button type="button" aria-pressed={playAlong} onClick={() => setPlayAlong(on => !on)} title="The video plays from the playhead while you talk. Use headphones so the mic does not pick up its sound." className={ui.chip}>Play the video while I record</button> : null}
            </div>
          ) : null}
          {hasVideo && playAlong && phase.step === 'ready' ? <p className="text-[11px] text-muted-foreground">Tip: wear headphones, so the mic only hears you.</p> : null}
          <p className="max-w-sm text-center text-[11px] leading-5 text-muted-foreground">Tap the mic and talk. Stop to review your take and repair noise.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {hasVideo && videoSource && withVideo ? <VideoMirror source={videoSource} recording={false} time={formatTime(playing && videoTime != null ? videoTime : at)} /> : null}
          <div className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
            <button type="button" onClick={() => (playing ? stopPlayback() : listen())} disabled={!take && !playing} aria-label={playing ? 'Pause' : 'Play recording'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">Your recording</p>
              <p className="truncate text-[11px] text-muted-foreground">{cleaning != null ? `Removing background noise… ${Math.round(cleaning * 100)}%` : `${denoiseOn?'Repaired':'Original'} · take ${formatTime(rawTake!.duration)}`}</p>
            </div>
            <button type="button" aria-pressed={denoiseOn} onClick={() => { stopPlayback(); setDenoiseOn(on => !on) }} title="Reduce background noise and repair short clipped peaks and clicks" className={`${ui.chip} shrink-0`}>Noise & repair</button>
            {hasVideo ? <button type="button" aria-pressed={withVideo} onClick={() => { stopPlayback(); setWithVideo(on => !on) }} title="Play the video with the voice, to check the timing" className={`${ui.chip} shrink-0`}>With video</button> : null}
          </div>

        </div>
      )}
    </EditorDialog>
  )
}
