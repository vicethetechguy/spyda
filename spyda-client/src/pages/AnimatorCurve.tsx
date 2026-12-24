import { ease, type Item } from '../lib/showcase'

export default function AnimatorCurve({layer,update}:{layer:Item;update:(points:Item['bezier'])=>void}) {
  const custom=layer.curve==='Custom'
  const x=(v:number)=>10+180*v
  const y=(v:number)=>92-60*v
  const [a,b,c,d]=layer.bezier
  return <>
    <svg viewBox="0 0 200 124" aria-label={layer.curve+' easing curve'} className="w-full rounded-2xl bg-white/[0.04] text-primary">
      <path d="M10 32H190V92H10Z M10 92L190 32" stroke="currentColor" opacity=".2" fill="none"/>
      <polyline fill="none" stroke="currentColor" strokeWidth="2" points={Array.from({length:101},(_,i)=>x(i/100)+','+y(ease(i/100,layer.curve,layer.bezier))).join(' ')}/>
      {custom&&<>
        <path d={'M10 92L'+x(a)+' '+y(b)+' M190 32L'+x(c)+' '+y(d)} stroke="currentColor" opacity=".65"/>
        {[0,2].map(i=><circle key={i} cx={x(layer.bezier[i])} cy={y(layer.bezier[i+1])} r={6}
          fill="currentColor" className="cursor-grab touch-none"
          onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e=>{
            if(!e.currentTarget.hasPointerCapture(e.pointerId))return
            const svg=e.currentTarget.ownerSVGElement!
            const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
            const next:Item['bezier']=[...layer.bezier]
            next[i]=Math.min(1,Math.max(0,(p.x-10)/180))
            next[i+1]=Math.min(1.5,Math.max(-0.5,(92-p.y)/60))
            update(next)
          }}/>)}
      </>}
    </svg>
    {custom&&<div className="sa-styles">{['Start X','Start Y','End X','End Y'].map((name,i)=>
      <label key={name}>{name} {layer.bezier[i].toFixed(2)}
        <input className="w-full" type="range" min={i%2?-0.5:0} max={i%2?1.5:1} step={0.01} value={layer.bezier[i]}
          onChange={e=>{const next:Item['bezier']=[...layer.bezier];next[i]=+e.target.value;update(next)}}/>
      </label>)}</div>}
  </>
}
