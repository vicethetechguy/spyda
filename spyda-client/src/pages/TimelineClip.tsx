import { useRef, useState } from 'react'
import { snapTime, type Reel } from '../lib/showcase'

type Bounds={start:number;end:number}
type Drag={x:number;width:number;side:'start'|'end'|'both';bounds:Bounds}

export default function TimelineClip({start,end,label,muted,project,snap,commit,stop}:Bounds & {
  label:string;muted:boolean;project:Reel;snap:boolean;commit:(bounds:Bounds)=>void;stop:()=>void
}){
  const drag=useRef<Drag|null>(null)
  const [preview,setPreview]=useState<Bounds|null>(null)
  const visible=preview??{start,end}
  function reset(){drag.current=null;setPreview(null)}
  return <span style={{left:visible.start*100+'%',width:(visible.end-visible.start)*100+'%',opacity:muted?0.3:1}}
    title="Drag either edge to trim. Drag the middle to move."
    className="touch-none select-none cursor-grab"
    onPointerDown={e=>{
      if(e.button!==0)return
      stop()
      const rect=e.currentTarget.getBoundingClientRect()
      const side=(e.clientX-rect.left)/rect.width
      const handle=Math.min(0.3,(e.pointerType==='mouse'?9:22)/rect.width)
      drag.current={x:e.clientX,width:e.currentTarget.parentElement!.clientWidth,
        side:side<handle?'start':side>1-handle?'end':'both',bounds:{start,end}}
      e.currentTarget.setPointerCapture(e.pointerId)
    }}
    onPointerMove={e=>{
      const d=drag.current
      if(!d||Math.abs(e.clientX-d.x)<2)return
      const delta=(e.clientX-d.x)/d.width
      const min=1/(project.seconds*project.fps)
      const at=(v:number)=>snap&&!e.altKey?snapTime(project,v*project.seconds,d.width)/project.seconds:v
      const a=Math.min(Math.max(0,end-min),Math.max(0,at(start+delta)))
      const b=Math.max(Math.min(1,start+min),Math.min(1,at(end+delta)))
      const moved=Math.max(0,Math.min(1-end+start,at(start+delta)))
      d.bounds=d.side==='start'?{start:a,end}:d.side==='end'?{start,end:b}:{start:moved,end:Math.min(1,moved+(end-start))}
      setPreview(d.bounds)
    }}
    onPointerUp={()=>{
      const bounds=drag.current?.bounds
      if(bounds&&(bounds.start!==start||bounds.end!==end))commit(bounds)
      reset()
    }}
    onLostPointerCapture={reset}>
    <b className="absolute inset-y-1 left-0 w-1.5 cursor-ew-resize rounded-full bg-primary/70"/>
    {preview?(visible.start*project.seconds).toFixed(2)+' – '+(visible.end*project.seconds).toFixed(2):label}
    <b className="absolute inset-y-1 right-0 w-1.5 cursor-ew-resize rounded-full bg-primary/70"/>
  </span>
}
