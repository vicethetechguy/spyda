import { inferRole, type Item } from '../showcase'
import { noMotion } from './presets'

export const styles=['Elegant','Energetic','Subtle'] as const
export type Style=typeof styles[number]

export function magicMotion(layers:Item[], style:Style, spread:number, seconds:number):Item[]{
  const rank={Background:0,Subject:1,Headline:2,Detail:3,Logo:4,'Call to action':5,Auto:6}
  const order=layers.filter(l=>!l.hidden&&!l.path&&!l.link&&!l.sourceRange&&!l.keys.length&&inferRole(l)!=='Background')
    .sort((a,b)=>rank[inferRole(a)]-rank[inferRole(b)]||a.y-b.y||a.x-b.x)
  const beats=new Map<string,number>()
  let beat=-1
  order.forEach((l,i)=>{
    const previous=order[i-1]
    if(!previous||inferRole(previous)!==inferRole(l)||Math.abs(previous.y-l.y)>5)beat++
    beats.set(l.id,beat)
  })
  const bold=style==='Energetic', soft=style==='Subtle'
  return layers.map(l=>{
    if(!beats.has(l.id))return l
    const role=inferRole(l)
    const direction=l.x<40?0:l.x>60?4:l.y<42?2:6
    const action=role==='Call to action'
    const family=soft?'Drift':role==='Logo'?'Glide':action?'Spring':role==='Subject'?(bold?'Rush':'Arc'):
      role==='Headline'?(bold?'Sweep':'Glide'):bold?'Glide':'Drift'
    const loop=action?'Loop-Pulse-0':role==='Subject'&&l.kind!=='flyer'?'Loop-Breathe-0':''
    const start=l.start===0&&l.end===1?spread*(beats.get(l.id)??0)/Math.max(beat,1):l.start
    return {...l,start,move:'Still',lettering:'None',recipe:{
      ...noMotion, entrance:'Entrance-'+family+'-'+direction,loop:soft?'':loop,
      departure:l.recipe?.departure??'', intensity:soft?0.35:bold?1:0.6,
      duration:Math.max(0.1,Math.min((l.end-start)*seconds*0.45,bold?0.55:0.95)),
    }}
  })
}
