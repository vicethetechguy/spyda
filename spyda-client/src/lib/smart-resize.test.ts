import {describe,it,expect} from 'vitest'
import {adaptBreakdownToDesignDocument, designDocumentToLegacyBreakdown} from '../core/design-document'
import {blankBreakdown,CANVAS_PRESETS,makeLayer} from './editor-objects'
import {resizeDesign,validSize} from './smart-resize'
function sample(){
  const d=adaptBreakdownToDesignDocument(blankBreakdown(CANVAS_PRESETS[2]),{id:'original'})
  const logo=makeLayer(d,'image',{name:'Logo',assetRef:'asset:logo',bounds:{x:5,y:5,width:20,height:10}})
  const title=makeLayer(d,'text',{text:'Opening night',fontSize:48,bounds:{x:25,y:5,width:55,height:10}})
  d.objects.push(logo,title);d.sections[0].objectIds.push(logo.id,title.id)
  return {d,logo,title}
}
describe('Smart Resize',()=>{
  it('keeps the original, image proportions and editable text through a save',()=>{
    const {d,logo,title}=sample(),before=structuredClone(d),r=resizeDesign(d,540,960)
    expect(d).toEqual(before);expect(r.canvas.aspectRatio).toBe('9:16')
    const b=r.objects.find(o=>o.id===logo.id)!.transform.bounds!
    expect(b.width*540/(b.height*960)).toBeCloseTo(2)
    expect(r.objects.find(o=>o.id===title.id)?.style.fontSize).toBe(24)
    expect(adaptBreakdownToDesignDocument(designDocumentToLegacyBreakdown(r)).objects.find(o=>o.id===logo.id)?.content.assetRef).toBe('asset:logo')
  })
  it('keeps a group together when pinned to the bottom',()=>{
    const {d,logo,title}=sample();logo.relationships.groupId=title.relationships.groupId='pair'
    const get=(pin:'Top left'|'Bottom left')=>resizeDesign(d,1080,1920,{'group:pair':pin}).objects.slice(-2).map(o=>o.transform.bounds!)
    const top=get('Top left'),bottom=get('Bottom left')
    expect(bottom[0].y).toBeGreaterThan(top[0].y);expect(bottom[0].y).toBe(bottom[1].y)
    expect(top[1].x-top[0].x).toBe(20)
  })
  it('fills the artboard with a photographic background and preserves its crop setting',()=>{
    const {d,logo}=sample()
    logo.kind='background';logo.transform.bounds={x:0,y:0,width:100,height:100};logo.legacy.resizeFocus=-0.5
    const o=resizeDesign(d,2480,3508).objects.find(item=>item.id===logo.id)!
    expect(o.transform.bounds).toEqual(logo.transform.bounds)
    expect(o.legacy.resizeCover).toBe(true)
    expect(o.legacy.resizeFocus).toBe(-0.5)
  })
  it('rejects invalid sizes',()=>{for(const n of [0,1.5,8001,NaN])expect(validSize(n)).toBe(false);expect(()=>resizeDesign(sample().d,0,1080)).toThrow()})
})
