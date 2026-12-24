// Sampling is independent of the browser clock so scrubbing and offline export agree.
export const phases = ['Entrance','Loop','Exit'] as const
export type Phase = typeof phases[number]
const directions = ['Left','Upper left','Top','Upper right','Right','Lower right','Bottom','Lower left']
const gestures = ['Glide','Arc','Tumble','Spring','Sweep','Spiral','Bounce','Drift','Swing','Rush']
const loops = ['Float','Orbit','Breathe','Rock','Wobble','Pulse','Hover','Roll']
export type Preset = { id:string; phase:Phase; family:string; direction:number; label:string }

export const presets:Preset[] = phases.flatMap<Preset>(phase => phase==='Loop'
  ? loops.flatMap(family=>['Soft','Bold'].map((name,direction)=>({
    phase,family,direction,id:phase+'-'+family+'-'+direction,label:name+' '+family.toLowerCase()
  })))
  : gestures.flatMap(family=>directions.map((name,direction)=>({
    phase,family,direction,id:phase+'-'+family+'-'+direction,label:family+' · '+name
  }))))
const lookup = new Map(presets.map(p=>[p.id,p]))
export function findPreset(id:string){return lookup.get(id)}

export function offset(preset:Preset,progress:number){
  const t=Math.max(0,Math.min(1,progress))
  const {family,direction,phase}=preset
  const tau=Math.PI*2
  let x=0,y=0,rotation=0,scale=1,opacity=1
  if(phase==='Loop'){
    const a=t*tau, sin=Math.sin(a), cos=Math.cos(a), k=direction?2:1
    switch(family){
      case 'Float': y=3*k*sin;break
      case 'Orbit': x=4*k*sin;y=3*k*(1-cos);break
      case 'Breathe': scale+=0.045*k*(1-cos);break
      case 'Rock': rotation=8*k*sin;break
      case 'Wobble': rotation=4*k*Math.sin(3*a);x=2*k*sin;break
      case 'Pulse': scale+=0.14*k*Math.pow(Math.sin(a),8);break
      case 'Hover': x=3*k*sin;y=2*k*Math.sin(2*a);rotation=-3*k*sin;break
      case 'Roll': rotation=360*k*t;break
    }
  }else{
    const u=phase==='Entrance'?t:1-t
    const r=1-u, angle=Math.PI+direction*Math.PI/4
    let along=36*r*r, across=0
    opacity=Math.min(1,4*u)
    switch(family){
      case 'Arc': across=18*Math.sin(Math.PI*u);break
      case 'Tumble': rotation=-230*r*r;scale=1-0.8*r;break
      case 'Spring': along=34*Math.cos(11*u)*r**3;break
      case 'Sweep': across=-14*Math.sin(Math.PI*u);rotation=52*r;break
      case 'Spiral': along=36*r*Math.cos(tau*u);across=24*r*Math.sin(tau*u);scale=u;break
      case 'Bounce': along=32*r*Math.abs(Math.cos(2.5*Math.PI*u));break
      case 'Drift': along=12*r;opacity=u*u*(3-2*u);break
      case 'Swing': rotation=40*r*Math.cos(8*u);across=10*r*Math.sin(8*u);break
      case 'Rush': along=52*r**3;scale=1+1.4*r**3;break
    }
    x=along*Math.cos(angle)-across*Math.sin(angle)
    y=along*Math.sin(angle)+across*Math.cos(angle)
  }
  return {x,y,rotation,scale,opacity}
}

export type Recipe={ entrance:string; loop:string; departure:string; duration:number; intensity:number; cycles:number }
export const noMotion:Recipe={entrance:'',loop:'',departure:'',duration:0.75,intensity:1,cycles:1}
export const slot = { Entrance:'entrance', Loop:'loop', Exit:'departure' } as const

export function sampleRecipe(recipe:Recipe, progress:number, length:number) {
  const result={x:0,y:0,rotation:0,scale:1,opacity:1}
  const portion=Math.min(recipe.entrance&&recipe.departure?0.5:1,recipe.duration/length)
  for(const phase of phases){
    const preset=findPreset(recipe[slot[phase]])
    if(!preset)continue
    const t=phase==='Entrance'?progress/portion:phase==='Exit'?1-(1-progress)/portion:(progress*recipe.cycles)%1
    const v=offset(preset,t)
    result.x+=v.x*recipe.intensity
    result.y+=v.y*recipe.intensity
    result.rotation+=v.rotation*(preset.family==='Roll'?1:recipe.intensity)
    result.scale*=Math.max(0,1+(v.scale-1)*recipe.intensity)
    result.opacity*=v.opacity
  }
  return result
}
