import { describe, expect, it, vi } from 'vitest'
import { bestOffset, difference, localBox } from './layer-review'
import { readHints, reconcileHints } from '../core/layer-plan'

vi.mock('./spyda-api',()=>({spydaRequestHeaders:vi.fn()}))
vi.mock('./asset-store',()=>({putAsset:vi.fn(),deleteAsset:vi.fn()}))
const line = {kind:'text', name:'Price', text:'£35', x:22, y:17, width:12, height:9}
describe('Layer reconstruction',()=>{
  it('only accepts shifts that improve both pixel mismatch and total error',()=>{
    const base={dx:0,dy:0,count:100,residual:15000}
    const better={dx:1,dy:-1,count:52,residual:11000}
    expect(bestOffset([base,{...better,count:97},{...better,residual:16000}])).toBe(base)
    expect(bestOffset([base,better])).toBe(better)
  })
  it('ignores unsupported, duplicate and off-canvas candidates',()=>{
    const layers = readHints({layers:[line,line,{...line,kind:'script'},{...line,x:-1},{...line,text:''},{...line,x:NaN}]})
    expect(layers).toHaveLength(1)
    expect(layers[0].box).toEqual({x:22,y:17,width:12,height:9})
  })
  it('flags conflicting prices and does not count missed objects as agreement',()=>{
    const first = readHints({layers:[line,{...line,x:52}]})
    const review = readHints({layers:[{...line,x:23,text:'£85'},{...line,x:52},{...line,x:75}]})
    const checked = reconcileHints(review,first)
    expect(checked[0].conflict).toBe(true)
    expect(checked[1].agreed).toBe(true)
    expect(checked[2].agreed).toBeUndefined()
  })
  it('compares a placed picture in its own coordinate system',()=>{
    expect(localBox({x:25,y:30,width:10,height:5},{x:20,y:20,width:50,height:20})).toEqual({x:10,y:50,width:20,height:25})
  })
  it('flags lost alpha and visible colour damage while tolerating small codec errors',()=>{
    const a = new Uint8ClampedArray([20,23,28,255, 0,0,0,255, 255,40,50,255])
    const b = new Uint8ClampedArray([30,20,26,255, 0,0,0,0, 60,40,50,255])
    expect([...difference(a,b).errors]).toEqual([0,1,1])
    expect(difference(a,a).percent).toBe(0)
  })
})
