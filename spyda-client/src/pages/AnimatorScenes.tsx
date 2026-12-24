import { useState } from 'react'
import { capture, schedule } from '../lib/animator/storyboard'
import { joins, type Reel, type Scene } from '../lib/showcase'
import SpydaSelect from '../components/ui/SpydaSelect'

interface Props{
  s:Reel
  change:(scenes:Scene[],group?:boolean)=>void
  open:(scene:Scene)=>void
  preview:()=>void
  playing:boolean
  render:()=>void
}
export default function AnimatorScenes({s,change,open,preview,playing,render}:Props){
  const [editing,setEditing]=useState('')
  const scenes=s.scenes
  const index=scenes.findIndex(c=>c.id===editing)
  const current=scenes[index]
  const {length}=schedule(s)
  function patch(values:Partial<Scene>,merge=false){
    change(scenes.map(c=>c===current?{...c,...values}:c),merge)
  }
  function move(by:number){
    const next=[...scenes]
    next.splice(index,1)
    next.splice(index+by,0,current)
    change(next)
  }
  return <details>
    <summary className="cursor-pointer font-semibold">Scenes · {scenes.length}/8 · {length.toFixed(2)}s</summary>
    <div className="mt-3 flex flex-col gap-3">
      <p>Capture the canvas, edit the next shot and capture again. Open a shot to edit it, then replace it to save those changes. The main soundtrack runs across the sequence.</p>
      <button disabled={!s.layers.length||scenes.length>=8} onClick={()=>{
        const next=capture(s);change([...scenes,next]);setEditing(next.id)
      }}>Capture scene</button>
      {scenes.map((scene,i)=><button key={scene.id} aria-pressed={scene===current} onClick={()=>setEditing(scene.id)}>
        <span className="truncate">{i+1}. {scene.name}</span> {scene.seconds}s
      </button>)}
      {current&&<>
        <input aria-label="Scene name" value={current.name} maxLength={100} onChange={e=>patch({name:e.target.value},true)}/>
        <div className="sa-styles">
          <button onClick={()=>open(current)}>Open scene</button>
          <button disabled={!s.layers.length} onClick={()=>patch(capture(s,current))}>Replace</button>
          <button disabled={index===0} onClick={()=>move(-1)}>Earlier</button>
          <button disabled={index===scenes.length-1} onClick={()=>move(1)}>Later</button>
        </div>
        {index>0&&<>
          <strong>Transition into this scene</strong>
          <SpydaSelect ariaLabel="Scene transition" value={current.join} options={joins.map(value=>({value,label:value}))} onChange={join=>patch({join})}/>
          {current.join!=='Cut'&&<label className="sa-range">Overlap<output>{Math.min(current.overlap,current.seconds/2,scenes[index-1].seconds/2).toFixed(2)}s</output>
            <input type="range" min={0} max={Math.min(2,current.seconds/2,scenes[index-1].seconds/2)} step={0.05} value={current.overlap} onChange={e=>patch({overlap:+e.target.value},true)}/>
          </label>}
        </>}
        <button onClick={()=>change(scenes.filter(c=>c!==current))}>Remove scene</button>
      </>}
      {!!scenes.length&&<>
        {length>60&&<p>Shorten the sequence to 60 seconds for preview and export.</p>}
        <button disabled={length>60} onClick={preview}>{playing?'Stop sequence':'Preview sequence'}</button>
        <button className="sa-primary" disabled={length>60} onClick={render}>Export sequence</button>
      </>}
    </div>
  </details>
}
