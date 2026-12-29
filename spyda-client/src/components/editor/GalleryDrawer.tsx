import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import SpydaSelect from '../ui/SpydaSelect'
import { ImagePlus, Loader2, Trash2, X } from '../ui/icons'
import { getAssetBlob } from '../../lib/asset-store'
import { useSheetDrag } from '../../lib/useSheetDrag'
import { addToGallery, listGallery, removeFromGallery, type GalleryPhoto } from '../../lib/gallery'

/**
 * Phones: the gallery as a drawer over the design. Camera and phone photos
 * first, then every photo already brought into Spyda, one tap to place.
 */
type DesignPicture = { ref: string; name: string; src: string }
type Props = { title: string; designPictures: DesignPicture[]; onPick: (file: File) => void; onClose: () => void }

const ACCEPT = 'image/png,image/jpeg,image/webp'
const tile = 'relative aspect-square overflow-hidden rounded-2xl bg-white/[0.06] transition-transform active:scale-[0.97]'

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3.2l1.5-2.4a1 1 0 0 1 .9-.6h4.8a1 1 0 0 1 .9.6L16.8 8H20a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 8Z" />
      <circle cx="12" cy="13" r="3.4" />
    </svg>
  )
}

export default function GalleryDrawer({ title, designPictures, onPick, onClose }: Props) {
  const [photos, setPhotos] = useState<(GalleryPhoto & { url: string })[] | null>(null)
  const [source, setSource] = useState<'recent' | 'design'>('recent')
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const phoneRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const urls = useRef<string[]>([])

  const load = useCallback(async () => {
    const list = await listGallery()
    urls.current.forEach(url => URL.revokeObjectURL(url))
    const shown = list.map(photo => ({ ...photo, url: URL.createObjectURL(photo.thumb) }))
    urls.current = shown.map(photo => photo.url)
    setPhotos(shown)
  }, [])

  const close = useCallback(() => { setOpen(false); window.setTimeout(onClose, 240) }, [onClose])
  const { drag, handle } = useSheetDrag(close)

  useEffect(() => {
    void load()
    const frame = requestAnimationFrame(() => setOpen(true))
    cardRef.current?.focus({ preventScroll: true })
    return () => { cancelAnimationFrame(frame); urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = [] }
  }, [load])

  const pick = (file: File) => { onPick(file); close() }

  /** One new photo goes straight onto the design; several wait here to be tapped. */
  const take = async (files: File[]) => {
    if (!files.length || busy) return
    setNote('')
    setBusy(true)
    if (files.length === 1) pick(files[0])
    const failed = await addToGallery(files)
    if (files.length === 1) return
    setSource('recent')
    await load()
    setBusy(false)
    setNote(failed ? `${failed} of ${files.length} photos could not be added.` : `${files.length} photos added. Tap one to place it.`)
  }

  const placeFromDesign = async (picture: DesignPicture) => {
    if (busy) return
    setBusy(true)
    const blob = await getAssetBlob(picture.ref.replace(/^asset:/, '')).catch(() => undefined)
    if (blob) pick(new File([blob], picture.name, { type: blob.type || 'image/png' }))
    else { setNote('That picture is not on this device yet. Try again in a moment.'); setBusy(false) }
  }

  const input = (ref: typeof phoneRef, camera: boolean) => (
    <input ref={ref} type="file" accept={ACCEPT} multiple={!camera} {...(camera ? { capture: 'environment' as const } : {})} className="hidden"
      onChange={event => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void take(files) }} />
  )

  return createPortal(
    <div className="fixed inset-0 z-[120]" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') close() }}>
      <div aria-hidden="true" onClick={close} className={`absolute inset-0 bg-black/55 transition-opacity duration-200 motion-reduce:transition-none ${open ? 'opacity-100' : 'opacity-0'}`} />
      <div ref={cardRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className={`absolute inset-x-0 bottom-0 flex h-[88dvh] flex-col rounded-t-[26px] bg-[#131416] shadow-[0_-24px_70px_rgba(0,0,0,0.6)] outline-none motion-reduce:transition-none ${drag === null ? 'transition-transform duration-[240ms] ease-[cubic-bezier(0.32,0.72,0,1)]' : ''}`}
        style={{ transform: open ? `translateY(${drag ?? 0}px)` : 'translateY(100%)' }}>
        <div className="shrink-0 touch-none select-none px-4 pb-1 pt-2.5" {...handle}>
          <span aria-hidden="true" className="mx-auto block h-1 w-11 rounded-full bg-white/25" />
          <h2 className="mt-3 font-heading text-[16px] font-semibold">{title}</h2>
        </div>
        <button type="button" onClick={close} aria-label="Close the gallery" className="absolute right-3 top-4 grid h-10 w-10 place-items-center rounded-full text-muted-foreground active:bg-white/10"><X className="h-4 w-4" /></button>

        <div className="flex shrink-0 gap-2 px-4 pb-3 pt-2">
          <SpydaSelect ariaLabel="Which pictures to show" value={source} onChange={value => { setSource(value); setRemoving(false) }}
            options={[{ value: 'recent' as const, label: 'Recent' }, { value: 'design' as const, label: 'In this design' }]}
            className="h-12 min-w-0 flex-1 rounded-2xl bg-white/[0.07] px-4 text-[15px]" />
          {source === 'recent' && photos?.length ? (
            <button type="button" onClick={() => setRemoving(current => !current)} aria-pressed={removing} aria-label="Remove photos from this list" className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${removing ? 'bg-primary text-primary-foreground' : 'bg-white/[0.07] text-muted-foreground'}`}><Trash2 className="h-4 w-4" /></button>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto slim-scroll overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {note || removing ? <p role="status" className="mb-3 rounded-xl bg-white/[0.06] px-3 py-2.5 text-[12.5px] text-foreground/85">{removing ? 'Tap a photo to take it off this list. Your designs and your phone keep it.' : note}</p> : null}
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
            {source === 'recent' && !removing ? (
              <>
                <button type="button" onClick={() => cameraRef.current?.click()} className={`${tile} flex flex-col items-center justify-center gap-1.5 text-[13px] font-medium`}><CameraIcon /> Camera</button>
                <button type="button" onClick={() => phoneRef.current?.click()} className={`${tile} flex flex-col items-center justify-center gap-1.5 !bg-primary/[0.16] text-[13px] font-medium text-primary`}>{busy ? <Loader2 className="h-7 w-7 animate-spin" /> : <ImagePlus className="h-7 w-7" />} Phone photos</button>
              </>
            ) : null}
            {source === 'recent' ? photos?.map(photo => (
              <button key={photo.id} type="button" disabled={busy} aria-label={`${removing ? 'Remove' : 'Place'} ${photo.name}`} className={tile}
                onClick={() => removing ? void removeFromGallery(photo.id).then(load) : pick(new File([photo.file], photo.name, { type: photo.file.type }))}>
                <img src={photo.url} alt="" draggable={false} className="h-full w-full object-cover" />
                {removing ? <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white"><X className="h-3.5 w-3.5" /></span> : null}
              </button>
            )) : designPictures.map(picture => (
              <button key={picture.ref} type="button" disabled={busy} aria-label={`Place ${picture.name}`} onClick={() => void placeFromDesign(picture)} className={tile}>
                <img src={picture.src} alt="" draggable={false} className="h-full w-full object-contain" />
              </button>
            ))}
          </div>
          {source === 'recent' && photos?.length === 0 ? <p className="px-6 py-8 text-center text-[13px] leading-relaxed text-muted-foreground">Photos you add show up here, so you can use them again with one tap.</p> : null}
          {source === 'design' && !designPictures.length ? <p className="px-6 py-10 text-center text-[13px] text-muted-foreground">This design has no pictures yet.</p> : null}
        </div>
        {input(cameraRef, true)}
        {input(phoneRef, false)}
      </div>
    </div>,
    document.body,
  )
}
