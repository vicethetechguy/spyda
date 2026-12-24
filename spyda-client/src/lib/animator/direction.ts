import type { Direction, DirectionInput } from '../../core/motion-direction'
import { flat, inferRole, keyOf, type Item, type Reel } from '../showcase'
import { magicMotion } from './magic'

export const localDirections:Direction[]=[
  {title:'Slow reveal',detail:'Bring the subject forward, then introduce the copy in stages.',style:'Elegant',shot:'Push in',stage:'Gallery',pacing:'Measured',accents:[]},
  {title:'Launch',detail:'Move across the artwork with quick entrances and stronger accents.',style:'Energetic',shot:'Arc right',stage:'Fan',pacing:'Quick',accents:[]},
  {title:'Soft focus',detail:'Ease back from the artwork with gentle, spaced entrances.',style:'Subtle',shot:'Pull back',stage:'Spotlight',pacing:'Slow',accents:[]}
]

export function visibleLayers(s:Reel){
  const byId=new Map(s.layers.map(l=>[l.id,l]))
  return s.layers.filter(l=>{
    let current:Item|undefined=l
    while(current&&!current.hidden){
      if(!current.link)return true
      current=byId.get(current.link.id)
    }
    return false
  })
}
const editable=(l:Item)=>!l.keys.length&&!l.path&&!l.link&&!l.sourceRange&&l.kind!=='group'
const backdrop=(l:Item)=>l.kind==='art'&&inferRole(l)==='Background'&&l.width>=98&&l.height>=98

export function describeMotion(s:Reel,brief:string,replace:boolean):DirectionInput{
  const layers=visibleLayers(s)
  return {brief,width:s.width,height:s.height,seconds:s.seconds,
    cameraAvailable:layers.some(l=>!flat(l)&&(replace||!s.cameraKeys.length)||backdrop(l)&&editable(l)),
    layers:layers.map(({kind,name,text,x,y,width,height},index)=>{
      const l=layers[index]
      const role=inferRole(l)
      return {index,kind,name,text:kind==='text'||kind==='title3d'?text:'',x,y,width,height,
        editable:editable(l)&&!backdrop(l),role:role==='Auto'?'Detail':role}
    })}
}

function travel(v:Direction,at:number,loop:boolean){
  const t=loop?1-Math.abs(2*at-1):at
  const strength=v.style==='Energetic'?1:v.style==='Elegant'?0.68:0.42
  const side=v.shot==='Arc left'?-1:v.shot==='Arc right'?1:0
  const amount=v.shot==='Locked'?0:v.shot==='Pull back'?1-t:v.shot==='Push in'?t:0.65+0.35*Math.sin(Math.PI*t)
  return {zoom:strength*amount,pan:side*strength*(2*t-1),lift:v.shot==='Crane'?strength*(2*t-1):0}
}

export function directMotion(s:Reel,v:Direction,replace=false):Reel{
  const visible=visibleLayers(s)
  const times=s.loop?[0,0.25,0.5,0.75,1]:[0,0.5,1]
  const accents=new Map(v.accents.map(a=>[visible[a.index]?.id,a]))
  const candidates=visible.filter(l=>editable(l)&&!backdrop(l)).map(l=>({...l,role:accents.get(l.id)?.role??l.role}))
  const spread={Together:0,Quick:0.16,Measured:0.32,Slow:0.46}[v.pacing]
  const generated=new Map<string,Item>()
  for(const style of new Set([v.style,...v.accents.map(a=>a.style)])){
    for(const l of magicMotion(candidates,style,spread,s.seconds)){
      if((accents.get(l.id)?.style??v.style)===style)generated.set(l.id,l)
    }
  }
  const layers=s.layers.map(l=>{
    if(!visible.includes(l)||!editable(l))return l
    if(!backdrop(l))return generated.get(l.id)??l
    if(v.shot==='Locked'||l.scale<=0||l.scale>=5)return l
    const keys=times.map(at=>{
      const move=travel(v,at,s.loop)
      const scale=Math.min(5,l.scale*(1+0.12*move.zoom))
      // Keep translation inside the extra area gained by zooming.
      const x=l.x-move.pan*Math.min(3,l.width*(scale-l.scale)/2)
      const y=l.y+move.lift*Math.min(3,l.height*(scale-l.scale)/2)
      return keyOf({...l,x:Math.max(-200,Math.min(300,x)),y:Math.max(-200,Math.min(300,y)),scale},at===1?l.end:l.start+at*(l.end-l.start))
    })
    if(keys.some((k,i)=>i>0&&k.at<=keys[i-1].at))return l
    return {...l,keys,curve:'Smooth' as const,move:'Still' as const,recipe:undefined}
  })
  if(!visible.some(l=>!flat(l))||(!replace&&s.cameraKeys.length))return {...s,layers}
  const cameraKeys=times.map(at=>{
    const move=travel(v,at,s.loop)
    return {at,tilt:s.tilt,roll:s.roll,zoom:Math.min(2,s.zoom*(1+0.14*move.zoom)),
      pan:Math.max(-1,Math.min(1,s.pan+0.085*move.pan)),lift:Math.max(-1,Math.min(1,s.lift+0.09*move.lift))}
  })
  return {...s,layers,cameraKeys,camera:'Fixed',stage:v.stage}
}
