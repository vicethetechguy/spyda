import { useEffect, useRef, useState } from 'react'
import { get, keys, set } from 'idb-keyval'
import { prepareImage, requestEdit, toJpegDataUrl } from '../lib/chat'
import { generationCreditCost, loadSpydaApiKeys, spydaRequestHeaders, type SpydaApiKeys } from '../lib/spyda-api'
import { artDirection, collectionZip, serial, styles, validBatch, type Collection } from '../lib/nft'
import { DOWNLOAD_PRICE, useDownload } from './DownloadProvider'
import { SecureImage } from './secure/SecureMedia'
import { Download, ImagePlus, Loader2, Plus, RefreshCw, Sparkles } from './ui/icons'

const blank = (): Collection => ({
  id: '', name: '', reference: '', description: '', style: 'Sculpture', supply: 6, editions: 1, art: [],
})
const input = 'mt-1.5 block w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/70 disabled:opacity-70'
const button = 'inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-sm font-medium hover:bg-white/5 disabled:opacity-45 disabled:cursor-not-allowed'
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.'

function EmptyPreview() {
  return <div className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_50%_42%,#275d60,#112531_48%,#0c1019_77%)]">
    <div aria-hidden className="absolute inset-[13%] rounded-full border border-white/10 outline outline-offset-[26px] outline-white/5" />
    <div aria-hidden className="relative mb-[12%] aspect-[4/5] w-[43%] drop-shadow-[0_20px_32px_#0ae5bc40]">
      <div className="absolute inset-0 bg-gradient-to-br from-white via-teal-300 to-violet-600" style={{clipPath:'polygon(50% 0,100% 36%,86% 74%,50% 100%,14% 74%,0 36%)'}} />
      <div className="absolute inset-0 bg-gradient-to-tr from-cyan-950 via-sky-800 to-teal-100" style={{clipPath:'polygon(50% 0,65% 48%,50% 100%,14% 74%,0 36%,35% 50%)'}} />
      <div className="absolute inset-0 bg-gradient-to-t from-indigo-950 via-violet-400 to-sky-50" style={{clipPath:'polygon(100% 36%,65% 48%,50% 100%,86% 74%)'}} />
      <div className="absolute inset-0 bg-gradient-to-b from-white via-emerald-200 to-teal-700" style={{clipPath:'polygon(50% 0,35% 50%,50% 100%,65% 48%)'}} />
    </div>
    <p className="absolute bottom-[7%] text-sm text-white/75">Your first artwork will appear here</p>
  </div>
}

export default function NftMaker({ userId, provider }: { userId?: string; provider: string }) {
  const prefix = 'spyda.nft.' + userId + '.'
  const download = useDownload()
  const [collection, update] = useState(blank)
  const [library, setLibrary] = useState<string[]>([])
  const [apiKeys, setKeys] = useState<SpydaApiKeys | null>(null)
  const [selected, select] = useState(0)
  const [busy, setBusy] = useState('Opening collections')
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  const [saved, setSaved] = useState(false)
  const stop = useRef(false)
  const mounted = useRef(true)
  const { name, description, reference, style, supply, editions, art } = collection
  const piece = art[selected]
  const valid = validBatch(supply, editions)
  const remaining = supply - art.length
  const complete = valid && remaining === 0
  const cost = generationCreditCost(provider, Boolean(apiKeys?.openai))
  const canCreate = Boolean(userId && apiKeys && provider !== 'groq-only' && !busy && valid && name.trim() && description.trim() && reference)
  const patch = (changes: Partial<Collection>) => update(current => ({ ...current, ...changes }))

  useEffect(() => {
    mounted.current = true
    let active = true
    async function open() {
      const [credentials, saved] = await Promise.all([loadSpydaApiKeys(userId), keys<string>()])
      const ids = saved.filter(id => typeof id === 'string' && id.startsWith(prefix)).sort().reverse()
      const last = ids.length ? await get<Collection>(ids[0]) : null
      if (!active) return
      setKeys(credentials)
      setLibrary(ids)
      if (last) {
        update(last)
        setSaved(true)
      }
    }
    void open().catch(err => { if (active) setError(message(err)) }).finally(() => { if (active) setBusy('') })
    return () => { active = false; mounted.current = false; stop.current = true }
  }, [prefix, userId])

  async function openCollection(id: string) {
    setError('')
    setBusy('Opening collection')
    try {
      const saved = id ? await get<Collection>(id) : blank()
      if (!saved) throw new Error('This collection is unavailable on this device.')
      update(saved)
      setSaved(Boolean(id))
      select(0)
    } catch (err) { setError(message(err)) }
    finally { setBusy('') }
  }

  async function upload(file: File) {
    setError('')
    setBusy('Preparing reference')
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
        throw new Error('Choose a JPG, PNG or WebP up to 20 MB.')
      }
      const prepared = await prepareImage(file, 1536, 0.92)
      patch({ reference: prepared.dataUrl })
    } catch (err) { setError(message(err)) }
    finally { setBusy('') }
  }

  async function generate(replace = false) {
    if (!canCreate || !apiKeys) return
    stop.current = false
    setPaused(false)
    setError('')
    const id = collection.id || prefix + Date.now() + '.' + name.trim()
    let current = { ...collection, id, name: name.trim(), description: description.trim() }
    const start = replace ? selected : art.length
    const end = replace || !art.length ? start + 1 : supply
    setBusy('Preparing artwork')
    try {
      const guide = start > 0 ? await toJpegDataUrl(art[0].image, 768) : undefined
      for (let index = start; index < end; index++) {
        if (stop.current) break
        setBusy('Creating ' + (index + 1) + ' of ' + supply)
        const direction = artDirection(current, index)
        const headers = await spydaRequestHeaders(apiKeys, provider)
        if (stop.current) break
        const instruction = guide
          ? direction.instruction + '\nUse image one for identity. Match image two’s framing, lighting technique and visual style while applying the new palette and motif.'
          : direction.instruction
        const result = await requestEdit(instruction, reference, headers, 'nft', guide)
        if (!/^data:image\/(webp|png|jpeg);base64,/.test(result.image)) throw new Error('The generator returned an unreadable image.')
        const next = current.art.slice()
        next[index] = { image: result.image, palette: direction.palette, motif: direction.motif }
        current = { ...current, art: next }
        if (mounted.current) {
          setSaved(false)
          update(current)
          select(index)
        }
        try {
          await set(id, current)
          if (mounted.current) {
            setSaved(true)
            setLibrary(ids => [id, ...ids.filter(key => key !== id)])
          }
        } catch {
          throw new Error('This device could not save the latest artwork. Keep this tab open and free up browser storage.')
        }
      }
    } catch (err) { setError(message(err)) }
    finally { setBusy(''); setPaused(false) }
  }

  async function exportAll() {
    setBusy('Preparing export')
    setError('')
    try {
      await download({
        name: (name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 70) || 'collection') + '.zip',
        title: name + ' · Full collection',
        kind: 'file',
        unlocks: art.map(item => item.image),
        produce: report => collectionZip(collection, report),
      })
    } catch (err) { setError(message(err)) }
    finally { setBusy('') }
  }

  return <div className="mx-auto w-full max-w-[1170px] p-4 pb-24 sm:p-7">
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">{name.trim() || 'New collection'}</h1>
      <div className="flex items-center gap-2">
        {library.length > 0 && <select aria-label="Saved collections on this device" className={input + ' mt-0 max-w-48 bg-surface'} value={collection.id} disabled={!!busy} onChange={e => void openCollection(e.target.value)}>
          <option value="">Saved collections</option>
          {library.map(id => <option key={id} value={id}>{id.slice(prefix.length + 14)}</option>)}
        </select>}
        <button className={button} disabled={!!busy} onClick={() => void openCollection('')}><Plus className="size-4"/> New</button>
      </div>
    </header>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(310px,0.85fr)_minmax(0,1.15fr)]">
      <div className="rounded-2xl border border-white/10 bg-surface p-4 sm:p-5">
        <fieldset className="min-w-0 space-y-4 text-sm font-medium" disabled={!!busy || !!art.length}>
          <label className="block">Collection name<input className={input} maxLength={70} placeholder="Midnight guardians" value={name} onChange={e => patch({name:e.target.value})}/></label>
          <label className="block">Reference image
            <span className="mt-1.5 flex cursor-pointer items-center gap-4 rounded-xl border border-dashed border-primary/40 bg-primary/[0.04] p-3 focus-within:ring-2 focus-within:ring-primary">
              <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void upload(file)
              }}/>
              {reference ? <SecureImage src={reference} clean alt="Reference" className="size-16 rounded-lg object-contain"/> : <ImagePlus className="mx-2 size-7 text-primary"/>}
              <span>{reference ? (art.length ? 'Collection reference' : 'Change reference') : 'Choose an image'}<span className="mt-1 block text-xs font-normal text-muted-foreground">PNG, JPG or WebP · Up to 20 MB</span></span>
            </span>
          </label>
          <label className="block">Description<textarea className={input + ' min-h-24 resize-y'} value={description} maxLength={1200} placeholder="A black panther in sculpted armour, luminous eyes, soft mist and dramatic backlighting…" onChange={e => patch({description:e.target.value})}/></label>
          <label className="block">Art direction<select className={input + ' bg-surface'} value={style} onChange={e => patch({style:e.target.value as Collection['style']})}>
            {Object.keys(styles).map(s => <option key={s}>{s}</option>)}
          </select></label>
          <div className="grid grid-cols-2 gap-3">
            <label>Supply<input type="number" className={input} min={1} max={50} value={supply || ''} onChange={e => patch({supply:Number(e.target.value)})}/><span className="mt-1 block text-xs text-muted-foreground">1–50 artworks</span></label>
            <label>Editions<input type="number" className={input} min={1} max={200} value={editions || ''} onChange={e => patch({editions:Number(e.target.value)})}/><span className="mt-1 block text-xs text-muted-foreground">1–200 copies each</span></label>
          </div>
        </fieldset>
        <div className="my-4 border-t border-white/10 pt-4 text-sm">
          {valid ? <p>{supply} artworks × {editions} editions = <strong>{(supply * editions).toLocaleString()} NFTs</strong></p> : <p role="alert">Use whole numbers within the limits above.</p>}
          {provider === 'groq-only' ? <p className="mt-2 text-amber-300">Choose an image model from the top bar to generate art.</p> :
            valid && apiKeys && <p className="mt-1 text-xs text-muted-foreground">{cost} credits per artwork · {supply * cost} for the set · {DOWNLOAD_PRICE} for ZIP export</p>}
        </div>
        {error && <p role="alert" className="mb-3 text-sm text-amber-300">{error}</p>}
        {busy && <p role="status" className="mb-3 flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin"/>{busy}</p>}
        {!complete && <button disabled={!canCreate} onClick={() => void generate()} className={button + ' w-full bg-primary text-primary-foreground hover:bg-primary/90'}>
          <Sparkles className="size-4"/>{art.length ? 'Generate remaining ' + remaining : 'Create first artwork'}{apiKeys && valid && cost > 0 ? ' · ' + (art.length ? remaining : 1) * cost + ' credits' : ''}
        </button>}
        {busy.startsWith('Creating') && remaining > 1 && art.length > 0 && <button className={button + ' mt-2 w-full'} disabled={paused} onClick={() => { stop.current = true; setPaused(true) }}>{paused ? 'Stopping after current artwork' : 'Pause after this artwork'}</button>}
        {complete && <button disabled={!!busy} className={button + ' w-full bg-primary text-primary-foreground hover:bg-primary/90'} onClick={() => void exportAll()}><Download className="size-4"/>Export full batch (.zip)</button>}
        <p className="mt-3 text-xs leading-5 text-muted-foreground">{saved ? 'Saved on this device. ' : !art.length && supply > 1 ? 'Review the first artwork before generating the rest. ' : ''}ZIP includes images and numbered metadata. Minting happens separately.</p>
      </div>
      <section aria-label="Artwork preview" className="min-w-0 rounded-2xl border border-white/10 bg-surface p-4">
        <div className="mb-3 flex items-center justify-between text-sm"><h2 className="font-semibold">Collection preview</h2><span className="text-muted-foreground">{art.length} / {valid ? supply : '–'} ready</span></div>
        <div className="relative mx-auto aspect-square max-w-[520px] overflow-hidden rounded-xl bg-black/25">
          {piece ? <SecureImage src={piece.image} alt={name + ' #' + serial(selected + 1)} className="size-full object-contain"/> : <EmptyPreview/>}
        </div>
        {piece && <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="font-semibold">#{serial(selected + 1)}</h3><p className="text-xs text-muted-foreground">{piece.palette} · {piece.motif}</p></div>
            <button className={button} disabled={!canCreate} onClick={() => void generate(true)}><RefreshCw className="size-4"/>Regenerate · {cost} credits</button>
          </div>
          <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">
            {art.map((item, i) => <button key={i} aria-pressed={selected === i} aria-label={'Preview artwork ' + (i + 1)} onClick={() => select(i)} className={'aspect-square overflow-hidden rounded-lg border-2 ' + (selected === i ? 'border-primary' : 'border-transparent')}>
              <SecureImage src={item.image} maxEdge={180} className="size-full object-cover"/>
            </button>)}
          </div>
        </>}
      </section>
    </div>
  </div>
}
