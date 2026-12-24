import type { Reel } from '../showcase'

type Context=CanvasRenderingContext2D
export class Cinema {
  private buffer?:Context
  private surface(w:number,h:number){
    const c=this.buffer??=document.createElement('canvas').getContext('2d')!
    if(c.canvas.width!==w||c.canvas.height!==h){c.canvas.width=w;c.canvas.height=h}
    c.clearRect(0,0,w,h)
    return c
  }

  draw(c:Context,w:number,h:number,s:Reel,seconds:number,paint:(ctx:Context,time:number)=>void,transparent=false){
    if(!s.shutter)paint(c,seconds)
    else {
      // Four subframes in the exposure interval, independent of playback speed.
      const frame=this.surface(w,h)
      c.save()
      if(transparent){
        c.clearRect(0,0,w,h)
        c.globalCompositeOperation='lighter'
      }
      for(let i=0;i<4;i++){
        paint(frame,Math.max(0,seconds-(3-i)*s.shutter/(3*s.fps)))
        c.globalAlpha=transparent?0.25:1/(i+1)
        c.drawImage(frame.canvas,0,0)
      }
      c.restore()
    }
    if(!s.glow&&!s.defocus)return
    const unit=Math.min(w,h)
    if(s.defocus){
      const blur=this.surface(w,h)
      blur.save()
      blur.filter='blur('+unit*s.defocus*0.018+'px)'
      blur.drawImage(c.canvas,0,0)
      blur.filter='none'
      const mask=blur.createLinearGradient(0,0,0,h)
      const limit=(v:number)=>Math.max(0,Math.min(1,v))
      mask.addColorStop(limit(s.focus-0.33),'black')
      mask.addColorStop(limit(s.focus-0.08),'transparent')
      mask.addColorStop(limit(s.focus+0.08),'transparent')
      mask.addColorStop(limit(s.focus+0.33),'black')
      blur.globalCompositeOperation='destination-in'
      blur.fillStyle=mask
      blur.fillRect(0,0,w,h)
      blur.restore()
      c.drawImage(blur.canvas,0,0)
    }
    if(s.glow){
      const light=this.surface(w,h)
      light.save()
      light.filter='contrast(180%) brightness(75%) blur('+unit*0.018+'px)'
      light.drawImage(c.canvas,0,0)
      light.restore()
      c.save()
      c.globalCompositeOperation='screen'
      c.globalAlpha=s.glow
      c.drawImage(light.canvas,0,0)
      c.restore()
    }
  }
}
