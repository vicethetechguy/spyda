import { useEffect, useState } from 'react'
import { createStore, del, get, keys, set } from 'idb-keyval'
import { projectSchema, type Reel } from '../lib/showcase'
import { spydaConfirm } from '../components/SpydaDialog'

const versions=createStore('spyda-motion-history','versions')
type Props={prefix:string;project:Reel;restore:(copy:Reel)=>void}
type RecordKey=[string,string,number,string,string]

export default function AnimatorVersions({prefix,project,restore}:Props){
  const [entries,list]=useState<RecordKey[]>([])
  const [all,showAll]=useState(false)
  const [name,rename]=useState('')
  const [error,warn]=useState('')
  const [pending,working]=useState(false)
  const [revision,reload]=useState(0)
  useEffect(()=>{
    let live=true
    void keys<RecordKey>(versions).then(ids=>{
      if(live)list(ids.filter(id=>id[0]===prefix&&(all||id[1]===project.id)).sort((a,b)=>b[2]-a[2]))
    }).catch(()=>{if(live)warn('Version history is unavailable in this browser.')})
    return ()=>{live=false}
  },[prefix,project.id,revision,all])
  async function run(fn:()=>Promise<void>){
    working(true);warn('')
    try{await fn();reload(v=>v+1)}
    catch(e){warn(e instanceof Error?e.message:'Could not access version history.')}
    finally{working(false)}
  }
  return <details>
    <summary className="cursor-pointer font-semibold">Saved versions ({entries.length})</summary>
    <div className="mt-3 flex flex-col gap-3">
      <p>Save a checkpoint on this device. Restore opens a new project and leaves the original intact.</p>
      <input placeholder="Version name" aria-label="Version name" value={name} maxLength={60} onChange={e=>rename(e.target.value)}/>
      <button disabled={pending||(!project.layers.length&&!project.scenes.length)} onClick={()=>void run(async()=>{
        const key:RecordKey=[prefix,project.id,Date.now(),crypto.randomUUID(),name.trim()||project.name.slice(0,60)||'Checkpoint']
        await set(key,projectSchema.parse(project),versions)
        rename('')
      })}>Save version</button>
      <label><input type="checkbox" checked={all} onChange={()=>showAll(!all)}/> Show all project versions</label>
      {error&&<p role="alert">{error}</p>}
      {entries.map(key=><div key={key[3]}>
        <strong className="block truncate">{key[4]}</strong>
        <p>{new Date(key[2]).toLocaleString()}</p>
        <div className="sa-styles mt-1">
          <button disabled={pending} onClick={()=>void run(async()=>{
            const original=projectSchema.parse(await get(key,versions))
            restore({...original,id:crypto.randomUUID(),name:(original.name+' · '+key[4]).slice(0,100)})
          })}>Restore copy</button>
          <button disabled={pending} onClick={()=>void run(async()=>{
            if(await spydaConfirm({title:'Delete version?',message:'Remove '+key[4]+' from this device.',confirmLabel:'Delete',danger:true}))await del(key,versions)
          })}>Delete</button>
        </div>
      </div>)}
    </div>
  </details>
}
