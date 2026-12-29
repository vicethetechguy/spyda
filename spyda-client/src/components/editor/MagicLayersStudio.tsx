import { useEffect, useRef, useState } from 'react'
import type { DesignDocument, DesignObject } from '../../core/design-document'
import { MAGIC_PRICES, magicPrice, type LayerMode, type ProModel } from '../../core/layer-plan'
import { compose, previewLayers, repairReview, saveReview, type Review } from '../../lib/layer-review'
import { loadDrawable } from '../../lib/image-4k'
import { creditLabel, isFreePeriod } from '../../lib/free-period'

const modes = [
  ['standard','Standard','Local text recognition and cut-outs'],
  ['pro','Pro','One model · Choose GPT or Claude'],
  ['ultra','Ultra','Claude and GPT analyse independently'],
] as const
const button = 'rounded-lg bg-white/10 px-3 py-2 hover:bg-white/15 disabled:opacity-40'
const primary = 'rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50'
const priceLabel = (mode: LayerMode, model: ProModel) => {
  const { credits, upTo } = magicPrice(mode,model)
  return credits && !isFreePeriod() ? `${upTo ? 'up to ' : ''}${credits} credits` : 'Free'
}
type Props = {
  design: DesignDocument
  target: DesignObject | 'flyer'
  flyer: HTMLImageElement | null
  pictureBlob: (object: DesignObject) => Promise<Blob>
  close: () => void
  apply: (layers: DesignObject[], selected?: string) => void
}

export default function MagicLayersStudio({ design,target,flyer,pictureBlob,close,apply }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const [mode,setMode] = useState<LayerMode>('standard')
  const [model,setModel] = useState<ProModel>('auto')
  const [busy,status] = useState('')
  const [progress,setProgress] = useState(0)
  const [error,warn] = useState('')
  const [local,setLocal] = useState<Review>()
  const [repaired,setRepaired] = useState<Review>()
  const [useRepair,chooseRepair] = useState(false)
  const review = useRepair ? repaired : local
  const [view,setView] = useState<'Layers'|'Original'|'Differences'|'Background'>('Layers')
  const [hidden,hide] = useState(new Set<string>())
  const [active,select] = useState<string>()
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  },[])
  useEffect(() => {
    const c = preview.current
    if (!c || !review) return
    const image = view === 'Original' ? review.original : view === 'Differences' ? review.heat :
      view === 'Background' ? review.parts[0].image : compose(review.original,review.parts,hidden)
    c.width = image.width
    c.height = image.height
    c.getContext('2d')!.drawImage(image,0,0)
  },[review,hidden,view])

  async function run() {
    status('Preparing artwork')
    warn('')
    setProgress(0)
    let bitmap: ImageBitmap | HTMLImageElement | null = null
    try {
      bitmap = target === 'flyer' ? flyer : await loadDrawable(await pictureBlob(target))
      const frame = target === 'flyer' ? {x:0,y:0,width:100,height:100} : target.transform.bounds
      if (!frame || !bitmap || frame.width<=0 || frame.height<=0) throw new Error('The image is still loading. Please try again.')
      const result = await previewLayers({ mode,model,source:bitmap,frame,wholeFlyer:target==='flyer',document:design,
        analysed:target==='flyer' ? design.objects.filter(o=>!o.status.removed && o.kind!=='background' && o.id!=='flat-flyer' && !o.source.evidence.includes('inpainted-background')) : [],
        onProgress:(label,f) => { status(label); setProgress(f) } })
      setLocal(result)
      setView('Layers')
      hide(new Set())
      select(undefined)
    } catch (e) { warn(e instanceof Error ? e.message : 'Layer extraction failed.') }
    finally { if (bitmap && 'close' in bitmap) bitmap.close(); status('') }
  }
  async function repair() {
    if (!local) return
    status('Rebuilding the hidden background')
    warn('')
    try {
      setRepaired(await repairReview(local))
      chooseRepair(true)
      setView('Background')
    } catch (e) { warn(e instanceof Error ? e.message : 'Repair unavailable. The local background is still available.') }
    finally { status('') }
  }
  async function commit() {
    if (!review) return
    status('Saving layers')
    try {
      await saveReview(review, () => apply(review.parts.map(p=>p.layer),active))
    } catch (e) { warn(e instanceof Error ? e.message : 'Could not store the layers.') }
    finally { status('') }
  }
  return <dialog ref={ref} aria-label="Magic Layers" onCancel={e=>{e.preventDefault(); if (!busy) close()}}
    className="fixed m-auto max-h-[92dvh] w-[min(940px,95vw)] overflow-y-auto slim-scroll rounded-2xl border border-white/10 bg-[#15161b] p-5 text-sm text-white shadow-2xl backdrop:bg-black/75">
    <header className="mb-4 flex items-center justify-between gap-2">
      <div><h2 className="text-xl font-semibold">Magic Layers</h2>
        <p className="text-xs text-white/65">{target==='flyer' ? 'Whole flyer · Applying replaces the current layers with a new split of the original.' : target.name}</p></div>
      <button className={button} disabled={!!busy} onClick={close}>Cancel</button>
    </header>
    {!review ? <>
      <div className="grid gap-2 sm:grid-cols-3">{modes.map(([id,name,description])=>
        <button key={id} disabled={!!busy} aria-pressed={mode===id} onClick={()=>{setMode(id);warn('')}}
          className="rounded-xl border border-white/15 p-4 text-left aria-pressed:border-primary aria-pressed:bg-primary/10">
          <strong className="block text-base">{name}</strong><span className="text-xs text-white/70">{description}</span>
          <span className="mt-2 block text-xs font-semibold text-primary">{id==='standard' || isFreePeriod() ? 'Free' : id==='pro' ? `${MAGIC_PRICES.claude}–${MAGIC_PRICES.gpt} credits` : `${MAGIC_PRICES.ultra} credits`}</span>
        </button>)}</div>
      {mode==='pro' && <fieldset disabled={!!busy} className="mt-4 flex flex-wrap gap-2">
        <legend className="mb-2 font-semibold">Analysis model</legend>
        {(['auto','gpt','claude'] as const).map(id=><button key={id} type="button" aria-pressed={model===id}
          onClick={()=>{setModel(id);warn('')}} className="rounded-lg border border-white/15 px-4 py-2 aria-pressed:border-primary aria-pressed:bg-primary/10">
          {id==='auto'?'Auto':id==='gpt'?'GPT':'Claude'} <span className="text-xs text-primary">{priceLabel('pro',id)}</span></button>)}
      </fieldset>}
      <p className="my-4 text-xs text-white/70">{mode==='standard' ? 'Processing stays on this device. Cut-out models may download on first use.' :
        mode==='ultra' ? 'A reduced copy goes to both Anthropic and OpenAI. Spyda combines their maps and asks GPT to recheck disputed or missed areas. Both maps are required.' :
        model==='auto' ? 'Auto sends a reduced copy to OpenAI if configured, otherwise to Anthropic. Only one model runs.' :
        'Only '+(model==='claude'?'Anthropic':'OpenAI')+' receives a reduced copy for analysis.'} Review the result before applying.{mode!=='standard' && !isFreePeriod() && ' Credits are refunded if the analysis fails.'}</p>
      <button disabled={!!busy} onClick={run} className={primary}>Separate layers{mode!=='standard' && ` · ${priceLabel(mode,model)}`}</button>
    </> : <div className="grid min-w-0 gap-4 md:grid-cols-[1fr_290px]">
      <section className="min-w-0">
        <div className="mb-3 flex flex-wrap gap-1">{(['Layers','Original','Differences','Background'] as const).map(v=>
          <button className="rounded-md px-2 py-1.5 text-xs aria-pressed:bg-white/15" key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v}</button>)}</div>
        <div className="grid place-items-center rounded-xl bg-black/40 p-2"><canvas ref={preview} className="max-h-[52vh] max-w-full object-contain" /></div>
        <p className="mt-2 text-xs text-white/65">{review.percent.toFixed(2)}% of preview pixels differ by over 32 levels in a colour or alpha channel. Differences highlights them in pink with all layers visible.</p>
        {review.warnings.map((w,i)=><p key={i} className="mt-1 text-xs text-amber-300">{w}</p>)}
      </section>
      <section className="min-w-0 space-y-3">
        <strong>{review.parts.length} layers · {review.providers.join(' + ') || 'Local'}{review.credits>0 && ` · ${review.credits} credits used`}</strong>
        {review.moved>0 && <p className="text-xs text-primary">Adjusted {review.moved} cut-out positions after comparing the preview.</p>}
        <p className="text-xs text-white/65">Toggle visibility to inspect the split. All layers will be saved. Select a row to edit it after applying.</p>
        <div className="max-h-[32vh] overflow-auto slim-scroll">{[...review.parts].reverse().map(({layer,issue})=>
          <div key={layer.id} className={'flex items-center gap-2 rounded-md p-2 '+(active===layer.id?'bg-primary/15':'hover:bg-white/5')}>
            <input aria-label={'Show '+layer.name} type="checkbox" checked={!hidden.has(layer.id)} onChange={()=>{const next=new Set(hidden); if (!next.delete(layer.id)) next.add(layer.id); hide(next); setView('Layers')}} />
            <button className="min-w-0 flex-1 text-left text-xs" onClick={()=>select(layer.id)}>
              <span className="block truncate">{layer.name}</span>
              <span className="text-amber-300">{review.conflicts.get(layer.id) ?? issue}</span>
            </button>
          </div>)}</div>
        {mode!=='standard' && (repaired ? <label className="block"><input type="checkbox" checked={useRepair} onChange={e=>chooseRepair(e.target.checked)} /> Use AI background repair</label> :
          <div className="text-xs"><p className="mb-2 text-white/65">Optional repair sends a masked backdrop to OpenAI. Hidden detail is generated.{isFreePeriod() ? '' : ' Charged on success even if discarded.'}</p>
            <button disabled={!!busy} onClick={repair} className={button}>Repair background · {creditLabel(MAGIC_PRICES.repair)}</button></div>)}
        <div className="flex gap-2"><button disabled={!!busy} onClick={()=>{setLocal(undefined);setRepaired(undefined);chooseRepair(false);warn('')}} className={button}>Start over</button>
          <button disabled={!!busy} onClick={commit} className={primary}>Apply layers</button></div>
      </section>
    </div>}
    {busy && <div role="status" className="mt-3 text-primary">{busy}{!review && <progress className="ml-3" value={progress} max={1} />}</div>}
    {error && <p className="mt-3 text-red-300" role="alert">{error}</p>}
  </dialog>
}
