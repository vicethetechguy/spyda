import { ColorInput } from '../ui/ColorPicker'
import { useMemo, useRef, useState } from 'react'
import { makeCaption, parseSubtitles, subtitles, subtitleTime, type Cue } from '../../lib/video/captions'
import type { Title, VideoProject } from '../../lib/video/timeline'
import { CUT_AI_CREDITS } from '../../lib/video/cut-ai'
import { creditLabel } from '../../lib/free-period'
import { useDownload } from '../DownloadProvider'

const field = 'w-full rounded-lg border border-white/10 bg-black/20 px-2 py-1.5 text-[11px] outline-none focus:border-primary'
const button = 'rounded-lg bg-white/[0.07] px-2 py-2 text-[11px] font-semibold hover:bg-white/10 disabled:opacity-40'
const modes = [['plain', 'Classic'], ['highlight', 'Highlight'], ['reveal', 'Reveal']] as const

export default function CaptionStudio({ project, name, time, selected, change, select, generate, aiOpen }: {
  project: VideoProject
  name: string
  time: number
  selected?: string
  change: (fn: (current: VideoProject) => VideoProject, key?: string) => void
  select: (title?: Title) => void
  generate: () => void
  aiOpen: boolean
}) {
  const upload = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<Cue[]>([])
  const download = useDownload()
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const lines = useMemo(() => project.titles.filter(t => t.caption).sort((a,b) => a.start-b.start), [project.titles])
  const active = lines.find(t => time >= t.start && time < t.start + t.duration)
  const current = lines.find(t => t.id === selected) ?? active ?? lines[0]
  const patch = (values: Partial<Title>, all = false) => {
    setError('')
    change(p => ({ ...p, titles: p.titles.map(t => (all ? t.caption : t.id === current.id) ? { ...t, ...values } : t) }),
      all ? 'caption-style:' + Object.keys(values).join() : 'caption:' + current.id + Object.keys(values).join())
  }
  const add = () => {
    const start = Math.round(time * 1000) / 1000
    const end = Math.min(start + 2, lines.find(t => t.start >= start)?.start ?? Infinity)
    if (active || end - start < 0.1) { setError('Move the playhead into an empty gap of at least 0.1 seconds.'); return }
    const title = makeCaption({ start, end, text: 'New caption' }, project.width, project.height)
    change(p => ({ ...p, titles: [...p.titles, title] }))
    setError('')
    select(title)
  }
  const retime = (input: HTMLInputElement, side: 'start' | 'end') => {
    const value = input.valueAsNumber
    const start = side === 'start' ? value : current.start
    const end = side === 'end' ? value : current.start + current.duration
    if (!Number.isFinite(value) || start < 0 || end - start < 0.05 ||
        lines.some(t => t !== current && t.start < end - 0.0001 && t.start + t.duration > start + 0.0001)) {
      input.value = (side === 'start' ? current.start : current.start + current.duration).toFixed(3)
      setError('Times must be positive, at least 0.05 seconds apart and clear of other captions.')
      return
    }
    patch({ start, duration: end - start })
  }
  const read = async (file: File) => {
    setError('')
    setPending([])
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Choose a subtitle file under 2 MB.')
      setPending(parseSubtitles(await file.text()))
    } catch (e) { setError((e as Error).message) }
  }
  const replace = () => {
    const next = pending.map(c => makeCaption(c, project.width, project.height))
    change(p => ({ ...p, titles: [...p.titles.filter(t => !t.caption), ...next] }))
    setPending([])
    setSearch('')
    select(next[0])
  }
  const save = (format: 'srt' | 'vtt') => {
    if (lines.some(t => !t.text.trim())) { setError('Fill in empty captions before downloading.'); return }
    const file = new Blob([subtitles(lines, format)], { type: format === 'vtt' ? 'text/vtt;charset=utf-8' : 'application/x-subrip' })
    void download({ name: (name.trim() || 'Spyda') + '.' + format, kind: 'file', gratis: true, produce: async () => file })
  }
  return <div className="space-y-3 text-[11px]">
    <div className="flex items-center justify-between"><h3 className="text-[13px] font-semibold">Caption Studio</h3><span className="text-muted-foreground">{lines.length} lines</span></div>
    <button type="button" disabled={aiOpen} className="w-full rounded-lg bg-primary py-2 font-semibold text-primary-foreground disabled:opacity-60" onClick={generate}>
      {aiOpen ? 'Continue in Spyda AI' : 'Set up AI captions · ' + creditLabel(CUT_AI_CREDITS)}
    </button>
    <div className="grid grid-cols-2 gap-1">
      <button type="button" className={button} onClick={add}>+ At playhead</button>
      <button type="button" className={button} onClick={() => upload.current?.click()}>Import SRT / VTT</button>
      <input hidden type="file" accept=".srt,.vtt" ref={upload} onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = '' }} />
    </div>
    {pending.length > 0 && <div className="space-y-2 rounded-lg bg-primary/10 p-2">
      <p>Import {pending.length} lines{lines.length ? ' and replace all existing captions' : ''}? Other titles stay in place.</p>
      <button type="button" className={button} onClick={replace}>Import</button> <button type="button" className={button} onClick={() => setPending([])}>Cancel</button>
    </div>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {!current ? <p className="leading-5 text-muted-foreground">Add a line, import subtitles or generate captions from video and voice-over tracks. For two languages, enter a second language in Spyda AI.</p> : <>
      <div className="space-y-2 border-t border-white/10 pt-3">
        <p className="font-semibold">Style all captions</p>
        <div className="grid grid-cols-3 gap-1">{modes.map(([mode, label]) =>
          <button type="button" className={button + ' aria-pressed:text-primary aria-pressed:bg-primary/10'} key={mode}
            aria-pressed={(current.captionMode ?? 'plain') === mode} onClick={() => patch({ captionMode: mode, animation: 'fade' }, true)}>{label}</button>)}</div>
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1.5">Accent <ColorInput label="Caption accent" value={current.accent ?? '#9dfab0'} onChange={accent => patch({ accent }, true)} /></label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={current.background} onChange={e => patch({ background: e.target.checked }, true)} /> Background</label>
        </div>
      </div>
      <div className="space-y-1.5 rounded-xl bg-white/[0.035] p-2">
        <div className="flex items-center justify-between">
          <button className="font-semibold text-primary" onClick={() => select(current)}>▶ Line {lines.indexOf(current)+1}</button>
          <button type="button" className="text-muted-foreground hover:text-red-300" onClick={() => {
            change(p => ({ ...p, titles: p.titles.filter(t => t.id !== current.id) }))
            select()
          }}>Delete line</button>
        </div>
        <div className="grid grid-cols-2 gap-2">{(['start', 'end'] as const).map(side => {
          const n = side === 'start' ? current.start : current.start + current.duration
          return <label className="text-muted-foreground" key={current.id + side + n}>{side === 'start' ? 'Start' : 'End'} (s)
            <input className={field + ' text-foreground'} type="number" min={0} step={0.001} defaultValue={n.toFixed(3)}
              onBlur={e => { if (e.target.value !== n.toFixed(3)) retime(e.target, side) }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        })}</div>
        <input className={field} aria-label="Speaker" placeholder="Speaker (optional)" maxLength={48} value={current.speaker ?? ''} onChange={e => patch({ speaker: e.target.value })} />
        <textarea className={field} aria-label="Caption words" rows={2} value={current.text} onChange={e => patch({ text: e.target.value })} />
        <textarea className={field} aria-label="Translation" rows={2} placeholder="Second language (optional)" value={current.translation ?? ''} onChange={e => patch({ translation: e.target.value })} />
        <p className="text-[10px] text-muted-foreground">{current.wordStarts?.length && current.wordStarts.length === current.text.trim().split(/\s+/).length ? 'Timed to transcript words' : 'Word timing estimated from line duration'}</p>
      </div>
      <input type="search" aria-label="Search captions" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search captions" className={field} />
      <div className="max-h-56 space-y-1 overflow-y-auto">
        {lines.filter(t => [t.text,t.speaker,t.translation].join(' ').toLowerCase().includes(search.toLowerCase())).map(t =>
          <button key={t.id} type="button" className="block w-full rounded-lg p-2 text-left hover:bg-white/5 aria-pressed:bg-primary/10" aria-pressed={t.id === current.id} onClick={() => { setError(''); select(t) }}>
            <span className="block font-mono text-[10px] text-primary">{subtitleTime(t.start)} {active === t && '•'}</span>
            <span className="block truncate">{t.speaker && t.speaker + ' · '}{t.text}</span>
          </button>)}
      </div>
      <div className="grid grid-cols-2 gap-1">{(['srt','vtt'] as const).map(f => <button type="button" key={f} className={button} onClick={() => save(f)}>Save .{f}</button>)}</div>
    </>}
  </div>
}
