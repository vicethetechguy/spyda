import {retimeLayer,cameraAt,cameraKey,splitLayer} from './showcase'
import { letterPose } from './animator/motionity'
import { describe, expect, it } from 'vitest'
import { curves, ease, snapTime, sequence, item, motion, newReel, placement, projectSchema, putKey, sample, stages } from './showcase'

describe('Flyer Animator', () => {
  it.each(stages)('%s visits each flyer and loops in both directions', stage => {
    for (const reverse of [false, true]) {
      const s = { ...newReel(), stage, reverse }
      for (let i = 0; i < 5; i++) {
        const at = placement(s, i, 5, reverse ? 1 - i / 5 : i / 5)
        expect(at.x).toBeCloseTo(0)
        expect(at.y).toBeCloseTo(0)
        expect(at.alpha).toBeCloseTo(1)
        expect(placement(s, i, 5, 1)).toEqual(placement(s, i, 5, 0))
      }
    }
  })

  it('round trips a layered project with sorted and replaced keys', () => {
    const l = item('text', 'Spyda')
    l.keys = putKey(l, 1, { ...l, x: 85 })
    l.keys = putKey(l, 0, { ...l, x: 10 })
    l.keys = putKey(l, 1, { ...l, x: 90 })
    const saved = { ...newReel(), layers: [l] }
    const restored = projectSchema.parse(JSON.parse(JSON.stringify(saved)))
    expect(restored).toEqual(saved)
    expect(restored.layers[0].keys.map(k => k.at)).toEqual([0, 1])
    expect(sample(l, 0.5).x).toBe(50)
    expect(sample({ ...l, curve: 'Hold' }, 0.5).x).toBe(10)
    expect(sample({ ...l, curve: 'Hold' }, 1).x).toBe(90)
  })

  it('stages entrances by role without reordering layers or editing hidden elements', () => {
    const layers = [item('text','Register'), item('bar','Background'), item('text','Title'), { ...item('star','Star'), hidden: true }]
    const result = sequence(layers, 'Launch', 0.6)
    expect(result.map(l => l.id)).toEqual(layers.map(l => l.id))
    expect(result.map(l => l.start)).toEqual([0.6, 0, 0, 0])
    expect(result[1].move).toBe('Still')
    expect(result[3]).toEqual(layers[3])
  })

  it('hides artwork outside its time range', () => {
    const l = { ...item('star', 'Star'), start: 0.2, end: 0.8 }
    expect([0, 0.5, 1].map(t => motion(l, t).opacity)).toEqual([0, 1, 0])
    expect(motion({ ...l, hidden: true }, 0.5).opacity).toBe(0)
  })

  it('rejects external image sources, duplicate IDs, and invalid output sizes', () => {
    const s = newReel()
    const l = item('text', 'Title')
    for (const patch of [{ width: 999 }, { height: 8000 }, { layers: [l, l] },
      { layers: [item('flyer', 'Link', 'https://example.com/image.png')] }]) {
      expect(projectSchema.safeParse({ ...s, ...patch }).success).toBe(false)
    }
  })
})

describe('Animator integrations', () => {
  it('snaps within six pixels of visible keys and boundaries', () => {
    const layer = item('text', 'Title')
    layer.start = 0.25
    layer.keys = putKey(layer, 0.5, layer)
    const project = {...newReel(), layers:[layer]}
    expect(snapTime(project, 2.05, 800)).toBe(2)
    expect(snapTime(project, 4.05, 800)).toBe(4)
    expect(snapTime(project, 4.07, 800)).toBe(4.07)
    layer.hidden = true
    expect(snapTime(project, 4.05, 800)).toBe(4.05)
  })

  it('evaluates the Galbe and OpenCut curves in the frame sampler', () => {
    for (const curve of curves) {
      expect(ease(0, curve)).toBe(0)
      expect(ease(1, curve)).toBe(1)
      expect(Number.isFinite(ease(0.43, curve))).toBe(true)
    }
    expect(ease(0.6, 'Graph · Pop')).toBeGreaterThan(1)
    expect(ease(0.5, 'Bounce')).toBeCloseTo(0.765625)
  })

  it('reverses letter entrances without reversing the string', () => {
    const pose = (backwards:boolean) => letterPose('Slide left',0,5,backwards,0.3,1000,t=>t)
    expect(pose(false)).toMatchObject({x:0,opacity:1})
    expect(pose(true)).toMatchObject({x:20,opacity:0})
  })

  it('opens projects saved before the new text options', () => {
    const layer = {...item('text','Original'), lettering:undefined, backwards:undefined, letterDuration:undefined}
    const restored = projectSchema.parse({...newReel(),layers:[layer]})
    expect(restored.layers[0]).toMatchObject({lettering:'None', backwards:false, letterDuration:1})
  })
})

describe('3D and multitrack editing',()=>{
  it('interpolates camera keys and restores them from a saved project',()=>{
    const s=newReel()
    s.cameraKeys=cameraKey(s,1,{lift:0.8,roll:45,zoom:2})
    s.cameraKeys=cameraKey(s,0,{lift:-0.8,roll:-45})
    s.cameraKeys=cameraKey(s,0,{zoom:1})
    const restored=projectSchema.parse(JSON.parse(JSON.stringify(s)))
    expect(restored.cameraKeys).toHaveLength(2)
    expect(cameraAt(restored,0.5)).toMatchObject({lift:0,roll:0,zoom:1.5})
  })
  it('keeps animation phase and opacity across a cut',()=>{
    const l=item('text','Hello')
    l.move='Float'
    l.opacity=0.6
    const clips=splitLayer(l,0.4)
    expect(clips[0].id).not.toBe(clips[1].id)
    for(const t of [0.25,0.4,0.77]){
      const visible=clips.map(c=>motion(c,t)).filter(p=>p.opacity)
      expect(visible).toHaveLength(1)
      expect(visible[0].y).toBeCloseTo(motion(l,t).y)
    }
  })
  it('moves cut clips without losing keys or creating an invalid source range',()=>{
    const l=item('star','Example')
    const [first]=splitLayer(l,0.5)
    const moved=retimeLayer(first,{start:0.3,end:0.8})
    expect(moved.sourceRange).toEqual([0.3,1.3])
    expect(projectSchema.safeParse({...newReel(),layers:[moved]}).success).toBe(true)
    first.keys=putKey(first,0.9,first)
    const limited=retimeLayer(first,{start:0.3,end:0.8})
    expect(limited.keys[0].at).toBe(1)
    expect(limited.start).toBeCloseTo(0.1)
  })
  it('uses real seconds for fades and custom easing for keyframes',()=>{
    const l=item('cube','Box')
    l.exit='Fade'
    l.exitLength=1
    expect(motion(l,0.95,10).opacity).toBeCloseTo(0.5)
    l.curve='Custom'
    l.bezier=[0,0,1,1]
    l.keys=putKey(l,0,{...l,x:0})
    l.keys=putKey(l,1,{...l,x:100})
    expect(sample(l,0.25).x).toBeCloseTo(25)
    l.bezier=[0.7,0,1,1]
    expect(sample(l,0.25).x).toBeLessThan(20)
  })
  it('rejects reversed audio trim and external sources',()=>{
    const s=newReel()
    const track={id:'t',name:'Voice',src:'data:audio/wav;base64,AA==',start:0,end:1,offset:0,muted:false,fade:0,volume:1}
    expect(projectSchema.safeParse({...s,tracks:[track]}).success).toBe(true)
    expect(projectSchema.safeParse({...s,tracks:[{...track,start:1}]}).success).toBe(false)
    expect(projectSchema.safeParse({...s,tracks:[{...track,src:'https://example.org/'}]}).success).toBe(false)
  })
})
