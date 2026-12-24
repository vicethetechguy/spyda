import { findPreset, sampleRecipe, type Phase } from './animator/presets'
import { ease as galbeEase } from './animator/galbe'
import { BUILTIN_PRESETS, resolveTimelineSnap } from './animator/opencut'
import { textPresets } from './animator/motionity'
import { z } from 'zod'

export const stages = ['Orbit','Helix','Gallery','Cascade','Fan','Tunnel','Turntable','Spotlight','Wave','Stack','Ribbon','Swing'] as const
export const materials = ['Clay','Chrome','Gold','Pearl','Copper','Night'] as const
export const transitions = ['Cut','Fade','Slide left','Slide right','Zoom out'] as const
export const cameras = ['Fixed','Dolly','Crane','Drift','Roll','Arc'] as const
export const moves = ['Still','Rise','Slide','Pop','Fade','Spin','Float','Pulse','Typewriter','Zoom','Drop','Flip'] as const
const extendedCurves = {
  'Ease in':'easeIn', 'Ease in-out':'easeInOut', 'Cubic in':'easeInCubic',
  'Cubic in-out':'easeInOutCubic', Overshoot:'easeOutBack', Anticipate:'easeInOutBack',
  Elastic:'easeOutElastic', Bounce:'easeOutBounce'
} as const
const editorCurves = new Map(BUILTIN_PRESETS.map(p=>['Graph · '+p.label,p.value]))
export const curves = ['Smooth','Linear','Ease out','Spring','Hold','Custom',...Object.keys(extendedCurves),...editorCurves.keys()] as const
export const roles = ['Auto','Background','Subject','Headline','Detail','Logo','Call to action'] as const
export const sequences = ['Editorial','Launch','Gentle','Kinetic','Reveal','Minimal'] as const
const colour = z.string().regex(/^#[a-f0-9]{6}$/i)
const picture = z.string().max(24000000).refine(v=>!v || /^data:image\/(jpeg|png|webp);base64,/.test(v))
const pose = z.object({x:z.number().min(-200).max(300),y:z.number().min(-200).max(300),scale:z.number().min(0).max(5),rotation:z.number().min(-720).max(720),opacity:z.number().min(0).max(1)})
export type Pose = z.infer<typeof pose>
const fraction = z.number().min(0).max(1)
const cameraPose=z.object({
  zoom:z.number().min(0.25).max(2), tilt:z.number().min(-40).max(40),
  pan:z.number().min(-1).max(1), lift:z.number().min(-1).max(1), roll:z.number().min(-90).max(90)
})
export type CameraPose=z.infer<typeof cameraPose>
const bezier=z.tuple([fraction,z.number().min(-1).max(2),fraction,z.number().min(-1).max(2)])
const presetId=(phase:Phase)=>z.string().refine(id=>!id||findPreset(id)?.phase===phase)
const point=z.object({x:z.number().min(-200).max(200),y:z.number().min(-200).max(200)})
const layer = pose.extend({
  link:z.object({id:z.string().min(1).max(100),x:z.number(),y:z.number(),rotation:z.number(),scale:z.number().positive()}).optional(),
  path:z.tuple([point,point,point]).optional(),
  recipe:z.object({
    entrance:presetId('Entrance'),loop:presetId('Loop'),departure:presetId('Exit'),
    duration:z.number().min(0.1).max(5),intensity:z.number().min(0.1).max(2),cycles:z.number().int().min(1).max(10)
  }).optional(),
  bezier:bezier.default([0.25,0.1,0.25,1]),
  material:z.enum(materials).default('Clay'), extrusion:z.number().min(0.01).max(1).default(0.2),
  yaw:z.number().min(-180).max(180).default(0), turns:z.number().min(-4).max(4).default(0),
  exit:z.enum(transitions).default('Cut'), exitLength:z.number().min(0.05).max(5).default(0.5),
  sourceRange:z.tuple([z.number().min(-1).max(1),z.number().min(0).max(2)]).refine(([a,b])=>a<b).optional(),
  id:z.string().min(1).max(100), kind:z.enum(['flyer','art','text','circle','bar','star','title3d','sphere','knot','cube','group']),
  role:z.enum(roles).default('Auto'),name:z.string().max(160), src:picture, text:z.string().max(500), color:colour,
  font:z.enum(['Arial','Georgia','Montserrat','Impact','monospace']),width:z.number().positive().max(400),height:z.number().positive().max(400),
  lettering:z.enum(textPresets).default('None'),backwards:z.boolean().default(false),letterDuration:z.number().min(0.1).max(10).default(1),
  move:z.enum(moves),curve:z.enum(curves),start:fraction,end:fraction,hidden:z.boolean(),
  keys:z.array(pose.extend({at:fraction})).max(120),cue:z.string().max(80)
}).refine(l=>l.keys.every((k,i)=>!i||k.at>l.keys[i-1].at)).refine(l=>l.start<l.end && (!['art','flyer'].includes(l.kind)||!!l.src))
export type Item = z.infer<typeof layer>
export const flat=(l:Item)=>['art','text','bar','circle','star','group'].includes(l.kind)
export function validTree(layers:Item[]){
  const byId=new Map(layers.map(l=>[l.id,l]))
  return byId.size===layers.length&&layers.every(l=>{
    let current=l
    const seen=new Set([l.id])
    while(current.link){
      const next=byId.get(current.link.id)
      if(!next||!flat(current)||!flat(next)||seen.has(next.id)||seen.size>=8)return false
      seen.add(next.id)
      current=next
    }
    return true
  })
}
export const joins=['Cut','Dissolve','Push left','Push right','Wipe','Dip to black'] as const
const baseProject = z.object({
  markers:z.array(z.object({at:fraction,label:z.string().max(60),beat:z.boolean().optional()})).max(256).default([]),
  glow:fraction.default(0),shadow:fraction.default(0),defocus:fraction.default(0),
  focus:fraction.default(0.5),shutter:fraction.default(0),
  version:z.literal(1),id:z.string().min(1).max(100),name:z.string().max(100),width:z.number().int().min(128).max(3840).multipleOf(2),height:z.number().int().min(128).max(3840).multipleOf(2),
  seconds:z.number().min(2).max(60),fps:z.union([z.literal(24),z.literal(30),z.literal(60)]),
  pan:z.number().min(-1).max(1).default(0), lift:z.number().min(-1).max(1).default(0), roll:z.number().min(-90).max(90).default(0),
  cameraKeys:z.array(cameraPose.extend({at:fraction})).max(120).refine(keys=>keys.every((k,i)=>!i||k.at>keys[i-1].at)).default([]),
  fillLight:z.number().min(0).max(4).default(1.65),rimLight:z.number().min(0).max(8).default(0),
  particles:z.number().int().min(10).max(500).default(129),
  stage:z.enum(stages),camera:z.enum(cameras),speed:z.number().min(0.25).max(6),reverse:z.boolean(),loop:z.boolean(),
  zoom:z.number().min(0.25).max(2),tilt:z.number().min(-40).max(40),depth:z.number().min(0).max(1.5),
  back:z.enum(["Artwork","Paper","Accent"]).default("Artwork"), light:z.number().min(0).max(5).default(2.2), gifSize:z.enum(["360","540","720"]).default("720"),
  bg:colour,accent:colour,photo:picture,finish:z.enum(['Matte','Gloss','Neon']),effect:z.enum(['None','Snow','Sparks','Grid','Vignette']),
  handle:z.string().max(100),pill:z.string().max(100),logo:picture,
  tracks:z.array(z.object({
    id:z.string().min(1).max(100),name:z.string().max(120),src:z.string().max(21000000).regex(/^data:audio\/[\w.+-]+;base64,/),
    start:fraction,end:fraction,offset:z.number().min(0).max(3600),volume:fraction,muted:z.boolean(),fade:z.number().min(0).max(5)
  }).refine(track=>track.start<track.end)).max(4).default([]),
  audio:z.string().max(42000000).refine(v=>!v||/^data:audio\/[\w.+-]+;base64,/.test(v)),volume:fraction,
  layers:z.array(layer).max(80),
})
const scene=baseProject.omit({audio:true}).extend({
  join:z.enum(joins),overlap:z.number().min(0).max(2)
}).refine(p=>validTree(p.layers))
export type Scene=z.infer<typeof scene>
export const projectSchema=baseProject.extend({scenes:z.array(scene).max(8).default([])})
  .refine(p=>validTree(p.layers)&&new Set(p.scenes.map(o=>o.id)).size===p.scenes.length)
export type Reel = z.infer<typeof projectSchema>
export function newReel():Reel {
  return {version:1,scenes:[],markers:[],glow:0,shadow:0,defocus:0,focus:0.5,shutter:0,id:crypto.randomUUID(),name:'Untitled showcase',width:1080,height:1350,seconds:8,fps:30,
    pan:0,lift:0,roll:0,cameraKeys:[],fillLight:1.65,rimLight:0,particles:129,stage:'Orbit',camera:'Drift',speed:1,reverse:false,loop:true,zoom:1,depth:1,tilt:-6,
    back:'Artwork',light:2.2,gifSize:'720',bg:'#10151e',accent:'#73e8b4',photo:'',finish:'Gloss',effect:'None',handle:'',pill:'',logo:'',tracks:[],audio:'',volume:0.7,layers:[]}
}
export function item(kind:Item['kind'],name:string,src=''):Item {
  return {id:crypto.randomUUID(),bezier:[0.25,0.1,0.25,1],material:'Clay',extrusion:0.2,yaw:0,turns:0,exit:'Cut',exitLength:0.5,role:"Auto",lettering:"None",backwards:false,letterDuration:1,kind,name:name.slice(0,160),src,text:name,color:'#ffffff',font:'Arial',x:50,y:kind==='text'?15:50,
    width:kind==='text'?85:30,height:kind==='text'?7:kind==='title3d'?14:20,rotation:0,scale:1,opacity:1,move:kind==='text'?'Rise':'Still',
    curve:'Smooth',start:0,end:1,hidden:false,keys:[],cue:''}
}
export function inferRole(l:Item):Item['role'] {
  if(l.role!=='Auto')return l.role
  if(/background|backdrop|^bg\b/i.test(l.name))return 'Background'
  if(/logo|brand mark/i.test(l.name))return 'Logo'
  if(/\b(cta|book now|buy now|order|register|sign up|shop now|join now|get tickets|call now)\b/i.test(l.name+' '+l.text))return 'Call to action'
  if(l.kind==='title3d')return 'Headline'
  if(l.kind==='art'&&l.width>=98&&l.height>=98&&Math.abs(l.x-50)<3&&Math.abs(l.y-50)<3)return 'Background'
  if(l.kind==='text'&&(/https?:|www\.|@|\+?\d[\d -]{6,}/i.test(l.text)))return 'Detail'
  if(l.kind==='text')return l.height>=6?'Headline':'Detail'
  if(l.kind==='art'||l.kind==='flyer')return 'Subject'
  return 'Detail'
}

// Order the entrances independently of the original stacking order.
export function sequence(layers:Item[],style:typeof sequences[number],spread:number):Item[] {
  const entrances:Record<typeof sequences[number],Item['move'][]> = {
    Editorial:['Slide','Rise','Fade','Fade','Rise'],
    Launch:['Pop','Drop','Slide','Spin','Pop'],
    Gentle:['Fade','Fade','Rise','Fade','Fade'],
    Kinetic:['Spin','Flip','Slide','Pop','Drop'],
    Reveal:['Zoom','Typewriter','Fade','Rise','Pop'],
    Minimal:['Still','Fade','Fade','Still','Fade']
  }
  const rank=(l:Item)=>roles.indexOf(inferRole(l))
  const ordered=layers.filter(l=>!l.hidden&&rank(l)>1).sort((a,b)=>rank(a)-rank(b))
  return layers.map(l=>{
    if(l.hidden)return l
    const index=ordered.indexOf(l)
    const move=entrances[style][rank(l)-2]??'Still'
    const start=move==='Still'?0:spread*index/Math.max(1,ordered.length-1)
    return {...l,recipe:undefined,start,end:1,sourceRange:undefined,move:move==='Typewriter'&&l.kind!=='text'?'Rise':move}
  })
}
export function ease(f:number,curve:Item['curve'],controls:Item['bezier']=[0.25,0.1,0.25,1]) {
  const t=Math.min(1,Math.max(0,f))
  if(t===0||t===1)return t
  switch(curve){
    case 'Custom':return galbeEase(controls,t)
    case 'Linear':return galbeEase('linear',t)
    case 'Hold':return 0
    case 'Spring':return 1-Math.exp(-6*t)*Math.cos(10*t)
    case 'Ease out':return 1-(1-t)**3
    default:{
      const preset=editorCurves.get(curve)??extendedCurves[curve as keyof typeof extendedCurves]
      return preset?galbeEase(preset,t):t*t*(3-2*t)
    }
  }
}
export function snapTime(s:Reel, time:number, trackWidth:number) {
  const snapPoints=s.layers.filter(l=>!l.hidden).flatMap(l=>
    [l.start,l.end,...l.keys.map(k=>k.at)].map(at=>({time:at*s.seconds})))
  for(const track of s.tracks)snapPoints.push({time:track.start*s.seconds},{time:track.end*s.seconds})
  snapPoints.push(...s.markers.map(m=>({time:m.at*s.seconds})))
  snapPoints.push(...s.cameraKeys.map(k=>({time:k.at*s.seconds})))
  return resolveTimelineSnap({
    targetTime:Math.max(0,Math.min(s.seconds,time)), snapPoints,
    maxSnapDistance:Math.min(0.15,6*s.seconds/Math.max(1,trackWidth)),
  }).snappedTime
}
export function keyOf({x,y,scale,rotation,opacity}:Pose,at:number){return {x,y,scale,rotation,opacity,at}}
export function putKey(l:Item,at:number,pose:Pose){
  const retained=l.keys.filter(k=>Math.abs(k.at-at)>0.001)
  if(retained.length>=120)return l.keys
  return [...retained,keyOf(pose,at)].sort((a,b)=>a.at-b.at)
}
export function sample(l:Item,t:number):Pose {
  const keys=l.keys
  if(!keys.length)return l
  const i=keys.findIndex(k=>k.at>=t)
  if(i<=0)return keys[i===0?0:keys.length-1]
  const a=keys[i-1],b=keys[i],u=ease((t-a.at)/(b.at-a.at),l.curve,l.bezier)
  const mix=(k:keyof Pose)=>{
    const [min,max]=k==='rotation'?[-720,720]:k==='scale'?[0,5]:k==='opacity'?[0,1]:[-200,300]
    return Math.max(min,Math.min(max,a[k]+(b[k]-a[k])*u))
  }
  return {x:mix('x'),y:mix('y'),scale:mix('scale'),rotation:mix('rotation'),opacity:mix('opacity')}
}
export function cameraAt(s:Reel,t:number):CameraPose {
  const keys=s.cameraKeys
  const i=keys.findIndex(k=>k.at>=t)
  if(!keys.length)return {pan:s.pan,lift:s.lift,zoom:s.zoom,roll:s.roll,tilt:s.tilt}
  if(i<=0)return keys[i===0?0:keys.length-1]
  const a=keys[i-1], b=keys[i], u=ease((t-a.at)/(b.at-a.at),'Smooth')
  const mix=(key:keyof CameraPose)=>a[key]+(b[key]-a[key])*u
  return {pan:mix('pan'),lift:mix('lift'),zoom:mix('zoom'),roll:mix('roll'),tilt:mix('tilt')}
}
export function cameraKey(s:Reel,at:number,patch:Partial<CameraPose>={}){
  const keys=s.cameraKeys.filter(k=>Math.abs(k.at-at)>0.00001)
  if(keys.length>=120)return s.cameraKeys
  return [...keys,{...cameraAt(s,at),...patch,at}].sort((a,b)=>a.at-b.at)
}
// Keep the curve aligned when moving a clip, including after a split.
// Constrain movement at the outermost key instead of discarding keys off the canvas.
export function retimeLayer(l:Item,bounds:{start:number;end:number}):Item {
  const delta=bounds.start-l.start
  if(Math.abs(bounds.end-l.end-delta)>1e-8)return {...l,...bounds}
  const low=Math.min(l.start,l.keys[0]?.at??1)
  const high=Math.max(l.end,l.keys.at(-1)?.at??0)
  const shift=Math.max(-low,Math.min(delta,1-high))
  const at=(t:number)=>Math.min(1,Math.max(0,t+shift))
  return {...l,start:at(l.start),end:at(l.end),keys:l.keys.map(k=>({...k,at:at(k.at)})),
    sourceRange:l.sourceRange?[l.sourceRange[0]+shift,l.sourceRange[1]+shift]:undefined}
}
export function splitLayer(l:Item,t:number):Item[]{
  if(t<=l.start||t>=l.end||l.kind==='flyer')return [l]
  const sourceRange:Item['sourceRange']=l.sourceRange??[l.start,l.end]
  return [{...l,end:t,sourceRange,exit:'Cut'},
    {...l,start:t,sourceRange,id:crypto.randomUUID(),name:(l.name+' 2').slice(0,160),cue:''}]
}
export function pathOffset(path:NonNullable<Item['path']>,t:number){
  const u=1-t
  const coordinate=(k:'x'|'y')=>3*u*u*t*path[0][k]+3*u*t*t*path[1][k]+t*t*t*path[2][k]
  return {x:coordinate('x'),y:coordinate('y')}
}
export function motion(l:Item,t:number,seconds=8) {
  const p={...sample(l,t)}
  const [start,end]=l.sourceRange??[l.start,l.end]
  const f=Math.max(0,Math.min(1,(t-start)/(end-start))),a=ease(f*4,l.curve,l.bezier),cycle=f*2*Math.PI
  if(l.hidden||t<l.start||t>l.end||(t===l.end&&t<1))p.opacity=0
  if(l.path){
    const delta=pathOffset(l.path,ease(f,l.curve,l.bezier))
    p.x+=delta.x;p.y+=delta.y
  }
  if(l.recipe){
    const v=sampleRecipe(l.recipe,f,(end-start)*seconds)
    p.x+=v.x;p.y+=v.y;p.scale*=v.scale;p.rotation+=v.rotation;p.opacity*=v.opacity
  }
  if(l.exit!=='Cut'){
    const out=ease(1-(l.end-t)/Math.min(l.end-l.start,l.exitLength/seconds),'Smooth')
    p.opacity*=1-out
    if(l.exit==='Slide left')p.x-=100*out
    if(l.exit==='Slide right')p.x+=100*out
    if(l.exit==='Zoom out')p.scale*=1-out
  }
  if(['Rise','Slide','Pop','Fade','Spin','Zoom','Drop','Flip'].includes(l.move))p.opacity*=Math.min(1,Math.max(0,a))
  switch(l.move){
    case 'Rise':p.y+=14*(1-a);break
    case 'Slide':p.x-=35*(1-a);break
    case 'Pop':p.scale*=Math.max(0,a);break
    case 'Drop':p.y-=30*(1-a);break
    case 'Spin':p.rotation-=180*(1-a);break
    case 'Float':p.y+=3*Math.sin(cycle);break
    case 'Zoom':p.scale*=1+0.18*f;break
    case 'Pulse':p.scale*=1+0.06*Math.sin(cycle*2)
  }
  return {...p,flip:l.move==='Flip'?a:1,text:l.move==='Typewriter'&&l.lettering==='None'?Array.from(l.text).slice(0,Math.ceil(Math.max(0,f)*l.text.length*2)).join(''):l.text}
}

// World units are relative to the height of the stage. One revolution visits every flyer.
export function placement(s:Reel,index:number,n:number,t:number){
  const phase=(s.reverse?-1:1)*t*s.speed
  const u=(index/n-phase+100.5)%1-0.5, a=u*Math.PI*2
  const sin=Math.sin(a),cos=Math.cos(a),d=s.depth
  const r=Math.max(0.38,n*0.086)
  let x=0,y=0,z=0,yaw=0,roll=0,alpha=1
  const q=u*n
  switch(s.stage){
    case 'Orbit': x=r*sin;z=r*(cos-1)*d;yaw=a;break
    case 'Helix': x=r*sin;z=r*(cos-1)*d;y=q*0.16;yaw=a;break
    case 'Gallery': x=q*0.62;z=-Math.abs(q)*0.16*d;yaw=-Math.tanh(q)*0.55;break
    case 'Cascade': x=q*0.49;y=-q*0.33;z=-Math.abs(q)*0.3*d;roll=-0.18;break
    case 'Fan': x=sin*0.53;y=(cos-1)*0.25;z=(cos-1)*0.7*d;roll=-sin*0.58;break
    case 'Tunnel': z=-(q< -0.5?q+n:q)*0.82*d;roll=a*0.5;x=Math.sin(a)*0.4;break
    case 'Turntable': x=sin*r;z=(cos-1)*r*d;yaw=-2*a;break
    case 'Spotlight': x=0.16*q;z=-Math.abs(q)*d;alpha=Math.max(0,1-Math.abs(q));break
    case 'Wave': x=q*0.55;y=sin*0.23;roll=sin*0.22;z=(cos-1)*d*0.22;break
    case 'Stack': x=q*0.12;y=-q*0.09;z=-Math.abs(q)*d*0.17;roll=-q*0.17;break
    case 'Ribbon': x=r*sin;y=Math.sin(2*a)*0.22;z=(cos-1)*r*d;yaw=sin;break
    case 'Swing': x=q*0.6;roll=sin*0.45;yaw=sin*0.8;y=(cos-1)*0.14
  }
  if(n===1){x=y=z=roll=0;alpha=1;yaw=s.stage==='Turntable'?a:sin*0.45}
  else if(!['Orbit','Turntable','Fan','Ribbon'].includes(s.stage))alpha*=Math.min(1,(0.5-Math.abs(u))*10)
  return {x,y,z,yaw,roll,alpha}
}
