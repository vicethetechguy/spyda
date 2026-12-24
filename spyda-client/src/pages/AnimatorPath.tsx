import { type Item } from '../lib/showcase'

type Path=NonNullable<Item['path']>
type Props={layer:Item;aspect:number;update:(path?:Path,group?:boolean)=>void}
const arcs:Record<string,Path>={
  Arch:[{x:6,y:-32},{x:30,y:-32},{x:36,y:0}],
  Wave:[{x:16,y:-38},{x:24,y:38},{x:40,y:0}],
  Loop:[{x:-54,y:-52},{x:54,y:-52},{x:0,y:0}],
  Rise:[{x:-20,y:-12},{x:20,y:-22},{x:0,y:-38}]
}
export default function AnimatorPath({layer,aspect,update}:Props){
  const path=layer.path
  const w=100*Math.min(1,aspect),h=100*Math.min(1,1/aspect)
  const x0=layer.x*w/100,y0=layer.y*h/100
  const point=(p:Path[number])=>[x0+p.x*w/100,y0+p.y*h/100]
  const points=path?.map(point)??[]
  const left=Math.min(0,x0,...points.map(p=>p[0]))-8
  const top=Math.min(0,y0,...points.map(p=>p[1]))-8
  const right=Math.max(w,x0,...points.map(p=>p[0]))+8
  const bottom=Math.max(h,y0,...points.map(p=>p[1]))+8
  const setPoint=(i:number,x:number,y:number)=>{
    if(!path)return
    const next:Path=[...path]
    const limit=(v:number)=>Math.max(-200,Math.min(200,Math.round(v*10)/10))
    next[i]={x:limit(x),y:limit(y)}
    update(next,true)
  }
  return <details>
    <summary className="cursor-pointer font-semibold">Motion path{path?' · On':''}</summary>
    <p className="my-2">Choose a path, then drag the two curve handles and the endpoint. The path offsets the layer’s position over its clip.</p>
    <div className="sa-styles">{Object.entries(arcs).map(([label,value])=>
      <button key={label} onClick={()=>update(value)}>{label}</button>)}</div>
    {path&&<>
      <svg viewBox={[left,top,right-left,bottom-top].join(' ')} className="my-3 h-52 w-full rounded-2xl bg-white/[0.04] text-primary" aria-label="Motion path editor">
        <rect width={w} height={h} fill="none" stroke="currentColor" opacity=".35"/>
        <path d={'M'+x0+','+y0+' L'+points[0]+' M'+points[1]+' L'+points[2]} stroke="currentColor" strokeDasharray="2 2" opacity=".6"/>
        <path d={'M'+x0+','+y0+' C'+points.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.4"/>
        <circle cx={x0} cy={y0} r="2" fill="white"/>
        {points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i===2?4:3}
          stroke="currentColor" fill={i===2?'currentColor':'black'} className="touch-none cursor-grab"
          onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e=>{
            if(!e.currentTarget.hasPointerCapture(e.pointerId))return
            const matrix=e.currentTarget.ownerSVGElement?.getScreenCTM()
            if(!matrix)return
            const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
            setPoint(i,100*(pt.x-x0)/w,100*(pt.y-y0)/h)
          }}/>)}
      </svg>
      <div className="sa-styles">{path.map((p,i)=>(['x','y'] as const).map(k=>
        <label key={i+k}>{i===2?'End':'Control '+(i+1)} {k.toUpperCase()}
          <input type="number" min={-200} max={200} step={0.1} value={p[k]} onChange={e=>setPoint(i,k==='x'?+e.target.value:p.x,k==='y'?+e.target.value:p.y)}/>
        </label>))}
        <button onClick={()=>update(path.map(p=>({...p,x:-p.x})) as Path)}>Mirror X</button>
        <button onClick={()=>update()}>Remove</button>
      </div>
    </>}
  </details>
}
