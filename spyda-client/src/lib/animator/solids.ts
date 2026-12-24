import { Color, BoxGeometry, Mesh, MeshPhysicalMaterial, PMREMGenerator, SphereGeometry, TorusKnotGeometry, Vector3, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js'
import { FontLoader, type FontData } from 'three/examples/jsm/loaders/FontLoader.js'
import anton from './anton.json'
import { motion, type Item, type Reel } from '../showcase'

const font = new FontLoader().parse({...anton,original_font_information:{}} as unknown as FontData)
export const isSolid = (l:Item) => ['title3d','cube','sphere','knot'].includes(l.kind)

// Adapted from Galbe's physical material presets. See animator-notices.txt.
const finishes = {
  Clay:   {color:'#d9d4cc', metalness:0, roughness:0.92, clearcoat:0},
  Chrome: {color:'#f4f4f6', metalness:1, roughness:0.04, clearcoat:0},
  Gold:   {color:'#f6cf7c', metalness:1, roughness:0.16, clearcoat:0},
  Copper: {color:'#df865c', metalness:0.92, roughness:0.22, clearcoat:0.1},
  Pearl:  {color:'#ebedff', metalness:0.16, roughness:0.25, clearcoat:1},
  Night:  {color:'#22242f', metalness:0.6, roughness:0.32, clearcoat:0.8},
}

function geometry(l:Item) {
  switch(l.kind) {
    case 'sphere': return new SphereGeometry(0.5,48,32)
    case 'knot': return new TorusKnotGeometry(0.35,0.11,128,20)
    case 'cube': return new BoxGeometry(1,1,1)
    default: return new TextGeometry(l.text.trim().slice(0,80)||' ',{
      font, size:1, depth:l.extrusion, curveSegments:5,
      bevelEnabled:true, bevelSize:0.008, bevelThickness:0.008, bevelSegments:2,
    })
  }
}

function createMesh(l:Item) {
  const shape=geometry(l)
  shape.center()
  shape.computeBoundingBox()
  const size=shape.boundingBox!.getSize(new Vector3())
  const mesh=new Mesh(shape,new MeshPhysicalMaterial({transparent:true}))
  return {mesh,size,key:signature(l)}
}
const signature=(l:Item)=>l.kind==='title3d'?JSON.stringify([l.kind,l.text,l.extrusion]):l.kind

export class Solids {
  private meshes=new Map<string,ReturnType<typeof createMesh>>()
  private environment?:WebGLRenderTarget
  prepare(scene:Scene,renderer:WebGLRenderer,items:Item[]) {
    for(const [id,{mesh,key}] of this.meshes){
      if(items.some(l=>l.id===id&&signature(l)===key))continue
      scene.remove(mesh)
      mesh.geometry.dispose()
      mesh.material.dispose()
      this.meshes.delete(id)
    }
    if(!items.length)return
    if(!this.environment){
      const room=new RoomEnvironment()
      const generator=new PMREMGenerator(renderer)
      try{this.environment=generator.fromScene(room,0.04)}
      finally{room.dispose();generator.dispose()}
    }
    for(const l of items){
      if(this.meshes.has(l.id))continue
      const entry=createMesh(l)
      entry.mesh.material.envMap=this.environment.texture
      this.meshes.set(l.id,entry)
      scene.add(entry.mesh)
    }
  }
  draw(s:Reel,t:number,aspect:number,tilt:number){
    for(const {mesh} of this.meshes.values())mesh.visible=false
    for(const l of s.layers){
      const entry=this.meshes.get(l.id)
      if(!entry||l.hidden)continue
      const {mesh,size}=entry
      const p=motion(l,t,s.seconds)
      if(!p.opacity||!size.y||!size.x||!p.scale)continue
      mesh.visible=true
      const m=mesh.material,finish=finishes[l.material]
      m.color.set(finish.color).multiply(new Color(l.color))
      m.metalness=finish.metalness
      m.roughness=finish.roughness
      if(m.clearcoat!==finish.clearcoat){m.clearcoat=finish.clearcoat;m.needsUpdate=true}
      m.opacity=p.opacity
      mesh.position.set((p.x-50)*aspect/100,(50-p.y)/100,0.12)
      const scale=p.scale*Math.min(l.width*aspect/size.x,l.height/size.y)/100
      mesh.scale.set(scale*p.flip,scale,scale)
      mesh.rotation.set(tilt*Math.PI/180,(l.yaw/180+2*t*l.turns)*Math.PI,-p.rotation*Math.PI/180,'YXZ')
    }
  }
  dispose(){
    for(const {mesh} of this.meshes.values()){mesh.geometry.dispose();mesh.material.dispose()}
    this.meshes.clear()
    this.environment?.dispose()
  }
}
