import SpydaSelect from './ui/SpydaSelect'
import ElementsButton from './editor/ElementsButton'
import { useEffect, useRef, useState } from 'react'
import { get, keys, set } from 'idb-keyval'
import { prepareImage, requestEdit, toJpegDataUrl } from '../lib/chat'
import { generationCreditCost, loadSpydaApiKeys, spydaRequestHeaders, type SpydaApiKeys } from '../lib/spyda-api'
import { artDirection, collectionZip, serial, styles, traitValue, validBatch, type Artwork, type Collection } from '../lib/nft'
import { DOWNLOAD_PRICE, useDownload } from './DownloadProvider'
import { SecureImage } from './secure/SecureMedia'
import { Download, ImagePlus, Loader2, Plus, RefreshCw, Shapes, Sparkles } from './ui/icons'
import { isFreePeriod } from '../lib/free-period'

const blank = (): Collection => ({
  id: '', name: '', reference: '', description: '', style: 'Sculpture', supply: 6, editions: 1, art: [],
})
const field = 'mt-2 block w-full rounded-2xl border border-white/[0.08] bg-black/30 px-4 py-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/60 focus:bg-black/40 disabled:opacity-60'
const ghost = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.03] px-4 text-[13px] font-medium transition-all hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:opacity-40'
const primary = 'inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-[0_10px_30px_rgba(157,250,176,0.18)] transition-all hover:-translate-y-0.5 hover:bg-primary/90 active:translate-y-0 active:scale-[0.99] disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none'
const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.'
const slug = (text: string) => text.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'collection'

const STYLE_NOTES: Record<keyof typeof styles, string> = {
  'Sculpture': 'Designer toy, studio lit',
  'Illustration': 'Bold cel-shaded art',
  'Fine art': 'Painterly gallery piece',
  'Pixel art': 'Crisp retro pixels',
  'Reference style': 'Match the reference',
}

const RARITY: Record<string, { pill: string; dot: string }> = {
  Legendary: { pill: 'border-amber-300/40 bg-amber-300/15 text-amber-200', dot: 'bg-amber-300 shadow-[0_0_10px_rgba(252,211,77,0.9)]' },
  Epic: { pill: 'border-fuchsia-300/40 bg-fuchsia-300/15 text-fuchsia-200', dot: 'bg-fuchsia-300 shadow-[0_0_10px_rgba(240,171,252,0.8)]' },
  Rare: { pill: 'border-sky-300/40 bg-sky-300/15 text-sky-200', dot: 'bg-sky-300' },
  Common: { pill: 'border-white/15 bg-white/[0.06] text-white/70', dot: 'bg-white/40' },
}
const rarityOf = (piece?: Artwork) => traitValue(piece?.traits, 'Rarity') ?? 'Common'
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-white/[0.06] pt-5 first:border-0 first:pt-0">
      <p className="flex items-center gap-2.5 text-[13px] font-semibold">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/[0.12] font-heading text-[11px] text-primary">{n}</span>
        {title}
      </p>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function EmptyShowcase() {
  return (
    <div className="absolute inset-0 grid place-items-center overflow-hidden bg-[radial-gradient(ellipse_at_50%_38%,#1d5a4b_0%,#0f2a2c_45%,#090d12_80%)]">
      <div aria-hidden className="absolute inset-[12%] rounded-full border border-white/[0.07]" />
      <div aria-hidden className="absolute inset-[24%] rounded-full border border-primary/10" />
      <div aria-hidden className="relative mb-[10%] aspect-[4/5] w-[38%] drop-shadow-[0_24px_40px_rgba(10,229,188,0.25)] motion-safe:animate-[nft-bob_6s_ease-in-out_infinite]">
        <div className="absolute inset-0 bg-gradient-to-br from-white via-teal-300 to-violet-600" style={{ clipPath: 'polygon(50% 0,100% 36%,86% 74%,50% 100%,14% 74%,0 36%)' }} />
        <div className="absolute inset-0 bg-gradient-to-tr from-cyan-950 via-sky-800 to-teal-100" style={{ clipPath: 'polygon(50% 0,65% 48%,50% 100%,14% 74%,0 36%,35% 50%)' }} />
        <div className="absolute inset-0 bg-gradient-to-t from-indigo-950 via-violet-400 to-sky-50" style={{ clipPath: 'polygon(100% 36%,65% 48%,50% 100%,86% 74%)' }} />
        <div className="absolute inset-0 bg-gradient-to-b from-white via-emerald-200 to-teal-700" style={{ clipPath: 'polygon(50% 0,35% 50%,50% 100%,65% 48%)' }} />
      </div>
      <div className="absolute inset-x-0 bottom-[8%] px-6 text-center">
        <p className="font-heading text-base font-semibold text-white/90">Your first piece appears here</p>
        <p className="mt-1 text-xs text-white/55">Same character every time, in a new pose, mood and outfit</p>
      </div>
    </div>
  )
}

export default function NftMaker({ userId, provider }: { userId?: string; provider: string }) {
  const prefix = 'spyda.nft.' + userId + '.'
  const download = useDownload()
  const [collection, update] = useState(blank)
  const [library, setLibrary] = useState<string[]>([])
  const [apiKeys, setKeys] = useState<SpydaApiKeys | null>(null)
  const [selected, select] = useState(0)
  const [busy, setBusy] = useState('Opening collections')
  const [making, setMaking] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [paused, setPaused] = useState(false)
  const [saved, setSaved] = useState(false)
  const [dragging, setDragging] = useState(false)
  const stop = useRef(false)
  const mounted = useRef(true)
  const { name, description, reference, style, supply, editions, art } = collection
  const piece = art[selected]
  const valid = validBatch(supply, editions)
  const remaining = supply - art.length
  const complete = valid && remaining === 0
  const cost = generationCreditCost(provider, Boolean(apiKeys?.openai))
  const locked = Boolean(busy) || art.length > 0
  const canCreate = Boolean(userId && apiKeys && !busy && valid && name.trim() && description.trim() && reference)
  const patch = (changes: Partial<Collection>) => update(current => ({ ...current, ...changes }))
  const title = (index: number) => (name.trim() || 'Untitled') + ' #' + serial(index + 1)
  const missing = !reference ? 'Add a reference image to begin.' : !name.trim() ? 'Name your collection.' : !description.trim() ? 'Describe the character and the world.' : ''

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
      // An earlier piece keeps the set's rendering style consistent; the brief changes everything else.
      const guideSource = art.find((_, index) => index !== start)?.image
      const guide = guideSource ? await toJpegDataUrl(guideSource, 768) : undefined
      for (let index = start; index < end; index++) {
        if (stop.current) break
        setBusy('Creating ' + (index + 1) + ' of ' + supply)
        setMaking(index)
        if (!replace) select(index)
        const direction = artDirection(current, index)
        const headers = await spydaRequestHeaders(apiKeys, provider)
        if (stop.current) break
        const instruction = guide
          ? direction.instruction + '\nImage one is the character. Image two is another piece of this collection: match only its medium, rendering and finish so the set feels cohesive. Do not copy its pose, expression, outfit, framing or background.'
          : direction.instruction
        const result = await requestEdit(instruction, reference, headers, 'nft', guide)
        if (!/^data:image\/(webp|png|jpeg);base64,/.test(result.image)) throw new Error('The generator returned an unreadable image.')
        const next = current.art.slice()
        next[index] = { image: result.image, palette: direction.palette, motif: direction.motif, traits: direction.traits }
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
    finally { setBusy(''); setPaused(false); setMaking(null) }
  }

  // A collection's id starts with the moment it was made; that part never changes.
  const madeAt = collection.id.startsWith(prefix) ? collection.id.slice(prefix.length).split('.')[0] : ''
  const projectKey = madeAt ? `nft:${madeAt}` : undefined

  async function downloadPiece(index: number) {
    const item = art[index]
    if (!item) return
    setError('')
    try {
      await download({
        name: slug(name) + '-' + serial(index + 1) + '.png',
        title: title(index),
        kind: 'image',
        project: projectKey && `${projectKey}:${index + 1}`,
        format: 'png',
        // Marketplaces show NFTs square, so the corners stay square.
        rounded: false,
        unlocks: [item.image],
        preview: item.image,
        produce: async () => (await fetch(item.image)).blob(),
      })
    } catch (err) { setError(message(err)) }
  }

  async function exportAll() {
    setBusy('Preparing export')
    setError('')
    try {
      await download({
        name: slug(name) + '.zip',
        title: name + ' · Full collection',
        kind: 'file',
        project: projectKey,
        unlocks: art.map(item => item.image),
        preview: art[0]?.image,
        produce: report => collectionZip(collection, report),
      })
    } catch (err) { setError(message(err)) }
    finally { setBusy('') }
  }

  const rarity = rarityOf(piece)
  const showcaseBusy = making !== null && making === selected
  const progress = valid ? art.length / supply : 0

  return (
    <div className="mx-auto w-full max-w-[1240px] p-4 pb-24 sm:p-7">
      {/* Header */}
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/[0.08] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-primary">
            <Sparkles className="h-3 w-3" /> NFT Maker
          </p>
          <h1 className="mt-3 font-heading text-3xl font-semibold tracking-[-0.02em] sm:text-4xl">{name.trim() || 'New collection'}</h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">One character, a whole collection: every piece in its own pose, mood and outfit.</p>
        </div>
        <div className="flex items-center gap-2">
          {library.length > 0 && (
            <SpydaSelect ariaLabel="Saved collections on this device" className="h-10 max-w-52 rounded-full bg-white/[0.06] px-4 text-[13px] font-medium hover:bg-white/[0.1]" value={collection.id} disabled={!!busy} placeholder="Saved collections" menuWidth={240}
              onChange={id => void openCollection(id)} options={library.map(id => ({ value: id, label: id.slice(prefix.length + 14) }))} />
          )}
          <button className={ghost} disabled={!!busy} onClick={() => void openCollection('')}><Plus className="size-4" /> New collection</button>
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
        {/* Setup */}
        <aside className="rounded-[28px] border border-white/[0.08] bg-[linear-gradient(160deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01))] p-5 shadow-[0_30px_80px_rgba(0,0,0,0.35)] sm:p-6 lg:sticky lg:top-4">
          <fieldset className="min-w-0 space-y-5" disabled={locked}>
            <Step n={1} title="Your character">
              <label
                onDragOver={e => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={e => {
                  e.preventDefault()
                  setDragging(false)
                  const file = e.dataTransfer.files?.[0]
                  if (file && !locked) void upload(file)
                }}
                className={`group relative flex cursor-pointer items-center gap-4 overflow-hidden rounded-2xl border border-dashed p-3 transition-colors focus-within:ring-2 focus-within:ring-primary ${dragging ? 'border-primary bg-primary/[0.08]' : 'border-white/[0.14] bg-black/20 hover:border-primary/50'}`}
              >
                <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={e => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void upload(file)
                }} />
                <span className="relative flex size-[76px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/[0.04]">
                  {reference ? <SecureImage src={reference} clean alt="Reference character" className="size-full object-cover" /> : <ImagePlus className="size-7 text-primary" />}
                </span>
                <span className="min-w-0 text-sm">
                  <span className="block font-medium">{reference ? (art.length ? 'Collection character' : 'Change the reference') : 'Drop or choose an image'}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">The character to build the collection around · PNG, JPG or WebP up to 20 MB</span>
                </span>
              </label>
              <ElementsButton once onPicture={upload} disabled={locked} className="mt-2.5 inline-flex h-11 items-center gap-2 rounded-full bg-primary/15 px-4 text-[13px] font-semibold text-primary transition-transform active:scale-[0.97] disabled:opacity-50 lg:h-10"><Shapes className="h-4 w-4" /> Elements and Browser</ElementsButton>
            </Step>

            <Step n={2} title="The story">
              <label className="block text-xs font-medium text-muted-foreground">Collection name
                <input className={field} maxLength={70} placeholder="Midnight Guardians" value={name} onChange={e => patch({ name: e.target.value })} />
              </label>
              <label className="mt-3 block text-xs font-medium text-muted-foreground">Character and world
                <textarea className={field + ' min-h-24 resize-y'} value={description} maxLength={1200} placeholder="A black panther guardian with luminous eyes, in a neon city at night…" onChange={e => patch({ description: e.target.value })} />
              </label>
            </Step>

            <Step n={3} title="Art direction">
              <div role="radiogroup" aria-label="Art direction" className="grid grid-cols-2 gap-2">
                {(Object.keys(styles) as Array<keyof typeof styles>).map(option => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={style === option}
                    onClick={() => patch({ style: option })}
                    className={`spyda-glass rounded-2xl px-3 py-2.5 text-left transition-all last:col-span-2 ${style === option ?'bg-primary/[0.1] shadow-[inset_0_0_0_1px_rgba(157,250,176,0.15)]':'bg-black/20'}`}
                  >
                    <span className={`block text-[13px] font-semibold ${style === option ? 'text-primary' : ''}`}>{option}</span>
                    <span className="mt-0.5 block text-[11px] text-muted-foreground">{STYLE_NOTES[option]}</span>
                  </button>
                ))}
              </div>
            </Step>

            <Step n={4} title="Size of the drop">
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium text-muted-foreground">Unique pieces
                  <input type="number" className={field} min={1} max={50} value={supply || ''} onChange={e => patch({ supply: Number(e.target.value) })} />
                  <span className="mt-1 block text-[11px] text-muted-foreground/70">1 to 50</span>
                </label>
                <label className="block text-xs font-medium text-muted-foreground">Editions of each
                  <input type="number" className={field} min={1} max={200} value={editions || ''} onChange={e => patch({ editions: Number(e.target.value) })} />
                  <span className="mt-1 block text-[11px] text-muted-foreground/70">1 to 200</span>
                </label>
              </div>
            </Step>
          </fieldset>

          {/* Summary and actions */}
          <div className="mt-6 rounded-2xl border border-white/[0.07] bg-black/25 p-4">
            {valid ? (
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Total NFTs</p>
                  <p className="mt-1 font-heading text-3xl font-semibold tracking-[-0.02em]">{(supply * editions).toLocaleString()}</p>
                </div>
                <p className="pb-1 text-right text-xs text-muted-foreground">{supply} pieces × {editions} edition{editions === 1 ? '' : 's'}</p>
              </div>
            ) : <p role="alert" className="text-sm text-amber-300">Use whole numbers within the limits above.</p>}
            {valid && apiKeys && <p className="mt-3 border-t border-white/[0.06] pt-3 text-xs text-muted-foreground">{isFreePeriod() ? 'Free to make and download until January 31' : `${cost} credits a piece · ${supply * cost} for the set · ${DOWNLOAD_PRICE} to download a piece or the ZIP`}</p>}
          </div>

          {error && <p role="alert" className="mt-4 rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] px-4 py-3 text-sm text-amber-200 [overflow-wrap:anywhere]">{error}</p>}

          <div className="mt-4 space-y-2">
            {!complete && (
              <button disabled={!canCreate} onClick={() => void generate()} className={primary}>
                {busy.startsWith('Creating') ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                {busy.startsWith('Creating') ? busy : art.length ? 'Create the remaining ' + remaining : 'Create the first piece'}
                {!busy && apiKeys && valid && cost > 0 ? ' · ' + (art.length ? remaining : 1) * cost + ' credits' : ''}
              </button>
            )}
            {busy.startsWith('Creating') && remaining > 1 && art.length > 0 && (
              <button className={ghost + ' w-full'} disabled={paused} onClick={() => { stop.current = true; setPaused(true) }}>{paused ? 'Stopping after this piece…' : 'Pause after this piece'}</button>
            )}
            {complete && (
              <button disabled={!!busy} className={primary} onClick={() => void exportAll()}><Download className="size-4" />Download the whole collection (.zip)</button>
            )}
            {busy && !busy.startsWith('Creating') && <p role="status" className="flex items-center justify-center gap-2 pt-1 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{busy}</p>}
          </div>
          <p className="mt-3 text-center text-[11px] leading-5 text-muted-foreground">
            {missing && !art.length ? missing + ' ' : ''}
            {!missing && !art.length && supply > 1 ? 'Review the first piece before creating the rest. ' : ''}
            {saved ? 'Saved on this device. ' : ''}The ZIP has every image and numbered metadata, ready to mint.
          </p>
        </aside>

        {/* Showcase */}
        <section aria-label="Collection showcase" className="min-w-0 space-y-6">
          <div className="rounded-[28px] border border-white/[0.08] bg-surface/80 p-4 sm:p-6">
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_260px]">
              <div className={`nft-frame relative isolate mx-auto aspect-square w-full max-w-[560px] rounded-[24px] ${showcaseBusy ? 'nft-frame--working' : piece ? 'nft-frame--' + rarity.toLowerCase() : ''}`}>
                <div className="absolute inset-0 z-[1] overflow-hidden rounded-[24px] bg-black/40">
                  {piece && !showcaseBusy ? <SecureImage src={piece.image} alt={title(selected)} className="size-full object-cover" /> : <EmptyShowcase />}
                  {showcaseBusy && (
                    <div className="absolute inset-0 grid place-items-center bg-black/55 backdrop-blur-sm">
                      <div className="text-center">
                        <Loader2 className="mx-auto size-7 animate-spin text-primary" />
                        <p className="mt-3 font-heading text-base font-semibold">Creating #{serial(selected + 1)}</p>
                        <p className="mt-1 px-8 text-xs text-white/60">{sentence(traitValue(artDirection(collection, selected).traits, 'Pose') ?? '')}</p>
                      </div>
                    </div>
                  )}
                  {piece && !showcaseBusy && (
                    <>
                      <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/55 px-3 py-1 font-heading text-[11px] font-semibold tracking-wide backdrop-blur-md">#{serial(selected + 1)}</span>
                      <span className={`absolute right-3 top-3 rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] backdrop-blur-md ${RARITY[rarity]?.pill ?? RARITY.Common.pill}`}>{rarity}</span>
                    </>
                  )}
                </div>
              </div>

              {/* The piece's details */}
              <div className="flex min-w-0 flex-col">
                {piece ? (
                  <>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{name.trim() || 'Collection'}</p>
                    <h2 className="mt-1 font-heading text-2xl font-semibold tracking-[-0.01em]">#{serial(selected + 1)}</h2>
                    <div className="mt-4 grid grid-cols-2 gap-2 xl:grid-cols-1">
                      {[
                        ...(piece.traits ?? []).filter(trait => trait.trait_type !== 'Rarity'),
                        { trait_type: 'Palette', value: piece.palette },
                        { trait_type: 'Motif', value: piece.motif },
                      ].map(trait => (
                        <div key={trait.trait_type} className="rounded-xl border border-white/[0.07] bg-black/25 px-3 py-2">
                          <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-primary/80">{trait.trait_type}</p>
                          <p className="mt-0.5 text-xs leading-4 text-foreground/90">{sentence(trait.value)}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 space-y-2 xl:mt-auto xl:pt-4">
                      <button className={primary + ' h-11'} disabled={showcaseBusy} onClick={() => void downloadPiece(selected)}><Download className="size-4" /> Download this NFT</button>
                      <button className={ghost + ' w-full'} disabled={!canCreate} onClick={() => void generate(true)}><RefreshCw className="size-4" /> Regenerate{cost ? ` · ${cost} credits` : ''}</button>
                    </div>
                  </>
                ) : (
                  <div className="my-auto space-y-3 text-sm text-muted-foreground">
                    <p className="font-heading text-lg font-semibold text-foreground">How it works</p>
                    {['Upload the character you want to collect.', 'Spyda keeps who they are, and changes their pose, expression, outfit and shot for every piece.', 'Some pieces come out Rare, Epic or Legendary.', 'Download any piece, or the whole set as a ZIP ready to mint.'].map((line, index) => (
                      <p key={line} className="flex gap-3 text-[13px] leading-5"><span className="font-heading text-xs font-semibold text-primary">0{index + 1}</span>{line}</p>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* The whole collection */}
          {valid && (art.length > 0 || making !== null) && (
            <div className="rounded-[28px] border border-white/[0.08] bg-surface/80 p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-heading text-lg font-semibold">The collection</h3>
                <p className="text-xs text-muted-foreground"><strong className="text-foreground">{art.length}</strong> of {supply} ready</p>
              </div>
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/[0.06]">
                <div className="h-full rounded-full bg-[linear-gradient(90deg,#9dfab0,#8bd3ff)] transition-[width] duration-700" style={{ width: (progress * 100).toFixed(1) + '%' }} />
              </div>
              <div className="mt-5 grid grid-cols-3 gap-3 sm:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: supply }, (_, index) => {
                  const item = art[index]
                  const working = making === index
                  if (!item) {
                    return (
                      <div key={index} className={`relative grid aspect-square place-items-center overflow-hidden rounded-2xl border border-dashed ${working ? 'border-primary/50 bg-primary/[0.05]' : 'border-white/[0.08] bg-black/20'}`}>
                        {working ? <Loader2 className="size-5 animate-spin text-primary" /> : <span className="font-heading text-xs text-white/25">#{serial(index + 1)}</span>}
                        {working && <span className="absolute inset-0 motion-safe:animate-pulse bg-[linear-gradient(110deg,transparent,rgba(157,250,176,0.1),transparent)]" />}
                      </div>
                    )
                  }
                  const itemRarity = rarityOf(item)
                  return (
                    <button
                      key={index}
                      aria-pressed={selected === index}
                      aria-label={'Show ' + title(index)}
                      onClick={() => select(index)}
                      className={`group relative aspect-square overflow-hidden rounded-2xl border-2 transition-all hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(0,0,0,0.45)] ${selected === index ? 'border-primary' : 'border-transparent'}`}
                    >
                      <SecureImage src={item.image} maxEdge={240} className="size-full object-cover transition-transform duration-500 group-hover:scale-105" />
                      <span className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-5 text-[10px] font-semibold">
                        #{serial(index + 1)}
                        <span title={itemRarity} className={`size-2 rounded-full ${RARITY[itemRarity]?.dot ?? RARITY.Common.dot}`} />
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
