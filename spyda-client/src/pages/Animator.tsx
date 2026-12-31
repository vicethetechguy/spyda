import { ColorInput } from '../components/ui/ColorPicker'
import ElementsButton from '../components/editor/ElementsButton'
import { useMotionPlans } from '../lib/animator/useMotionPlans'
import { AnimatorDirector } from './AnimatorDirector'
import { visibleLayers } from '../lib/animator/direction'
import AnimatorVersions from './AnimatorVersions'
import { copyMotion, pasteMotion, starter, templates } from '../lib/animator/templates'
import AnimatorBatch from './AnimatorBatch'
import type { FrameRange } from '../lib/animator/batch'
import AnimatorTiming from './AnimatorTiming'
import AnimatorScenes from './AnimatorScenes'
import { Storyboard, schedule, openScene } from '../lib/animator/storyboard'
import AnimatorPath from './AnimatorPath'
import { canLink, groupLayers, layerFrames, localDelta, parentLink, removeLayer } from '../lib/animator/hierarchy'
import { flat } from '../lib/showcase'
import { findPreset } from '../lib/animator/presets'
import MotionLibrary from './MotionLibrary'
import TimelineClip from './TimelineClip'
import AnimatorCurve from './AnimatorCurve'
import { isSolid } from '../lib/animator/solids'
import { retimeLayer, cameraAt, cameraKey, materials, transitions, splitLayer, type CameraPose } from '../lib/showcase'
import { playbackReady, playSequence } from '../lib/animator/playback'
import { textPresets } from '../lib/animator/motionity'
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { createStore, get, set, keys, del } from 'idb-keyval'
import { useAuth } from '../lib/AuthContext'
import { useDownload } from '../components/DownloadProvider'
import { spydaConfirm } from '../components/SpydaDialog'
import { snapTime, inferRole, roles, sequence, sequences, ease, cameras, curves, item, moves, newReel, projectSchema, putKey, sample, stages, type Reel, type Item, type Pose } from '../lib/showcase'
import { demo, fromDesign, importArt, readImage } from '../lib/showcase-import'
import { ShowcaseRenderer } from '../lib/showcase-render'
import { exportReel, outputType, soundtrack } from '../lib/showcase-export'
import { blobToDataUrl, startPipelineFromChat } from '../lib/motion-pipeline'
import { listBrands } from '../lib/brands'
import { readProjects } from '../lib/project-store'
import { SOUND_EFFECTS } from '../lib/video/sound-effects'
import { PanelLeftOpen, Download, Play, Pause, Plus, Trash2, Sparkles, Layers, Undo2, Redo2 } from '../components/ui/icons'
import './Animator.css'
import { AnimatorDock, SheetHandle, Part, parts, usePhone, type DockTab, type Sheet } from './AnimatorPhone'

import SpydaSelect from '../components/ui/SpydaSelect'
import type { AnimatorTab } from '../components/motion/StepRail'
const store=createStore('spyda-animator','reels')
const selectStyle='h-9 w-full rounded-full border border-white/[0.09] bg-surface-raised px-3 text-[12.5px] font-medium hover:bg-white/[0.06]'
const message=(e:unknown)=>e instanceof Error?e.message:String(e)
const even=(n:number)=>Math.max(128,Math.min(3840,2*Math.round(n/2)))
const accept='image/png,image/jpeg,image/webp,image/svg+xml,.psd,.pdf,.ai,.plp,.zip'
function Upload({children,types=accept,multi=false,onFiles}:{children:ReactNode;types?:string;multi?:boolean;onFiles:(files:File[])=>void}){
  return <label className="sa-upload">{children}<input type="file" accept={types} multiple={multi} onChange={e=>{
    const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)onFiles(files)
  }}/></label>
}
function Range({name,v,min=0,max=1,step=0.01,change}:{name:string;v:number;min?:number;max?:number;step?:number;change:(n:number)=>void}){
  return <label className="sa-range">{name}<output>{+v.toFixed(3)}</output><input type="range" min={min} max={max} step={step} value={v} onChange={e=>change(+e.target.value)}/></label>
}
function Pick<T extends string>({name,v,options,change}:{name:string;v:T;options:readonly T[];change:(v:T)=>void}){
  return <div>{name}<SpydaSelect<T> className={selectStyle} ariaLabel={name} value={v} onChange={change} options={options.map(value=>({value,label:value}))}/></div>
}
export default function Animator({tab,show:showTab,easy:focused,simplify,menu,fresh}:{tab:AnimatorTab;show:(tab:AnimatorTab)=>void;easy:boolean;simplify:(value:boolean)=>void;menu:()=>void;fresh:RefObject<()=>void>}){
  const {user}=useAuth()
  // On a phone the preview stays put and the tools open in a sheet under it.
  const phone=usePhone()
  const easy=focused&&!phone
  const [sheet,setSheet]=useState<Sheet>('closed')
  const [timeline,openTimeline]=useState(false)
  const [chosen,choose]=useState<Partial<Record<AnimatorTab,string>>>({})
  const part=chosen[tab]??parts[tab]?.[0]??''
  const pickPart=(of:AnimatorTab,name:string)=>choose(now=>({...now,[of]:name}))
  const body=useRef<HTMLDivElement>(null)
  const show=(next:AnimatorTab)=>{showTab(next);openTimeline(false);setSheet(now=>now==='closed'?'half':now)}
  /** Timeline taps select in place on a phone, and open the layer's settings on a computer. */
  const reveal=(next:AnimatorTab)=>{if(!phone)show(next)}
  const dock=(next:DockTab)=>{
    const same=next==='Timeline'?timeline:!timeline&&tab===next
    if(same&&sheet!=='closed'){setSheet('closed');return}
    if(next==='Timeline'){openTimeline(true);setSheet(now=>now==='closed'?'half':now)}else show(next)
  }
  const prefix=(user?.id??'local')+':'
  const [params,setParams]=useSearchParams()
  const navigate=useNavigate(),download=useDownload()
  const [s,update]=useState(newReel)
  const [ready,loaded]=useState(false)
  const [projects,list]=useState<{id:string;name:string}[]>([])
  const [selected,select]=useState('')
  const [time,seek]=useState(0)
  const [playing,play]=useState(false)
  const [busy,status]=useState('')
  const [error,warn]=useState('')
  const [note,inform]=useState('')
  const plans=useMotionPlans()
  const [brief,describe]=useState('')
  const [spread,setSpread]=useState(0.4)
  const [clipboard,copy]=useState<ReturnType<typeof copyMotion>|null>(null)
  const [query,search]=useState('')
  const [saved,saveStatus]=useState('')
  const [revision,refresh]=useState(0)
  const undo=useRef<Reel[]>([]),redo=useRef<Reel[]>([])
  const last=useRef(0)
  const canvas=useRef<HTMLCanvasElement>(null)
  const renderer=useRef<ShowcaseRenderer|null>(null)
  const audio=useRef<AudioContext|null>(null)
  const track=useRef<AudioBufferSourceNode|null>(null)
  const [snap,setSnap]=useState(true)
  const playbackRequest=useRef(0)
  const release=useRef<null|(()=>void)>(null)
  const drag=useRef<{x:number;y:number;pose:Pose}|null>(null)
  const brands=useMemo(()=>listBrands(),[])
  const designs=useMemo(()=>readProjects().filter(p=>p.breakdown),[])
  const l=s.layers.find(o=>o.id===selected)
  const [checked,check]=useState<string[]>([])
  const t=time/s.seconds
  const parents=useMemo(()=>l&&flat(l)?s.layers.filter(o=>canLink(s.layers,l,o)):[],[s.layers,l])
  const members=checked.filter(id=>s.layers.some(o=>o.id===id&&flat(o)&&!o.link))
  function groupChecked(){
    const result=groupLayers(s,members,t)
    if(!result){warn('Groups support eight levels and up to 80 layers per project.');return}
    change({layers:result.layers});select(result.group.id);check([])
  }
  const view=cameraAt(s,t)
  function editCamera(patch:Partial<CameraPose>){
    if(s.cameraKeys.length){
      const cameraKeys=cameraKey(s,t,patch)
      if(cameraKeys===s.cameraKeys){warn('Remove a camera key before adding another.');return}
      change({cameraKeys},true)
    }else change(patch,true)
  }
  function cut(layer:Item){
    const pieces=splitLayer(layer,t)
    if(pieces.length!==2)return
    change({layers:s.layers.flatMap(o=>o===layer?pieces:[o])})
    select(pieces[1].id)
  }
  const pose=l?sample(l,t):null
  const [trial,setTrial]=useState<{draft?:Reel;layers:Item[];from:number;to:number}|null>(null)
  const board=useRef<Storyboard|null>(null)
  const [sequenceTime,setSequenceTime]=useState<number|null>(null)
  const stop=()=>{board.current?.dispose();board.current=null;setSequenceTime(null);setTrial(null);playbackRequest.current++;release.current?.();release.current=null;play(false);track.current?.stop();track.current=null}
  function change(patch:Partial<Reel>,group=false){
    stop()
    if(!group||Date.now()-last.current>450)undo.current=[...undo.current.slice(-29),s]
    last.current=group?Date.now():0
    redo.current=[]
    update({...s,...patch})
    if(patch.seconds)seek(Math.min(time,patch.seconds))
  }
  function history(back:boolean){
    const from=back?undo:redo,to=back?redo:undo
    const next=from.current.pop()
    if(!next)return
    stop();to.current.push(s);update(next);seek(0);last.current=0
  }
  function replace(next:Reel){
    stop();check([]);saveStatus("");update(next);select(next.layers.at(-1)?.id??'');seek(0);undo.current=[];redo.current=[];warn('');inform('')
  }
  function startNew(){
    if(!ready||busy)return
    const kept=s.layers.length||s.scenes.length
    replace(newReel());pickPart('Flyers','Artwork');show('Flyers')
    if(kept)inform('New project started. Your last one is saved under Flyers, in Projects on this device.')
  }
  useEffect(()=>{fresh.current=startNew})
  async function task(label:string,fn:()=>Promise<void>){
    stop();status(label);warn('');inform('')
    try{await fn()}catch(e){warn(message(e))}finally{status('')}
  }
  function modify(patch:Partial<Item>,group=false){
    change({layers:s.layers.map(o=>o.id===selected?{...o,...patch}:o)},group)
  }
  function transform(patch:Partial<Pose>){
    if(!l||!pose)return
    if(l.keys.length>=120&&!l.keys.some(k=>Math.abs(k.at-t)<=0.001)){warn("Remove a keyframe before adding more.");return}
    modify(l.keys.length?{keys:putKey(l,t,{...pose,...patch})}:patch,true)
  }
  /** A flat picture layer: an uploaded overlay, or something from Elements and the Browser. */
  const addArt=(file:File)=>task('Adding layer…',async()=>{
    const a=await readImage(file);const width=Math.min(60,60*a.width*s.height/(s.width*a.height))
    append([{...item('art',file.name.replace(/\.[a-z]+$/i,''),a.src),width,height:width*s.width*a.height/(s.height*a.width)}])
  })
  function append(items:Item[]){
    if(s.layers.length+items.length>80){warn('Use up to 80 layers per project.');return}
    change({layers:[...s.layers,...items]});select(items.at(-1)?.id??'')
    // New text rises in from nothing, so show the moment it has arrived.
    seek(phone&&items.at(-1)?.kind==='text'?Math.min(1.2,s.seconds/2):0)
  }
  function move(index:number,by:number){
    const layers=[...s.layers]
    if(index+by<0||index+by>=layers.length)return
    const [entry]=layers.splice(index,1);layers.splice(index+by,0,entry);change({layers})
  }
  function newDesign(art:Awaited<ReturnType<typeof fromDesign>>,name:string){
    if(!art.layers.length)throw new Error('No usable layers found.')
    const next=projectSchema.parse({...newReel(),name:name.slice(0,100),width:even(art.width),height:even(art.height),layers:art.layers})
    replace(next);inform(art.note||'');show(next.layers[0].kind==='flyer'?'Stage':'Layers')
  }
  function addFiles(files:File[],flat:boolean){
    void task('Reading artwork…',async()=>{
      if(!flat){newDesign(await importArt(files[0],false),files[0].name);return}
      const layers:Item[]=[]
      for(const f of files){
        const art=await importArt(f,true)
        if(art.note)inform(art.note)
        layers.push(...art.layers)
        if(!art.layers.length||layers.length+s.layers.length>80)throw new Error('Choose between 1 and 80 layers.')
      }
      append(layers);show('Stage')
    })
  }
  useEffect(()=>{
    let live=true
    const init=async()=>{
      const ids=(await keys<string>(store)).filter(id=>id.startsWith(prefix))
      const names=[]
      for(const key of ids){const p=await get<Reel>(key,store);if(p)names.push({id:p.id,name:p.name})}
      if(!live)return
      list(names)
      const id=params.get('design')
      if(id){
        const art=await fromDesign(id)
        if(live){newDesign(art,designs.find(d=>d.id===id)?.name??'Design');setParams({},{replace:true})}
      }else{
        const current=localStorage.getItem('animator:'+prefix)
        const p=current?await get<Reel>(prefix+current,store):null
        if(p&&live)replace(projectSchema.parse(p))
      }
    }
    void init().catch(e=>{if(live)warn(message(e))}).finally(()=>{if(live)loaded(true)})
    return ()=>{live=false}
  },[prefix])
  const activeId=useRef(s.id)
  activeId.current=s.id
  const discard=useRef("")
  const mounted=useRef(true)
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
  useEffect(()=>{
    if(!ready||!s.layers.length&&!s.scenes.length&&!projects.some(p=>p.id===s.id))return
    let live=true
    saveStatus('Saving…')
    let pending=true
    const save=()=>{
      if(discard.current===s.id)return
      pending=false
      void set(prefix+s.id,s,store).then(()=>{
        localStorage.setItem('animator:'+prefix,s.id)
        if(mounted.current)list(prev=>[{id:s.id,name:s.name},...prev.filter(p=>p.id!==s.id)])
        if(live){saveStatus('Saved locally')}
      }).catch(()=>{if(live)saveStatus('Save failed · export project')})
    }
    const timer=setTimeout(save,350)
    return ()=>{live=false;clearTimeout(timer);if(pending&&discard.current!==s.id&&(!mounted.current||activeId.current!==s.id))save()}
  },[s,ready,prefix])
  useEffect(()=>{
    renderer.current=new ShowcaseRenderer()
    return ()=>{board.current?.dispose();release.current?.();previous.current=[];renderer.current?.dispose();track.current?.stop();void audio.current?.close()}
  },[])
  const sources=useMemo(()=>[s.photo,s.logo,...s.layers.flatMap(o=>[o.id,o.kind,o.src,o.kind==='title3d'?o.text+":"+o.extrusion:""])], [s])
  const previous=useRef<string[]>([])
  useEffect(()=>{
    if(previous.current.length===sources.length&&sources.every((src,i)=>src===previous.current[i]))return
    previous.current=sources
    void renderer.current!.prepare(s).then(()=>refresh(v=>v+1)).catch(e=>{previous.current=[];warn('Preview failed. Check WebGL and image support. '+message(e))})
  },[sources])
  useEffect(()=>{
    const el=canvas.current
    if(!el)return
    const k=Math.min(1,1200/Math.max(s.width,s.height))
    const w=Math.round(k*s.width),h=Math.round(k*s.height)
    if(el.width!==w||el.height!==h){el.width=w;el.height=h}
    if(sequenceTime!==null&&board.current){board.current.draw(el.getContext('2d')!,w,h,s,sequenceTime);return}
    renderer.current?.draw(el.getContext('2d')!,w,h,s,time)
  },[s,time,revision,ready,trial,sequenceTime])
  useEffect(()=>{setTrial(null)},[tab,selected,easy])
  useEffect(()=>{
    if(!trial)return
    const el=canvas.current
    if(!el)return
    const ctx=el.getContext('2d')!
    const draft=trial.draft??{...s,layers:trial.layers}
    const origin=performance.now()
    let handle=0
    function frame(now:number){
      const elapsed=Math.max(0,(now-origin)/1000)
      if(elapsed>=trial!.to-trial!.from){setTrial(null);return}
      renderer.current?.draw(ctx,el!.width,el!.height,draft,trial!.from+elapsed)
      handle=requestAnimationFrame(frame)
    }
    handle=requestAnimationFrame(frame)
    return ()=>cancelAnimationFrame(handle)
  },[trial,s])
  async function previewSequence(){
    if(sequenceTime!==null){stop();return}
    await task('Preparing scenes.',async()=>{
      const request=playbackRequest.current
      const next=new Storyboard()
      try{
        const duration=schedule(s).length
        const hasSound=s.audio||s.scenes.some(c=>c.tracks.length||c.layers.some(l=>l.cue))
        const ctx=hasSound?(audio.current??=new AudioContext()):null
        await ctx?.resume()
        await playbackReady
        await next.prepare(s)
        const mix=ctx?await soundtrack(s,true):null
        if(!mounted.current||request!==playbackRequest.current){next.dispose();return}
        board.current=next
        if(ctx&&mix){
          const source=ctx.createBufferSource()
          source.buffer=mix;source.connect(ctx.destination);source.start();track.current=source
        }
        setSequenceTime(0)
        release.current=playSequence(0,duration,false,setSequenceTime,error=>{stop();if(error)warn(message(error))})
        play(true)
      }catch(error){if(board.current!==next)next.dispose();stop();throw error}
    })
  }
  async function toggle(){
    if(playing){stop();return}
    const at=time>=s.seconds?0:time
    await task('Preparing preview…',async()=>{
      const request=playbackRequest.current
      const cancelled=()=>!mounted.current||request!==playbackRequest.current
      await playbackReady
      if(cancelled())return
      if(s.audio||s.tracks.some(track=>!track.muted)||s.layers.some(o=>o.cue)){
        const ctx=audio.current??=new AudioContext()
        await ctx.resume()
        if(cancelled())return
        const mix=await soundtrack(s)
        if(cancelled())return
        if(mix){
          const source=ctx.createBufferSource();source.buffer=mix;source.loop=s.loop
          source.connect(ctx.destination);source.start(0,at);track.current=source
        }
      }
      try {
        release.current=playSequence(at,s.seconds,s.loop,seek,error=>{
          stop()
          if(error)warn(message(error))
          else seek(s.seconds)
        })
        play(true)
      }catch(error){stop();throw error}
    })
  }
  async function batch(range?:FrameRange){
    await task('Preparing archive.',async()=>{
      const {frameZip,sceneZip}=await import('../lib/animator/batch')
      await download({kind:'file',compressible:false,project:'animator:'+s.id,
        name:(s.name.trim()||'Animation')+(range?'-frames':'-scenes')+'.zip',
        title:range?'PNG sequence':'Scene videos',preview:()=>canvas.current?.toDataURL('image/jpeg',0.8)??null,
        produce:report=>range?frameZip(s,range,report):sceneZip(s,report)})
    })
  }
  async function deliver(kind:'video'|'png'|'gif'|'project',all=false,transparent=false){
    await task('Preparing export…',async()=>{
      const ext=kind==='video'?await outputType(s):kind==='project'?'spyda-motion':kind
      if(kind==='project'&&new Blob([JSON.stringify(s)]).size>150000000)throw new Error('This project exceeds 150 MB. Reduce the imported media before saving a portable copy.')
      await download({kind:kind==='video'?'video':kind==='png'?'image':'file',project:'animator:'+s.id,
        ...(transparent?{format:'png' as const,rounded:false,compressible:false}:{}),
        name:(s.name.trim()||'Animation')+(all?'-sequence':transparent?'-transparent':'')+'.'+ext,title:'Download '+ext.toUpperCase(),preview:()=>canvas.current?.toDataURL('image/jpeg',0.8)??null,
        produce:async report=>kind==='project'?new Blob([JSON.stringify(s)],{type:'application/json'}):exportReel(s,ext,time,report,all,transparent)})
    })
  }
  const upload=(which:'logo'|'photo')=><Upload types="image/*" onFiles={files=>void task('Loading…',async()=>change({[which]:(await readImage(files[0])).src}))}>Add {which}</Upload>
  useEffect(()=>{if(phone&&(tab==='Flyers'||tab==='Stage'))body.current?.querySelectorAll<HTMLDetailsElement>('.sa-part>details').forEach(d=>{d.open=true})},[phone,tab])
  useEffect(()=>{body.current?.querySelector('.sa-panel')?.scrollTo(0,0)},[tab,part,timeline])
  useEffect(()=>{
    if(!phone||!note||busy)return
    const timer=setTimeout(()=>inform(''),5000)
    return ()=>clearTimeout(timer)
  },[phone,note,busy])
  const cards=s.layers.filter(o=>o.kind==='flyer'||isSolid(o))
  const openDesign=(id:string)=>void task('Opening design…',async()=>newDesign(await fromDesign(id),designs.find(d=>d.id===id)?.name??'Design'))
  const controls=(['x','y','scale','rotation','opacity'] as const)
  const formats=[[1080,1350],[1080,1920],[1080,1080],[1920,1080],[3840,2160]]
  const layerList=<div className="sa-list">{s.layers.map((o,i)=>({o,i})).reverse().map(({o,i})=>
    <div key={o.id} className="sa-row" data-active={selected===o.id}>
      {tab==='Layers'&&flat(o)&&!o.link&&<input type="checkbox" aria-label={'Group selection '+o.name} checked={members.includes(o.id)} onChange={()=>check(members.includes(o.id)?members.filter(id=>id!==o.id):[...members,o.id])}/>}
      <button onClick={()=>{select(o.id);show('Layers');pickPart('Layers','Edit')}}>{o.link?'↳ ':''}{o.src&&<img alt="" src={o.src}/>}{o.name}</button>
      <button title="Show or hide" onClick={()=>change({layers:s.layers.map(x=>x.id===o.id?{...x,hidden:!x.hidden}:x)})}>{o.hidden?'Off':'On'}</button>
      <button title="Move up" disabled={i===s.layers.length-1} onClick={()=>move(i,1)}>↑</button>
      <button title="Move down" disabled={!i} onClick={()=>move(i,-1)}>↓</button>
    </div>)}</div>

  const frameSteps=<>
          <button title="Previous frame" disabled={!!busy||time<=0} onClick={()=>{stop();seek(Math.max(0,(Math.round(time*s.fps)-1)/s.fps))}}>−1f</button>
          <button title="Next frame" disabled={!!busy||time>=s.seconds} onClick={()=>{stop();seek(Math.min(s.seconds,(Math.round(time*s.fps)+1)/s.fps))}}>+1f</button>
  </>
  const playOptions=<>
          <label title="Align with layer edges and keyframes"><input type="checkbox" checked={snap} onChange={()=>setSnap(!snap)}/> Snap</label>
          <label>Loop <input type="checkbox" checked={s.loop} onChange={()=>change({loop:!s.loop})}/></label>
          <label>Length <input type="number" key={s.seconds} min={2} max={60} defaultValue={s.seconds} onBlur={e=>change({seconds:Math.max(2,Math.min(60,Math.round(+e.target.value)))})}/> s</label>
  </>
  const tracks=<div className="sa-timeline">
          {!!s.markers.length&&<div className="sa-track"><button onClick={()=>reveal('Audio')}>Markers</button><div>
            <i style={{left:t*100+'%'}}/>{s.markers.map((m,i)=><button key={i} title={m.label} aria-label={m.label} style={{left:m.at*100+'%'}} onClick={()=>{stop();seek(m.at*s.seconds)}}>◆</button>)}
          </div></div>}
          {s.cameraKeys.length>0&&<div className="sa-track"><button onClick={()=>reveal('Stage')}>Camera</button><div>
            <i style={{left:t*100+'%'}}/>{s.cameraKeys.map(k=><button key={k.at} aria-label={'Camera key at '+(k.at*s.seconds).toFixed(2)} style={{left:k.at*100+'%'}} onClick={()=>{stop();seek(k.at*s.seconds);reveal('Stage')}}>◆</button>)}
          </div></div>}
          {s.tracks.map(track=><div className="sa-track" key={track.id}><button onClick={()=>reveal('Audio')}>{track.name}</button><div><TimelineClip start={track.start} end={track.end} project={s} label={track.muted?'Muted':'Audio'} muted={track.muted} snap={snap} stop={stop}
            commit={bounds=>change({tracks:s.tracks.map(row=>row===track?{...row,...bounds}:row)})}/><i style={{left:t*100+'%'}}/></div></div>)}
          {[...s.layers].reverse().map(o=><div className="sa-track" key={o.id} data-active={selected===o.id}>
          <button onClick={()=>{select(o.id);reveal('Layers')}}>{o.name}</button>
          <div onClick={e=>{const r=e.currentTarget.getBoundingClientRect();stop();select(o.id);const at=(e.clientX-r.left)/r.width*s.seconds;seek(snap&&!e.altKey?snapTime(s,at,r.width):at);reveal('Layers')}}>
            <TimelineClip start={o.start} end={o.end} project={s} label={findPreset(o.recipe?.entrance||o.recipe?.loop||o.recipe?.departure||'')?.label??o.move} muted={o.hidden} snap={snap} stop={stop}
              commit={bounds=>change({layers:s.layers.map(row=>row===o?retimeLayer(o,bounds):row)})}/>
            <i style={{left:t*100+'%'}}/>
            {o.keys.map(k=><button key={k.at} aria-label={'Keyframe at '+(k.at*s.seconds).toFixed(2)} style={{left:k.at*100+'%'}} onClick={e=>{e.stopPropagation();stop();select(o.id);seek(k.at*s.seconds);reveal('Layers')}}>◆</button>)}
          </div>
        </div>)}</div>

  return <main className={phone?'sa-root sa-phone':'sa-root motion-stage relative mx-auto max-w-[1480px] px-6 py-8'}>
    <header>
      {phone&&<button className="sa-icon" aria-label="Open menu" onClick={menu}><PanelLeftOpen size={18}/></button>}
      <input aria-label="Project name" value={s.name} maxLength={100} onChange={e=>change({name:e.target.value},true)}/>
      {(!phone||saved.startsWith('Save failed'))&&<small>{saved}</small>}
      <button className="sa-icon" aria-label="Undo" title="Undo" disabled={!undo.current.length||!!busy} onClick={()=>history(true)}><Undo2 size={16}/></button>
      <button className="sa-icon" aria-label="Redo" title="Redo" disabled={!redo.current.length||!!busy} onClick={()=>history(false)}><Redo2 size={16}/></button>
      {!phone&&<button onClick={()=>simplify(!easy)}>{easy?'Edit':'Focus'}</button>}
      <button className="sa-primary" onClick={()=>{show('Export');simplify(false)}}><Download size={15}/> Export</button>
    </header>
    <div ref={body} className={'sa-grid'+(easy?' sa-focus':'')} data-sheet={phone?sheet:undefined}>
      {!easy&&<aside aria-label={phone?(timeline?'Timeline':tab):undefined} hidden={phone&&sheet==='closed'}>
        {phone&&<SheetHandle sheet={sheet} set={setSheet} body={body}/>}
        {phone&&!timeline&&parts[tab]&&<div className="sa-chips" role="group" aria-label={tab+' sections'}>{parts[tab]!.map(name=>
          <button key={name} aria-pressed={part===name} onClick={e=>{pickPart(tab,name);e.currentTarget.scrollIntoView({inline:'center',block:'nearest',behavior:'smooth'})}}>{name}</button>)}</div>}
        {phone&&timeline&&<div className="sa-panel">
          <div className="sa-transport">{frameSteps}{playOptions}</div>
          {s.layers.length?tracks:<p>Add a flyer or a layer and it appears here on the timeline.</p>}
          {l&&<button className="sa-primary" onClick={()=>{show('Layers');pickPart('Layers','Edit')}}>Edit {l.name}</button>}
        </div>}
        <fieldset className="sa-panel" hidden={phone&&timeline} disabled={!ready||!!busy}>
        <h2 hidden={phone&&!!parts[tab]}>{tab==='Flyers'?'Your artwork':tab==='AI'?'AI direction':tab}</h2>
        {tab==='Flyers'&&<>
          <Part name="Artwork" now={phone?part:null}>
          <Upload multi onFiles={files=>addFiles(files,true)}><Plus size={16}/> Add flyers to stage</Upload>
          <button onClick={()=>{append(demo());show('Stage')}}>Try five demo posters</button>
          </Part>
          <Part name="Templates" now={phone?part:null}>
          <details>
            <summary className="cursor-pointer font-semibold">Animated templates</summary>
            <p className="my-2">Each template starts an editable project. Gallery tour uses your visible images. Product loop uses the first image or a 3D cube.</p>
            <div className="sa-styles">{templates.map(name=><button key={name} onClick={()=>void task('Opening template.',async()=>{
              const next=starter(name,s)
              replace(next)
              show('Layers')
            })}>{name}</button>)}</div>
          </details>
          </Part>
          <Part name="Projects" later now={phone?part:null}>
          <AnimatorVersions key={prefix+s.id} prefix={prefix} project={s} restore={replace}/>
          </Part>
          <Part name="Artwork" now={phone?part:null}>
          <hr/><strong>Animate one design</strong>
          <Upload onFiles={files=>addFiles(files,false)}><Layers size={16}/> Open as new project</Upload>
          <p>Images, layered PSD, SVG groups, PDF pages and PDF-compatible Illustrator files. Export Figma frames as SVG. ZIP and compatible PLP archives import embedded pictures only.</p>
          <SpydaSelect className={selectStyle} ariaLabel="Open Spyda design" value="" placeholder="Import from Design workspace" onChange={openDesign} options={designs.map(d=>({value:d.id,label:d.name}))} disabled={!designs.length}/>
          <a className="text-xs text-muted-foreground hover:text-foreground" href="/animator-notices.txt" target="_blank" rel="noopener noreferrer">Open-source licences</a>
          </Part>
          <Part name="Projects" now={phone?part:null}>
          <hr/><strong>Projects on this device</strong>
          <button onClick={startNew}>+ New project</button>
          <Upload types=".spyda-motion,application/json" onFiles={files=>void task('Opening file…',async()=>{
            if(files[0].size>150000000)throw new Error('Project exceeds 150 MB.')
            const result=projectSchema.safeParse(JSON.parse(await files[0].text()))
            if(!result.success)throw new Error('This is not a valid Spyda Animator file.')
            replace({...result.data,id:crypto.randomUUID()})
          })}>Open project file</Upload>
          {projects.map(p=><div className="sa-row" key={p.id}><button onClick={()=>void task('Opening…',async()=>replace(projectSchema.parse(await get(prefix+p.id,store))))}>{p.name||'Untitled'}</button>
            <button title="Delete project" onClick={async()=>{if(await spydaConfirm({title:'Delete '+p.name+'?',message:'Remove this animation from this device.',confirmLabel:'Delete',danger:true}))void task('Deleting…',async()=>{
              if(p.id===s.id)discard.current=s.id
              await del(prefix+p.id,store);list(projects.filter(x=>x.id!==p.id));if(p.id===s.id)replace(newReel())
            })}}><Trash2 size={14}/></button></div>)}
          </Part>
          </>}
        {tab==='Stage'&&<>
          <Part name="Scenes" now={phone?part:null}>
          <AnimatorScenes key={s.id} s={s} change={(scenes,group)=>change({scenes},group)}
            open={scene=>{change(openScene(s,scene));check([]);select(scene.layers.at(-1)?.id??'');seek(0)}}
            playing={sequenceTime!==null} preview={()=>void previewSequence()} render={()=>void deliver('video',true)}/>
          </Part>
          <Part name="Style" now={phone?part:null}>
          <button onClick={()=>{show('Layers');pickPart('Layers','Motion')}}><Sparkles size={15}/> Magic Motion & presets</button>
          {!phone&&<p>{cards.length} stage objects. Layouts arrange flyers. Camera controls affect all 3D objects.</p>}
          <input placeholder="Find a style" value={query} onChange={e=>search(e.target.value)}/>
          <div className="sa-styles">{stages.filter(v=>v.toLowerCase().includes(query.toLowerCase())).map(stage=>
            <button key={stage} aria-pressed={s.stage===stage} onClick={()=>change({stage})}>{stage}</button>)}</div>
          </Part>
          <Part name="Camera" now={phone?part:null}>
          <Pick name="Camera" v={s.camera} options={cameras} change={camera=>change({camera})}/>
          <Range name="Revolutions" min={0.25} max={6} step={0.25} v={s.speed} change={speed=>change({speed},true)}/>
          <Range name="Camera zoom" min={0.25} max={2} v={view.zoom} change={zoom=>editCamera({zoom})}/>
          <Range name="Stage tilt" min={-40} max={40} step={1} v={view.tilt} change={tilt=>editCamera({tilt})}/>
          <Range name="Camera pan" min={-1} v={view.pan} change={pan=>editCamera({pan})}/>
          <Range name="Camera lift" min={-1} v={view.lift} change={lift=>editCamera({lift})}/>
          <Range name="Camera roll" min={-90} max={90} step={1} v={view.roll} change={roll=>editCamera({roll})}/>
          <button disabled={s.cameraKeys.length>=120} onClick={()=>change({cameraKeys:cameraKey(s,t)})}>Add camera key at {time.toFixed(2)}s</button>
          {s.cameraKeys.length>0&&<>
            <p>Move the playhead and adjust the camera to add another key. Choose Fixed for full manual control.</p>
            <div className="sa-styles">{s.cameraKeys.map(k=><button key={k.at} aria-pressed={Math.abs(t-k.at)<0.00001} onClick={()=>{stop();seek(k.at*s.seconds)}}>{(k.at*s.seconds).toFixed(2)}s</button>)}</div>
            <button disabled={!s.cameraKeys.some(k=>Math.abs(k.at-t)<0.00001)} onClick={()=>change({cameraKeys:s.cameraKeys.filter(k=>Math.abs(k.at-t)>=0.00001)})}>Remove current camera key</button>
          </>}
          </Part>
          <Part name="Light" now={phone?part:null}>
          <Range name="Fill light" max={4} step={0.05} v={s.fillLight} change={fillLight=>change({fillLight},true)}/>
          <Range name="Accent rim" max={8} step={0.1} v={s.rimLight} change={rimLight=>change({rimLight},true)}/>
          <Range name="Key light" max={5} step={0.1} v={s.light} change={light=>change({light},true)}/>
          <Pick name="Back of flyer" options={['Artwork','Paper','Accent'] as const} v={s.back} change={back=>change({back})}/>
          </Part>
          <Part name="Style" now={phone?part:null}>
          <Range name="Depth" max={1.5} v={s.depth} change={depth=>change({depth},true)}/>
          <label><input type="checkbox" checked={s.reverse} onChange={()=>change({reverse:!s.reverse})}/> Reverse direction</label>
          </Part>
          <Part name="Objects" now={phone?part:null}>
          {layerList}
          </Part>
          </>}
        {tab==='Layers'&&<>
          <Part name="Motion" now={phone?part:null}>
          <MotionLibrary key={s.id+'-'+selected} project={s} layer={l} demo={!!trial}
            cancel={()=>setTrial(null)}
            preview={(layers,from,to)=>{stop();setTrial({layers,from,to})}}
            apply={(layers,at,group)=>{change({layers},group);seek(at)}}/>
          </Part>
          <Part name="Add" now={phone?part:null}>
          <strong>3D objects</strong>
          <div className="sa-styles">{(['title3d','cube','sphere','knot'] as const).map(kind=>
            <button key={kind} onClick={()=>{append([{...item(kind,kind==='title3d'?'SPYDA':kind),width:kind==='title3d'?80:30,yaw:kind==='cube'?25:0,material:'Gold'}]);pickPart('Layers','Edit')}}>+ {kind==='title3d'?'3D text':kind}</button>)}</div>
          <strong>Flat layers</strong>
          <div className="sa-styles">{(['text','circle','bar','star'] as const).map(kind=><button key={kind} onClick={()=>{append([item(kind,kind==='text'?'Your headline':kind)]);pickPart('Layers','Edit')}}>+ {kind}</button>)}</div>
          <Upload types="image/*" onFiles={files=>void addArt(files[0])}>Add image overlay</Upload>
          <ElementsButton onPicture={addArt}>Elements and Browser</ElementsButton>
          </Part>
          <Part name="Motion" now={phone?part:null}>
          <details>
            <summary className="cursor-pointer font-semibold">Animate by layer role</summary>
            <p className="my-2">Apply entrances to visible layers. This resets their timing and keeps keyframes and stacking order.</p>
            <Range name="Stagger (seconds)" max={s.seconds*0.8} step={0.1} v={spread*s.seconds} change={v=>setSpread(v/s.seconds)}/>
            <div className="sa-styles mt-2">{sequences.map(style=><button key={style} onClick={()=>{change({layers:sequence(s.layers,style,spread)});seek(0)}}>{style}</button>)}</div>
          </details>
          </Part>
          <Part name="Layers" now={phone?part:null}>
          <strong>Layer groups</strong>
          <p>Tick two or more flat layers or groups to animate them together.</p>
          <button onClick={groupChecked} disabled={members.length<2}>Group selected ({members.length})</button>
          {layerList}
          </Part>
          {phone&&part!=='Layers'&&part!=='Add'&&<div className="sa-target">{s.layers.length
            ?<SpydaSelect className={selectStyle} ariaLabel="Layer to edit" value={l?selected:''} onChange={select} placeholder="Choose a layer to edit" options={[...s.layers].reverse().map(o=>({value:o.id,label:o.name}))}/>
            :<p>Add a flyer or a layer first, then edit it here.</p>}</div>}
          {l&&pose&&<>
            <Part name="Edit" later now={phone?part:null}>
          {flat(l)&&<>
              <p>Parent layer</p>
              <SpydaSelect className={selectStyle} ariaLabel="Parent layer" value={l.link?.id??''}
                options={[{value:'',label:'Independent'},...parents.map(o=>({value:o.id,label:o.name}))]}
                onChange={id=>{
                  const parent=parents.find(o=>o.id===id)
                  modify({link:parent?parentLink(parent.id,layerFrames(s,t)(parent)):undefined})
                  check([])
                }}/>
              {l.link&&<p>Follows parent transforms and opacity. Detach to restore independent motion.</p>}
              {l.kind==='group'&&<p>Ungrouping restores independent transforms.</p>}
            </>}
          </Part>
          <Part name="Motion" now={phone?part:null}>
          <AnimatorPath layer={l} aspect={s.width/s.height} update={(path,group)=>modify({path},group)}/>
            <div className="sa-styles">
              <button onClick={()=>{copy(copyMotion(l));inform('Motion copied. Choose another layer or project to paste it.')}}>Copy motion</button>
              <button disabled={!clipboard} onClick={()=>{if(clipboard){modify(pasteMotion(l,clipboard));inform('Motion applied. Undo restores your previous animation.')}}}>Paste motion</button>
            </div>
          </Part>
          <Part name="Edit" now={phone?part:null}>
          <input aria-label="Layer name" maxLength={160} value={l.name} onChange={e=>modify({name:e.target.value},true)}/>
            {l.kind==='text'&&<><textarea value={l.text} maxLength={500} aria-label="Layer text" onChange={e=>modify({text:e.target.value},true)}/>
              <Pick name="Typeface" v={l.font} options={['Arial','Montserrat','Georgia','Impact','monospace'] as const} change={font=>modify({font})}/>
              <Pick name="Letter animation" v={l.lettering} options={textPresets} change={lettering=>modify({lettering})}/>
              {l.lettering!=='None'&&<>
                <Range name="Letter timing (seconds)" v={l.letterDuration} min={0.1} max={10} step={0.1} change={letterDuration=>modify({letterDuration},true)}/>
                <label><input type="checkbox" checked={l.backwards} onChange={()=>modify({backwards:!l.backwards})}/> Last letter first</label>
              </>}
            </>}
            {isSolid(l)&&<>
              {l.kind==='title3d'&&<>
                <label>3D title · Anton Latin<input maxLength={80} value={l.text} onChange={e=>modify({text:e.target.value},true)}/></label>
                <Range name="Extrusion" min={0.01} v={l.extrusion} change={extrusion=>modify({extrusion},true)}/>
              </>}
              <Pick name="Material" options={materials} v={l.material} change={material=>modify({material})}/>
              <Range name="Angle" min={-180} max={180} step={1} v={l.yaw} change={yaw=>modify({yaw},true)}/>
              <Range name="Turns" min={-4} max={4} step={0.25} v={l.turns} change={turns=>modify({turns},true)}/>
            </>}
            {!l.src&&l.kind!=='group'&&<label className="sa-colour">Colour <ColorInput label="Layer colour" value={l.color} onChange={color=>modify({color},true)}/></label>}
            {l.kind!=='group'&&l.kind!=='flyer'&&(['width','height'] as const).map(name=><Range key={name} name={name} min={0.1} max={200} step={0.1} v={l[name]} change={v=>modify({[name]:v},true)}/>)}
            <Pick name={l.role==='Auto'?'Role · '+inferRole(l):'Role'} v={l.role} options={roles} change={role=>modify({role})}/>
          </Part>
          <Part name="Motion" now={phone?part:null}>
          <Pick name="Basic motion" v={l.move} options={moves} change={move=>modify({move,recipe:l.recipe?{...l.recipe,entrance:'',loop:''}:undefined})}/>
            <Pick name="Easing" v={l.curve} options={curves} change={curve=>modify({curve})}/>
            <AnimatorCurve layer={l} update={bezier=>modify({bezier},true)}/>
            <Pick name="Exit transition" v={l.exit} options={transitions} change={exit=>modify({exit,recipe:l.recipe?{...l.recipe,departure:''}:undefined})}/>
            {l.exit!=='Cut'&&<Range name="Exit (seconds)" min={0.05} max={5} step={0.05} v={l.exitLength} change={exitLength=>modify({exitLength},true)}/>}
          </Part>
          <Part name="Timing" now={phone?part:null}>
          {l.kind!=='group'&&l.kind!=='flyer'&&!s.layers.some(o=>o.link?.id===l.id)&&<button disabled={s.layers.length>=80||t<=l.start||t>=l.end} onClick={()=>cut(l)}>Split at playhead</button>}
            {l.sourceRange&&<button onClick={()=>modify({sourceRange:undefined})}>Restart motion at clip start</button>}
            <Range name="Start (seconds)" max={(l.end-0.001)*s.seconds} v={l.start*s.seconds} change={v=>modify({start:v/s.seconds},true)}/>
            <Range name="End (seconds)" min={(l.start+0.001)*s.seconds} max={s.seconds} v={l.end*s.seconds} change={v=>modify({end:v/s.seconds},true)}/>
          </Part>
          <Part name="Move" now={phone?part:null}>
          <strong>Transform at {time.toFixed(2)}s</strong>
            {!phone&&<p>Drag the preview to move this layer. After the first key, changing a transform adds a key at the playhead.</p>}
            {controls.map(name=><Range key={name} name={name} min={name==='rotation'?-360:name==='x'||name==='y'?-100:0}
              max={name==='rotation'?360:name==='x'||name==='y'?200:name==='scale'?5:1} step={['scale','opacity'].includes(name)?0.01:0.1} v={pose[name]} change={v=>transform({[name]:v})}/>)}
            <button disabled={l.keys.length>=120&&!l.keys.some(k=>Math.abs(k.at-t)<=0.001)} onClick={()=>modify({keys:putKey(l,t,pose)})}>◆ Add keyframe</button>
            {l.keys.length>0&&<details><summary className="cursor-pointer">Keyframe timing</summary>
              {l.keys.map((key,i)=><Range key={i} name={'Key '+(i+1)+' (seconds)'} min={i?(l.keys[i-1].at+0.00001)*s.seconds:0}
                max={i+1===l.keys.length?s.seconds:(l.keys[i+1].at-0.00001)*s.seconds}
                step={0.001} v={key.at*s.seconds} change={seconds=>{
                  const at=seconds/s.seconds
                  if((i&&at<=l.keys[i-1].at)||(l.keys[i+1]&&at>=l.keys[i+1].at))return
                  modify({keys:l.keys.map(k=>k===key?{...k,at}:k)},true);seek(seconds)
                }}/>)}
            </details>}
            <button disabled={!l.keys.some(k=>Math.abs(k.at-t)<0.001)} onClick={()=>modify({keys:l.keys.filter(k=>Math.abs(k.at-t)>=0.001)})}>Remove current key</button>
          </Part>
          <Part name="Edit" now={phone?part:null}>
          {l.kind!=='group'&&<button onClick={()=>append([{...l,id:crypto.randomUUID(),name:(l.name+' copy').slice(0,160)}])}>Duplicate layer</button>}
            <button onClick={()=>{change({layers:removeLayer(s.layers,l.id)});check([]);select('')}}>{l.kind==='group'?'Ungroup':'Remove layer'}</button>
          </Part>
          </>}
        </>}
        {tab==='Looks'&&<>
          <Part name="Colours" now={phone?part:null}>
          <div className="sa-styles">{[['Lagoon','#10151e','#73e8b4'],['Solar','#301427','#ff945e'],['Velvet','#190d2c','#bb84ff'],['Paper','#ede8e0','#9ac1f8']].map(([name,bg,accent])=><button key={name} onClick={()=>change({bg,accent,photo:''})}><span style={{color:accent}}>●</span> {name}</button>)}</div>
          <label className="sa-colour">Backdrop <ColorInput label="Backdrop colour" value={s.bg} onChange={bg=>change({bg},true)}/></label>
          <label className="sa-colour">Accent <ColorInput label="Accent colour" value={s.accent} onChange={accent=>change({accent},true)}/></label>
          {upload('photo')}{s.photo&&<button onClick={()=>change({photo:''})}>Remove backdrop photo</button>}
          </Part>
          <Part name="Effects" now={phone?part:null}>
          <strong>Cinematic effects</strong>
          <Range name="Bloom" v={s.glow} change={glow=>change({glow},true)}/>
          <Range name="Overlay shadows" v={s.shadow} change={shadow=>change({shadow},true)}/>
          <Range name="Tilt-shift blur" v={s.defocus} change={defocus=>change({defocus},true)}/>
          {s.defocus>0&&<Range name="Focus height" v={s.focus} change={focus=>change({focus},true)}/>}
          <Range name="Motion blur" v={s.shutter} change={shutter=>change({shutter},true)}/>
          {s.shutter>0&&<p>Motion blur renders four samples per frame. Preview and export may take longer.</p>}
          <button onClick={()=>change({glow:0,shadow:0,defocus:0,focus:0.5,shutter:0})}>Reset cinematic effects</button>
          <Pick name="Surface" v={s.finish} options={['Matte','Gloss','Neon'] as const} change={finish=>change({finish})}/>
          {(s.effect==='Snow'||s.effect==='Sparks')&&<Range name="Particles" min={10} max={500} step={1} v={s.particles} change={particles=>change({particles},true)}/>}
          <Pick name="Effect" v={s.effect} options={['None','Snow','Sparks','Grid','Vignette'] as const} change={effect=>change({effect})}/>
          </Part>
          </>}
        {tab==='Brand'&&<>
          {brands.map(b=><button key={b.id} onClick={()=>void task('Loading brand…',async()=>{
            const colour=b.assets.find(a=>a.kind==='color'&&/^#[0-9a-f]{6}$/i.test(a.value))?.value
            const logo=b.assets.find(a=>a.kind==='image'&&a.value.startsWith('data:image/'))?.value
            change({accent:colour||s.accent,handle:b.details.handle.slice(0,100),pill:b.details.cta.slice(0,100),logo:logo?(await readImage(await (await fetch(logo)).blob())).src:s.logo})
          })}>Apply {b.name}</button>)}
          {upload('logo')}{s.logo&&<button onClick={()=>change({logo:''})}>Remove logo</button>}
          <label>Handle<input value={s.handle} maxLength={100} onChange={e=>change({handle:e.target.value},true)}/></label>
          <label>Call to action<input value={s.pill} maxLength={100} onChange={e=>change({pill:e.target.value},true)}/></label>
        </>}
        {tab==='Audio'&&<>
          <Part name="Beats" now={phone?part:null}>
          <AnimatorTiming key={s.id} s={s} time={time} change={change} go={at=>{stop();seek(at)}}/>
          </Part>
          <Part name="Music" now={phone?part:null}>
          <Upload types="audio/*" onFiles={files=>void task('Loading soundtrack…',async()=>{
            if(files[0].size>30000000||!files[0].type.startsWith('audio/'))throw new Error('Choose audio up to 30 MB.')
            change({audio:await blobToDataUrl(files[0])})
          })}>Import soundtrack</Upload>
          {s.audio&&<><Range name="Volume" v={s.volume} change={volume=>change({volume},true)}/><button onClick={()=>change({audio:''})}>Remove soundtrack</button></>}
          {s.tracks.length<4&&<Upload types="audio/*" onFiles={files=>void task('Reading audio.',async()=>{
            const file=files[0]
            if(file.size>15000000||!file.type.startsWith('audio/'))throw new Error('Choose an audio file up to 15 MB.')
            const src=await blobToDataUrl(file)
            change({tracks:[...s.tracks,{id:crypto.randomUUID(),src,name:file.name.slice(0,120),start:t>=1?0:t,end:1,offset:0,volume:0.8,muted:false,fade:0.1}]})
          })}>Add audio track at playhead</Upload>}
          {s.tracks.map(track=>{
            const patch=(values:Partial<typeof track>,group=true)=>change({tracks:s.tracks.map(row=>row===track?{...track,...values}:row)},group)
            return <details key={track.id}>
              <summary className="cursor-pointer truncate">{track.name}</summary>
              <Range name="Track volume" v={track.volume} change={volume=>patch({volume})}/>
              <Range name="Start (seconds)" max={Math.max(0,track.end*s.seconds-0.01)} v={track.start*s.seconds} change={v=>patch({start:v/s.seconds})}/>
              <Range name="End (seconds)" min={Math.min(s.seconds,track.start*s.seconds+0.01)} max={s.seconds} v={track.end*s.seconds} change={v=>patch({end:v/s.seconds})}/>
              <label>Source offset (seconds)<input type="number" min={0} max={3600} step={0.1} value={track.offset} onChange={e=>patch({offset:Math.min(3600,Math.max(0,+e.target.value))})}/></label>
              <Range name="Fade in and out" max={5} step={0.05} v={track.fade} change={fade=>patch({fade})}/>
              <div className="sa-styles"><button onClick={()=>patch({muted:!track.muted},false)}>{track.muted?'Unmute':'Mute'}</button><button onClick={()=>change({tracks:s.tracks.filter(row=>row!==track)})}>Remove</button></div>
            </details>
          })}
          </Part>
          <Part name="Sound effects" now={phone?part:null}>
          <p>The main soundtrack loops to fit the video. Assign effects at a layer’s entrance or as a flyer reaches the front.</p>
          {<SpydaSelect className={selectStyle} ariaLabel="Sound layer" value={selected} onChange={select} placeholder="Select a layer" options={s.layers.map(o=>({value:o.id,label:o.name}))}/>}
          {l&&<SpydaSelect className={selectStyle} ariaLabel="Sound effect" value={l.cue} onChange={cue=>modify({cue})} options={[{value:'',label:'No sound'},...SOUND_EFFECTS.map(f=>({value:f.id,label:f.name}))]}/>}
          </Part>
          </>}
        {tab==='AI'&&<>
          <textarea rows={4} placeholder="Describe the motion and mood." value={brief} onChange={e=>{setTrial(null);describe(e.target.value)}}/>
          <AnimatorDirector key={s.id} s={s} brief={brief} plans={plans} demo={!!trial}
            preview={draft=>{stop();setTrial({draft,layers:draft.layers,from:0,to:draft.seconds})}}
            cancel={()=>setTrial(null)}
            apply={draft=>{change(draft);seek(0);inform('Motion applied. Use Undo to restore the previous timeline.')}}/>
          <p>Start a separate AI production in Motion Studio with this brief and up to six visible pictures. Review the concept, storyboard and costs there.</p>
          <button className="sa-primary" onClick={()=>void task('Creating brief…',async()=>{
            const id=await startPipelineFromChat({text:s.name+'. '+s.seconds+' seconds. '+s.stage+' with '+s.camera+' camera. '+brief,images:visibleLayers(s).filter(o=>o.src).slice(0,6).map(o=>({name:o.name,dataUrl:o.src})),format:s.width===s.height?'square':s.width>s.height?'landscape':s.height/s.width>1.5?'story':'portrait'})
            navigate('/motion?open='+encodeURIComponent(id))
          })}><Sparkles size={16}/> Take to AI studio</button>
        </>}
        {tab==='Export'&&<>
          <Part name="Video" now={phone?part:null}>
          {!!s.scenes.length&&<button onClick={()=>void deliver('video',true)}>Export sequence ({s.scenes.length} scenes)</button>}
          <Pick name="Canvas" v={s.width+' × '+s.height} options={[...new Set([...formats.map(([w,h])=>w+' × '+h),s.width+' × '+s.height])]} change={v=>{const [width,height]=v.split(' × ').map(Number);change({width,height})}}/>
          {(['width','height'] as const).map(k=><label key={k}>{k} in pixels<input type="number" key={s[k]} defaultValue={s[k]} min={128} max={3840} step={2} onBlur={e=>change({[k]:even(+e.target.value)})}/></label>)}
          <Pick name="Frames per second" options={['24','30','60']} v={String(s.fps)} change={v=>change({fps:Number(v) as Reel['fps']})}/>
          <button className="sa-primary" disabled={!s.layers.length} onClick={()=>void deliver('video')}>Render video</button>
          <p>MP4 where supported, otherwise WebM. GIF is silent and limited to 720 pixels on the long edge.</p>
          </Part>
          <Part name="GIF and stills" now={phone?part:null}>
          <Pick name="GIF long edge (pixels)" options={['360','540','720'] as const} v={s.gifSize} change={gifSize=>change({gifSize})}/>
          <button onClick={()=>void deliver('gif')}>Animated GIF</button>
          <button onClick={()=>void deliver('png')}>PNG at playhead</button>
          <AnimatorBatch key={s.id+'-'+s.seconds+'-'+s.fps} s={s} time={time} frames={range=>void batch(range)} scenes={()=>void batch()} still={()=>void deliver('png',false,true)}/>
          </Part>
          <Part name="Project file" now={phone?part:null}>
          <button onClick={()=>void deliver('project')}>Save portable project</button>
          </Part>
          </>}
      </fieldset></aside>}

      <section className="sa-work">
        <div className="sa-stage">
          <canvas ref={canvas} style={{aspectRatio:s.width+'/'+s.height}} aria-label="Animation preview"
            onPointerDown={e=>{
              if(!pose||busy||sequenceTime!==null)return
              stop();e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,y:e.clientY,pose}
            }}
            onPointerMove={e=>{
              if(!drag.current)return
              const d=drag.current,r=e.currentTarget.getBoundingClientRect()
              const limit=(v:number)=>Math.max(-200,Math.min(300,v))
              if(!l)return
              const {dx,dy}=localDelta(s,l,t,100*(e.clientX-d.x)/r.width,100*(e.clientY-d.y)/r.height)
              transform({x:limit(d.pose.x+dx),y:limit(d.pose.y+dy)})
            }}
            onLostPointerCapture={()=>{drag.current=null}}/>
          {!s.layers.length&&ready&&<div className="sa-empty">
            <small>SPYDA MOTION STUDIO</small>
            <h1>Flyer Animator</h1>
            <p>Arrange a 3D showcase or animate a design layer by layer.</p>
            <Upload multi onFiles={files=>addFiles(files,true)}>Add flyers</Upload>
            <button onClick={()=>{append(demo());show('Stage');simplify(false)}}>Try demo posters</button>
          </div>}
        </div>
        <div className="sa-notes">
        {renderer.current?.reduced&&cards.length>0&&<p>WebGL is unavailable. This device uses simplified shapes and flat text for preview and export.</p>}
        {sequenceTime!==null&&<div className="sa-info">Sequence · {sequenceTime.toFixed(2)}s / {schedule(s).length.toFixed(2)}s<button onClick={stop}>Stop sequence</button></div>}
        {trial&&<div className="sa-info" role="status">Preview only · Your project is unchanged.<button onClick={stop}>Stop preview</button></div>}
        {error&&<div className="sa-info" role="alert">{error}<button onClick={()=>warn('')}>Dismiss</button></div>}
        {(busy||note)&&<div className="sa-info" role="status">{busy||note}</div>}
        </div>
        <div className="sa-transport">
          <button disabled={!!busy||!s.layers.length} aria-label={playing?'Pause':'Play'} onClick={()=>void toggle()}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>
          {!phone&&frameSteps}
          <output>{time.toFixed(2)} / {s.seconds}s</output>
          <input aria-label="Playhead" type="range" value={time} max={s.seconds} step={0.001} onChange={e=>{stop();seek(snap&&e.currentTarget.matches(":active")?snapTime(s,+e.target.value,e.currentTarget.clientWidth):+e.target.value)}}/>
          {!phone&&playOptions}
        </div>
        {!easy&&!phone&&tracks}
      </section>
    </div>
    {phone&&<AnimatorDock active={sheet==='closed'?null:timeline?'Timeline':tab} choose={dock}/>}
  </main>
}
