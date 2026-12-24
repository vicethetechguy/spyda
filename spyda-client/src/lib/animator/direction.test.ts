import { expect, it } from 'vitest'
import { directionInput, readDirections } from '../../core/motion-direction'
import { cameraAt, item, keyOf, motion, newReel, projectSchema } from '../showcase'
import { describeMotion, directMotion, localDirections } from './direction'

const picture='data:image/png;base64,PRIVATE'
it('previews three distinct editable shots without changing source data',()=>{
  const s={...newReel(),layers:[item('flyer','Poster',picture),item('text','Headline')]}
  const before=structuredClone(s)
  const drafts=localDirections.map(v=>projectSchema.parse(JSON.parse(JSON.stringify(directMotion(s,v)))))
  expect(new Set(drafts.map(d=>JSON.stringify(d.cameraKeys))).size).toBe(3)
  for(const d of drafts){
    const first=cameraAt(d,0),last=cameraAt(d,1)
    for(const prop of ['pan','lift','zoom','tilt','roll'] as const)expect(first[prop]).toBeCloseTo(last[prop],10)
    expect(d.layers[1].recipe?.entrance).toBeTruthy()
    expect(d.layers[0].src).toBe(picture)
  }
  expect(s).toEqual(before)
})
it('moves a flat flyer within crop bounds and keeps trim points',()=>{
  const art={...item('art','Poster',picture),width:100,height:100,start:0.2,end:0.8}
  const s={...newReel(),layers:[art]}
  for(const v of localDirections){
    const [l]=projectSchema.parse(directMotion(s,v)).layers
    expect(l.keys[0].at).toBe(art.start)
    expect(l.keys.at(-1)?.at).toBe(art.end)
    const axis=v.shot==='Arc right'?'x':'scale'
    expect(motion(l,0.5)[axis]).not.toBe(motion(l,0.2)[axis])
    for(let i=20;i<=80;i++){
      const p=motion(l,i/100)
      expect(Math.abs(p.x-50)).toBeLessThanOrEqual(50*(p.scale-1)+1e-6)
    }
  }
})
it('omits hidden descendants, media and private identifiers from direction requests',()=>{
  const parent={...item('group','Secret'),hidden:true}
  const child={...item('text','Private copy'),link:{id:parent.id,x:0,y:0,scale:1,rotation:0}}
  const poster=item('flyer','Artwork',picture)
  const s={...newReel(),layers:[parent,child,poster],audio:'secret-audio'}
  const input=directionInput.parse(describeMotion(s,'Fast',false))
  expect(input.layers).toHaveLength(1)
  expect(JSON.stringify(input)).not.toMatch(/secret|private|data:image/i)
  expect(JSON.stringify(input)).not.toContain(poster.id)
  expect(directMotion(s,localDirections[0]).layers[1]).toBe(child)
})
it('protects previous keyframes unless camera replacement is enabled',()=>{
  const flyer=item('flyer','Art',picture)
  flyer.keys=[keyOf(flyer,0)]
  const s={...newReel(),layers:[flyer],cameraKeys:[{at:0,zoom:1,pan:0,lift:0,roll:0,tilt:0}]}
  expect(directMotion(s,localDirections[1])).toEqual(s)
  const edited=directMotion(s,localDirections[1],true)
  expect(edited.cameraKeys).toHaveLength(5)
  expect(edited.layers[0]).toBe(flyer)
})
it('validates generated variations and applies directed accents by visible index',()=>{
  const s={...newReel(),layers:[item('text','Click')]}
  const input=describeMotion(s,'Highlight this',false)
  const variations=structuredClone(localDirections)
  variations[0].accents.push({index:0,role:'Call to action',style:'Energetic'})
  const [plan]=readDirections({variations},input)
  expect(directMotion(s,plan).layers[0].recipe?.entrance).toContain('Spring')
  variations[0].accents[0].index=4
  expect(()=>readDirections({variations},input)).toThrow()
  expect(()=>readDirections({variations:[]},input)).toThrow()
})
