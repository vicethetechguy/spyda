import { createStore, set, values, del } from 'idb-keyval'
import { adaptBreakdownToDesignDocument, type DesignDocument } from '../core/design-document'
import { blankBreakdown, makeLayer } from './editor-objects'

export type Layout = {id:string;name:string;preview:string;doc:DesignDocument}
const store=createStore('spyda-layouts','layouts')
export const listLayouts=()=>values<Layout>(store)
export const writeLayout=(layout:Layout)=>set(layout.id,layout,store)
export const removeLayout=(id:string)=>del(id,store)
export function snapshot(source:DesignDocument,locks:ReadonlySet<string>) {
  const copy=structuredClone(source)
  for(const o of copy.objects) if(locks.has(o.id)){
    o.protection.locked=true
    o.constraints.lockPosition=o.constraints.lockRotation=o.constraints.lockSize=true
  }
  return copy
}
export function pictureTemplate(name:string,width:number,height:number,assetRef:string){
  const doc=adaptBreakdownToDesignDocument(blankBreakdown({id:'template',name,detail:'',width,height}),{id:'template'})
  const layer=makeLayer(doc,'image',{name,assetRef,bounds:{x:0,y:0,width:100,height:100}})
  doc.objects.push(layer);doc.sections[0].objectIds.push(layer.id)
  return doc
}
export function weeklyFlyer(){
  const doc=adaptBreakdownToDesignDocument(blankBreakdown({id:'weekly',name:'Weekly event',detail:'',width:1080,height:1350},'#181918'),{id:'weekly'})
  for(const [name,text,y,height,size,fill] of [
    ['Business name','YOUR VENUE',8,7,48,'#FDBA74'],['Headline','MATCH NIGHT',26,16,112,'#FFFFFF'],
    ['Fixture','HOME vs AWAY',50,10,68,'#FFFFFF'],['Event details','Friday  •  8 PM',69,8,50,'#FDBA74'],
    ['Offer','Add your offer or booking details',85,6,32,'#FFFFFF'],
  ] as const){
    const o=makeLayer(doc,'text',{name,text,fontSize:size,fill,bounds:{x:7,y,width:86,height},fontWeight:'700'})
    doc.objects.push(o);doc.sections[0].objectIds.push(o.id)
  }
  return doc
}
