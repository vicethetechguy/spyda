import { item, newReel, projectSchema, type Item, type Reel } from '../showcase'
import { magicMotion } from './magic'

export const templates=['Gallery tour','Launch story','Event poster','Brand reveal','Product loop','Quote card'] as const
export type Template=typeof templates[number]

function text(value:string,y:number,height:number,color:string,props:Partial<Item>={}):Item{
  return {...item('text',value),y,height,color,width:86,...props}
}

// All starter objects remain editable. Borrow only visible artwork from the current canvas.
export function starter(name:Template,source:Reel):Reel{
  const s=newReel()
  s.name=name
  const assets=source.layers.filter(l=>!l.hidden&&l.src&&['flyer','art'].includes(l.kind)).slice(0,12)
  const ivory='#fff7e5'
  switch(name){
    case 'Gallery tour':
      s.stage='Gallery';s.camera='Crane';s.bg='#0a1020';s.accent='#87dfef'
      s.layers=assets.map(a=>item('flyer',a.name,a.src))
      if(!s.layers.length)throw new Error('Add at least one flyer or picture before opening Gallery tour.')
      s.layers.push(text('SELECTED WORK',9,4,ivory),text('PORTFOLIO    /    VOL. 01',91,2.1,s.accent))
      break
    case 'Launch story':
      s.height=1920;s.bg='#151127';s.accent='#cd9dff';s.effect='Sparks';s.particles=45
      s.layers=[
        {...item('knot','Sculpture'),width:74,height:38,material:'Pearl',turns:1},
        text('THE NEXT COLLECTION',10,2.3,s.accent),
        text('NEW WAVE',21,8,ivory,{font:'Impact'}),
        text('Available now',78,4,ivory),
        text('SHOP NOW',89,2.5,s.accent,{role:'Call to action'}),
      ]
      break
    case 'Event poster':
      s.bg='#210d18';s.accent='#ff8359';s.effect='Grid'
      s.layers=[
        {...item('circle','Sun'),width:73,height:58.4,color:'#ed542b',opacity:0.82,role:'Background'},
        text('FRIDAY   /   20:00',10,3,ivory),
        text('AFTER\nHOURS',45,14,ivory,{font:'Impact'}),
        text('YOUR VENUE',79,5,ivory),
        text('GET TICKETS',91,3,s.accent),
      ]
      break
    case 'Brand reveal':
      s.width=1920;s.height=1080;s.seconds=5;s.camera='Dolly';s.rimLight=2;s.bg='#0b1111';s.glow=0.18
      s.layers=[
        {...item('title3d','YOUR BRAND'),material:'Gold',extrusion:0.26,width:78,height:23},
        text('A NEW CHAPTER',75,3.4,ivory),
      ]
      break
    case 'Product loop':{
      s.height=1080;s.bg='#162231';s.accent='#8ee4da';s.stage='Turntable';s.camera='Fixed'
      const image=assets[0]
      s.layers=[
        image?item('flyer',image.name,image.src):{...item('cube','Product'),material:'Chrome',turns:1,width:45,height:45},
        text('THE EDIT',9,4,ivory),text('Explore the collection',91,3.5,s.accent),
      ]
      break
    }
    case 'Quote card':
      s.height=1080;s.bg='#12392e';s.accent='#d6e9a3'
      s.layers=[
        text('“',24,18,s.accent,{font:'Georgia',role:'Logo'}),
        text('Make room for\na bigger idea.',50,8.5,ivory,{font:'Georgia'}),
        {...item('bar','Divider'),y:72,width:12,height:0.5,color:s.accent},
        text('YOUR NAME',82,3,s.accent),
      ]
  }
  if(name!=='Product loop')s.layers=magicMotion(s.layers,name==='Event poster'?'Energetic':'Elegant',0.3,s.seconds)
  else s.layers=s.layers.map(l=>({...l,move:'Still'}))
  return projectSchema.parse(s)
}

// Hold animation settings only. Absolute keyframe positions are rebased on paste.
export function copyMotion(l:Item){
  const {move,curve,bezier,recipe,path,exit,exitLength,lettering,letterDuration,backwards,turns}=l
  const keys=l.keys.map(k=>({...k,x:k.x-l.x,y:k.y-l.y,rotation:k.rotation-l.rotation}))
  return {move,curve,bezier,recipe,path,exit,exitLength,lettering,letterDuration,backwards,turns,keys}
}

export function pasteMotion(l:Item,clip:ReturnType<typeof copyMotion>):Item{
  const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
  return {...l,...clip,sourceRange:undefined,
    lettering:l.kind==='text'?clip.lettering:'None',
    move:l.kind!=='text'&&clip.move==='Typewriter'?'Fade':clip.move,
    keys:clip.keys.map(k=>({...k,x:clamp(l.x+k.x,-200,300),y:clamp(l.y+k.y,-200,300),rotation:clamp(l.rotation+k.rotation,-720,720)}))}
}
