import type { DesignDocument, PercentBox } from '../core/design-document'
import { ARTBOARD_MIN, ARTBOARD_MAX } from '../core/constraint-engine'

export const anchors = ['Auto', 'Top left', 'Top centre', 'Top right', 'Centre', 'Bottom left', 'Bottom centre', 'Bottom right'] as const
export type Anchor = typeof anchors[number]
const clamp = (v:number, lo:number, hi:number) => Math.max(lo, Math.min(v,hi))
const full = {x:0,y:0,width:100,height:100}
export function validSize(v:number) { return Number.isInteger(v) && v >= ARTBOARD_MIN && v <= ARTBOARD_MAX }
export function resizeDesign(source:DesignDocument, width:number,height:number, pins:Record<string,Anchor>={}) {
  const sw=source.canvas.width, sh=source.canvas.height
  if (!sw || !sh || !validSize(width) || !validSize(height)) throw new Error('Choose a valid artboard size.')
  const doc=structuredClone(source), scale=Math.min(width/sw,height/sh)
  const sx=sw*scale/width, sy=sh*scale/height
  const gcd=(a:number,b:number):number => b ? gcd(b,a%b):a
  const d=gcd(width,height)
  Object.assign(doc.canvas,{width,height,aspectRatio:`${width/d}:${height/d}`,orientation:width===height?'square':width>height?'landscape':'portrait'})
  const groups=new Map<string, PercentBox>()
  for(const o of doc.objects){
    const b=o.transform.bounds,g=o.relationships.groupId
    if(!g || !b || o.status.removed || o.kind==='background') continue
    const old=groups.get(g)
    if(!old) groups.set(g,{...b})
    else {const x=Math.min(b.x,old.x),y=Math.min(b.y,old.y);groups.set(g,{x,y,width:Math.max(b.x+b.width,old.x+old.width)-x,height:Math.max(b.y+b.height,old.y+old.height)-y})}
  }
  // Distribute extra room in proportion to the original margins. Pinned edges
  // keep their scaled margin. A group is positioned once for all its members.
  function move(b:PercentBox, outer=b, pin:Anchor='Auto'):PercentBox {
    const axis=(pos:number, extent:number, factor:number, low:boolean, high:boolean, centred:boolean)=>{
      const spare=100*(1-factor)
      const weight=low?0:high?1:centred||extent>=99.999?0.5:clamp(pos/(100-extent),0,1)
      return spare*weight
    }
    const w=b.width*sx,h=b.height*sy
    return {x:clamp(b.x*sx+axis(outer.x,outer.width,sx,pin.endsWith('left'),pin.endsWith('right'),pin.includes('centre')||pin==='Centre'),0,100-w),
      y:clamp(b.y*sy+axis(outer.y,outer.height,sy,pin.startsWith('Top'),pin.startsWith('Bottom'),pin==='Centre'),0,100-h),width:w,height:h}
  }
  for(const section of doc.sections) if(section.bounds && (section.bounds.width!==100 || section.bounds.height!==100)) section.bounds=move(section.bounds)
  for(const o of doc.objects){
    const b=o.transform.bounds
    if(!b) continue
    if(o.kind==='background' && b.width>=99.99 && b.height>=99.99){
      o.transform.bounds={...full}
      if(o.content.assetRef) o.legacy.resizeCover=true
      continue
    }
    const g=o.relationships.groupId, outer=(g && groups.get(g)) || b
    const pin=pins[g?'group:'+g:o.id] || 'Auto'
    o.transform.bounds=move(b,outer,pin)
    for(const key of ['liveTextBounds','liftedBounds']){
      const box=o.legacy[key] as PercentBox | undefined
      if(box && [box.x,box.y,box.width,box.height].every(Number.isFinite)) o.legacy[key]=move(box,outer,pin)
    }
    for(const key of ['fontSize','letterSpacing','strokeWidth','borderRadius'] as const) if(o.style[key]!=null) o.style[key]! *=scale
    const fx=o.style.fx,t=o.style.typography
    if(t?.paragraphSpacing) t.paragraphSpacing=Math.min(1000,t.paragraphSpacing*scale)
    if(fx?.shadow){fx.shadow.blur=Math.min(400,fx.shadow.blur*scale);fx.shadow.x*=scale;fx.shadow.y*=scale}
    if(fx?.sticker) fx.sticker.width=Math.min(400,fx.sticker.width*scale)
    if(fx?.longShadow) fx.longShadow.length=Math.min(2000,fx.longShadow.length*scale)
  }
  return doc
}
