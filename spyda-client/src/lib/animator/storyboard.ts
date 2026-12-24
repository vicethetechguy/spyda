import type { Reel, Scene } from '../showcase'
import { ShowcaseRenderer } from '../showcase-render'

export function capture(s:Reel,existing?:Scene):Scene{
  const {scenes,audio,...frame}=s
  return {...frame,name:existing?.name??'Scene '+(scenes.length+1),id:existing?.id??crypto.randomUUID(),
    join:existing?.join??'Dissolve',overlap:existing?.overlap??0.5}
}
export function openScene(s:Reel,scene:Scene):Reel{
  const {join,overlap,...frame}=scene
  return {...frame,name:s.name,id:s.id,width:s.width,height:s.height,fps:s.fps,gifSize:s.gifSize,
    volume:s.volume,audio:s.audio,scenes:s.scenes}
}
export function schedule(s:Reel){
  let length=0
  const clips=s.scenes.map((scene,i)=>{
    const overlap=i===0||scene.join==='Cut'?0:Math.min(scene.overlap,scene.seconds/2,s.scenes[i-1].seconds/2)
    const start=length-overlap
    length=start+scene.seconds
    return {project:openScene(s,scene),start,overlap,join:scene.join}
  })
  return {clips,length}
}
export function sequenceTracks(s:Reel){
  const {clips,length}=schedule(s)
  return clips.flatMap(({project,start})=>project.tracks.map(track=>({...track,
    start:(start+track.start*project.seconds)/length,end:(start+track.end*project.seconds)/length})))
}

// Render into separate surfaces so the incoming frame cannot clear its predecessor.
export class Storyboard {
  private renderers:ShowcaseRenderer[]=[]
  private surfaces:CanvasRenderingContext2D[]=[]
  private clips:ReturnType<typeof schedule>['clips']=[]
  async prepare(s:Reel){
    this.clips=schedule(s).clips
    for(const clip of this.clips){
      const renderer=new ShowcaseRenderer()
      this.renderers.push(renderer)
      await renderer.prepare(clip.project)
    }
  }
  draw(ctx:CanvasRenderingContext2D,w:number,h:number,_s:Reel,time:number){
    const i=Math.max(0,this.clips.findLastIndex(c=>c.start<=time))
    const {start,overlap,join}=this.clips[i]
    const draw=(index:number,slot:number)=>{
      const surface=this.surfaces[slot]??=document.createElement('canvas').getContext('2d')!
      if(surface.canvas.width!==w||surface.canvas.height!==h){surface.canvas.width=w;surface.canvas.height=h}
      const clip=this.clips[index]
      this.renderers[index].draw(surface,w,h,clip.project,Math.max(0,Math.min(clip.project.seconds,time-clip.start)))
      return surface.canvas
    }
    const incoming=draw(i,0)
    if(!overlap||time>=start+overlap){ctx.drawImage(incoming,0,0);return}
    const outgoing=draw(i-1,1)
    const f=(time-start)/overlap
    const u=f*f*(3-2*f)
    ctx.save()
    if(join==='Push left'||join==='Push right'){
      const sign=join==='Push left'?1:-1
      const x=Math.round(w*u)*sign
      ctx.drawImage(outgoing,-x,0)
      ctx.drawImage(incoming,sign*w-x,0)
    }else if(join==='Dip to black'){
      ctx.fillStyle='black';ctx.fillRect(0,0,w,h)
      ctx.globalAlpha=Math.abs(1-u*2)
      ctx.drawImage(u<0.5?outgoing:incoming,0,0)
    }else{
      ctx.drawImage(outgoing,0,0)
      if(join==='Wipe'){ctx.beginPath();ctx.rect(0,0,w*u,h);ctx.clip()}
      else ctx.globalAlpha=u
      ctx.drawImage(incoming,0,0)
    }
    ctx.restore()
  }
  dispose(){
    this.renderers.forEach(r=>r.dispose())
    this.renderers=[];this.surfaces=[];this.clips=[]
  }
}
