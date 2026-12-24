import { flat, item, motion, validTree, type Item, type Reel } from '../showcase'

type Frame = ReturnType<typeof motion>

// Positions use percentages of each axis. Rotate in pixel space to keep circles round.
export function layerFrames(s:Reel,t:number) {
  const ratio=s.width/s.height
  const items=new Map(s.layers.map(l=>[l.id,l]))
  const cache=new Map<string,Frame>()
  function resolve(l:Item):Frame {
    const known=cache.get(l.id)
    if(known)return known
    const frame=motion(l,t,s.seconds)
    cache.set(l.id,frame)
    const anchor=l.link
    if(anchor){
      const parent=items.get(anchor.id)
      if(!parent)return frame
      const p=resolve(parent)
      const angle=(p.rotation-anchor.rotation)*Math.PI/180
      const scale=Math.min(100,p.scale/anchor.scale)
      const x=(frame.x-anchor.x)*ratio*scale
      const y=(frame.y-anchor.y)*scale
      frame.x=p.x+(x*Math.cos(angle)-y*Math.sin(angle))/ratio
      frame.y=p.y+x*Math.sin(angle)+y*Math.cos(angle)
      frame.rotation+=p.rotation-anchor.rotation
      frame.scale*=scale
      frame.opacity*=p.opacity
    }
    return frame
  }
  return resolve
}

export function parentLink(id:string,p:Frame) {
  return {id,x:p.x,y:p.y,rotation:p.rotation,scale:p.scale>0.001?p.scale:1}
}

export function canLink(layers:Item[],child:Item,parent:Item){
  if(!flat(child)||!flat(parent)||parent.id===child.id)return false
  return validTree(layers.map(l=>l===child?{...l,link:{id:parent.id,x:0,y:0,scale:1,rotation:0}}:l))
}

export function groupLayers(s:Reel,ids:string[],t:number){
  const members=s.layers.filter(l=>ids.includes(l.id)&&flat(l)&&!l.link)
  if(members.length<2||s.layers.length>=80)return
  const resolve=layerFrames(s,t)
  const group=item('group','Group '+(1+s.layers.filter(l=>l.kind==='group').length))
  const center=(key:'x'|'y')=>Math.max(-200,Math.min(300,members.reduce((sum,l)=>sum+resolve(l)[key],0)/members.length))
  group.x=center('x')
  group.y=center('y')
  const link={id:group.id,x:group.x,y:group.y,rotation:0,scale:1}
  const layers=[...s.layers.map(l=>members.includes(l)?{...l,link}:l),group]
  if(validTree(layers))return {layers,group}
}

export function removeLayer(layers:Item[],id:string){
  return layers.filter(o=>o.id!==id).map(o=>o.link?.id===id?{...o,link:undefined}:o)
}

export function localDelta(s:Reel,l:Item,t:number,dx:number,dy:number){
  const parent=s.layers.find(o=>o.id===l.link?.id)
  if(!parent||!l.link)return {dx,dy}
  const p=layerFrames(s,t)(parent)
  const angle=(l.link.rotation-p.rotation)*Math.PI/180
  const scale=l.link.scale/Math.max(0.001,p.scale)
  const r=s.width/s.height
  return {dx:(dx*Math.cos(angle)-dy*Math.sin(angle)/r)*scale,dy:(dx*r*Math.sin(angle)+dy*Math.cos(angle))*scale}
}
