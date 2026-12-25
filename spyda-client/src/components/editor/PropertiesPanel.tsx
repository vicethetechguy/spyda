import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ColorSwatch } from '../ui/ColorPicker'
import type { DesignEditIntent } from '../../core/constraint-engine'
import type { DesignObject, PercentBox } from '../../core/design-document'
import { BUNDLED_FAMILIES, loadFontPreviews, previewFamily } from '../../lib/fonts'
import { ArrowDown, ArrowUp, Copy, ImagePlus, Loader2, Lock, LockOpen, Shapes, Sparkles, Trash2, Wand2, WandSparkles } from '../ui/icons'
import EffectsPanel from './EffectsPanel'
import GlowPanel from './GlowPanel'
import { FONT_ACCEPT, addCustomFont, customFontsReady, listCustomFonts, onCustomFontsChange, removeCustomFont } from '../../lib/custom-fonts'
import ImageColorsPanel from './ImageColorsPanel'
import { TextAlignControls, type HorizontalAlign } from './TextAlignControls'
import SpydaSelect from '../ui/SpydaSelect'
import { TEXT_STYLE_PRESETS, presetEdits, type TextStylePreset } from '../../lib/text-effects'
import { coverCrop, maskShapes, newMask } from '../../lib/photo-masks'
import type { EnhanceStrength } from '../../lib/image-enhance'
import type { VectorizeOptions } from '../../lib/vectorize'
import type { LibraryShape } from '../../lib/shape-library'
import { ShapeGlyph } from './ShapesPanel'

/**
 * The inspector, laid out like Figma's Design panel: align, position and size
 * in real pixels, rotation and flips, roundness and opacity, fill and stroke
 * with typed hex codes, typography, and picture tools. Every change is one
 * edit intent, so it undoes like any other.
 */

type PropertiesPanelProps = {
  object: DesignObject
  /** The loaded picture behind an image layer, for its colours. */
  image?: HTMLImageElement
  canvas: { width: number; height: number }
  onIntent: (intent: DesignEditIntent) => void
  onReplaceImage: (file: File) => void
  /** Phones open the gallery drawer here; returns false when the file window should open instead. */
  onBrowsePictures?: () => boolean
  onRemoveBackground: () => void
  onMagicLayers: () => void
  onDuplicate: () => void
  onDelete: () => void
  onReorder: (direction: 'up' | 'down') => void
  pictureBusy: 'background' | 'magic' | 'enhance' | 'vectorize' | null
  /** Image Enhancer: restores clarity, detail and colour. */
  onEnhance?: (strength: EnhanceStrength) => void
  /** Vectorize: trace the layer into editable vector shapes, or download it as an SVG. */
  onVectorize?: (options: VectorizeOptions, output: 'layers' | 'svg') => void
  /** Plays the design, to see this layer's animation. */
  onPreview?: () => void
  /** Several edits as one undo step (a text style sets colour, outline and effects together). */
  onIntents?: (intents: DesignEditIntent[], label: string, coalesceKey?: string) => void
  /** A shape layer: put a photo inside it (the shape becomes the photo's frame). */
  onFillWithPhoto?: () => void
  /** Wraps the layer in a colour glow just behind it. */
  onGlowBehind?: (colors: string[]) => void
  /** Moves the layer behind every other layer (above the background) or in front of them all. */
  onSendTo?: (where: 'back' | 'front') => void
  /** Saves this layer (and its group) to My elements, to reuse in any design. */
  onSaveElement?: () => void
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i

function normaliseHex(value: string) {
  const match = HEX.exec(value.trim())
  if (!match) return null
  const body = match[1].length === 3 ? match[1].split('').map(char => char + char).join('') : match[1]
  return `#${body.toUpperCase()}`
}

const round = (value: number, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits

const WEIGHT_NAMES: Record<string, string> = { '300': 'Light', '400': 'Regular', '500': 'Medium', '600': 'Semibold', '700': 'Bold', '800': 'Extra bold' }

/** A labelled slider with its exact value beside it; double-click the slider to reset. */
function SpacingRow({ label, short, value, min, max, step, reset, suffix, disabled, onChange }: {
  label: string; short?: string; value: number; min: number; max: number; step: number; reset: number; suffix?: string; disabled?: boolean; onChange: (value: number) => void
}) {
  return (
    <label className="flex items-center gap-2 text-[10px] text-muted-foreground">
      <span className="w-[54px] shrink-0 whitespace-nowrap" title={label}>{short ?? label}</span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={event => onChange(Number(event.target.value))} onDoubleClick={() => onChange(reset)} aria-label={label} className="min-w-0 flex-1 accent-[#9dfab0] disabled:opacity-40" />
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={round(value, 2)}
        disabled={disabled}
        onChange={event => { const next = Number(event.target.value); if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next))) }}
        aria-label={`${label} value`}
        className="h-6 w-12 rounded bg-white/[0.05] px-1 text-right font-mono text-[10px] text-foreground outline-none focus:ring-1 focus:ring-primary/60 disabled:opacity-40"
      />
      {suffix ? <span className="-ml-1 w-3 text-[9px]">{suffix}</span> : null}
    </label>
  )
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-white/[0.06] px-0.5 py-2.5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[10px] font-semibold text-foreground/90">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** A compact number field: commits on Enter or blur, arrows step (Shift for 10). */
function NumberField({ label, value, onCommit, step = 1, min, max, suffix, disabled, title }: {
  label: string
  value: number
  onCommit: (value: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
  disabled?: boolean
  title?: string
}) {
  const [draft, setDraft] = useState(String(round(value)))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setDraft(String(round(value)))
  }, [value])

  const commit = (raw: string) => {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) {
      setDraft(String(round(value)))
      return
    }
    const bounded = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, parsed))
    setDraft(String(round(bounded)))
    if (round(bounded, 3) !== round(value, 3)) onCommit(bounded)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') (event.target as HTMLInputElement).blur()
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const delta = (event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1)
      commit(String((Number(draft) || 0) + delta))
    }
  }

  return (
    <label title={title} className={`flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-white/[0.04] px-2 focus-within:ring-1 focus-within:ring-primary/60 ${disabled ? 'opacity-40' : ''}`}>
      <span className="min-w-3 shrink-0 text-[10px] text-muted-foreground">{label}</span>
      <input
        inputMode="decimal"
        value={draft}
        disabled={disabled}
        onFocus={() => { focused.current = true }}
        onBlur={event => { focused.current = false; commit(event.target.value) }}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[11px] tabular-nums outline-none"
      />
      {suffix ? <span className="text-[10px] text-muted-foreground">{suffix}</span> : null}
    </label>
  )
}

/** A colour: the picker and a hex field you can type a code into. */
function ColourField({ value, onCommit, disabled, allowNone = true }: { value: string | null; onCommit: (value: string | null) => void; disabled?: boolean; allowNone?: boolean }) {
  const hex = normaliseHex(value || '')
  const [draft, setDraft] = useState(hex ?? '')
  const [invalid, setInvalid] = useState(false)
  useEffect(() => { setDraft(normaliseHex(value || '') ?? '') }, [value])

  const commit = (raw: string) => {
    if (!raw.trim() && allowNone) {
      setInvalid(false)
      if (value) onCommit(null)
      return
    }
    const next = normaliseHex(raw)
    if (!next) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    setDraft(next)
    if (next !== hex) onCommit(next)
  }

  return (
    <div className={`flex items-center gap-1.5 ${disabled ? 'pointer-events-none opacity-40' : ''}`}>
      <ColorSwatch label="Pick a colour" value={hex} allowNone={allowNone} onChange={next => { if (next !== hex) onCommit(next) }} />
      <label className={`flex h-7 min-w-0 flex-1 items-center rounded-md bg-white/[0.04] px-2 focus-within:ring-1 ${invalid ? 'ring-1 ring-red-400/70' : 'focus-within:ring-primary/60'}`}>
        <span className="sr-only">Hex colour</span>
        <input
          value={draft}
          placeholder={allowNone ? 'None' : '#FFFFFF'}
          spellCheck={false}
          onChange={event => { setDraft(event.target.value); setInvalid(false) }}
          onBlur={event => commit(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }}
          className="min-w-0 flex-1 bg-transparent font-mono text-[11px] uppercase outline-none placeholder:normal-case placeholder:text-muted-foreground/60"
        />
      </label>
    </div>
  )
}

function IconButton({ label, onClick, children, active, disabled }: { label: string; onClick: () => void; children: ReactNode; active?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={`spyda-glass flex h-8 min-w-0 flex-1 items-center justify-center rounded-md transition-colors disabled:opacity-30 ${active ?'bg-primary/15 text-primary':'text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'}`}
    >
      {children}
    </button>
  )
}

/** Small drawn glyphs for alignment, flips and the proportion lock. */
function Glyph({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    'align-left': <><path d="M4 3v18" /><rect x="7" y="6" width="11" height="4" rx="1" /><rect x="7" y="14" width="7" height="4" rx="1" /></>,
    'align-center': <><path d="M12 3v18" /><rect x="5" y="6" width="14" height="4" rx="1" /><rect x="8" y="14" width="8" height="4" rx="1" /></>,
    'align-right': <><path d="M20 3v18" /><rect x="6" y="6" width="11" height="4" rx="1" /><rect x="10" y="14" width="7" height="4" rx="1" /></>,
    'align-top': <><path d="M3 4h18" /><rect x="6" y="7" width="4" height="11" rx="1" /><rect x="14" y="7" width="4" height="7" rx="1" /></>,
    'align-middle': <><path d="M3 12h18" /><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="8" width="4" height="8" rx="1" /></>,
    'align-bottom': <><path d="M3 20h18" /><rect x="6" y="6" width="4" height="11" rx="1" /><rect x="14" y="10" width="4" height="7" rx="1" /></>,
    'flip-x': <><path d="M12 3v18" strokeDasharray="2 2" /><path d="M9 7 4 17h5V7Z" /><path d="M15 7l5 10h-5V7Z" /></>,
    'flip-y': <><path d="M3 12h18" strokeDasharray="2 2" /><path d="M7 9 17 4v5H7Z" /><path d="M7 15l10 5v-5H7Z" /></>,
    link: <><path d="M10 14a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1 1" /><path d="M14 10a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1-1" /></>,
    corner: <><path d="M5 19V11a6 6 0 0 1 6-6h8" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  )
}

export default function PropertiesPanel({
  object, image, canvas, onIntent, onReplaceImage, onBrowsePictures, onRemoveBackground, onMagicLayers, onDuplicate, onDelete, onReorder, pictureBusy, onPreview, onIntents, onFillWithPhoto, onEnhance, onVectorize, onGlowBehind, onSendTo, onSaveElement,
}: PropertiesPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const fontFileRef = useRef<HTMLInputElement | null>(null)
  const [fontError, setFontError] = useState<string | null>(null)
  // Uploaded fonts, kept on this device; the list updates when one is added.
  const [customFonts, setCustomFonts] = useState(listCustomFonts)
  useEffect(() => {
    const refresh = () => setCustomFonts(listCustomFonts())
    void customFontsReady().then(refresh)
    return onCustomFontsChange(refresh)
  }, [])
  const locked = object.protection.locked
  const can = (property: string) => !locked && object.protection.editableProperties.includes(property)
  const typography = object.style.typography ?? {}
  const onTypography = (patch: Record<string, unknown>) => onIntent({ objectId: object.id, property: 'typography', value: patch })
  const bounds = object.transform.bounds ?? { x: 0, y: 0, width: 100, height: 100 }
  const isText = object.kind === 'text' || object.kind === 'action'
  const isPicture = object.kind === 'image' || object.kind === 'logo' || object.kind === 'icon' || object.kind === 'qr-code'
  const isBackground = object.kind === 'background'
  const rounded = !isText && object.geometry?.type !== 'ellipse' && object.geometry?.type !== 'line' && object.geometry?.type !== 'path'
  const movable = !locked && !object.constraints.lockPosition && !isBackground
  /** Pinned by the person with the Lock button (protected layers say so separately). */
  const pinned = !locked && object.constraints.lockPosition && !isBackground

  const setBounds = (next: Partial<PercentBox>) => {
    if (!movable) return
    onIntent({ objectId: object.id, property: 'bounds', value: { ...bounds, ...next }, explicitGeometryChange: true })
  }
  const toPx = (percent: number, axis: 'x' | 'y') => (percent / 100) * (axis === 'x' ? canvas.width : canvas.height)
  const toPercent = (px: number, axis: 'x' | 'y') => (px / (axis === 'x' ? canvas.width : canvas.height)) * 100
  const setSize = (axis: 'width' | 'height', px: number) => {
    const percent = toPercent(Math.max(1, px), axis === 'width' ? 'x' : 'y')
    if (!object.constraints.lockAspectRatio) {
      setBounds({ [axis]: percent })
      return
    }
    // Proportions locked: the other side follows, in pixels, not percent.
    const widthPx = axis === 'width' ? Math.max(1, px) : Math.max(1, px) * (toPx(bounds.width, 'x') / Math.max(1, toPx(bounds.height, 'y')))
    const heightPx = axis === 'height' ? Math.max(1, px) : Math.max(1, px) / (toPx(bounds.width, 'x') / Math.max(1, toPx(bounds.height, 'y')))
    setBounds({ width: toPercent(widthPx, 'x'), height: toPercent(heightPx, 'y') })
  }
  const align = (where: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const next: Partial<PercentBox> = {
      left: { x: 0 }, center: { x: (100 - bounds.width) / 2 }, right: { x: 100 - bounds.width },
      top: { y: 0 }, middle: { y: (100 - bounds.height) / 2 }, bottom: { y: 100 - bounds.height },
    }[where]
    setBounds(next)
  }

  return (
    <div className="text-[11px]">
      <div className="flex items-center gap-2 px-0.5 pb-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white/[0.06] text-muted-foreground">
          {isPicture ? <ImagePlus className="h-3.5 w-3.5" /> : isText ? <span className="font-heading text-[11px] font-bold">T</span> : <Shapes className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[12px] font-semibold">{object.name}</p>
          <p className="text-[9px] uppercase tracking-[0.12em] text-muted-foreground">{object.geometry?.type === 'path' ? 'vector' : object.geometry?.type ?? object.kind}</p>
        </div>
        {!locked && !isBackground ? (
          <button
            type="button"
            onClick={() => onIntent({ objectId: object.id, property: 'layerLocked', value: !pinned })}
            aria-pressed={pinned}
            title={pinned ? 'Unlock: let this layer move again' : 'Lock in place: this layer will not move while you edit others'}
            className={`ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold ring-1 ring-inset transition-colors ${pinned ? 'bg-primary/15 text-primary ring-primary/40 hover:bg-primary/25' : 'text-muted-foreground ring-white/[0.1] hover:bg-white/[0.06] hover:text-foreground'}`}
          >
            {pinned ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
            {pinned ? 'Locked' : 'Lock'}
          </button>
        ) : null}
      </div>
      {pinned ? (
        <p className="mb-2 flex items-center gap-1.5 rounded-md bg-primary/[0.08] px-2 py-1.5 text-[10px] text-muted-foreground">
          <Lock className="h-3 w-3 text-primary" /> Locked in place. You can still change its look; tap Locked to move it again.
        </p>
      ) : null}
      {locked ? (
        <p className="mb-2 flex items-center gap-1.5 rounded-md bg-white/[0.04] px-2 py-1.5 text-[10px] text-muted-foreground">
          <Lock className="h-3 w-3" /> This layer is protected and cannot be edited.
        </p>
      ) : null}

      {isPicture ? (
        // Replace photo comes first: the new picture takes this one's place, frame, crop and focal point.
        <div className="pb-2.5">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={event => { const file = event.target.files?.[0]; if (file) onReplaceImage(file); event.target.value = '' }} />
          <button type="button" onClick={() => { if (!onBrowsePictures?.()) fileRef.current?.click() }} disabled={!can('assetRef')} className="group flex w-full items-center gap-2.5 rounded-xl bg-primary/[0.1] p-1.5 pr-3 text-left ring-1 ring-primary/25 transition-colors hover:bg-primary/[0.16] disabled:opacity-40">
            <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-black/30 ring-1 ring-white/10">
              {image ? <img src={image.src} alt="" className="h-full w-full object-cover" /> : null}
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100"><ImagePlus className="h-4 w-4 text-white" /></span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] font-semibold text-primary">Replace photo</span>
              <span className="block truncate text-[9.5px] text-muted-foreground">Keeps the frame, crop and position</span>
            </span>
            <ImagePlus className="h-4 w-4 shrink-0 text-primary" />
          </button>
        </div>
      ) : null}

      {!isBackground ? (
        <Section title="Align to frame">
          <div className="flex gap-1.5">
            {(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map(where => (
              <IconButton key={where} label={`Align ${where}`} onClick={() => align(where)} disabled={!movable}>
                <Glyph name={`align-${where}`} />
              </IconButton>
            ))}
          </div>
        </Section>
      ) : null}

      {isText ? (
        <Section title="Align text">
          <TextAlignControls
            textAlign={(object.style.textAlign as HorizontalAlign | null) ?? 'left'}
            verticalAlign={typography.verticalAlign ?? 'middle'}
            disabled={locked}
            onChange={patch => {
              if (patch.textAlign && can('textAlign')) onIntent({ objectId: object.id, property: 'textAlign', value: patch.textAlign })
              if (patch.verticalAlign) onTypography({ verticalAlign: patch.verticalAlign })
            }}
          />
        </Section>
      ) : null}

      <Section title="Position">
        <div className="grid grid-cols-2 gap-1.5">
          <NumberField label="X" value={toPx(bounds.x, 'x')} onCommit={px => setBounds({ x: toPercent(px, 'x') })} disabled={!movable} />
          <NumberField label="Y" value={toPx(bounds.y, 'y')} onCommit={px => setBounds({ y: toPercent(px, 'y') })} disabled={!movable} />
          <NumberField label="W" value={toPx(bounds.width, 'x')} min={1} onCommit={px => setSize('width', px)} disabled={!movable} />
          <div className="flex gap-1.5">
            <div className="min-w-0 flex-1">
              <NumberField label="H" value={toPx(bounds.height, 'y')} min={1} onCommit={px => setSize('height', px)} disabled={!movable} />
            </div>
            <button
              type="button"
              title={object.constraints.lockAspectRatio ? 'Proportions locked' : 'Lock proportions'}
              aria-label="Lock proportions"
              aria-pressed={object.constraints.lockAspectRatio}
              disabled={!movable}
              onClick={() => onIntent({ objectId: object.id, property: 'lockAspectRatio', value: !object.constraints.lockAspectRatio })}
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-30 ${object.constraints.lockAspectRatio ? 'bg-primary/20 text-primary' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}
            >
              <Glyph name="link" />
            </button>
          </div>
          <NumberField
            label="Rotate"
            suffix="°"
            title="Rotation"
            value={object.transform.rotation}
            min={-360}
            max={360}
            onCommit={degrees => movable && onIntent({ objectId: object.id, property: 'rotation', value: degrees, explicitGeometryChange: true })}
            disabled={!movable || object.constraints.lockRotation}
          />
          <div className="flex gap-1.5">
            <IconButton label="Flip horizontal" active={object.transform.flipX} disabled={!movable} onClick={() => onIntent({ objectId: object.id, property: 'flipX', value: !object.transform.flipX })}>
              <Glyph name="flip-x" />
            </IconButton>
            <IconButton label="Flip vertical" active={object.transform.flipY} disabled={!movable} onClick={() => onIntent({ objectId: object.id, property: 'flipY', value: !object.transform.flipY })}>
              <Glyph name="flip-y" />
            </IconButton>
          </div>
        </div>
      </Section>

      <Section title="Opacity">
        <NumberField
          label="Opacity"
          title="How see-through the layer is: 100% is solid"
          value={object.transform.opacity * 100}
          min={0}
          max={100}
          suffix="%"
          onCommit={percent => onIntent({ objectId: object.id, property: 'opacity', value: percent / 100 })}
          disabled={!can('opacity')}
        />
      </Section>

      {rounded ? (
      <Section title="Round corners">
        <NumberField
          label="Radius"
          title="How round the corners are"
          value={object.style.borderRadius ?? 0}
          min={0}
          suffix="px"
          onCommit={radius => onIntent({ objectId: object.id, property: 'borderRadius', value: radius })}
          disabled={!can('borderRadius')}
        />
        {can('borderRadius') ? (
          <input
            type="range"
            aria-label="Round corners"
            min={0}
            max={Math.round(Math.min(toPx(bounds.width, 'x'), toPx(bounds.height, 'y')) / 2)}
            value={Math.min(object.style.borderRadius ?? 0, Math.round(Math.min(toPx(bounds.width, 'x'), toPx(bounds.height, 'y')) / 2))}
            onChange={event => onIntent({ objectId: object.id, property: 'borderRadius', value: Number(event.target.value) })}
            className="mt-2 w-full accent-[#9dfab0]"
          />
        ) : null}
      </Section>
      ) : null}

      {can('fill') || (isBackground && object.protection.editableProperties.includes('fill')) ? (
        <Section title="Fill">
          <ColourField value={object.style.fill} onCommit={value => onIntent({ objectId: object.id, property: 'fill', value: value ?? '' })} />
        </Section>
      ) : null}

      {can('stroke') ? (
        <Section title="Stroke">
          <div className="space-y-1.5">
            <ColourField value={object.style.stroke} onCommit={value => onIntent({ objectId: object.id, property: 'stroke', value: value ?? '' })} />
            {object.style.stroke && can('strokeWidth') ? (
              <NumberField label="Width" title="Stroke width" value={object.style.strokeWidth ?? 1} min={0} max={200} onCommit={width => onIntent({ objectId: object.id, property: 'strokeWidth', value: width })} />
            ) : null}
          </div>
        </Section>
      ) : null}

      {isText ? (
        <Section title="Text">
          <div className="space-y-1.5">
            <textarea
              id="spyda-layer-text"
              value={object.content.text ?? ''}
              onChange={event => onIntent({ objectId: object.id, property: 'text', value: event.target.value })}
              rows={2}
              disabled={!can('text')}
              className="w-full resize-y rounded-md bg-white/[0.04] px-2 py-1.5 text-[12px] leading-5 outline-none focus:ring-1 focus:ring-primary/60"
            />
            <SpydaSelect
              ariaLabel="Font"
              onOpen={loadFontPreviews}
              value={object.style.fontFamily ?? ''}
              onChange={value => onIntent({ objectId: object.id, property: 'fontFamily', value })}
              disabled={!can('fontFamily')}
              className="flex h-7 w-full rounded-md bg-white/[0.04] px-2 text-[11px] hover:bg-white/[0.08]"
              options={[
                { value: '', label: 'Default' },
                ...customFonts.map(font => ({ value: font.family, label: `${font.family}  ·  Yours`, style: { fontFamily: previewFamily(font.family) } })),
                ...BUNDLED_FAMILIES.map(font => ({ value: font.family, label: font.family, style: { fontFamily: previewFamily(font.family) } })),
                ...(object.style.fontFamily && !BUNDLED_FAMILIES.some(font => font.family === object.style.fontFamily) && !customFonts.some(font => font.family === object.style.fontFamily)
                  ? [{ value: object.style.fontFamily, label: object.style.fontFamily }]
                  : []),
              ]}
            />
            <input ref={fontFileRef} type="file" accept={FONT_ACCEPT} className="hidden" onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              setFontError(null)
              void addCustomFont(file)
                .then(family => onIntent({ objectId: object.id, property: 'fontFamily', value: family }))
                .catch(error => setFontError(error instanceof Error ? error.message : 'That font could not be added.'))
            }} />
            <button type="button" disabled={!can('fontFamily')} onClick={() => fontFileRef.current?.click()}
              className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-white/[0.14] text-[10.5px] font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary disabled:opacity-40">
              <span className="text-[13px] font-bold leading-none">+</span> Upload your own font
            </button>
            {fontError ? <p role="alert" className="text-[10px] text-red-300">{fontError}</p> : null}
            {customFonts.length ? (
              <details className="rounded-md bg-white/[0.02] px-2 py-1 text-[10.5px]">
                <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">Your fonts ({customFonts.length})</summary>
                <ul className="mt-1 space-y-0.5">
                  {customFonts.map(font => (
                    <li key={font.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate" style={{ fontFamily: previewFamily(font.family) }}>{font.family}</span>
                      <button type="button" onClick={() => void removeCustomFont(font.id)} aria-label={`Remove ${font.family}`} title="Remove from your fonts (designs using it fall back to a similar font)"
                        className="grid h-5 w-5 place-items-center rounded text-muted-foreground hover:text-red-300"><Trash2 className="h-3 w-3" /></button>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            <div className="grid grid-cols-2 gap-1.5">
              <SpydaSelect
                ariaLabel="Font weight"
                value={object.style.fontWeight ?? '400'}
                onChange={value => onIntent({ objectId: object.id, property: 'fontWeight', value })}
                disabled={!can('fontWeight')}
                className="flex h-7 rounded-md bg-white/[0.04] px-2 text-[11px] hover:bg-white/[0.08]"
                options={['300', '400', '500', '600', '700', '800'].map(weight => ({ value: weight, label: WEIGHT_NAMES[weight], style: { fontWeight: Number(weight) } }))}
              />
              <NumberField label="Size" title="Font size" value={object.style.fontSize ?? 48} min={6} max={600} onCommit={size => onIntent({ objectId: object.id, property: 'fontSize', value: size })} disabled={!can('fontSize')} />
            </div>
            {/* Type style: bold, italic, underline, strikethrough and letter case. */}
            <div className="space-y-1.5">
              <div className="flex gap-1.5">
                <IconButton label="Bold" active={Number(object.style.fontWeight ?? 400) >= 600} disabled={!can('fontWeight')} onClick={() => onIntent({ objectId: object.id, property: 'fontWeight', value: Number(object.style.fontWeight ?? 400) >= 600 ? '400' : '700' })}><span className="text-[12px] font-bold">B</span></IconButton>
                <IconButton label="Italic" active={Boolean(typography.italic)} disabled={locked} onClick={() => onTypography({ italic: !typography.italic })}><span className="font-serif text-[12px] italic">I</span></IconButton>
                <IconButton label="Underline" active={Boolean(typography.underline)} disabled={locked} onClick={() => onTypography({ underline: !typography.underline })}><span className="text-[12px] underline">U</span></IconButton>
                <IconButton label="Strikethrough" active={Boolean(typography.strike)} disabled={locked} onClick={() => onTypography({ strike: !typography.strike })}><span className="text-[12px] line-through">S</span></IconButton>
              </div>
              <div className="flex gap-1.5">
                {([['none', 'Aa', 'As typed'], ['upper', 'AA', 'Uppercase'], ['lower', 'aa', 'Lowercase'], ['title', 'Tt', 'Title Case']] as const).map(([value, glyph, label]) => (
                  <IconButton key={value} label={label} active={(typography.case ?? 'none') === value} disabled={locked} onClick={() => onTypography({ case: value })}><span className="text-[10px] font-semibold">{glyph}</span></IconButton>
                ))}
              </div>
            </div>
            <div className="space-y-1 rounded-md bg-white/[0.02] p-1.5">
              <SpacingRow label="Line spacing" short="Line" value={object.style.lineHeight ?? 1.2} min={0.6} max={3} step={0.05} reset={1.2} suffix="×" disabled={!can('lineHeight')} onChange={value => onIntent({ objectId: object.id, property: 'lineHeight', value })} />
              <SpacingRow label="Letter spacing" short="Letter" value={object.style.letterSpacing ?? 0} min={-10} max={60} step={0.5} reset={0} disabled={!can('letterSpacing')} onChange={value => onIntent({ objectId: object.id, property: 'letterSpacing', value })} />
              <SpacingRow label="Paragraph spacing" short="Paragraph" value={typography.paragraphSpacing ?? 0} min={0} max={200} step={1} reset={0} disabled={locked} onChange={value => onTypography({ paragraphSpacing: value })} />
              <p className="text-[9px] leading-3 text-muted-foreground">Paragraph spacing adds room after each line break (Enter) in the text.</p>
            </div>
          </div>
        </Section>
      ) : null}

      {isText ? (
        <TextEffectsSection
          object={object}
          canvas={canvas}
          disabled={locked}
          onIntent={onIntent}
          onIntents={onIntents ?? (intents => intents.forEach(onIntent))}
        />
      ) : null}

      {isPicture ? (
        <Section title="Picture">
          <div className="space-y-1.5">
            <button type="button" onClick={onRemoveBackground} disabled={!can('assetRef') || Boolean(pictureBusy)} className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-white/[0.05] text-[11px] font-medium transition-colors hover:bg-white/[0.09] disabled:opacity-40">
              {pictureBusy === 'background' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              {pictureBusy === 'background' ? 'Removing background…' : 'Remove background'}
            </button>
            {onEnhance ? <EnhanceControls busy={pictureBusy} disabled={!can('assetRef') || Boolean(pictureBusy)} onEnhance={onEnhance} /> : null}
            <button type="button" onClick={onMagicLayers} disabled={Boolean(pictureBusy)} className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground disabled:opacity-40">
              {pictureBusy === 'magic' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {pictureBusy === 'magic' ? 'Finding the layers…' : 'Magic layers'}
            </button>
            <p className="text-[10px] leading-4 text-muted-foreground">Magic layers splits this picture, right here, into live text, its subject, its logos and a filled-in background. Undo puts it back.</p>
          </div>
        </Section>
      ) : null}

      {object.kind === 'image' && image ? (
        <FocalPointSection object={object} image={image} canvas={canvas} disabled={locked} onIntents={onIntents ?? (intents => intents.forEach(onIntent))} />
      ) : null}

      {isPicture && image ? (
        <PhotoFrameSection
          object={object}
          image={image}
          canvas={canvas}
          disabled={locked}
          onIntent={onIntent}
          onIntents={onIntents ?? (intents => intents.forEach(onIntent))}
        />
      ) : null}

      {onFillWithPhoto && !isText && !isPicture && !isBackground && object.geometry?.type !== 'line' && !(object.geometry?.type === 'path' && object.geometry.closed === false) ? (
        <Section title="Photo">
          <button type="button" onClick={onFillWithPhoto} disabled={locked} className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-primary/15 text-[11px] font-medium text-primary transition-colors hover:bg-primary/25 disabled:opacity-40">
            <ImagePlus className="h-3.5 w-3.5" /> Fill this shape with a photo
          </button>
          <p className="mt-1 text-[10px] leading-4 text-muted-foreground">The photo takes the shape's place and is cut to its outline.</p>
        </Section>
      ) : null}

      {(isPicture || isBackground) && image ? (
        <ImageColorsPanel image={image} fx={object.style.fx} disabled={locked} onFx={patch => onIntent({ objectId: object.id, property: 'fx', value: patch })} />
      ) : null}

      {onVectorize && !isBackground ? (
        <VectorizeSection object={object} busy={pictureBusy} disabled={Boolean(pictureBusy)} onVectorize={onVectorize} />
      ) : null}

      <GlowPanel object={object} disabled={locked} onGlowBehind={onGlowBehind} onSendTo={onSendTo}
        onFx={patch => onIntent({ objectId: object.id, property: 'fx', value: patch })}
        onBlend={blend => onIntent({ objectId: object.id, property: 'fx', value: { blend } })} />

      {!isBackground ? (
        <EffectsPanel object={object} disabled={locked} onPreview={onPreview} onFx={patch => onIntent({ objectId: object.id, property: 'fx', value: patch })} />
      ) : null}

      {!isBackground ? (
        <Section title="Arrange">
          <div className="flex gap-1.5">
            <IconButton label="Bring forward" onClick={() => onReorder('up')} disabled={locked}><ArrowUp className="h-3.5 w-3.5" /></IconButton>
            <IconButton label="Send backward" onClick={() => onReorder('down')} disabled={locked}><ArrowDown className="h-3.5 w-3.5" /></IconButton>
            <IconButton label="Duplicate" onClick={onDuplicate} disabled={locked}><Copy className="h-3.5 w-3.5" /></IconButton>
            <IconButton label="Delete" onClick={onDelete} disabled={locked}><Trash2 className="h-3.5 w-3.5" /></IconButton>
          </div>
          {onSaveElement ? (
            <button type="button" onClick={onSaveElement} className="mt-1.5 flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-white/[0.04] text-[10.5px] font-medium text-foreground/85 transition-colors hover:bg-primary/15 hover:text-primary">
              <Shapes className="h-3.5 w-3.5" /> Save as my element
            </button>
          ) : null}
        </Section>
      ) : null}
    </div>
  )
}

/**
 * Text effects: one-click styles, curved text, a long 3D shadow, a sticker
 * outline and a glow. Each slider drag is one undo step.
 */
function TextEffectsSection({ object, canvas, disabled, onIntent, onIntents }: {
  object: DesignObject
  canvas: { width: number; height: number }
  disabled: boolean
  onIntent: (intent: DesignEditIntent) => void
  onIntents: (intents: DesignEditIntent[], label: string, coalesceKey?: string) => void
}) {
  const fx = object.style.fx ?? {}
  const curve = object.style.typography?.curve ?? 0
  const setFx = (patch: Record<string, unknown>) => onIntent({ objectId: object.id, property: 'fx', value: patch })
  const ink = object.style.fill && object.style.fill !== 'rgba(0,0,0,0)' ? object.style.fill : '#ffffff'
  const glow = fx.shadow && fx.shadow.x === 0 && fx.shadow.y === 0 ? fx.shadow : null

  /** Bends the text; the box grows taller when the bend needs room, so the words stay inside it. */
  const setCurve = (value: number) => {
    const intents: DesignEditIntent[] = [{ objectId: object.id, property: 'typography', value: { curve: value || null } }]
    const box = object.transform.bounds
    if (box && value) {
      const widthPx = (box.width / 100) * canvas.width, heightPx = (box.height / 100) * canvas.height
      const fontPx = object.style.fontSize ?? heightPx * 0.6
      const needed = (Math.abs(value) / 100) * widthPx * 0.5 + fontPx * 1.4
      if (needed > heightPx + 0.5) {
        const height = (needed / canvas.height) * 100
        intents.push({ objectId: object.id, property: 'bounds', value: { ...box, y: box.y - (height - box.height) / 2, height }, explicitGeometryChange: true })
      }
    }
    onIntents(intents, 'Curve text', `curve:${object.id}`)
  }

  const apply = (preset: TextStylePreset) => {
    const edits = presetEdits(preset, object.style.fill)
    const intents: DesignEditIntent[] = [
      { objectId: object.id, property: 'fill', value: edits.fill },
      { objectId: object.id, property: 'stroke', value: edits.stroke },
      { objectId: object.id, property: 'strokeWidth', value: edits.strokeWidth },
      { objectId: object.id, property: 'fx', value: edits.fx },
      { objectId: object.id, property: 'typography', value: edits.typography },
    ]
    if (edits.fontWeight) intents.push({ objectId: object.id, property: 'fontWeight', value: edits.fontWeight })
    onIntents(intents, `Text style: ${preset.name}`)
  }

  const toggle = (label: string, on: boolean, onChange: (next: boolean) => void) => (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-4 w-7 shrink-0 rounded-full transition-colors disabled:opacity-40 ${on ? 'bg-primary' : 'bg-white/15'}`}
    >
      <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-[left] ${on ? 'left-3.5' : 'left-0.5'}`} />
    </button>
  )

  const row = (title: string, on: boolean, onChange: (next: boolean) => void, body: ReactNode) => (
    <div className="rounded-md bg-white/[0.02] p-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-foreground/90">{title}</span>
        {toggle(title, on, onChange)}
      </div>
      {on ? <div className="mt-1.5 space-y-1">{body}</div> : null}
    </div>
  )

  return (
    <Section title="Text effects">
      <div className="space-y-2">
        <div className="grid grid-cols-4 gap-1">
          {TEXT_STYLE_PRESETS.map(preset => (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => apply(preset)}
              title={preset.name}
              aria-label={`Text style: ${preset.name}`}
              className="flex flex-col items-center gap-0.5 rounded-md bg-[#26282d] px-1 pb-1 pt-1.5 transition-colors hover:bg-[#30333a] disabled:opacity-40"
            >
              <span
                className="font-heading text-[15px] font-extrabold leading-none"
                style={{ ...preset.preview, ...(preset.typography?.curve ? { display: 'inline-block', transform: 'perspective(40px) rotateX(18deg)', borderTop: '0' } : {}) }}
              >
                {preset.typography?.curve ? '⌒Aa' : 'Aa'}
              </span>
              <span className="w-full truncate text-center text-[8.5px] text-muted-foreground">{preset.name}</span>
            </button>
          ))}
        </div>

        <div className="space-y-1 rounded-md bg-white/[0.02] p-1.5">
          <SpacingRow
            label="Curve the text (double-click to straighten)"
            short="Curve"
            value={curve}
            min={-100}
            max={100}
            step={1}
            reset={0}
            disabled={disabled}
            onChange={setCurve}
          />
          <div className="flex gap-1">
            {([['Arch', 45], ['Circle', 100], ['Dip', -45], ['Straight', 0]] as const).map(([label, value]) => (
              <button
                key={label}
                type="button"
                disabled={disabled}
                onClick={() => setCurve(value)}
                className={`flex-1 rounded px-1 py-0.5 text-[9.5px] transition-colors disabled:opacity-40 ${Math.round(curve) === value ? 'bg-primary/20 text-primary' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {row('Long shadow (3D)', Boolean(fx.longShadow), on => setFx({ longShadow: on ? { color: '#111111', length: 24, angle: 45 } : null }), fx.longShadow ? (
          <>
            <ColourField value={fx.longShadow.color} allowNone={false} disabled={disabled} onCommit={color => setFx({ longShadow: { ...fx.longShadow!, color: color ?? '#111111' } })} />
            <SpacingRow label="Shadow length" short="Length" value={fx.longShadow.length} min={1} max={200} step={1} reset={24} disabled={disabled} onChange={length => setFx({ longShadow: { ...fx.longShadow!, length } })} />
            <SpacingRow label="Shadow direction" short="Angle" value={fx.longShadow.angle} min={0} max={360} step={1} reset={45} suffix="°" disabled={disabled} onChange={angle => setFx({ longShadow: { ...fx.longShadow!, angle } })} />
          </>
        ) : null)}

        {row('Sticker outline', Boolean(fx.sticker), on => setFx({ sticker: on ? { color: '#ffffff', width: 10 } : null }), fx.sticker ? (
          <>
            <ColourField value={fx.sticker.color} allowNone={false} disabled={disabled} onCommit={color => setFx({ sticker: { ...fx.sticker!, color: color ?? '#ffffff' } })} />
            <SpacingRow label="Outline thickness" short="Thickness" value={fx.sticker.width} min={1} max={80} step={1} reset={10} disabled={disabled} onChange={width => setFx({ sticker: { ...fx.sticker!, width } })} />
          </>
        ) : null)}

        {row('Glow', Boolean(glow), on => setFx({ shadow: on ? { color: ink, blur: 24, x: 0, y: 0, opacity: 1 } : null }), glow ? (
          <>
            <ColourField value={glow.color} allowNone={false} disabled={disabled} onCommit={color => setFx({ shadow: { ...glow, color: color ?? ink } })} />
            <SpacingRow label="Glow size" short="Size" value={glow.blur} min={1} max={120} step={1} reset={24} disabled={disabled} onChange={blur => setFx({ shadow: { ...glow, blur } })} />
          </>
        ) : null)}

        {row('Outline only', object.style.fill === 'rgba(0,0,0,0)', on => onIntents([
          { objectId: object.id, property: 'fill', value: on ? 'rgba(0,0,0,0)' : (object.style.stroke || '#ffffff') },
          { objectId: object.id, property: 'stroke', value: on ? (object.style.stroke || ink) : '' },
          { objectId: object.id, property: 'strokeWidth', value: on ? Math.max(2, object.style.strokeWidth ?? 0) : 0 },
        ], on ? 'Outline text' : 'Fill text'), (
          <p className="text-[9px] leading-3 text-muted-foreground">Set the outline colour and width under Stroke.</p>
        ))}
      </div>
    </Section>
  )
}

/**
 * Photo frame: cut a picture to a shape, then zoom and slide the picture
 * inside it, like placing a photo in a frame.
 */
function PhotoFrameSection({ object, image, canvas, disabled, onIntent, onIntents }: {
  object: DesignObject
  image: HTMLImageElement
  canvas: { width: number; height: number }
  disabled: boolean
  onIntent: (intent: DesignEditIntent) => void
  onIntents: (intents: DesignEditIntent[], label: string, coalesceKey?: string) => void
}) {
  const mask = object.style.fx?.mask ?? null
  const setMask = (patch: Partial<NonNullable<typeof mask>>) => {
    // Sliding by hand takes over from the focal point.
    if (mask) onIntent({ objectId: object.id, property: 'fx', value: { mask: { ...mask, ...patch }, ...('x' in patch || 'y' in patch ? { focus: null } : {}) } })
  }
  const choose = (item: LibraryShape | null) => {
    const box = object.transform.bounds
    const intents: DesignEditIntent[] = [{ objectId: object.id, property: 'fx', value: { mask: item ? newMask(item.id) : null } }]
    if (box) {
      // The frame takes the shape's own proportions (or, with no frame, the picture's), keeping its width and centre.
      const ratio = item ? item.aspect : image.naturalWidth / Math.max(1, image.naturalHeight)
      const widthPx = (box.width / 100) * canvas.width
      const height = ((widthPx / ratio) / canvas.height) * 100
      intents.push({ objectId: object.id, property: 'bounds', value: { ...box, y: box.y + (box.height - height) / 2, height }, explicitGeometryChange: true })
    }
    onIntents(intents, item ? `Frame: ${item.name.toLowerCase()}` : 'Remove frame')
  }
  return (
    <Section title="Photo frame">
      <div className="space-y-2">
        <div className="grid grid-cols-6 gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => choose(null)}
            title="No frame"
            aria-label="No frame"
            aria-pressed={!mask}
            className={`grid aspect-square place-items-center rounded-md text-[9px] transition-colors disabled:opacity-40 ${!mask ? 'bg-primary/20 text-primary ring-1 ring-primary/50' : 'bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08]'}`}
          >
            None
          </button>
          {maskShapes().map(item => (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => choose(item)}
              title={item.name}
              aria-label={`Frame: ${item.name}`}
              aria-pressed={mask?.shape === item.id}
              className={`grid aspect-square place-items-center rounded-md p-1.5 transition-colors disabled:opacity-40 ${mask?.shape === item.id ? 'bg-primary/20 text-primary ring-1 ring-primary/50' : 'bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'}`}
            >
              <ShapeGlyph item={item} className="h-full w-full" />
            </button>
          ))}
        </div>
        {mask ? (
          <div className="space-y-1 rounded-md bg-white/[0.02] p-1.5">
            <SpacingRow label="Zoom the photo inside the frame" short="Zoom" value={mask.zoom} min={1} max={5} step={0.05} reset={1} suffix="×" disabled={disabled} onChange={zoom => setMask({ zoom })} />
            <SpacingRow label="Slide the photo left or right" short="Left/right" value={mask.x} min={-1} max={1} step={0.01} reset={0} disabled={disabled} onChange={x => setMask({ x })} />
            <SpacingRow label="Slide the photo up or down" short="Up/down" value={mask.y} min={-1} max={1} step={0.01} reset={0} disabled={disabled} onChange={y => setMask({ y })} />
            <p className="text-[9px] leading-3 text-muted-foreground">Add a border under Stroke; it follows the frame. Double-click a slider to reset it.</p>
          </div>
        ) : null}
      </div>
    </Section>
  )
}

/** Image Enhancer: pick how strong, then enhance. Undo restores the original. */
function EnhanceControls({ busy, disabled, onEnhance }: { busy: string | null; disabled: boolean; onEnhance: (strength: EnhanceStrength) => void }) {
  const [strength, setStrength] = useState<EnhanceStrength>('balanced')
  const working = busy === 'enhance'
  return (
    <div className="space-y-1 rounded-md bg-white/[0.03] p-1.5 ring-1 ring-white/[0.05]">
      <div role="radiogroup" aria-label="Enhance strength" className="flex gap-1">
        {(['light', 'balanced', 'strong'] as const).map(level => (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={strength === level}
            disabled={disabled}
            onClick={() => setStrength(level)}
            className={`flex-1 rounded px-1 py-0.5 text-[10px] capitalize transition-colors disabled:opacity-40 ${strength === level ? 'bg-primary/20 text-primary' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}
          >
            {level}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => onEnhance(strength)} disabled={disabled} className="flex h-7 w-full items-center justify-center gap-1.5 rounded-md bg-white/[0.07] text-[11px] font-medium transition-colors hover:bg-white/[0.12] disabled:opacity-40">
        {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <WandSparkles className="h-3.5 w-3.5" />}
        {working ? 'Enhancing…' : 'Enhance picture'}
      </button>
      <p className="text-[9px] leading-3 text-muted-foreground">Cleans noise, sharpens details, adds clarity and restores faded colour. Undo puts the original back.</p>
    </div>
  )
}

/**
 * Vectorize: trace any layer (picture, logo, icon, shape or text) into flat
 * colour shapes that stay sharp at any size and can each be recoloured,
 * moved and reshaped, or download the trace as an SVG.
 */
function VectorizeSection({ object, busy, disabled, onVectorize }: {
  object: DesignObject
  busy: string | null
  disabled: boolean
  onVectorize: (options: VectorizeOptions, output: 'layers' | 'svg') => void
}) {
  const pixels = object.kind === 'image' || object.kind === 'logo' || object.kind === 'icon'
  const [options, setOptions] = useState<VectorizeOptions>(() => ({ colors: pixels ? 6 : 3, detail: 0.6, smooth: true, dropBackground: pixels }))
  const presets: { label: string; hint: string; value: Partial<VectorizeOptions> }[] = [
    { label: 'Logo', hint: 'Few colours, clean shapes', value: { colors: 3, detail: 0.5, smooth: true, dropBackground: true } },
    { label: 'Icon', hint: 'One or two colours, sharp', value: { colors: 2, detail: 0.7, smooth: false, dropBackground: true } },
    { label: 'Poster', hint: 'Bold flat-colour art', value: { colors: 6, detail: 0.45, smooth: true, dropBackground: false } },
    { label: 'Photo', hint: 'Most colours and detail', value: { colors: 12, detail: 0.85, smooth: true, dropBackground: false } },
  ]
  const working = busy === 'vectorize'
  const toggle = (label: string, key: 'smooth' | 'dropBackground') => (
    <label className="flex cursor-pointer items-center justify-between gap-2 text-[10px] text-foreground/85">
      {label}
      <input type="checkbox" checked={options[key]} disabled={disabled} onChange={event => setOptions(current => ({ ...current, [key]: event.target.checked }))} className="h-3 w-3 accent-[hsl(var(--primary))]" />
    </label>
  )
  return (
    <Section title="Vectorize">
      <div className="space-y-2">
        <div className="grid grid-cols-4 gap-1">
          {presets.map(preset => {
            const on = Object.entries(preset.value).every(([key, value]) => options[key as keyof VectorizeOptions] === value)
            return (
              <button
                key={preset.label}
                type="button"
                title={preset.hint}
                disabled={disabled}
                aria-pressed={on}
                onClick={() => setOptions(current => ({ ...current, ...preset.value }))}
                className={`rounded px-1 py-1 text-[10px] transition-colors disabled:opacity-40 ${on ? 'bg-primary/20 text-primary' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>
        <div className="space-y-1 rounded-md bg-white/[0.02] p-1.5">
          <SpacingRow label="How many colours to keep" short="Colours" value={options.colors} min={2} max={16} step={1} reset={6} disabled={disabled} onChange={colors => setOptions(current => ({ ...current, colors }))} />
          <SpacingRow label="How much small detail to trace" short="Detail" value={Math.round(options.detail * 100)} min={0} max={100} step={5} reset={60} suffix="%" disabled={disabled} onChange={detail => setOptions(current => ({ ...current, detail: detail / 100 }))} />
          {toggle('Smooth curves', 'smooth')}
          {toggle('Leave out the background', 'dropBackground')}
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={() => onVectorize(options, 'layers')} disabled={disabled} className="flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground transition-opacity disabled:opacity-40">
            {working ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shapes className="h-3.5 w-3.5" />}
            {working ? 'Tracing…' : 'Vectorize'}
          </button>
          <button type="button" onClick={() => onVectorize(options, 'svg')} disabled={disabled} title="Download the trace as an SVG file" className="h-7 rounded-md bg-white/[0.06] px-2.5 text-[11px] font-medium transition-colors hover:bg-white/[0.1] disabled:opacity-40">
            SVG
          </button>
        </div>
        <p className="text-[9px] leading-3 text-muted-foreground">Turns this layer into flat colour shapes, grouped, that stay sharp at any size: recolour, move or resize each one. The original is kept hidden underneath; undo puts it back.</p>
      </div>
    </Section>
  )
}

/**
 * Focal point: tap the part of the photo that matters (a face, a dish). Every
 * crop of it, in its frame and in every Smart Resize format, centres there.
 * The outline shows what the layer's box shows now.
 */
function FocalPointSection({ object, image, canvas, disabled, onIntents }: {
  object: DesignObject
  image: HTMLImageElement
  canvas: { width: number; height: number }
  disabled: boolean
  onIntents: (intents: DesignEditIntent[], label: string, coalesceKey?: string) => void
}) {
  const focus = object.style.fx?.focus ?? null
  const mask = object.style.fx?.mask ?? null
  const box = object.transform.bounds ?? { x: 0, y: 0, width: 100, height: 100 }
  const boxRatio = ((box.width / 100) * canvas.width) / Math.max(1, (box.height / 100) * canvas.height)
  const w = image.naturalWidth || 1, h = image.naturalHeight || 1
  const cut = coverCrop(w, h, boxRatio, mask ?? { zoom: 1, x: 0, y: 0 }, focus)
  const set = (next: { x: number; y: number } | null) => onIntents(
    [{ objectId: object.id, property: 'fx', value: { focus: next, ...(mask ? { mask: { ...mask, x: 0, y: 0 } } : {}) } }],
    next ? 'Set focal point' : 'Clear focal point',
    next ? `focus-${object.id}` : undefined,
  )
  const at = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const clamp = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
    set({ x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) })
  }
  return (
    <Section title="Focal point" action={focus ? <button type="button" disabled={disabled} onClick={() => set(null)} className="text-[10px] text-muted-foreground hover:text-foreground disabled:opacity-40">Reset</button> : null}>
      <div className="flex justify-center rounded-lg bg-black/25 p-1.5 ring-1 ring-white/[0.05]">
        <div
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Focal point"
          aria-valuetext={focus ? `${Math.round(focus.x * 100)}% across, ${Math.round(focus.y * 100)}% down` : 'Centre'}
          aria-disabled={disabled}
          className={`relative touch-none select-none overflow-hidden rounded-md ${disabled ? 'opacity-50' : 'cursor-crosshair'}`}
          style={{ aspectRatio: `${w} / ${h}`, width: w >= h ? '100%' : undefined, height: w < h ? 150 : undefined, maxHeight: 150 }}
          onPointerDown={event => { if (disabled) return; event.currentTarget.setPointerCapture(event.pointerId); at(event) }}
          onPointerMove={event => { if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) at(event) }}
          onKeyDown={event => {
            const step = event.shiftKey ? 0.1 : 0.02
            const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key]
            if (!move || disabled) return
            event.preventDefault(); event.stopPropagation()
            const from = focus ?? { x: 0.5, y: 0.5 }
            set({ x: Math.min(1, Math.max(0, from.x + move[0])), y: Math.min(1, Math.max(0, from.y + move[1])) })
          }}
        >
          <img src={image.src} alt="" draggable={false} className="pointer-events-none h-full w-full object-fill" />
          {/* What the layer shows now: the rest is dimmed. */}
          <span
            className="pointer-events-none absolute rounded-[3px] ring-1 ring-white/80"
            style={{ left: `${(cut.x / w) * 100}%`, top: `${(cut.y / h) * 100}%`, width: `${(cut.width / w) * 100}%`, height: `${(cut.height / h) * 100}%`, boxShadow: '0 0 0 999px rgba(0,0,0,0.5)' }}
          />
          <span
            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary/80 shadow-[0_0_0_3px_rgba(0,0,0,0.35)] transition-[left,top] duration-75"
            style={{ left: `${(focus?.x ?? 0.5) * 100}%`, top: `${(focus?.y ?? 0.5) * 100}%`, opacity: focus ? 1 : 0.55 }}
          />
        </div>
      </div>
      <p className="mt-1.5 text-[9.5px] leading-3 text-muted-foreground">{focus ? 'This spot stays in view in every frame, crop and resized format.' : 'Tap the face or dish that matters, and it stays in view in every format.'}</p>
    </Section>
  )
}
