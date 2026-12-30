import { useEffect, useState } from 'react'
import { speechCredits, speechLimit } from '../../core/video-voices'
import { isFreePeriod } from '../../lib/free-period'
import { call } from '../../lib/video/cut-ai'
import { formatTime } from '../../lib/video/timeline'
import { useVideoVoices } from '../../lib/video/useVideoVoices'
import { ui } from '../editor/EditorDialog'

export default function PremiumNarration({at,onAdd,onClose,busy,setBusy}:{
  at:number;onAdd:(file:File,at:number)=>Promise<void>|void;onClose:()=>void;busy:boolean;setBusy:(on:boolean)=>void
}){
  const {voices,status,loading}=useVideoVoices()
  const [id,choose]=useState('')
  const selected=voices.find(v=>v[0]===id)??voices[0]
  const [script,write]=useState('')
  const [error,warn]=useState('')
  const [take,review]=useState<File>()
  const [url,setUrl]=useState('')
  useEffect(()=>{
    if(!take){setUrl('');return}
    const src=URL.createObjectURL(take)
    setUrl(src)
    return ()=>URL.revokeObjectURL(src)
  },[take])
  async function run(task:()=>Promise<void>){
    setBusy(true);warn('')
    try{await task()}catch(e){warn(e instanceof Error?e.message:'Could not prepare this voice-over.')}
    finally{setBusy(false)}
  }
  function generate(){
    if(!selected||!script.trim())return
    void run(async()=>{
      const {audio}=await call<{audio:string}>({action:'speech',text:script.trim(),voice:selected[0]})
      review(new File([Uint8Array.from(atob(audio),c=>c.charCodeAt(0))],selected[1]+' narration.mp3',{type:'audio/mpeg'}))
    })
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-3 text-xs">
    {selected?<>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{voices.map(([key,name,detail])=>
        <button type="button" key={key} aria-pressed={key===selected[0]} className="rounded-xl border border-white/10 p-3 text-left hover:bg-white/5 aria-pressed:border-primary aria-pressed:bg-primary/10"
          onClick={()=>{if(key!==selected[0]){choose(key);review(undefined)}}}>
          <strong>{name}</strong><span className="mt-1 block text-muted-foreground">{detail}</span>
        </button>)}</div>
      <textarea className="w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm" rows={4}
        placeholder="Type the words you want spoken" aria-label="Narration script" maxLength={speechLimit}
        value={script} onChange={e=>{write(e.target.value);review(undefined)}}/>
      <p className="text-muted-foreground">{script.length} / {speechLimit} · Your script goes to the VoiceStudio server.</p>
      <button className={ui.primary} type="button" disabled={!script.trim()||busy} onClick={generate}>
        Generate with {selected[1]} · {isFreePeriod()?'Free':speechCredits+' credits'}
      </button>
    </>:<p className="text-muted-foreground">{status||(loading?'Loading voices…':'No premium voices are connected yet. Import a VoiceStudio export or record your own voice.')}</p>}
    <label className="block">Import audio from VoiceStudio
      <input className="mt-2 block max-w-full" type="file" accept=".mp3,.wav,.m4a" onChange={e=>{
        const file=e.target.files?.[0]
        if(file){review(file);warn('')}
        e.target.value=''
      }}/>
    </label>
    {busy&&<p role="status">Preparing voice-over…</p>}
    {error&&<p role="alert" className="text-red-300">{error}</p>}
    {take&&url&&<>
      <p className="truncate">{take.name}</p>
      <audio controls className="w-full" src={url} onError={()=>{review(undefined);warn('This audio could not be played. Try another file.')}}/>
      <button type="button" className={ui.primary} onClick={()=>void run(async()=>{await onAdd(take,at);onClose()})}>Add to Voice track at {formatTime(at)}</button>
    </>}
  </fieldset>
}
