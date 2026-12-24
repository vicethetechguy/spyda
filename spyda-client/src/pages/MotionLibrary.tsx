import { useEffect, useMemo, useRef, useState } from 'react'
import { magicMotion, styles, type Style } from '../lib/animator/magic'
import { findPreset, noMotion, offset, phases, presets, slot, type Phase, type Preset } from '../lib/animator/presets'
import { inferRole, type Item, type Reel } from '../lib/showcase'
import { Sparkles } from '../components/ui/icons'

function Tile({preset,active,choose}:{preset:Preset;active:boolean;choose:()=>void}){
  const icon=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    if(!icon.current||matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const frames=Array.from({length:61},(_,i)=>{
      const p=offset(preset,i/60)
      return {transform:'translate('+p.x*0.48+'px,'+p.y*0.34+'px) rotate('+p.rotation+'deg) scale('+p.scale+')',opacity:p.opacity}
    })
    const animation=icon.current.animate(frames,{iterations:Infinity,duration:1800})
    return ()=>animation.cancel()
  },[preset])
  return <button aria-pressed={active} className="flex-col overflow-hidden py-2" onClick={choose}>
    <span className="grid h-9 place-items-center"><span ref={icon} className="block h-5 w-4 rounded-sm border border-primary bg-primary/30"><span className="mx-auto mt-1 block h-0.5 w-2 bg-primary"/></span></span>
    <span className="text-[11px]">{preset.label}</span>
  </button>
}

type Props={project:Reel;layer?:Item;apply:(layers:Item[],at:number,group?:boolean)=>void;preview:(layers:Item[],from:number,to:number)=>void;cancel:()=>void;demo:boolean}
export default function MotionLibrary({project,layer,apply,preview,cancel,demo}:Props){
  const [panel,setPanel]=useState<'magic'|'library'|null>(null)
  const [style,setStyle]=useState<Style>('Elegant')
  const [spread,setSpread]=useState(0.4)
  const [phase,setPhase]=useState<Phase>('Entrance')
  const [query,search]=useState('')
  const [page,go]=useState(0)
  const [candidate,pick]=useState<Preset|null>(null)
  const {seconds,layers}=project
  const planned=useMemo(()=>magicMotion(layers,style,spread,seconds),[layers,style,spread,seconds])
  const changed=planned.filter((l,i)=>l!==layers[i])
  const results=presets.filter(p=>p.phase===phase&&p.label.toLowerCase().includes(query.trim().toLowerCase()))
  const recipe=layer?.recipe??noMotion
  const field=slot[phase]
  function withPreset(id:string):Item[]{
    return layers.map(l=>l!==layer?l:{...l,recipe:{...recipe,[field]:id},
      move:id&&phase!=='Exit'?'Still':l.move,exit:id&&phase==='Exit'?'Cut':l.exit})
  }
  const begin=layer?layer.start*seconds:0,end=layer?layer.end*seconds:seconds
  const from=phase==='Exit'?Math.max(begin,end-recipe.duration-0.5):begin
  const to=phase==='Entrance'?Math.min(end,begin+recipe.duration+0.5):end
  function reset(){cancel();pick(null)}
  function toggle(mode:typeof panel){reset();setPanel(panel===mode?null:mode)}
  return <>
    <button className="sa-primary" aria-expanded={panel==='magic'} onClick={()=>toggle('magic')}><Sparkles size={15}/> Magic Motion</button>
    <button aria-expanded={panel==='library'} onClick={()=>toggle('library')}>Motion presets · {presets.length}</button>
    {panel==='magic'&&<>
      <p>Choose a style to replace entrances and loops. Backgrounds, hidden layers, split clips and keyframed layers stay untouched.</p>
      <div className="sa-styles">{styles.map(name=><button key={name} aria-pressed={name===style} onClick={()=>{reset();setStyle(name)}}>{name}</button>)}</div>
      <label className="sa-range">Stagger<output>{(spread*seconds).toFixed(2)}s</output>
        <input type="range" min={0} max={0.8} step={0.01} value={spread} onChange={e=>{reset();setSpread(+e.target.value)}}/></label>
      {changed.length?<div className="sa-list">{changed.slice().sort((a,b)=>a.start-b.start).map(l=>
        <p className="truncate" key={l.id}>{(l.start*seconds).toFixed(2)}s · {inferRole(l)} · {l.name}</p>)}</div>:<p>Add an unkeyed foreground layer or change its role to Subject.</p>}
      <div className="sa-styles">
        <button disabled={!changed.length} onClick={()=>demo?cancel():preview(planned,0,seconds)}>{demo?'Stop preview':'Preview'}</button>
        <button className="sa-primary" disabled={!changed.length} onClick={()=>{reset();apply(planned,0)}}>Apply ({changed.length})</button>
      </div>
    </>}
    {panel==='library'&&(!layer?<p>Select a layer to browse presets.</p>:<>
      <strong className="truncate">{layer.name}</strong>
      <div className="sa-styles">{phases.map(p=><button key={p} aria-pressed={phase===p} onClick={()=>{reset();setPhase(p);go(0);search('')}}>{p}</button>)}</div>
      <p>Current {phase.toLowerCase()} · {findPreset(recipe[field])?.label??'None'}</p>
      <input aria-label="Search motion presets" placeholder="Search presets" value={query} onChange={e=>{reset();search(e.target.value);go(0)}}/>
      <div className="sa-styles">{results.slice(6*page,6*page+6).map(p=><Tile key={p.id} preset={p} active={(candidate?.id??recipe[field])===p.id}
        choose={()=>{pick(p);preview(withPreset(p.id),from,to)}}/>)}</div>
      {!results.length?<p>No matching presets.</p>:<div className="sa-row">
        <button disabled={!page} onClick={()=>{reset();go(page-1)}}>Previous</button>
        <small>{page+1}/{Math.ceil(results.length/6)}</small>
        <button disabled={6*(page+1)>=results.length} onClick={()=>{reset();go(page+1)}}>Next</button></div>}
      {layer.hidden&&<p>Show this layer to see it on the canvas.</p>}
      <p>Choose a tile to preview. Applying replaces the basic {phase==='Exit'?'exit':'motion'}.</p>
      <div className="sa-styles">
        <button disabled={!candidate} onClick={()=>{if(candidate)apply(withPreset(candidate.id),from);reset()}}>Apply preset</button>
        <button disabled={!candidate&&!recipe[field]} onClick={()=>{if(!candidate)apply(withPreset(''),begin);reset()}}>{candidate?'Cancel':'Remove'}</button>
      </div>
      {(['duration','intensity','cycles'] as const).filter(k=>k==='intensity'||(phase==='Loop'?k==='cycles':k==='duration')).map(k=><label key={k} className="sa-range">{k==='duration'?'In/out seconds':k}<output>{recipe[k]}</output>
        <input type="range" min={k==='cycles'?1:0.1} max={k==='cycles'?10:k==='duration'?5:2} step={k==='cycles'?1:0.1} value={recipe[k]} onChange={e=>{
          reset();apply(layers.map(l=>l===layer?{...l,recipe:{...recipe,[k]:+e.target.value}}:l),from,true)
        }}/></label>)}
    </>)}
    {demo&&<button onClick={cancel}>Return to original</button>}
  </>
}
