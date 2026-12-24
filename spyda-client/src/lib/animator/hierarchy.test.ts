import { describe, expect, it } from 'vitest'
import { item, motion, newReel, projectSchema, splitLayer, validTree } from '../showcase'
import { canLink, groupLayers, layerFrames, localDelta, removeLayer } from './hierarchy'

describe('Layer rigs and paths',()=>{
  it('groups without restacking and rotates in pixel space',()=>{
    const a={...item('star','Star'),x:40}, b={...item('bar','Bar'),x:60}
    const s={...newReel(),width:1000,height:500,layers:[a,b]}
    const {layers,group}=groupLayers(s,[a.id,b.id],0)!
    expect(layers.slice(0,2).map(l=>l.id)).toEqual([a.id,b.id])
    group.rotation=90
    group.scale=1.5
    group.opacity=0.4
    const scene={...s,layers}
    const child=layerFrames(scene,0)(layers[0])
    expect(child.x).toBeCloseTo(50)
    expect(child.y).toBeCloseTo(20)
    expect(child.opacity).toBeCloseTo(0.4)
    expect(localDelta(scene,layers[0],0,0,30).dx).toBeCloseTo(10)
    expect(validTree(layers)).toBe(true)
    expect(canLink(layers,group,layers[0])).toBe(false)
    expect(removeLayer(layers,group.id)).toEqual([a,b])
  })
  it('rejects self links, cycles, missing parents and links to 3D solids',()=>{
    const a=item('star','A'), b=item('bar','B')
    const link={x:0,y:0,rotation:0,scale:1,id:b.id}
    expect(validTree([{...a,link}])).toBe(false)
    expect(validTree([{...b,link}])).toBe(false)
    expect(validTree([{...a,link},{...b,link:{...link,id:a.id}}])).toBe(false)
    expect(validTree([{...a,link},{...b,kind:'cube'}])).toBe(false)
  })
  it('preserves paths through splitting and project restore',()=>{
    const l=item('star','A')
    l.path=[{x:0,y:-30},{x:30,y:-30},{x:30,y:0}]
    const saved=projectSchema.parse(JSON.parse(JSON.stringify({...newReel(),layers:splitLayer(l,0.4)})))
    expect(motion(saved.layers[1],0.5)).toMatchObject({x:65,y:27.5})
    expect(motion(saved.layers[1],1)).toMatchObject({x:80,y:50})
  })
  it('carries nested transforms, visibility and independent child motion',()=>{
    const a=item('circle','A'), b=item('circle','B'), c=item('bar','C')
    const s={...newReel(),layers:[a,b,c]}
    const first=groupLayers(s,[a.id,b.id],0)!
    const next=groupLayers({...s,layers:first.layers},[first.group.id,c.id],0)!
    next.group.x+=15
    next.layers[3].y+=12
    next.layers[0].x+=3
    const scene={...s,layers:next.layers}
    expect(layerFrames(scene,0)(next.layers[0])).toMatchObject({x:68,y:62})
    next.group.hidden=true
    expect(layerFrames(scene,0)(next.layers[0]).opacity).toBe(0)
  })
})
