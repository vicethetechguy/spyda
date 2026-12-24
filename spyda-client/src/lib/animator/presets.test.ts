import { describe, expect, it } from 'vitest'
import { item, motion, newReel, projectSchema, putKey, splitLayer } from '../showcase'
import { magicMotion, styles } from './magic'
import { presets, noMotion, slot, sampleRecipe } from './presets'

describe('motion library',()=>{
  it('renders distinct paths that survive serialization',()=>{
    const signatures=new Set<string>()
    for(const p of presets){
      const recipe={...noMotion,[slot[p.phase]]:p.id}
      const layer={...item('star','Accent'),recipe}
      const restored=projectSchema.parse(JSON.parse(JSON.stringify({...newReel(),layers:[layer]}))).layers[0]
      const frames=Array.from({length:41},(_,i)=>motion(restored,i/40,2))
      signatures.add(JSON.stringify(frames.map(f=>[f.x,f.y,f.rotation,f.opacity,f.scale].map(v=>v.toFixed(4)))))
      expect(frames.every(f=>Number.isFinite(f.x+f.y+f.rotation+f.scale+f.opacity)&&f.scale>=0&&f.opacity>=0&&f.opacity<=1)).toBe(true)
      expect(frames[0].opacity).toBe(p.phase==='Entrance'?0:1)
      expect(frames[40].opacity).toBe(p.phase==='Exit'?0:1)
    }
    expect(signatures.size).toBe(176)
  })
  it('keeps loops seamless and preserves their phase across splits',()=>{
    const recipe={...noMotion,loop:'Loop-Orbit-1',cycles:3}
    expect(sampleRecipe(recipe,0,2)).toEqual(sampleRecipe(recipe,1,2))
    const l={...item('star','Star'),recipe}
    const [,second]=splitLayer(l,0.45)
    expect(motion(second,0.65).x).toBeCloseTo(motion(l,0.65).x)
  })
  it('rejects wrong-phase and unknown recipes',()=>{
    for(const entrance of ['Loop-Roll-1','unknown']){
      expect(projectSchema.safeParse({...newReel(),layers:[{...item('star','Star'),recipe:{...noMotion,entrance}}]}).success).toBe(false)
    }
  })
  it.each(styles)('protects existing edits while staging %s',style=>{
    const hero=item('cube','Shape')
    const title=item('title3d','Summer')
    const logo=item('circle','Logo')
    const button=item('text','Get tickets')
    const bg=item('bar','Background')
    const hidden={...hero,id:'hidden',hidden:true}
    const keyed={...title,id:'keyed',keys:putKey(title,0,title)}
    const [cut]=splitLayer(item('star','Star'),0.5)
    const original=[button,title,logo,hero,bg,hidden,keyed,cut]
    const result=magicMotion(original,style,0.5,8)
    expect(result.map(l=>l.id)).toEqual(original.map(l=>l.id))
    expect(result.slice(4)).toEqual(original.slice(4))
    expect(result[1].start).toBeLessThan(result[0].start)
    expect(result[0].start).toBe(0.5)
    expect(button.start).toBe(0)
    expect(projectSchema.safeParse({...newReel(),layers:result}).success).toBe(true)
  })
})
