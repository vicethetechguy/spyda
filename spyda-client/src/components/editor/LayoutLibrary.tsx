import {useEffect,useRef,useState} from 'react'
import type {DesignDocument} from '../../core/design-document'
import {TEMPLATE_LIBRARY} from '../../lib/flyer-templates'
import {listLayouts,removeLayout,writeLayout,weeklyFlyer,pictureTemplate,type Layout} from '../../lib/my-layouts'
import {putAsset} from '../../lib/asset-store'

const btn='rounded-md border border-white/15 px-3 py-2 text-xs font-semibold hover:border-primary/60 disabled:opacity-50'
export default function LayoutLibrary({source,title,onSave,onOpen,onClose}:{source:DesignDocument;title:string;onSave:(locks:Set<string>)=>Promise<{doc:DesignDocument;preview:string}>;onOpen:(doc:DesignDocument,name:string)=>void;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  const [tab,setTab]=useState<'browse'|'mine'|'save'>('browse'),[name,setName]=useState(title),[query,setQuery]=useState('')
  const [layouts,setLayouts]=useState<Layout[]>([]),[locks,setLocks]=useState(new Set<string>())
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[confirm,setConfirm]=useState('')
  useEffect(()=>{const d=ref.current!;d.showModal();let alive=true;listLayouts().then(rows=>{if(alive)setLayouts(rows)}).catch(()=>{if(alive)setError('Could not read saved layouts in this browser.')});return()=>{alive=false;d.close()}},[])
  async function run(task:()=>Promise<void>){setBusy(true);setError('');try{await task()}catch(e){setError(e instanceof Error?e.message:'Could not complete the request.')}finally{setBusy(false)}}
  const matches=(text:string)=>text.toLowerCase().includes(query.trim().toLowerCase())
  return <dialog ref={ref} onCancel={e=>{e.preventDefault();if(!busy)onClose()}} onKeyDown={e=>e.stopPropagation()} aria-labelledby="layout-title" className="m-auto max-h-[90dvh] w-[min(94vw,760px)] overflow-auto rounded-xl bg-[#17181a] p-5 text-white backdrop:bg-black/70">
    <header className="flex items-center justify-between"><h2 id="layout-title" className="text-lg font-semibold">Templates and My Layouts</h2><button disabled={busy} className={btn} onClick={onClose}>Close</button></header>
    <fieldset disabled={busy} className="mt-3 space-y-4">
      <div className="flex flex-wrap gap-2">{([['browse','Templates'],['mine','My layouts'],['save','Save current layout']] as const).map(([id,label])=><button key={id} aria-pressed={tab===id} className={btn+' aria-pressed:bg-primary/20'} onClick={()=>{setTab(id);setConfirm('');setQuery('')}}>{label}</button>)}</div>
      {tab==='save'?<form className="space-y-3" onSubmit={e=>{e.preventDefault();void run(async()=>{const data=await onSave(locks);const row={...data,id:crypto.randomUUID(),name:name.trim()};await writeLayout(row);setLayouts(prev=>[row,...prev]);setTab('mine');setQuery('')})}}>
        <label className="block text-sm">Layout name<input className="mt-1 block w-full rounded bg-white/10 p-2" value={name} maxLength={120} onChange={e=>setName(e.target.value)}/></label>
        <p className="text-xs text-muted-foreground">Lock the layers that should stay fixed in every copy. Leave changing details such as dates and prices editable.</p>
        <div className="max-h-52 space-y-1 overflow-auto">{source.objects.filter(o=>!o.status.removed).map(o=><label key={o.id} className="flex gap-2 text-sm"><input type="checkbox" checked={o.protection.locked||locks.has(o.id)} disabled={o.protection.locked} onChange={e=>{const next=new Set(locks);if(e.target.checked)next.add(o.id);else next.delete(o.id);setLocks(next)}}/>{o.name}</label>)}</div>
        <button className={btn} disabled={!name.trim()}>Save as my layout</button></form>:<>
        <input aria-label="Search templates and layouts" className="w-full rounded bg-white/10 p-2 text-sm" placeholder="Search by name" value={query} onChange={e=>setQuery(e.target.value)}/>
        {tab==='browse'?<div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {matches('Weekly event Match night')&&<button className={btn+' text-left'} onClick={()=>void run(async()=>onOpen(weeklyFlyer(),'Weekly event'))}><span className="mb-2 grid aspect-[4/3] place-content-center rounded bg-[#181918] font-black text-orange-300">MATCH NIGHT</span>Weekly event<br/><small>Editable text layers</small></button>}
          {TEMPLATE_LIBRARY.filter(([n,c])=>matches(n+' '+c)).map(([n,,src])=><button className={btn+' text-left'} key={src} onClick={()=>void run(async()=>{const image=new Image();image.src=src;await image.decode();const res=await fetch(src);if(!res.ok)throw Error('Could not load the template image.');onOpen(pictureTemplate(n,image.naturalWidth,image.naturalHeight,'asset:'+await putAsset(await res.blob())),n)})}><img loading="lazy" className="mb-2 aspect-[4/3] w-full rounded object-contain" src={src} alt=""/>{n}<br/><small>Image · use Magic Layers to separate</small></button>)}
          {!matches('Weekly event Match night')&&!TEMPLATE_LIBRARY.some(([n,c])=>matches(n+' '+c))&&<p>No matching templates.</p>}</div>:
          <div className="grid gap-3 sm:grid-cols-2">{!layouts.filter(l=>matches(l.name)).length&&<p className="text-sm text-muted-foreground">{layouts.length?'No matching layouts.':'Save a design to reuse it here.'}</p>}
          {layouts.filter(l=>matches(l.name)).map(l=><article key={l.id} className="space-y-2 rounded border border-white/10 p-3">
            {l.preview&&<img src={l.preview} alt="" className="h-24 w-full object-contain"/>}<h3 className="text-sm font-semibold">{l.name}</h3>
            <button className={btn} onClick={()=>void run(async()=>onOpen(l.doc,l.name))}>Use layout</button> <button className={btn} onClick={()=>{if(confirm!==l.id){setConfirm(l.id);return}void run(async()=>{await removeLayout(l.id);setLayouts(prev=>prev.filter(r=>r.id!==l.id));setConfirm('')})}}>{confirm===l.id?'Confirm delete':'Delete'}</button>
          </article>)}</div>}
      </>}
    </fieldset>
    <p className="mt-3 text-xs text-muted-foreground">{busy?'Working…':'Using a layout opens a new design. My layouts are saved in this browser.'}</p>
    {error&&<p role="alert" className="mt-2 text-xs text-red-300">{error}</p>}
  </dialog>
}
