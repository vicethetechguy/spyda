import { Storyboard, schedule, sequenceTracks } from './animator/storyboard'
import { exportGif } from './animation-export'
import { BLANK_REFERENCE } from './motion-harness'
import { mixMotionSound, renderMotionVideo } from './motion-export'
import { ShowcaseRenderer } from './showcase-render'
import type { Reel } from './showcase'

type Report = (share:number,label?:string)=>void
export function cues(s:Reel){
  const cards=s.layers.filter(l=>l.kind==='flyer'&&!l.hidden)
  return s.layers.flatMap(l=>{
    if(!l.cue||l.hidden)return []
    let parent=l.link
    while(parent){
      const ancestor=s.layers.find(o=>o.id===parent?.id)
      if(!ancestor||ancestor.hidden||ancestor.start>l.start||ancestor.end<=l.start)return []
      parent=ancestor.link
    }
    if(l.kind!=='flyer')return [{at:l.start*s.seconds,effect:l.cue,note:l.name}]
    const fraction=cards.indexOf(l)/cards.length
    const out=[]
    for(let cycle=s.reverse && fraction ? 1-fraction : fraction;cycle<s.speed;cycle++){
      const t=cycle/s.speed
      if(t>=l.start && t<l.end)out.push({at:t*s.seconds,effect:l.cue,note:l.name})
    }
    return out
  })
}
function soundPlan(s:Reel,all:boolean){
  if(!all)return {length:s.seconds,events:cues(s),tracks:s.tracks}
  const {clips,length}=schedule(s)
  return {length,tracks:sequenceTracks(s),events:clips.flatMap(c=>cues(c.project).map(e=>({...e,at:e.at+c.start})))}
}
export async function soundtrack(s:Reel,all=false){
  const {length,events,tracks}=soundPlan(s,all)
  return mixMotionSound(length,events,s.audio?await (await fetch(s.audio)).blob():null,s.volume,true,tracks)
}
export async function outputType(s:Reel){
  const mb=await import('mediabunny')
  const codec=await mb.getFirstEncodableVideoCodec(['avc','vp9','av1'],{width:s.width,height:s.height})
  if(!codec)throw new Error('No video encoder available at this size. Try a smaller size or GIF.')
  return codec==='avc'?'mp4':'webm'
}
export async function exportReel(s:Reel,format:string,time:number,report:Report,all=false,transparent=false){
  const {length,events,tracks}=soundPlan(s,all)
  if(all&&(!length||length>60))throw new Error('Choose a sequence of up to 60 seconds.')
  const renderer=all?new Storyboard():new ShowcaseRenderer(transparent&&format==='png')
  try{
    await renderer.prepare(s)
    await document.fonts.ready
    const paint=(ctx:CanvasRenderingContext2D,w:number,h:number,t:number)=>renderer.draw(ctx,w,h,s,t)
    if(format==='png'){
      const c=document.createElement('canvas')
      c.width=s.width;c.height=s.height
      paint(c.getContext('2d')!,s.width,s.height,time)
      return await new Promise<Blob>((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('Could not export this frame.'))))
    }
    if(format==='gif')return await exportGif({width:s.width,height:s.height,moving:true,length,paint},report,Number(s.gifSize))
    const result=await renderMotionVideo({config:{code:'',reference:BLANK_REFERENCE,format:'portrait',duration:length,size:{width:s.width,height:s.height}},
      paint,tracks,volume:s.volume,music:s.audio?await (await fetch(s.audio)).blob():null,cues:events,fps:s.fps,onProgress:report})
    if(!result.ok)throw new Error(result.checks.join(' · '))
    return result.blob
  }finally{renderer.dispose()}
}
