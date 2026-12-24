import { useEffect, useMemo, useState } from 'react'
import { envelope, peaks, syncStarts } from '../lib/animator/timing'
import type { Reel } from '../lib/showcase'

type Props={s:Reel;time:number;change:(patch:Partial<Reel>)=>void;go:(at:number)=>void}
export default function AnimatorTiming({s,time,change,go}:Props){
  const [values,set]=useState<Float32Array|null>(null)
  const [error,warn]=useState(false)
  useEffect(()=>{
    set(null);warn(false)
    if(!s.audio)return
    let active=true
    const load=async()=>{
      const data=await (await fetch(s.audio)).arrayBuffer()
      if(!active)return
      const audio=await new OfflineAudioContext(1,1,22050).decodeAudioData(data)
      if(active)set(envelope(audio))
    }
    void load().catch(()=>{if(active)warn(true)})
    return ()=>{active=false}
  },[s.audio])
  const hits=useMemo(()=>values?peaks(values,s.seconds):[],[values,s.seconds])
  const bars=useMemo(()=>{
    if(!values)return []
    const count=s.seconds*100
    const levels=Array.from({length:140},(_,i)=>{
      let peak=0
      for(let j=Math.floor(count*i/140);j<count*(i+1)/140;j++)peak=Math.max(peak,values[j%values.length]||0)
      return peak
    })
    const max=Math.max(...levels,0.001)
    return levels.map(v=>Math.max(0.4,22*v/max))
  },[values,s.seconds])
  const [label,name]=useState('')
  const markers=s.markers
  const manual=markers.filter(m=>!m.beat)
  return <>
    <strong>Timing markers</strong>
    {s.audio&&!values&&<p>{error?'Could not read waveform. Try a different audio file.':'Reading soundtrack…'}</p>}
    <svg viewBox="0 0 280 52" className="w-full cursor-pointer rounded-xl bg-white/[0.06] text-primary" aria-label="Soundtrack waveform and markers"
      onClick={e=>{const r=e.currentTarget.getBoundingClientRect();go((e.clientX-r.left)/r.width*s.seconds)}}>
      {bars.map((h,i)=><path key={i} d={'M'+(i*2+1)+' '+(26-h)+'v'+(2*h)} stroke="currentColor"/>)}
      {markers.map((m,i)=><path key={i} d={'M'+m.at*280+' 0v52'} stroke="#fbbf24"/>)}
      <path stroke="white" strokeWidth={2} d={'M'+time/s.seconds*280+' 0v52'}/>
    </svg>
    <input placeholder="Marker name" aria-label="Marker name" maxLength={60} value={label} onChange={e=>name(e.target.value)}/>
    <button disabled={markers.length>=256} onClick={()=>{
      change({markers:[...markers,{at:time/s.seconds,label:label.trim()||'Marker '+(markers.length+1)}].sort((a,b)=>a.at-b.at)})
      name('')
    }}>Mark {time.toFixed(2)}s</button>
    {values&&<>
      <p>Detect strong attacks in the uploaded soundtrack. Check the results before syncing.</p>
      <button disabled={!hits.length} onClick={()=>change({markers:[...manual,...hits.map((at,i)=>({at:at/s.seconds,beat:true,label:'Beat #'+(i+1)})).slice(0,256-manual.length)].sort((a,b)=>a.at-b.at)})}>Detect beats ({hits.length})</button>
    </>}
    {!!markers.length&&<>
      <div className="sa-list">{markers.map((m,i)=><div className="sa-row" key={i}>
        <button onClick={()=>go(m.at*s.seconds)}>{(m.at*s.seconds).toFixed(2)}s · {m.label}</button>
        <button aria-label={'Remove '+m.label} onClick={()=>change({markers:markers.filter(o=>o!==m)})}>×</button>
      </div>)}</div>
      <p>Assign one marker per eligible layer in entrance order. Undo restores the previous timings.</p>
      <button onClick={()=>change({layers:syncStarts(s)})}>Sync entrances to markers</button>
      <button onClick={()=>change({markers:[]})}>Clear markers</button>
    </>}
  </>
}
