import { Cinema } from './animator/cinema'
import { layerFrames } from './animator/hierarchy'
import { Solids, isSolid } from './animator/solids'
import { drawAnimatedText } from './animator/motionity'
import { AmbientLight, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, Texture, Vector3, WebGLRenderer } from 'three'
import { cameraAt, ease, motion, placement, type Reel } from './showcase'

type Ctx = CanvasRenderingContext2D
const TAU = 2*Math.PI
function photo(c:Ctx,img:HTMLImageElement,w:number,h:number){
  const k=Math.max(w/img.naturalWidth,h/img.naturalHeight)
  c.drawImage(img,(w-img.naturalWidth*k)/2,(h-img.naturalHeight*k)/2,img.naturalWidth*k,img.naturalHeight*k)
}
export async function decode(src:string){
  const img=new Image()
  img.src=src
  await img.decode()
  return img
}

export class ShowcaseRenderer {
  private images = new Map<string,HTMLImageElement>()
  private cards = new Map<string,Mesh<PlaneGeometry,MeshStandardMaterial>>()
  private scene = new Scene()
  private camera = new PerspectiveCamera(38,1,0.01,100)
  private light = new DirectionalLight(0xffffff,2.2)
  private gl?: WebGLRenderer
  private generation=0
  private software=false
  private solids=new Solids()
  private fill=new AmbientLight(0xffffff,1.65)
  private rim=new DirectionalLight()
  get reduced(){return this.software||!!this.gl?.getContext().isContextLost()}
  private transparent:boolean
  constructor(transparent=false){
    this.transparent=transparent
    this.rim.position.set(-2,2,-2)
    this.scene.add(this.fill,this.light,this.rim)
  }
  async prepare(s:Reel){
    const token=++this.generation
    const urls=new Set([this.transparent?'':s.photo,s.logo,...s.layers.map(l=>l.src)].filter(Boolean))
    const images=new Map<string,HTMLImageElement>()
    for(const url of urls){
      images.set(url,this.images.get(url)??await decode(url))
      if(token!==this.generation)return
    }
    this.images=images
    const flyers=s.layers.filter(l=>l.kind==='flyer')
    for(const [id,m] of this.cards)if(!flyers.some(l=>l.id===id && images.get(l.src)===m.material.map?.image)){
      this.scene.remove(m);m.material.map?.dispose();m.material.dispose();m.geometry.dispose();this.cards.delete(id)
    }
    const solids=s.layers.filter(isSolid)
    if((flyers.length||solids.length) && !this.gl && !this.software){
      try{this.gl=new WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true})}
      catch{this.software=true}
    }
    if(this.gl)this.solids.prepare(this.scene,this.gl,solids)
    for(const l of flyers){
      if(this.cards.has(l.id))continue
      const img=images.get(l.src)!
      const tex=new Texture(img)
      tex.colorSpace=SRGBColorSpace
      tex.needsUpdate=true
      tex.anisotropy=Math.min(8,this.gl?.capabilities.getMaxAnisotropy()??1)
      const m=new Mesh(new PlaneGeometry(img.naturalWidth/img.naturalHeight,1),
        new MeshStandardMaterial({map:tex,side:DoubleSide,transparent:true,alphaTest:0.01}))
      this.cards.set(l.id,m);this.scene.add(m)
    }
  }
  dispose(){
    this.generation++
    for(const m of this.cards.values()){m.material.map?.dispose();m.material.dispose();m.geometry.dispose()}
    this.solids.dispose();this.cards.clear();this.images.clear();this.gl?.dispose();this.gl=undefined
  }
  private cinema=new Cinema()
  draw(c:Ctx,w:number,h:number,s:Reel,seconds:number){
    this.cinema.draw(c,w,h,s,seconds,(ctx,at)=>this.paint(ctx,w,h,s,at),this.transparent)
  }
  private paint(c:Ctx,w:number,h:number,s:Reel,seconds:number){
    const t=seconds/s.seconds,phase=TAU*t,a=w/h,unit=Math.min(w,h)
    c.save()
    if(this.transparent)c.clearRect(0,0,w,h)
    else{
    c.fillStyle=s.bg;c.fillRect(0,0,w,h)
    const bg=this.images.get(s.photo)
    if(bg)photo(c,bg,w,h)
    else{
      const glow=c.createRadialGradient(w*0.52,h*0.38,0,w*0.52,h*0.38,h*0.83)
      glow.addColorStop(0,s.accent+'48');glow.addColorStop(1,s.accent+'00')
      c.fillStyle=glow;c.fillRect(0,0,w,h)
    }
    if(s.effect==='Grid'){
      c.strokeStyle=s.accent+'33';c.lineWidth=unit/900;c.beginPath()
      for(let i=0;i<30;i++){c.moveTo(i*w/24,0);c.lineTo(i*w/24,h);c.moveTo(0,i*h/24);c.lineTo(w,i*h/24)}
      c.stroke()
    }
    }
    const flyers=s.layers.filter(l=>l.kind==='flyer'&&!l.hidden)
    if(flyers.length||s.layers.some(isSolid)){
      const gl=this.gl
      if(gl&&(gl.domElement.width!==w||gl.domElement.height!==h))gl.setSize(w,h,false)
      const camera=this.camera
      const view=cameraAt(s,t)
      camera.aspect=a;camera.zoom=view.zoom;camera.updateProjectionMatrix()
      const wave=Math.sin(phase),pulse=1-Math.cos(phase)
      camera.position.set(s.camera==='Arc'?0.55*wave:s.camera==='Drift'?0.19*wave:0,
        s.camera==='Crane'?0.36*wave:s.camera==='Drift'?pulse*0.09:0,1.5-(s.camera==='Dolly'?pulse*0.17:0))
      camera.lookAt(0,0,-0.15)
      camera.position.x+=view.pan*a
      camera.position.y+=view.lift
      camera.rotateZ(view.roll*Math.PI/180)
      this.fill.intensity=s.fillLight
      this.rim.intensity=s.rimLight
      this.rim.color.set(s.accent)
      this.solids.draw(s,t,a,view.tilt)
      if(s.camera==='Roll')camera.rotateZ(wave*0.14)
      camera.updateMatrixWorld()
      this.light.intensity=s.light
      this.light.position.set(2*wave,1,3)
      for(const m of this.cards.values())m.visible=false
      flyers.forEach((l,i)=>{
        const m=this.cards.get(l.id)
        if(!m)return
        const p=motion(l,t,s.seconds),v=placement(s,i,flyers.length,t)
        const k=Math.min(0.7,0.76*a/m.geometry.parameters.width)*p.scale
        m.visible=p.opacity*v.alpha>0.001
        m.position.set(v.x+(p.x-50)*a/100,v.y-(p.y-50)/100,v.z)
        m.rotation.set(view.tilt*TAU/360,v.yaw,v.roll-p.rotation*TAU/360,'YXZ')
        m.scale.set(k*p.flip,k,1)
        m.material.opacity=p.opacity*v.alpha
        m.material.roughness=s.finish==='Gloss'?0.27:0.86
        const rear=new Vector3(0,0,1).applyQuaternion(m.quaternion).dot(camera.position.clone().sub(m.position))<0
        const plain=rear&&s.back!=='Artwork'
        m.material.color.set(plain?'#000000':'#ffffff')
        m.material.emissive.set(plain?(s.back==='Paper'?'#f5f3ec':s.accent):s.finish==='Neon'?s.accent:'#000000').multiplyScalar(plain?1:0.12)
      })
      if(!gl || gl.getContext().isContextLost()){
        // Approximate perspective with a projected local basis on devices without WebGL.
        const sorted=[...this.cards.values()].filter(m=>m.visible).sort((a,b)=>b.position.distanceTo(camera.position)-a.position.distanceTo(camera.position))
        for(const m of sorted){
          m.updateMatrixWorld()
          const point=(x:number,y:number)=>{
            const p=new Vector3(x,y,0).applyMatrix4(m.matrixWorld).project(camera)
            return {x:(1+p.x)*w/2,y:(1-p.y)*h/2}
          }
          const mid=point(0,0),right=point(m.geometry.parameters.width/2,0),down=point(0,-0.5)
          c.save()
          c.globalAlpha=m.material.opacity
          c.transform(right.x-mid.x,right.y-mid.y,down.x-mid.x,down.y-mid.y,mid.x,mid.y)
          if(m.material.color.r===0){
            c.fillStyle='#'+m.material.emissive.getHexString()
            c.fillRect(-1,-1,2,2)
          }else c.drawImage(m.material.map!.image as HTMLImageElement,-1,-1,2,2)
          c.restore()
        }
      }else{
      gl.render(this.scene,camera)
      c.save();c.shadowColor=s.finish==='Neon'?s.accent:'#00000099'
      c.shadowBlur=unit*0.035;c.shadowOffsetY=unit*0.018;c.drawImage(gl.domElement,0,0,w,h);c.restore()
      }
    }
    const resolve=layerFrames(s,t)
    for(const l of s.layers){
      if(l.kind==='group'||l.kind==='flyer'||l.hidden||(isSolid(l)&&!this.reduced))continue
      const p=resolve(l)
      if(!p.opacity || !p.scale)continue
      const width=l.width*w/100,height=l.height*h/100
      c.save();c.translate(p.x*w/100,p.y*h/100);c.rotate(p.rotation*TAU/360);c.scale(p.scale*p.flip,p.scale);c.globalAlpha=p.opacity
      if(s.shadow){c.shadowBlur=unit*0.025;c.shadowOffsetY=unit*0.012;c.shadowColor='rgba(0,0,0,'+s.shadow+')'}
      c.fillStyle=l.color
      const img=this.images.get(l.src)
      if(img)c.drawImage(img,-width/2,-height/2,width,height)
      else if(l.kind==='text'||l.kind==='title3d'){
        c.textAlign='center';c.textBaseline='middle';c.font='700 '+height+'px '+l.font
        const lines=p.text.split('\n')
        const [origin,end]=l.sourceRange??[l.start,l.end]
        const duration=Math.min(l.letterDuration,(end-origin)*s.seconds)
        const progress=(seconds-origin*s.seconds)/duration
        if(l.lettering!=='None'&&progress<1){
          drawAnimatedText(c,lines,width,height,l.lettering,l.backwards,progress,duration*1000,u=>ease(u,l.curve,l.bezier))
        }else lines.forEach((line,i)=>c.fillText(line,0,(i-(lines.length-1)/2)*height*1.1,width))
      }else if(l.kind==='circle'||l.kind==='sphere'||l.kind==='knot'){c.beginPath();c.ellipse(0,0,width/2,height/2,0,0,TAU);c.fill()}
      else if(l.kind==='star'){
        c.beginPath()
        for(let i=0;i<10;i++){const r=i%2?0.22:0.5;c.lineTo(Math.sin(i*TAU/10)*width*r,-Math.cos(i*TAU/10)*height*r)}
        c.closePath();c.fill()
      }else c.fillRect(-width/2,-height/2,width,height)
      c.restore()
    }
    if(s.effect==='Snow'||s.effect==='Sparks'){
      c.fillStyle=s.effect==='Snow'?'#ffffff':s.accent
      for(let i=1;i<=s.particles;i++){
        c.globalAlpha=0.3+0.25*Math.sin(phase+i)
        c.beginPath();c.arc(w*((i*0.618+0.03*Math.sin(i+phase))%1),h*((i*0.347+(s.effect==='Snow'?t:1-t))%1),unit*(1+i%4)/1200,0,TAU);c.fill()
      }
      c.globalAlpha=1
    }
    if(!this.transparent&&s.effect==='Vignette'){
      const v=c.createRadialGradient(w/2,h/2,0,w/2,h/2,Math.hypot(w,h)/2)
      v.addColorStop(0.35,'#00000000');v.addColorStop(1,'#000000bb');c.fillStyle=v;c.fillRect(0,0,w,h)
    }
    const logo=this.images.get(s.logo)
    if(logo){const z=Math.min(w*0.18/logo.width,h*0.09/logo.height);c.drawImage(logo,0.05*w,0.05*h,logo.width*z,logo.height*z)}
    for(const [i,line] of [s.handle,s.pill].entries()){
      if(!line)continue
      c.font='600 '+unit*0.026+'px Arial';c.textBaseline='middle';c.textAlign='center'
      const width=Math.min(c.measureText(line).width+unit*0.05,w*0.425),x=i?w*0.95-width:w*0.05,y=h-unit*0.08
      c.fillStyle=i?s.accent:'#10141ce6';c.beginPath();c.roundRect(x,y-unit*0.032,width,unit*0.064,unit*0.032);c.fill()
      c.fillStyle=i?'#10141c':'#ffffff';c.fillText(line,x+width/2,y,width-unit*0.04)
    }
    c.restore()
  }
}
