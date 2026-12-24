import { useState } from 'react'
import type { useMotionPlans } from '../lib/animator/useMotionPlans'
import type { Direction } from '../core/motion-direction'
import { describeMotion, directMotion, localDirections } from '../lib/animator/direction'
import { isFreePeriod } from '../lib/free-period'
import type { Reel } from '../lib/showcase'

export function AnimatorDirector({s,brief,plans,preview,cancel,apply,demo}:{
  s:Reel; brief:string; plans:ReturnType<typeof useMotionPlans>; demo:boolean
  preview:(draft:Reel)=>void;cancel:()=>void;apply:(draft:Reel)=>void
}){
  const [replace,setReplace]=useState(false)
  const [selection,choose]=useState<{source:Reel;plan:Direction}>()
  const input=describeMotion(s,brief.trim(),replace)
  const key=JSON.stringify([s.id,input])
  const ai=plans.result?.key===key?plans.result.plans:undefined
  const options=[...localDirections,...(ai??[])]
  const selected=selection?.source===s&&options.includes(selection.plan)?selection.plan:undefined
  const draft=selected?directMotion(s,selected,replace):undefined
  const changed=draft&&(draft.cameraKeys!==s.cameraKeys||draft.layers.some((l,i)=>l!==s.layers[i]))
  const available=input.cameraAvailable||input.layers.some(l=>l.editable&&l.role!=='Background')
  const buttons=(directions:Direction[])=><div className="sa-styles">{directions.map(v=>
    <button key={v.style} disabled={!available} aria-pressed={selected===v} data-active={selected===v}
      onClick={()=>{choose({source:s,plan:v});preview(directMotion(s,v,replace))}}>{v.title}</button>
  )}</div>
  return <>
    <p>Preview a free style on this timeline. Applying replaces automatic entrances and loops. Existing layer keys, paths and linked children stay intact.</p>
    {!!s.cameraKeys.length&&<label><input type="checkbox" checked={replace} onChange={e=>{cancel();setReplace(e.target.checked)}}/> Replace 3D camera keys</label>}
    {buttons(localDirections)}
    {!available&&<p>Add an editable layer or enable camera changes to preview motion.</p>}
    <button className="sa-primary" disabled={!available||!input.brief||input.brief.length>2000||plans.loading}
      onClick={()=>{cancel();void plans.generate(input,key)}}>
      {plans.loading?'Directing motion…':'Generate 3 AI variations · '+(isFreePeriod()?'Free':'250 credits')}
    </button>
    <p>Claude receives your brief, canvas settings and visible layer names, text and layout. Images and audio stay local for this step.</p>
    {input.brief.length>2000&&<p>Shorten the brief to 2,000 characters.</p>}
    {plans.error&&<p role="alert">{plans.error}</p>}
    {ai&&buttons(ai)}
    {selected&&draft&&<>
      <p><strong>{selected.title}</strong> · {selected.style} · {selected.pacing}{input.cameraAvailable?' · '+selected.shot:''}</p>
      <p>{selected.detail}</p>
      <button onClick={()=>demo?cancel():preview(draft)}>{demo?'Stop preview':'Replay preview'}</button>
      {!changed&&<p>This treatment leaves your visible layers unchanged. Try another style.</p>}
      <button disabled={!changed} className="sa-primary" onClick={()=>{apply(draft);choose(undefined)}}>Apply to timeline</button>
    </>}
  </>
}
