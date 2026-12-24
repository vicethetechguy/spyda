import { useState } from 'react'
import type { Reel } from '../lib/showcase'
import type { FrameRange } from '../lib/animator/batch'

type Props={s:Reel;time:number;frames:(range:FrameRange)=>void;still:()=>void;scenes:()=>void}
export default function AnimatorBatch({s,time,frames,still,scenes}:Props){
  const max=Math.round(s.seconds*s.fps)-1
  const current=Math.min(max,Math.round(time*s.fps))
  const [first,start]=useState(0)
  const [last,end]=useState(max)
  const [transparent,clear]=useState(true)
  return <>
    <strong>Production exports</strong>
    <button disabled={!s.layers.length} onClick={still}>Transparent PNG at playhead</button>
    <p>Transparency removes the stage backdrop, grid and vignette. Hide any full-size background layers yourself.</p>
    <details>
      <summary className="cursor-pointer font-semibold">PNG sequence · ZIP</summary>
      <div className="mt-3 flex flex-col gap-3">
        <p>Frames 0 to {max} at {s.fps} fps. The ZIP contains still images without audio. Maximum size 512 MB.</p>
        <div className="sa-styles">
          <label>First frame<input type="number" min={0} max={last} value={first} onChange={e=>start(Math.max(0,Math.min(last,Math.round(+e.target.value))))}/></label>
          <label>Last frame<input type="number" min={first} max={max} value={last} onChange={e=>end(Math.min(max,Math.max(first,Math.round(+e.target.value))))}/></label>
          <button disabled={current>last} onClick={()=>start(current)}>Start here</button>
          <button disabled={current<first} onClick={()=>end(current)}>End here</button>
        </div>
        <label><input type="checkbox" checked={transparent} onChange={e=>clear(e.target.checked)}/> Transparent background</label>
        <button disabled={!s.layers.length} onClick={()=>frames({first,last,transparent})}>Export {last-first+1} PNGs</button>
      </div>
    </details>
    {s.scenes.length>0&&<>
      <button onClick={scenes}>Separate scene videos · ZIP ({s.scenes.length})</button>
      <p>Each video includes its full scene and starts the main soundtrack from the beginning. Transitions between scenes are only in the combined export.</p>
    </>}
  </>
}
