import type { DesignObject, PercentBox } from '../core/design-document'
import { overlap, type LayerHint, type LayerMode, type ProModel } from '../core/layer-plan'
import { makeLayer, newLayerId } from './editor-objects'
import { loadDrawable, encodeCanvas } from './image-4k'
import { runMagicLayers, type MagicLayersOptions } from './magic-layers'
import { spydaRequestHeaders } from './spyda-api'
import { deleteAsset, putAsset } from './asset-store'

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1,Math.round(w))
  c.height = Math.max(1,Math.round(h))
  return c
}
async function request(body: Record<string,unknown>) {
  const response = await fetch('/api/analyze', { method:'POST', body:JSON.stringify(body),
    headers:{ 'Content-Type':'application/json', ...await spydaRequestHeaders({ openai:'',groq:'' }) } })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data?.ok) throw new Error(data?.error || 'Could not contact the layer service.')
  return data
}

export function localBox(b: PercentBox, frame: PercentBox): PercentBox {
  return { x:100*(b.x-frame.x)/frame.width, y:100*(b.y-frame.y)/frame.height,
    width:100*b.width/frame.width, height:100*b.height/frame.height }
}

export function difference(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  const errors = new Uint8Array(a.length/4)
  let count = 0
  for (let i=0;i<a.length;i+=4) {
    const delta = Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]),Math.abs(a[i+3]-b[i+3]))
    if (delta > 32) { errors[i/4] = 1; count++ }
  }
  return { errors, percent:100*count/errors.length }
}

type Part = { layer: DesignObject; box: PercentBox; image: HTMLCanvasElement; issue?: string }

// Search adjacent pixel positions only on damaged, non-overlapping cut-outs.
// Score against the actual background and require fewer errors AND lower total residual.
export function bestOffset(scores: { dx:number; dy:number; count:number; residual:number }[]) {
  const base = scores[0]
  return scores.slice(1).reduce((best,s) =>
    s.count < best.count && s.count <= base.count*0.85 && s.residual < best.residual ? s : best,base)
}

function retryAlignment(original:HTMLCanvasElement,parts:Part[],frame:PercentBox) {
  let moved = 0
  const w = original.width, h = original.height
  const reference = original.getContext('2d')!
  for (const p of parts.slice(1).filter(p => p.issue==='Visible differences' && p.layer.kind!=='text').slice(0,12)) {
    const {box} = p
    const expanded = {x:box.x-200/w,y:box.y-200/h,width:box.width+400/w,height:box.height+400/h}
    if (parts.slice(1).some(other => other!==p && overlap(expanded,other.box)>0)) continue
    const x=box.x*w/100, y=box.y*h/100, width=box.width*w/100, height=box.height*h/100
    if (x<2 || y<2 || x+width>w-2 || y+height>h-2 || width*height>400000) continue
    const left=Math.floor(x)-2, top=Math.floor(y)-2
    const c=canvas(Math.ceil(width)+5,Math.ceil(height)+5)
    const ctx=c.getContext('2d',{willReadFrequently:true})!
    const target=reference.getImageData(left,top,c.width,c.height).data
    const scores = [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[1,1],[-1,1]].map(([dx,dy])=>{
      ctx.clearRect(0,0,c.width,c.height)
      ctx.drawImage(parts[0].image,-left,-top)
      ctx.drawImage(p.image,x-left+dx,y-top+dy,width,height)
      const pixels=ctx.getImageData(0,0,c.width,c.height).data
      const diff=difference(target,pixels)
      let residual=0
      for (let i=0;i<pixels.length;i++) residual+=Math.abs(pixels[i]-target[i])
      return {dx,dy,count:diff.errors.length*diff.percent/100,residual}
    })
    const {dx,dy}=bestOffset(scores)
    if (!dx && !dy) continue
    box.x+=100*dx/w
    box.y+=100*dy/h
    const bounds=p.layer.transform.bounds!
    bounds.x+=frame.width*dx/w
    bounds.y+=frame.height*dy/h
    p.layer.source.evidence.push('alignment-rechecked')
    moved++
  }
  return moved
}
export function compose(base: HTMLCanvasElement, parts: Part[], hidden = new Set<string>()) {
  const out = canvas(base.width,base.height)
  const ctx = out.getContext('2d')!
  for (const {layer,box,image} of parts) if (!hidden.has(layer.id)) {
    ctx.drawImage(image,box.x*out.width/100,box.y*out.height/100,box.width*out.width/100,box.height*out.height/100)
  }
  return out
}

function measure(original: HTMLCanvasElement, parts: Part[]) {
  const {width:w,height:h} = original
  const merged = compose(original,parts)
  const a = original.getContext('2d')!.getImageData(0,0,w,h)
  const b = merged.getContext('2d')!.getImageData(0,0,w,h)
  const {errors,percent} = difference(a.data,b.data)
  for (const p of parts.slice(1)) {
    const box = p.box
    let changed = 0, seen = 0
    for (let y=Math.max(0,Math.floor(box.y*h/100));y<Math.min(h,(box.y+box.height)*h/100);y++)
      for (let x=Math.max(0,Math.floor(box.x*w/100));x<Math.min(w,(box.x+box.width)*w/100);x++) {
        changed += errors[y*w+x]; seen++
      }
    if (changed > seen*0.08) p.issue = 'Visible differences'
    else if ((p.layer.source.confidence ?? 0) < 0.7) p.issue = 'Check edges or text'
    else p.issue = undefined
  }
  for (let i=0;i<errors.length;i++) {
    if (errors[i]) { b.data[4*i]=255; b.data[4*i+1]=48; b.data[4*i+2]=99; b.data[4*i+3]=255 }
    else for (let j=0;j<3;j++) b.data[i*4+j] *= 0.38
  }
  merged.getContext('2d')!.putImageData(b,0,0)
  return {percent, heat:merged}
}

type Input = Omit<MagicLayersOptions,'saveAsset'> & { mode: LayerMode; model?: ProModel }
export type Review = Awaited<ReturnType<typeof previewLayers>>

/**
 * A paid map whose local cut-outs then failed. Trying the same picture and
 * mode again uses it instead of paying twice; a finished split clears it.
 */
let unusedPlan: { key: string; data: { layers: LayerHint[]; providers: string[]; billing?: { creditsCharged: number; walletBalance: number } } } | null = null

export async function previewLayers(input: Input) {
  const {source,frame,mode} = input
  const w = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const h = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  const scale = Math.min(1,1536/Math.max(w,h))
  const original = canvas(w*scale,h*scale)
  original.getContext('2d')!.drawImage(source,0,0,original.width,original.height)
  const assets = new Map<string,Blob>()
  let hints: LayerHint[] = [], providers: string[] = [], credits = 0
  const warnings: string[] = []
  if (mode !== 'standard') {
    const model = input.model ?? 'auto'
    input.onProgress?.(mode === 'ultra' ? 'Comparing independent Claude and GPT maps' :
      model === 'auto' ? 'Mapping with one available model' : 'Mapping with '+(model==='claude'?'Claude':'GPT'),0.02)
    const base64Image = original.toDataURL('image/jpeg',0.85)
    const key = [mode,mode==='pro'?model:'',base64Image].join('|')
    if (unusedPlan?.key !== key) {
      const data = await request({action:'magic-plan',mode,model:mode==='pro'?model:undefined,base64Image})
      unusedPlan = {key,data}
      if (data.billing) window.dispatchEvent(new CustomEvent('spyda:wallet',{detail:{balance:data.billing.walletBalance}}))
    }
    const {data} = unusedPlan!
    credits = data.billing?.creditsCharged ?? 0
    hints = data.layers
    providers = data.providers
    if (!hints.length || (mode==='ultra' && !(providers.includes('Claude') && providers.includes('GPT'))) ||
        (mode==='pro' && (providers.length!==1 || (model!=='auto' && providers[0].toLowerCase()!==model)))) {
      throw new Error('The requested models did not return a complete result. Retry or choose another mode.')
    }
  }
  const suggested = hints.map((hint,index) => {
    const layer = makeLayer(input.document, hint.kind==='text' ? 'text' : 'image', {
      name:hint.name, text:hint.text, bounds:hint.box, zIndex:index,
    })
    layer.kind = hint.kind
    return layer
  })
  const analysed = suggested.length ? suggested : input.analysed
  const result = await runMagicLayers({ ...input, analysed, retryOutlines:mode==='ultra',
    onProgress:(label,f) => input.onProgress?.(label,0.08+0.82*f),
    saveAsset:async blob => { const id = newLayerId(); assets.set(id,blob); return id } })
  warnings.push(...result.warnings)
  input.onProgress?.('Rebuilding the picture and comparing pixels',0.94)
  const parts: Part[] = []
  for (const layer of result.objects) {
    const box = localBox(layer.transform.bounds!,frame)
    const image = canvas(box.width*original.width/100,box.height*original.height/100)
    const decoded = await loadDrawable(assets.get(layer.content.assetRef!.slice(6))!)
    image.getContext('2d')!.drawImage(decoded,0,0,image.width,image.height)
    if ('close' in decoded) decoded.close()
    parts.push({layer,box,image})
  }
  const missing: string[] = []
  const conflicts = new Map<string,string>()
  for (const hint of hints) {
    const match = parts.slice(1).filter(p => p.layer.kind === hint.kind)
      .sort((a,b) => overlap(b.box,hint.box)-overlap(a.box,hint.box))[0]
    if (!match || overlap(match.box,hint.box)<0.2) missing.push(hint.name)
    else {
      if (hint.agreed) match.layer.source.evidence.push('claude-gpt-overlap')
      if (hint.verified) match.layer.source.evidence.push('region-rechecked')
      if (hint.single) conflicts.set(match.layer.id,'One model detected this · check layer')
      if (hint.conflict) conflicts.set(match.layer.id,'Models disagree · check '+(hint.kind==='text' ? 'wording' : 'object type'))
    }
  }
  if (missing.length) warnings.push('Check for unseparated elements including '+missing.slice(0,5).join(', ')+'.')
  const initial = measure(original,parts)
  const moved = mode==='ultra' ? retryAlignment(original,parts,frame) : 0
  unusedPlan = null
  return { original, parts, assets, warnings, providers, credits, conflicts, moved, ...(moved ? measure(original,parts) : initial) }
}

export async function saveReview(review: Review, apply: () => void) {
  const saved: string[] = []
  try {
    for (const [id,blob] of review.assets) { await putAsset(blob,id); saved.push(id) }
    apply()
  } catch (error) {
    await Promise.allSettled(saved.map(deleteAsset))
    throw error
  }
}

// Only replace covered areas. Keep the original high-resolution background everywhere else.
export async function repairReview(review: Review): Promise<Review> {
  const {original,parts} = review
  const foreground = compose(original,parts.slice(1))
  const mask = canvas(1024,1024)
  const ctx = mask.getContext('2d')!
  ctx.fillRect(0,0,1024,1024)
  ctx.globalCompositeOperation = 'destination-out'
  ctx.drawImage(foreground,0,0,1024,1024)
  const pixels = ctx.getImageData(0,0,1024,1024)
  for (let i=3;i<pixels.data.length;i+=4) pixels.data[i] = pixels.data[i] < 220 ? 0 : 255
  ctx.putImageData(pixels,0,0)
  const square = canvas(1024,1024)
  square.getContext('2d')!.drawImage(parts[0].image,0,0,1024,1024)
  const data = await request({ action:'magic-repair', mask:mask.toDataURL(), base64Image:square.toDataURL('image/jpeg',0.9) })
  window.dispatchEvent(new CustomEvent('spyda:wallet',{detail:{balance:data.billing.walletBalance}}))
  const patch = await loadDrawable(await (await fetch(data.image)).blob())
  const pc = square.getContext('2d')!
  pc.drawImage(patch,0,0,1024,1024)
  if ('close' in patch) patch.close()
  pc.globalCompositeOperation = 'destination-out'
  pc.drawImage(mask,0,0)
  const id = parts[0].layer.content.assetRef!.slice(6)
  const base = await loadDrawable(review.assets.get(id)!)
  const full = canvas(base.width,base.height)
  const c = full.getContext('2d')!
  c.drawImage(base,0,0)
  if ('close' in base) base.close()
  c.drawImage(square,0,0,full.width,full.height)
  const assets = new Map(review.assets)
  assets.set(id,await encodeCanvas(full,true))
  const image = canvas(original.width,original.height)
  image.getContext('2d')!.drawImage(full,0,0,image.width,image.height)
  const updated = parts.map((p,i) => i ? {...p} : {...p,image})
  return { ...review, assets, parts:updated, ...measure(original,updated) }
}

/** A flattened flyer's background with everything in front of it removed by the image model. Charged as a background repair. */
export async function rebuildBackground(source: HTMLImageElement | ImageBitmap) {
  const w = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const h = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  const shape = w/h > 1.2 ? 'landscape' : w/h < 1/1.2 ? 'portrait' : 'square'
  // Sent in the shape the model returns, so the answer maps straight back.
  const sent = canvas(shape==='landscape' ? 1536 : 1024, shape==='portrait' ? 1536 : 1024)
  sent.getContext('2d')!.drawImage(source,0,0,sent.width,sent.height)
  const data = await request({ action:'magic-repair', whole:true, shape, base64Image:sent.toDataURL('image/jpeg',0.9) })
  window.dispatchEvent(new CustomEvent('spyda:wallet',{detail:{balance:data.billing.walletBalance}}))
  const rebuilt = await loadDrawable(await (await fetch(data.image)).blob())
  const full = canvas(w,h)
  const ctx = full.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(rebuilt,0,0,w,h)
  if ('close' in rebuilt) rebuilt.close()
  return { picture:full, credits:data.billing.creditsCharged as number }
}
