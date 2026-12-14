import {describe,expect,it} from 'vitest'
import {weeklyFlyer,snapshot,pictureTemplate} from './my-layouts'
import {adaptBreakdownToDesignDocument,designDocumentToLegacyBreakdown} from '../core/design-document'

describe('Layout copies',()=>{
  it('keeps the selected branding fixed and the fixture editable without altering the original',()=>{
    const original=weeklyFlyer()
    const business=original.objects.find(o=>o.name==='Business name')!
    const copy=snapshot(original,new Set([business.id]))
    const saved=adaptBreakdownToDesignDocument(designDocumentToLegacyBreakdown(copy))
    expect(saved.objects.find(o=>o.id===business.id)?.protection.locked).toBe(true)
    expect(business.protection.locked).toBe(false)
    expect(saved.objects.find(o=>o.name==='Fixture')?.protection.locked).toBe(false)
  })
  it('keeps an imported template image in its original aspect ratio',()=>{
    const d=pictureTemplate('Example',800,1200,'asset:example')
    expect(d.canvas.aspectRatio).toBe('2:3')
    expect(d.objects[d.objects.length-1]?.content.assetRef).toBe('asset:example')
  })
})
