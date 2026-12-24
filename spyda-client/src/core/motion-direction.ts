import { z } from 'zod'

const role = z.enum(['Background','Subject','Headline','Detail','Logo','Call to action'])
export const directionInput = z.object({
  brief:z.string().trim().min(1).max(2000),
  width:z.number().int().min(128).max(3840), height:z.number().int().min(128).max(3840),
  seconds:z.number().min(2).max(60), cameraAvailable:z.boolean(),
  layers:z.array(z.object({
    index:z.number().int().min(0).max(79), name:z.string().max(160), text:z.string().max(500),
    kind:z.string().max(20), role, editable:z.boolean(), x:z.number(),y:z.number(),
    width:z.number(),height:z.number()
  })).min(1).max(80)
})
export type DirectionInput=z.infer<typeof directionInput>

const variation=z.object({
  title:z.string(), detail:z.string(),
  style:z.enum(['Elegant','Energetic','Subtle']),
  shot:z.enum(['Push in','Pull back','Arc left','Arc right','Crane','Locked']),
  stage:z.enum(['Orbit','Gallery','Fan','Spotlight','Wave','Stack','Ribbon','Swing']),
  pacing:z.enum(['Together','Quick','Measured','Slow']),
  accents:z.array(z.object({index:z.number(), role, style:z.enum(['Elegant','Energetic','Subtle'])}))
})
export type Direction=z.infer<typeof variation>
export const directionReply=z.object({variations:z.array(variation)})

export function readDirections(raw:unknown,input:DirectionInput){
  const {variations}=directionReply.parse(raw)
  const allowed=new Set(input.layers.filter(l=>l.editable).map(l=>l.index))
  if(variations.length!==3 || new Set(variations.map(v=>v.style)).size!==3 ||
    variations.some(v=>!v.title.trim()||v.title.length>60||!v.detail.trim()||v.detail.length>300||
      new Set(v.accents.map(a=>a.index)).size!==v.accents.length||
      v.accents.some(a=>!allowed.has(a.index))))throw new Error('Invalid motion directions')
  return variations
}
