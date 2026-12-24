import { adaptBreakdownToDesignDocument } from '../core/design-document'
import { getAssetBlob } from './asset-store'
import { readProject } from './project-store'
import { item, type Item } from './showcase'
import { decode } from './showcase-render'

export type Art = {width:number;height:number;layers:Item[];note?:string}
function raster(c:HTMLCanvasElement){
  if(!c.width||!c.height)throw new Error('Empty image.')
  const src=c.toDataURL('image/webp',0.96)
  if(!src.startsWith('data:image/'))throw new Error('The image is too large for this device.')
  return src
}
export async function readImage(blob:Blob){
  const url=URL.createObjectURL(blob)
  try {
    const img=await decode(url)
    const k=Math.min(1,2560/Math.max(img.naturalWidth,img.naturalHeight))
    const c=document.createElement('canvas')
    c.width=Math.max(1,Math.round(img.naturalWidth*k));c.height=Math.max(1,Math.round(img.naturalHeight*k))
    c.getContext('2d')!.drawImage(img,0,0,c.width,c.height)
    return {src:raster(c),width:c.width,height:c.height}
  } finally { URL.revokeObjectURL(url) }
}
function placed(l:Item,x:number,y:number,width:number,height:number){
  return {...l,x:x+width/2,y:y+height/2,width,height}
}
async function svg(file:File){
  const doc=new DOMParser().parseFromString(await file.text(),'image/svg+xml')
  const root=doc.documentElement
  if(root.localName!=='svg')throw new Error('Invalid SVG.')
  const groups=[...root.children].filter(el=>!['style','defs','metadata','title','desc','clipPath','mask','symbol','linearGradient','radialGradient','filter'].includes(el.localName))
  if(groups.length>80)throw new Error('Group the artwork into at most 80 top-level SVG elements first.')
  const base=await readImage(new Blob([file],{type:'image/svg+xml'}))
  const layers:Item[]=[]
  for(const g of groups){
    const clone=root.cloneNode(false) as Element
    for(const child of root.children)if(child===g||!groups.includes(child))clone.append(child.cloneNode(true))
    const data=await readImage(new Blob([new XMLSerializer().serializeToString(clone)],{type:'image/svg+xml'}))
    layers.push(placed(item('art',g.id||'SVG '+(layers.length+1),data.src),0,0,100,100))
  }
  return {width:base.width,height:base.height,layers}
}
async function psd(file:File,flat:boolean):Promise<Art>{
  const {readPsd}=await import('ag-psd')
  const bytes=await file.arrayBuffer()
  const header=new DataView(bytes)
  if(header.getUint32(14)*header.getUint32(18)>32000000)throw new Error('Reduce the PSD to 32 megapixels first.')
  const p=readPsd(bytes,{skipLayerImageData:flat,skipThumbnail:true})
  const layers:Item[]=[]
  function walk(items:import('ag-psd').Layer[],opacity=1){
    for(const node of items){
      if(node.hidden)continue
      const alpha=opacity*(node.opacity??1)
      if(node.children)walk(node.children,alpha)
      const c=node.canvas
      if(!c?.width||!c.height)continue
      if(layers.length===80)throw new Error('Use a PSD with at most 80 visible layers.')
      const l=item('art',node.name||'PSD layer',raster(c))
      l.opacity=alpha
      layers.push(placed(l,100*(node.left??0)/p.width,100*(node.top??0)/p.height,100*c.width/p.width,100*c.height/p.height))
    }
  }
  if(!flat)walk(p.children??[])
  if(!layers.length && p.canvas)layers.push(placed(item(flat?'flyer':'art',file.name,raster(p.canvas)),0,0,100,100))
  return {width:p.width,height:p.height,layers,note:flat?'Using the PSD composite.':'PSD layers are rasterised. Check masks, blending and adjustment layers.'}
}
async function pdf(file:File):Promise<Art>{
  const pdfjs=await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise
  const layers:Item[]=[]
  let width=0,height=0
  try{
    if(doc.numPages>40)throw new Error('Choose a PDF with up to 40 pages.')
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i)
      const size=page.getViewport({scale:1})
      const viewport=page.getViewport({scale:1920/Math.max(size.width,size.height)})
      const canvas=document.createElement('canvas')
      canvas.width=Math.round(viewport.width);canvas.height=Math.round(viewport.height)
      if(!width){width=canvas.width;height=canvas.height}
      await page.render({canvas,viewport}).promise
      layers.push(placed(item(doc.numPages>1?'flyer':'art',file.name+' · '+i,raster(canvas)),0,0,100,100))
      page.cleanup()
    }
  }finally{await doc.destroy()}
  return {width,height,layers,note:'Each PDF page or compatible Illustrator artboard becomes one picture.'}
}
export async function importArt(file:File,flat:boolean):Promise<Art>{
  if(file.size>100*1024*1024)throw new Error('Choose a file smaller than 100 MB.')
  if(/\.psd$/i.test(file.name))return psd(file,flat)
  if(/\.(pdf|ai)$/i.test(file.name)){
    if(!(await file.slice(0,1024).text()).includes('%PDF-'))throw new Error('Save Illustrator artwork with PDF compatibility enabled.')
    const result=await pdf(file)
    if(flat)result.layers.forEach(l=>l.kind='flyer')
    return result
  }
  if(/\.svg$/i.test(file.name)&&!flat)return svg(file)
  if(/\.(plp|zip)$/i.test(file.name)){
    const {unzipSync}=await import('fflate')
    let total=0,count=0
    const images=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
      if(!/\.(png|jpe?g|webp)$/i.test(f.name))return false
      total+=f.originalSize
      if(++count>40||total>80000000)throw new Error('Archive too large.')
      return true
    }})
    const layers:Item[]=[]
    for(const [name,data] of Object.entries(images)){
      const img=await readImage(new Blob([data.slice().buffer]))
      layers.push(item('flyer',name,img.src))
    }
    if(!layers.length)throw new Error('No embedded pictures found. Export PNG or SVG from the original editor.')
    return {width:1080,height:1350,layers,note:'Imported embedded images as separate flyers. Archive layout is not included.'}
  }
  const data=await readImage(file)
  return {...data,layers:[placed(item(flat?'flyer':'art',file.name,data.src),0,0,100,100)]}
}

export async function fromDesign(id:string):Promise<Art>{
  const project=readProject(id)
  if(!project?.breakdown)throw new Error('Design could not be loaded.')
  const doc=adaptBreakdownToDesignDocument(project.breakdown,{id,provider:'spyda-editor'})
  const layers:Item[]=[]
  let skipped=0
  for(const o of [...doc.objects].sort((a,b)=>a.zIndex-b.zIndex)){
    const b=o.transform.bounds
    if(o.status.removed||!o.status.visible||!b)continue
    const ref=o.content.assetRef
    const asset=ref?.startsWith('asset:')?await getAssetBlob(ref.slice(6)):null
    let l:Item
    if(asset)l=item('art',o.name,(await readImage(asset)).src)
    else if(o.kind==='text'||o.kind==='action'){l=item('text',o.name);l.text=o.content.text||o.name}
    else if(o.kind==='background'||o.kind==='shape')l=item(o.geometry?.type==='ellipse'?'circle':'bar',o.name)
    else if(o.id==='flat-flyer'&&project.referencePreview)l=item('art',o.name,(await readImage(await (await fetch(project.referencePreview)).blob())).src)
    else {skipped++;continue}
    l.color=/^#[0-9a-f]{6}$/i.test(o.style.fill||'')?o.style.fill!:'#ffffff'
    l.opacity=o.transform.opacity??1;l.rotation=o.transform.rotation??0
    layers.push(placed(l,b.x,b.y,b.width,b.height))
  }
  return {width:doc.canvas.width||1080,height:doc.canvas.height||1350,layers,note:'Check fonts and shapes after import. '+skipped+' unsupported layers skipped.'}
}

export function demo(){
  return ['RHYTHM','FORM','FIELD','ORBIT','CHROMA'].map((name,i)=>{
    const c=document.createElement('canvas');c.width=720;c.height=900
    const x=c.getContext('2d')!
    const hue=[19,252,145,322,206][i]
    x.fillStyle='hsl('+hue+' 85% 64%)';x.fillRect(0,0,720,900)
    x.fillStyle='#111421';x.font='bold 22px monospace';x.fillText('SPYDA    /    POSTER SERIES                                  0'+(i+1),35,52,650)
    x.save();x.translate(360,425);x.rotate(0.55*i-0.45)
    for(let j=0;j<24;j++){
      x.rotate(0.1+i*0.004);x.strokeStyle=j%3?'#171522':'#fffeee';x.lineWidth=6
      x.beginPath();x.ellipse(0,0,310-j*4,70+j*3,0,0,Math.PI*2);x.stroke()
    }
    x.restore();x.font='900 128px Arial';x.fillText(name,30,858,660)
    return item('flyer',name,raster(c))
  })
}
