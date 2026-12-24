import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import EditorDialog, { ui } from '../editor/EditorDialog'
import { Check, Coins, Loader2, Lock, Mic, Pause, Play, RotateCcw, Square } from '../ui/icons'
import { useAuth } from '../../lib/AuthContext'
import { supabase } from '../../lib/supabase'
import { devPreviewEnabled } from '../../lib/dev-preview'
import { formatTime } from '../../lib/video/timeline'
import { denoiseBuffer } from '../../lib/video/denoise'
import { FREE_VOICES, PAID_VOICES, VOICE_BUNDLE_PRICE, VOICE_PRICE, VOICE_STYLES, applyVoice, toWav, type VoiceMood, type VoiceStyle } from '../../lib/video/voice-styles'
import { isFreePeriod } from '../../lib/free-period'

/**
 * Record a voice-over and drop it on the Voice track at the playhead. After
 * the take, pick a voice style (nine free, ten unlocked with Spyda credits),
 * hear it, and add it to the edit.
 */

type Phase = { step: 'ready' } | { step: 'countdown'; left: number } | { step: 'recording' } | { step: 'review'; take: AudioBuffer }
const MAX_SECONDS = 600
const PREVIEW_LOCKED_SECONDS = 8
const MOODS: VoiceMood[] = ['Professional', 'Broadcast', 'Cinematic', 'Character', 'Playful']
const PREVIEW_UNLOCKS = 'spyda.voiceUnlocks'

function useUnlocks() {
  const { user } = useAuth()
  const preview = !user && devPreviewEnabled()
  const [unlocked, setUnlocked] = useState<Set<string>>(new Set())
  const [balance, setBalance] = useState<number | null>(null)
  useEffect(() => {
    let active = true
    if (preview) {
      try { setUnlocked(new Set(JSON.parse(window.localStorage.getItem(PREVIEW_UNLOCKS) ?? '[]'))) } catch { /* nothing saved */ }
      return
    }
    if (!user) return
    void Promise.all([
      supabase.from('voice_unlocks').select('voice_id').eq('user_id', user.id),
      supabase.from('profiles').select('wallet_balance').eq('id', user.id).maybeSingle(),
    ]).then(([unlocks, profile]) => {
      if (!active) return
      if (unlocks.data) setUnlocked(new Set(unlocks.data.map(row => String(row.voice_id))))
      if (profile.data) setBalance(Number(profile.data.wallet_balance ?? 0))
    })
    return () => { active = false }
  }, [preview, user])

  /** Unlocks one paid voice, or 'all'. The server sets the price. */
  const unlock = useCallback(async (voice: string) => {
    if (preview) {
      const next = new Set([...unlocked, ...(voice === 'all' ? PAID_VOICES : [voice])])
      try { window.localStorage.setItem(PREVIEW_UNLOCKS, JSON.stringify([...next])) } catch { /* storage off */ }
      setUnlocked(next)
      return
    }
    if (!user) throw new Error('Sign in to unlock voice styles.')
    const { data, error } = await supabase.rpc('unlock_voice', { p_voice: voice })
    if (error) {
      if (/not enough/i.test(error.message)) throw new Error(error.message.replace(/^.*?Not enough/i, 'Not enough') + ' Top up your wallet and try again.')
      if (/could not find the function|does not exist/i.test(error.message)) throw new Error('Paid voices are not switched on for this server yet. Nothing was charged.')
      throw new Error(error.message || 'The voice could not be unlocked. Nothing was charged.')
    }
    const row = (Array.isArray(data) ? data[0] : data) as { wallet_balance?: number; unlocked?: string[] } | null
    if (row?.unlocked) setUnlocked(new Set(row.unlocked))
    if (row?.wallet_balance != null) {
      setBalance(row.wallet_balance)
      window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: row.wallet_balance } }))
    }
  }, [preview, unlocked, user])

  const owns = (voice: VoiceStyle) => isFreePeriod() || voice.tier === 'free' || unlocked.has(voice.id)
  return { owns, unlock, balance, signedIn: Boolean(user) || preview, preview, ownedCount: PAID_VOICES.filter(id => unlocked.has(id)).length }
}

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
  const [voiceId, setVoiceId] = useState<string>(FREE_VOICES[0])
  const [rendering, setRendering] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  /** Background noise taken out of the take before any voice style. */
  const [tooLoud, setTooLoud] = useState(false)
  const [denoiseOn, setDenoiseOn] = useState(true)
  const [cleanTake, setCleanTake] = useState<{ of: AudioBuffer; buffer: AudioBuffer } | null>(null)
  const [cleaning, setCleaning] = useState<number | null>(null)
  const { owns, unlock, balance, signedIn, ownedCount } = useUnlocks()

  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const analyser = useRef<AnalyserNode | null>(null)
  const meterCtx = useRef<AudioContext | null>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const startedAt = useRef(0)
  const rendered = useRef(new Map<string, AudioBuffer>())
  const player = useRef<{ ctx: AudioContext; source: AudioBufferSourceNode } | null>(null)

  const voice = VOICE_STYLES.find(item => item.id === voiceId)!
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
        rendered.current.clear()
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
  /** The take the voice styles start from: cleaned when noise removal is on and ready. */
  const take = !rawTake ? null : denoiseOn ? (cleanTake?.of === rawTake ? cleanTake.buffer : null) : rawTake
  /** The take in a style: whole when it can be used, the first seconds as a taster when it is locked. */
  const render = useCallback(async (style: VoiceStyle) => {
    if (!take) throw new Error(denoiseOn ? 'Still removing the noise. One moment.' : 'No take yet.')
    const full = owns(style)
    const key = `${denoiseOn ? 'clean' : 'raw'}:${style.id}:${full ? 'full' : 'taste'}`
    const cached = rendered.current.get(key)
    if (cached) return cached
    setRendering(style.id)
    try {
      const buffer = await applyVoice(take, style, full ? undefined : PREVIEW_LOCKED_SECONDS)
      rendered.current.set(key, buffer)
      return buffer
    } finally {
      setRendering(current => (current === style.id ? null : current))
    }
  }, [denoiseOn, owns, take])

  const listen = async (style: VoiceStyle) => {
    stopPlayback()
    setVoiceId(style.id)
    // Still cleaning: the voice is picked, and plays once the take is ready.
    if (!take) return
    try {
      const buffer = await render(style)
      const ctx = new AudioContext()
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      source.onended = () => { if (player.current?.source === source) stopPlayback() }
      if (withVideo && hasVideo && owns(style)) { onSeekVideo?.(at); onPlayVideo?.(); videoPlaying.current = true }
      source.start()
      player.current = { ctx, source }
      setPlaying(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This voice could not be made.')
    }
  }

  const add = async () => {
    if (!owns(voice)) { setConfirm(voice.id); return }
    stopPlayback()
    setAdding(true)
    try {
      const buffer = await render(voice)
      await onAdd(new File([toWav(buffer)], `Voice-over · ${voice.name}.wav`, { type: 'audio/wav' }), at)
      onClose()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The voice-over could not be added.')
    } finally {
      setAdding(false)
    }
  }

  const doUnlock = async (id: string) => {
    setUnlocking(true)
    setError(null)
    try {
      await unlock(id)
      setConfirm(null)
      // A full version replaces the taster now.
      for (const key of [...rendered.current.keys()]) if (key.endsWith(':taste')) rendered.current.delete(key)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The voice could not be unlocked. Nothing was charged.')
    } finally {
      setUnlocking(false)
    }
  }

  const grouped = useMemo(() => MOODS.map(mood => ({ mood, voices: VOICE_STYLES.filter(item => item.mood === mood) })), [])
  const confirmVoice = confirm && confirm !== 'all' ? VOICE_STYLES.find(item => item.id === confirm) : null
  const confirmPrice = confirm === 'all' ? Math.min(VOICE_BUNDLE_PRICE, VOICE_PRICE * (PAID_VOICES.length - ownedCount)) : VOICE_PRICE
  const busy = phase.step === 'recording' || phase.step === 'countdown' || adding || unlocking

  const footer = phase.step === 'review' ? (
    <div className="flex w-full flex-wrap items-center gap-2">
      <button type="button" className={`${ui.secondary} w-full sm:mr-auto sm:w-auto`} onClick={() => { stopPlayback(); setPhase({ step: 'ready' }) }} disabled={adding}><RotateCcw className="h-3.5 w-3.5" /> Record again</button>
      <button type="button" className={`${ui.primary} w-full sm:w-auto`} onClick={() => { void add() }} disabled={adding || rendering != null || !take}>
        {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : owns(voice) ? <Check className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
        {owns(voice) ? `Add to the Voice track at ${formatTime(at)}` : `Unlock ${voice.name} to add it`}
      </button>
    </div>
  ) : null

  return (
    <EditorDialog icon={Mic} title="Record a voice-over" description={phase.step === 'review' ? 'Pick a voice, listen, then add it to your video.' : `It goes on the Voice track at ${formatTime(at)} (the playhead).`} width={720} busy={busy} onClose={onClose} footer={footer}>
      {error ? <p role="alert" className="mb-3 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-100">{error}</p> : null}

      {phase.step !== 'review' ? (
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
          <p className="max-w-sm text-center text-[11px] leading-5 text-muted-foreground">Tap the mic and talk. Stop when you are done, then choose how your voice should sound: professional, on air, cinematic or playful.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {hasVideo && videoSource && withVideo ? <VideoMirror source={videoSource} recording={false} time={formatTime(playing && videoTime != null ? videoTime : at)} /> : null}
          <div className="flex items-center gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/[0.06]">
            <button type="button" onClick={() => (playing ? stopPlayback() : void listen(voice))} disabled={!take && !playing} aria-label={playing ? 'Pause' : `Play ${voice.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
              {rendering === voice.id ? <Loader2 className="h-4 w-4 animate-spin" /> : playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold">{voice.name} {!owns(voice) ? <span className="ml-1 text-[11px] font-normal text-muted-foreground">· taster, first {PREVIEW_LOCKED_SECONDS} s</span> : null}</p>
              <p className="truncate text-[11px] text-muted-foreground">{cleaning != null ? `Removing background noise… ${Math.round(cleaning * 100)}%` : `${voice.blurb} · take ${formatTime(rawTake!.duration)}`}</p>
            </div>
            <button type="button" aria-pressed={denoiseOn} onClick={() => { stopPlayback(); setDenoiseOn(on => !on) }} title="Reduce background noise and repair short clipped peaks and clicks" className={`${ui.chip} shrink-0`}>Noise & repair</button>
            {hasVideo ? <button type="button" aria-pressed={withVideo} onClick={() => { stopPlayback(); setWithVideo(on => !on) }} title="Play the video with the voice, to check the timing" className={`${ui.chip} shrink-0`}>With video</button> : null}
          </div>

          {confirm ? (
            <div className="rounded-2xl border border-primary/30 bg-primary/[0.07] p-3">
              <p className="text-[12px] font-semibold">{confirm === 'all' ? `Unlock all ${PAID_VOICES.length - ownedCount} remaining voices` : `Unlock ${confirmVoice?.name}`} for {confirmPrice.toLocaleString()} credits?</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Yours for good, in every video.{balance != null ? ` Your balance: ${balance.toLocaleString()} credits.` : ''}{!signedIn ? ' Sign in first.' : ''}</p>
              <div className="mt-2.5 flex gap-2">
                <button type="button" className={ui.primary} disabled={unlocking || !signedIn || (balance != null && balance < confirmPrice)} onClick={() => { void doUnlock(confirm) }}>{unlocking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Coins className="h-3.5 w-3.5" />} {balance != null && balance < confirmPrice ? 'Not enough credits' : `Unlock · ${confirmPrice.toLocaleString()}`}</button>
                <button type="button" className={ui.secondary} onClick={() => setConfirm(null)} disabled={unlocking}>Not now</button>
              </div>
            </div>
          ) : null}

          {grouped.map(group => (
            <section key={group.mood}>
              <p className={ui.label}>{group.mood}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {group.voices.map(item => {
                  const mine = owns(item)
                  const active = item.id === voiceId
                  return (
                    <button key={item.id} type="button" aria-pressed={active} onClick={() => { void listen(item) }} className={`relative flex min-h-[64px] flex-col items-start gap-0.5 rounded-xl p-2.5 text-left ring-1 transition-colors ${active ? 'bg-primary/[0.1] ring-primary/50' : 'bg-white/[0.025] ring-white/[0.06] hover:bg-white/[0.05]'}`}>
                      <span className="flex w-full items-center gap-1.5">
                        <span className={`truncate text-[12px] font-semibold ${active ? 'text-primary' : ''}`}>{item.name}</span>
                        <span className={`ml-auto shrink-0 rounded-full px-1.5 py-px text-[9px] font-semibold ${item.tier === 'free' ? 'bg-white/[0.08] text-muted-foreground' : mine ? 'bg-primary/20 text-primary' : 'bg-amber-300/15 text-amber-200'}`}>
                          {item.tier === 'free' ? 'Free' : isFreePeriod() ? 'Free' : mine ? 'Unlocked' : <span className="inline-flex items-center gap-0.5"><Lock className="h-2.5 w-2.5" />{VOICE_PRICE}</span>}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[10.5px] leading-4 text-muted-foreground">{item.blurb}</span>
                      {rendering === item.id ? <Loader2 className="absolute bottom-2 right-2 h-3 w-3 animate-spin text-primary" /> : null}
                    </button>
                  )
                })}
              </div>
            </section>
          ))}

          {!isFreePeriod() && ownedCount < PAID_VOICES.length ? (
            <button type="button" onClick={() => setConfirm('all')} className="flex w-full items-center justify-between gap-3 rounded-2xl bg-[linear-gradient(120deg,rgba(157,250,176,0.12),rgba(157,250,176,0.03))] p-3 text-left ring-1 ring-primary/25 hover:ring-primary/45">
              <span>
                <span className="block text-[12px] font-semibold">Unlock every voice</span>
                <span className="block text-[11px] text-muted-foreground">All {PAID_VOICES.length} premium voices for {VOICE_BUNDLE_PRICE.toLocaleString()} credits, instead of {(VOICE_PRICE * PAID_VOICES.length).toLocaleString()}.</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-primary"><Coins className="h-3.5 w-3.5" /> {Math.min(VOICE_BUNDLE_PRICE, VOICE_PRICE * (PAID_VOICES.length - ownedCount)).toLocaleString()}</span>
            </button>
          ) : null}
        </div>
      )}
    </EditorDialog>
  )
}
