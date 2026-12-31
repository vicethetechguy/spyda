import { spydaConfirm } from '../SpydaDialog'
import SpydaSelect from '../ui/SpydaSelect'
import { useVideoVoices } from '../../lib/video/useVideoVoices'
import { useEffect, useMemo, useRef, useState } from 'react'
import BrandMentionMenu from '../brand/BrandMentionMenu'
import { mentionedBrands } from '../../lib/brands'
import { call, CUT_AI_CREDITS, hearEdit, type Word } from '../../lib/video/cut-ai'
import { editClipList } from '../../lib/video/edit-ai'
import { assembleDirector, directorMusic, directorSource, type DirectorPlan, type Shot } from '../../lib/video/director'
import { directorFrames } from '../../lib/video/director-frames'
import { layout, type MediaItem, type VideoProject } from '../../lib/video/timeline'
import { isFreePeriod } from '../../lib/free-period'

const field = 'mt-1 w-full rounded-lg border border-white/10 bg-[#222429] px-3 py-2 text-sm text-white'
const pick = 'mt-1 h-10 w-full rounded-lg bg-white/[0.07] px-3 text-sm hover:bg-white/[0.1]'
const action = 'rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-40'
const minor = 'rounded-md bg-white/5 px-2 py-1 hover:bg-white/10 disabled:opacity-30'

type Props = {
  media: MediaItem[]
  width: number
  height: number
  readFile: (file: File) => Promise<MediaItem>
  onClose: () => void
  onSave: (project: VideoProject, generated: MediaItem[]) => Promise<void>
}

export default function AiDirector({ media, width, height, readFile, onClose, onSave }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [assets] = useState(() => media.filter(m => m.kind !== 'audio' && m.url && m.duration >= 0.2))
  const [ids, select] = useState(() => assets.slice(0,24).map(m => m.id))
  const [brief, setBrief] = useState('Create a short highlight reel. Open with the strongest moment and finish with a clear takeaway.')
  const [target, setTarget] = useState(20)
  const {voices,status:voiceStatus,loading:loadingVoices}=useVideoVoices()
  const [voice, setVoice] = useState('none')
  const [listen, setListen] = useState(false)
  const [music, setMusic] = useState('none')
  const [level, setLevel] = useState(18)
  const [sound, setSound] = useState(true)
  const [captions, setCaptions] = useState(true)
  const [effects, setEffects] = useState(true)
  const [plan, setPlan] = useState<DirectorPlan>()
  const [words, setWords] = useState<Word[]>([])
  const [narrator, setNarrator] = useState<MediaItem>()
  const [spoken, setSpoken] = useState(true)
  const [revision, revise] = useState('')
  const [busy, status] = useState('')
  const [error, warn] = useState('')
  const selected = useMemo(() => assets.filter(m => ids.includes(m.id)), [assets, ids])
  const source = useMemo(() => directorSource(selected, width, height, target), [selected, width, height, target])
  const shots = plan?.shots ?? []
  const narration = spoken ? narrator : undefined
  const options = { captions, sound, musicLevel: level/100, effects: effects ? media.filter(m => m.sfx) : [], words }
  const duration = plan ? layout(assembleDirector(source, shots, { ...options, captions: false }).clips).total : 0
  const tooLong = narration && narration.duration > duration + 0.01

  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => () => { if (narrator) URL.revokeObjectURL(narrator.url) }, [narrator])

  async function generate() {
    warn('')
    status('Sampling footage…')
    try {
      const total = layout(source.clips).total
      if (total > 10800) throw new Error('Choose up to three hours of footage.')
      const frames = await directorFrames(selected, source)
      const transcript = listen && selected.some(m => m.kind === 'video')
        ? (await hearEdit(source, selected, (step, f) => status((step === 'listen' ? 'Listening ' : 'Transcribing ') + Math.round(f*100) + '%'))).words : []
      status(voice === 'none' ? 'Planning your edit…' : 'Planning and recording AI narration…')
      const request = plan ? brief + '\nRevision: ' + revision + '\nCurrent shots [clip,start,end,headline]: ' +
        JSON.stringify(shots.map(s => [s.clip,s.start,s.end,s.headline])) : brief
      const result = await call<DirectorPlan>({ action: 'director', request, voice, target, words: transcript,
        duration: total, clips: editClipList(source, selected), frames })
      if (result.billing) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: result.billing.walletBalance } }))
      setPlan(result)
      setWords(transcript)
      setNarrator(undefined)
      setSpoken(true)
      revise('')
      if (result.audio) {
        const bytes = Uint8Array.from(atob(result.audio), ch => ch.charCodeAt(0))
        setNarrator(await readFile(new File([bytes], 'AI narration.mp3', { type: 'audio/mpeg' })))
      }
    } catch (e) { warn(e instanceof Error ? e.message : 'Could not create the plan.') }
    finally { status('') }
  }

  async function save() {
    if (!plan) return
    status('Saving editable project…')
    warn('')
    let score: MediaItem | undefined
    try {
      if (music === 'pulse' || music === 'dusk') score = await readFile(directorMusic(duration, music === 'pulse'))
      const script = plan.narration.split(/\s+/)
      const built = assembleDirector(source, shots, { ...options, voice: narration,
        accent: mentionedBrands(brief)[0]?.assets.find(a => a.kind === 'color')?.value,
        music: score ?? media.find(m => m.id === music),
        words: narration ? script.map((word,i) => ({ word, start: narration.duration*i/script.length, end: narration.duration*(i+1)/script.length })) : words })
      await onSave(built, [score, narration].filter((m): m is MediaItem => !!m))
    } catch (e) { warn(e instanceof Error ? e.message : 'Could not save your project.') }
    finally { if (score) URL.revokeObjectURL(score.url); status('') }
  }

  function change(i: number, to: number, patch?: Partial<Shot>) {
    if (!plan) return
    const next = [...shots]
    const [shot] = next.splice(i,1)
    if (to >= 0) next.splice(to,0,{ ...shot, ...patch })
    setPlan({ ...plan, shots: next })
  }

  async function close() {
    if (!busy && (!plan || await spydaConfirm({ title: 'Discard this unsaved plan?', message: isFreePeriod() ? undefined : 'Creating another plan costs credits.', confirmLabel: 'Discard', danger: true }))) onClose()
  }

  return <dialog ref={dialog} aria-label="AI Director" onCancel={e => { e.preventDefault(); void close() }}
    className="fixed m-auto max-h-[90dvh] w-[min(880px,94vw)] overflow-y-auto rounded-3xl bg-[#1a1b1f] p-5 accent-primary text-sm text-white backdrop:bg-black/70">
    <header className="mb-5 flex items-start justify-between gap-3">
      <div><h2 className="text-xl font-semibold">AI Director</h2>
        <p className="text-white/60">Build a new editable project from raw media. Your current timeline stays intact.</p></div>
      <button className={minor} disabled={!!busy} onClick={close}>Close</button>
    </header>
    {!assets.length ? <p>Import videos or photos on the Media page, then reopen AI Director.</p> :
    <fieldset disabled={!!busy} className="grid min-w-0 gap-5 md:grid-cols-[1.5fr_1fr]">
      <div className="min-w-0 space-y-3">
        {!plan ? <>
          <label className="block">Creative brief<textarea className={field} rows={4} maxLength={1800} value={brief} onChange={e => setBrief(e.target.value)} /></label>
          <BrandMentionMenu draft={brief} setDraft={setBrief} />
          <div className="flex justify-between">Footage · {ids.length}/24<button className={minor} onClick={() => select(ids.length ? [] : assets.slice(0,24).map(m => m.id))}>{ids.length ? 'Clear' : 'Select first 24'}</button></div>
          <div className="max-h-64 overflow-y-auto">{assets.map(m => <label key={m.id} className="flex items-center gap-3 border-b border-white/5 py-2">
            <input type="checkbox" checked={ids.includes(m.id)} disabled={!ids.includes(m.id) && ids.length >= 24} onChange={e => select(e.target.checked ? [...ids,m.id] : ids.filter(id => id !== m.id))} />
            {m.thumbnail && <img className="h-10 w-16 rounded object-cover" alt="" src={m.thumbnail} />}<span className="truncate">{m.name}</span>
          </label>)}</div>
        </> : <>
          <h3 className="font-semibold text-primary">{shots.length} shots · {duration.toFixed(1)}s</h3>
          {plan.billing && plan.billing.creditsCharged > 0 && <p className="text-xs text-white/60">{plan.billing.creditsCharged} credits charged for this plan</p>}
          {listen && !words.length && !narration && <p>No speech detected for captions.</p>}
          <p>{plan.summary}</p>
          <ol className="max-h-[42vh] space-y-2 overflow-y-auto">{shots.map((s,i) => <li key={i} className="space-y-2 rounded-xl bg-white/5 p-3">
            <div className="flex items-center gap-1"><strong className="mr-auto truncate">{i+1}. {selected[s.clip].name} · {(s.end-s.start).toFixed(1)}s</strong>
              <button className={minor} disabled={!i} aria-label="Move up" onClick={() => change(i,i-1)}>↑</button>
              <button className={minor} disabled={i===shots.length-1} aria-label="Move down" onClick={() => change(i,i+1)}>↓</button>
              <button className={minor} disabled={shots.length===1} onClick={() => change(i,-1)}>Remove</button></div>
            <p className="text-xs text-white/60">{s.look} · {s.motion} · {i===shots.length-1 ? 'end' : s.transition} — {s.reason}</p>
            <input className={field} aria-label={'Headline ' + (i+1)} maxLength={100} placeholder="Optional headline" value={s.headline} onChange={e => change(i,i,{headline:e.target.value})} />
          </li>)}</ol>
          <button className={minor} onClick={() => { setPlan(undefined); setNarrator(undefined); warn('') }}>Discard plan and change brief</button>
        </>}
      </div>
      <div className="min-w-0 space-y-3">
        {!plan ? <>
          <label className="block">Target length · {target}s<input type="range" className="w-full" min={5} max={60} value={target} onChange={e => setTarget(+e.target.value)} /></label>
          <div>Voice<SpydaSelect ariaLabel="Voice" className={pick} value={voice} onChange={setVoice}
            options={[{ value: 'none', label: 'Original sound' }, ...voices.map(([id,name,detail]) => ({ value: id as string, label: `${name} · ${detail}` }))]} /></div>
          {!voices.length&&<p className="text-xs text-white/60">{voiceStatus||(loadingVoices?'Loading voices…':'No VoiceStudio voices connected.')}</p>}
          {selected.some(m => m.kind === 'video') && <label className="block"><input type="checkbox" checked={listen} onChange={e => setListen(e.target.checked)} /> Transcribe source speech</label>}
        </> : narrator && <>
          <label><input type="checkbox" checked={spoken} onChange={e => setSpoken(e.target.checked)} /> Use AI narration</label>
          <audio controls src={narrator.url} className="w-full" />
          <p className="text-xs text-white/70">{plan.narration}</p>
          {tooLong && <p role="alert">Narration runs {narrator.duration.toFixed(1)}s. Turn it off or request a shorter script.</p>}
        </>}
        {plan && !narration && <label className="block"><input type="checkbox" checked={sound} onChange={e => setSound(e.target.checked)} /> Original sound</label>}
        {plan && (narration || (sound && words.length > 0)) && <label className="block"><input type="checkbox" checked={captions} onChange={e => setCaptions(e.target.checked)} /> Captions {narration && '(estimated timing)'}</label>}
        <div>Music<SpydaSelect ariaLabel="Music" className={pick} value={music} onChange={setMusic} options={[
          { value: 'none', label: 'No music' }, { value: 'pulse', label: 'Pulse · upbeat' }, { value: 'dusk', label: 'Dusk · mellow' },
          ...media.filter(m => m.kind==='audio' && !m.sfx).map(m => ({ value: m.id, label: m.name })),
        ]} /></div>
        {music !== 'none' && <label className="block">Music volume · {level}%<input className="w-full" type="range" value={level} onChange={e => setLevel(+e.target.value)} /></label>}
        <label className="block"><input type="checkbox" checked={effects} onChange={e => setEffects(e.target.checked)} /> Include suggested sound effects</label>
        {plan && <><button className={action} disabled={!!tooLong} onClick={save}>Create editable project</button>
          <textarea className={field} maxLength={800} placeholder="What should change?" aria-label="Revision instructions" value={revision} onChange={e => revise(e.target.value)} /></>}
        <p className="text-xs text-white/60">Planning sends your brief, mentioned brand details, file names and sampled frames to AI services. Transcription also sends audio. Narration sends the script to VoiceStudio. {isFreePeriod() ? 'Free until January 31.' : `Each plan or revision costs up to ${CUT_AI_CREDITS} credits. Saving is free.`}</p>
        <button className={plan ? minor : action} disabled={!ids.length || !brief.trim() || (!!plan && !revision.trim())} onClick={generate}>{plan ? 'Request revision' : 'Plan my video'}</button>
      </div>
    </fieldset>}
    {busy && <p className="mt-3 text-primary" role="status">{busy}</p>}
    {error && <p className="mt-3 text-red-300" role="alert">{error}</p>}
  </dialog>
}
