import { useEffect, useMemo, useRef, useState } from 'react'
import type { DesignDocument, PercentBox } from '../../core/design-document'
import { anchors, resizeDesign, validSize, type Anchor } from '../../lib/smart-resize'
import LayerCanvas from './LayerCanvas'

const formats = [
  ['Square post',1080,1080],['Portrait post',1080,1350],['Story',1080,1920],
  ['Landscape',1920,1080],['A4 print',2480,3508],
] as const
const input = 'min-w-0 w-full rounded border border-white/15 bg-[#242528] p-2 text-xs'
export default function SmartResize({source,images,fallback,missingFonts,onClose,onCreate}:{
  source:DesignDocument;images:Record<string,HTMLImageElement>;fallback:HTMLImageElement|null;missingFonts:ReadonlySet<string>
  onClose:()=>void;onCreate:(doc:DesignDocument,label:string)=>Promise<void>
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [width,setWidth]=useState('1080'),[height,setHeight]=useState('1080')
  const [pins,setPins]=useState<Record<string,Anchor>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('')
  useEffect(()=>{const d=dialog.current!;d.showModal();return ()=>d.close()},[])
  const [focus,setFocus]=useState<number|null>(null)
  const w=Number(width),h=Number(height)
  const doc=useMemo(()=>{
    if (!validSize(w)||!validSize(h)) return null
    const next=resizeDesign(source,w,h,pins)
    if(focus!==null) for(const o of next.objects) if(o.kind==='background' && o.legacy.resizeCover) o.legacy.resizeFocus=focus
    return next
  },[source,w,h,pins,focus])
  const backdrop=doc?.objects.find(o=>o.kind==='background' && o.legacy.resizeCover && o.status.visible && !o.status.removed)
  const originalBoxes=useMemo(()=>Object.fromEntries(source.objects.flatMap(o=>o.transform.bounds?[[o.id,o.transform.bounds]]:[])) as Record<string,PercentBox>,[source])
  const targets=new Map<string,string>()
  for(const obj of source.objects){
    if(obj.status.removed||!obj.status.visible||!obj.transform.bounds||obj.kind==='background')continue
    const group=obj.relationships.groupId,key=group?'group:'+group:obj.id
    targets.set(key,targets.has(key)?targets.get(key)!+', '+obj.name:obj.name)
  }
  const format=formats.find(f=>f[1]===w&&f[2]===h)?.[0]||'Custom'
  async function create(){
    if(!doc||busy)return
    setBusy(true);setError('')
    try{await onCreate(doc,format);onClose()}catch(e){setError(e instanceof Error?e.message:'Could not save the resized copy.');setBusy(false)}
  }
  return <dialog ref={dialog} aria-labelledby="resize-title" onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!busy)onClose()}}
    className="m-auto max-h-[94dvh] w-[min(94vw,900px)] overflow-auto rounded-xl border border-white/15 bg-[#161719] p-4 text-white backdrop:bg-black/70">
    <h2 id="resize-title" className="text-lg font-semibold">Smart Resize</h2>
    <p className="mb-3 text-xs text-muted-foreground">Preview a new format and save it as a separate editable design. Your original stays the same.</p>
    <div className="grid gap-4 md:grid-cols-[1fr_240px]">
      <div aria-label="Resized design preview" inert className="h-[min(50vh,420px)] min-w-0 overflow-hidden rounded-lg bg-[#242528]">{doc?
        <LayerCanvas document={doc} images={images} fallbackImage={fallback} fallbackBoxes={originalBoxes} selectedId={null} onSelect={()=>{}} onGeometryChange={()=>{}} missingFonts={missingFonts} className="h-full w-full"/>:null}</div>
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className="flex flex-wrap gap-1">{formats.map(([name,x,y])=><button key={name} aria-pressed={x===w&&y===h} className="rounded border border-white/15 px-2 py-1 text-xs aria-pressed:bg-primary/20" onClick={()=>{setWidth(String(x));setHeight(String(y))}}>{name}</button>)}</div>
        <div className="flex gap-2">{([['Width',width,setWidth],['Height',height,setHeight]] as const).map(([label,value,set])=><label key={label} className="min-w-0 text-xs">{label} (px)<input className={input} inputMode="numeric" value={value} onChange={e=>set(e.target.value.replace(/[^0-9]/g,''))}/></label>)}</div>
        {!doc&&<p role="alert" className="text-xs text-amber-300">Use whole pixel dimensions from 64 to 8000.</p>}
        {backdrop && <label className="block text-xs">Background crop position<input type="range" min="-1" max="1" step="0.02" className="block w-full" value={Number(backdrop.legacy.resizeFocus)||0} onChange={e=>setFocus(Number(e.target.value))}/><span className="text-muted-foreground">Move the crop towards either edge.</span></label>}
        <h3 className="text-sm font-semibold">Layer pins</h3><p className="text-xs text-muted-foreground">Auto follows the original spacing. Pin a layer or group to keep it near an edge or the centre.</p>
        <div className="max-h-48 space-y-2 overflow-auto">{[...targets].map(([key,name])=><label key={key} className="block text-xs"><span className="block truncate" title={name}>{name}</span><select aria-label={'Pin '+name} value={pins[key]||'Auto'} className={input} onChange={e=>setPins({...pins,[key]:e.target.value as Anchor})}>{anchors.map(a=><option key={a}>{a}</option>)}</select></label>)}</div>
      </fieldset>
    </div>
    {error&&<p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
    <div className="mt-4 flex justify-end gap-3 text-sm"><button disabled={busy} onClick={onClose}>Cancel</button><button disabled={!doc||busy} onClick={()=>void create()} className="rounded bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-40">{busy?'Saving…':'Create resized copy'}</button></div>
  </dialog>
}
