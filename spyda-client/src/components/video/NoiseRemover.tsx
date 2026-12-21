import { useEffect, useRef, useState } from 'react'
import { Check, Loader2, Pause, Play, Wand2 } from '../ui/icons'
import { NOISE_LEVELS, denoiseBuffer, type RepairReport } from '../../lib/video/denoise'
import { toWav } from '../../lib/video/voice-styles'

/**
 * Remove noise & repair voice from an audio clip: pick how strong, hear the
 * original and the cleaned version side by side, then use the cleaned one.
 * It all runs on this device; the original file stays in the library.
 */
export default function NoiseRemover({ url, name, from, to, onApply }: {
  /** The clip's file. */
  url: string
  name: string
  /** The part of the file the clip uses, in seconds, for the before/after. */
  from: number
  to: number
  /** Puts the cleaned file in place of the clip's file. */
  onApply: (file: File) => Promise<void> | void
}) {
  const [level, setLevel] = useState<(typeof NOISE_LEVELS)[number]['id']>('balanced')
  const [repair, setRepair] = useState(true)
  const [report, setReport] = useState<RepairReport | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [listening, setListening] = useState<'before' | 'after' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const original = useRef<{ url: string; buffer: AudioBuffer } | null>(null)
  const cleaned = useRef<{ key: string; buffer: AudioBuffer } | null>(null)
  const request = useRef(0)
  const player = useRef<{ ctx: AudioContext; source: AudioBufferSourceNode } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const stop = () => {
    request.current++
    if (player.current) { try { player.current.source.stop() } catch { /* already stopped */ } void player.current.ctx.close(); player.current = null }
    setListening(null)
  }
  // A new clip starts afresh.
  useEffect(() => {
    cleaned.current = null
    original.current = null
    setProgress(null)
    setReport(null)
    setError(null)
    return () => { abort.current?.abort(); stop() }
  }, [url])

  const load = async () => {
    if (original.current?.url === url) return original.current.buffer
    const ctx = new AudioContext()
    try {
      const buffer = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())
      original.current = { url, buffer }
      return buffer
    } finally { void ctx.close() }
  }

  const clean = async () => {
    const key = JSON.stringify([url, level, repair])
    if (cleaned.current?.key === key) return cleaned.current.buffer
    cleaned.current = null
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setReport(null)
    setProgress(0)
    try {
      const strength = NOISE_LEVELS.find(item => item.id === level)!.strength
      const buffer = await denoiseBuffer(await load(), { strength, repair, onRepair: setReport, signal: controller.signal, onProgress: setProgress })
      cleaned.current = { key, buffer }
      return buffer
    } finally {
      if (abort.current === controller) setProgress(null)
    }
  }

  const listen = async (which: 'before' | 'after') => {
    stop()
    setError(null)
    try {
      const id = request.current
      const buffer = which === 'before' ? await load() : await clean()
      if (request.current !== id) return
      const ctx = new AudioContext()
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      source.onended = () => { if (player.current?.source === source) stop() }
      source.start(0, from, Math.max(0.1, to - from))
      player.current = { ctx, source }
      setListening(which)
    } catch (caught) {
      if ((caught as Error)?.name !== 'AbortError') setError('This sound could not be cleaned. Try another level, or re-import the file.')
    }
  }

  const apply = async () => {
    stop()
    setError(null)
    setApplying(true)
    try {
      const buffer = await clean()
      const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/ · noise removed$/, '')
      await onApply(new File([toWav(buffer)], `${base} · noise removed.wav`, { type: 'audio/wav' }))
    } catch (caught) {
      if ((caught as Error)?.name !== 'AbortError') setError('The cleaned sound could not be added. Nothing was changed.')
    } finally {
      setApplying(false)
    }
  }

  const busy = progress != null || applying
  const pick = NOISE_LEVELS.find(item => item.id === level)!
  return (
    <div className="mt-2 rounded-xl bg-[linear-gradient(140deg,rgba(157,250,176,0.10),rgba(157,250,176,0.02))] p-2.5 ring-1 ring-primary/20">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold"><Wand2 className="h-3.5 w-3.5 text-primary" /> Remove background noise</p>
      <p className="mt-0.5 text-[9.5px] leading-[13px] text-muted-foreground">Reduce hiss, hum and room noise on this device.</p>
      <div className="mt-2 grid grid-cols-3 gap-1" role="radiogroup" aria-label="How strong">
        {NOISE_LEVELS.map(item => (
          <button key={item.id} type="button" role="radio" aria-checked={level === item.id} disabled={busy} onClick={() => { stop(); setLevel(item.id) }} className={`h-7 rounded-md text-[10px] font-semibold transition-colors ${level === item.id ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`}>{item.label}</button>
        ))}
      </div>
      <p className="mt-1 text-[9.5px] leading-[13px] text-muted-foreground">{pick.blurb}</p>
      <label className="mt-2 flex items-center gap-2 text-[11px] font-medium">
        <input type="checkbox" className="accent-primary" checked={repair} disabled={busy} onChange={() => { stop(); setRepair(!repair); setReport(null); cleaned.current = null }} />
        Repair clipped peaks and clicks
      </label>
      {repair && report && (
        <div role="status" className="mt-1 text-[10px] leading-4 text-muted-foreground">
          {report.peaks || report.clicks ? `Full file · Peaks treated: ${report.peaks} · Clicks treated: ${report.clicks}` : 'No short peaks or clicks needed repair.'}
          {report.severe > 0 && <p className="text-amber-300">Long flat peaks remain. Record again at a lower mic level for a cleaner result.</p>}
        </div>
      )}
      <div className="mt-2 grid grid-cols-2 gap-1">
        {(['before', 'after'] as const).map(which => (
          <button key={which} type="button" disabled={busy} onClick={() => (listening === which ? stop() : void listen(which))} aria-pressed={listening === which} className="inline-flex h-7 items-center justify-center gap-1 rounded-md bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1] aria-pressed:bg-primary/20 aria-pressed:text-primary disabled:opacity-40">
            {listening === which ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />} {which === 'before' ? 'Original' : 'Cleaned'}
          </button>
        ))}
      </div>
      {progress != null ? (
        <div className="mt-2" aria-live="polite">
          <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          <p className="mt-1 text-[9.5px] text-muted-foreground">Cleaning… {Math.round(progress * 100)}%</p>
        </div>
      ) : null}
      {error ? <p role="alert" className="mt-1.5 text-[10px] text-red-300">{error}</p> : null}
      <button type="button" onClick={() => { void apply() }} disabled={busy} className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50">
        {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Use the cleaned sound
      </button>
      <p className="mt-1 text-[9px] leading-3 text-muted-foreground">The original stays in your media. Ctrl+Z puts it back.</p>
    </div>
  )
}
