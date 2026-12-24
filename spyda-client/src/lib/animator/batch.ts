import { Zip, ZipPassThrough } from 'fflate'
import { ShowcaseRenderer } from '../showcase-render'
import { exportReel, outputType } from '../showcase-export'
import type { Reel } from '../showcase'
import { openScene } from './storyboard'

type Report=(fraction:number,label?:string)=>void
export type FrameRange={first:number;last:number;transparent:boolean}

export function sceneName(index:number,name:string,ext:string){
  const safe=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').replace(/\s+/g,' ').trim().slice(0,80).replace(/[. ]+$/,'')
  return String(index+1).padStart(2,'0')+' - '+(safe||'Scene')+'.'+ext
}

// PNG and encoded video are already compressed. Stream each file through the
// archive individually to avoid retaining another copy of the full batch.
async function archive(count:number,report:Report,entry:(i:number)=>Promise<{name:string;blob:Blob}>){
  if(!count)throw new Error('Nothing to export.')
  const parts:BlobPart[]=[]
  let bytes=0
  const zip=new Zip((error,data)=>{
    if(error)throw error
    bytes+=data.byteLength
    if(bytes>512*1024*1024)throw new Error('This ZIP exceeds 512 MB. Use a shorter range or smaller canvas.')
    parts.push(new Blob([data.slice().buffer]))
  })
  try{
    for(let i=0;i<count;i++){
      const {name,blob}=await entry(i)
      const file=new ZipPassThrough(name)
      zip.add(file)
      file.push(new Uint8Array(await blob.arrayBuffer()),true)
      report((i+1)/count,'Packed '+(i+1)+' of '+count)
    }
    zip.end()
    return new Blob(parts,{type:'application/zip'})
  }catch(error){zip.terminate();throw error}
}

export async function frameZip(s:Reel,range:FrameRange,report:Report){
  const {first,last,transparent}=range
  if(!Number.isInteger(first)||!Number.isInteger(last)||first<0||last<first||last>=Math.round(s.seconds*s.fps)){
    throw new Error('Choose a valid frame range.')
  }
  const renderer=new ShowcaseRenderer(transparent)
  const canvas=document.createElement('canvas')
  canvas.width=s.width
  canvas.height=s.height
  const ctx=canvas.getContext('2d')!
  try{
    await renderer.prepare(s)
    await document.fonts.ready
    return await archive(last-first+1,report,async i=>{
      const frame=first+i
      renderer.draw(ctx,s.width,s.height,s,frame/s.fps)
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Frame encoding failed.')),'image/png'))
      return {name:'frame-'+String(frame).padStart(5,'0')+'.png',blob}
    })
  }finally{renderer.dispose()}
}

export async function sceneZip(s:Reel,report:Report){
  const format=await outputType(s)
  return archive(s.scenes.length,report,async i=>{
    const scene=s.scenes[i]
    const project=openScene(s,scene)
    const blob=await exportReel(project,format,0,(fraction,label)=>
      report((i+fraction)/s.scenes.length,'Scene '+(i+1)+' of '+s.scenes.length+' · '+(label||'Rendering')))
    return {name:sceneName(i,scene.name,format),blob}
  })
}
