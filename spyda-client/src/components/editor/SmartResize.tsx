import { useMemo, useState } from 'react'
import type { DesignDocument, PercentBox } from '../../core/design-document'
import { anchors, resizeDesign, validSize, type Anchor } from '../../lib/smart-resize'
import { Maximize2 } from '../ui/icons'
import SpydaSelect from '../ui/SpydaSelect'
import EditorDialog, { ui } from './EditorDialog'
import LayerCanvas from './LayerCanvas'

const formats = [
  ['Square post', 1080, 1080], ['Portrait post', 1080, 1350], ['Story', 1080, 1920],
  ['Landscape', 1920, 1080], ['A4 print', 2480, 3508],
] as const

/** A small outline of the format's shape, drawn to scale. */
function Ratio({ w, h }: { w: number; h: number }) {
  const scale = 14 / Math.max(w, h)
  return <span aria-hidden className="inline-block rounded-[2px] ring-[1.5px] ring-current" style={{ width: Math.max(6, w * scale), height: Math.max(6, h * scale) }} />
}

export default function SmartResize({ source, images, fallback, missingFonts, onClose, onCreate }: {
  source: DesignDocument; images: Record<string, HTMLImageElement>; fallback: HTMLImageElement | null; missingFonts: ReadonlySet<string>
  onClose: () => void; onCreate: (doc: DesignDocument, label: string) => Promise<void>
}) {
  const [width, setWidth] = useState('1080'), [height, setHeight] = useState('1080')
  const [pins, setPins] = useState<Record<string, Anchor>>({}), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [focus, setFocus] = useState<number | null>(null)
  const w = Number(width), h = Number(height)
  const doc = useMemo(() => {
    if (!validSize(w) || !validSize(h)) return null
    const next = resizeDesign(source, w, h, pins)
    if (focus !== null) for (const o of next.objects) if (o.kind === 'background' && o.legacy.resizeCover) o.legacy.resizeFocus = focus
    return next
  }, [source, w, h, pins, focus])
  const backdrop = doc?.objects.find(o => o.kind === 'background' && o.legacy.resizeCover && o.status.visible && !o.status.removed)
  const originalBoxes = useMemo(() => Object.fromEntries(source.objects.flatMap(o => o.transform.bounds ? [[o.id, o.transform.bounds]] : [])) as Record<string, PercentBox>, [source])
  const targets = new Map<string, string>()
  for (const obj of source.objects) {
    if (obj.status.removed || !obj.status.visible || !obj.transform.bounds || obj.kind === 'background') continue
    const group = obj.relationships.groupId, key = group ? 'group:' + group : obj.id
    targets.set(key, targets.has(key) ? targets.get(key)! + ', ' + obj.name : obj.name)
  }
  const format = formats.find(f => f[1] === w && f[2] === h)?.[0] || 'Custom'
  async function create() {
    if (!doc || busy) return
    setBusy(true); setError('')
    try { await onCreate(doc, format); onClose() } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the resized copy.'); setBusy(false) }
  }

  return (
    <EditorDialog
      icon={Maximize2}
      title="Smart Resize"
      description="Preview your design in a new size and save it as a separate, editable copy. The original stays as it is."
      width={940}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto hidden text-[11px] text-muted-foreground sm:inline">{doc ? `${format} · ${w} × ${h} px` : 'Choose a size'}</span>
          <button type="button" className={ui.secondary} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className={ui.primary} disabled={!doc || busy} onClick={() => void create()}>{busy ? 'Saving…' : 'Create resized copy'}</button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[1fr_272px]">
        <div aria-label="Resized design preview" inert className="h-[32dvh] min-w-0 sm:h-[min(56vh,460px)] overflow-hidden rounded-2xl bg-[#17191c] ring-1 ring-white/[0.05]">
          {doc ? <LayerCanvas document={doc} images={images} fallbackImage={fallback} fallbackBoxes={originalBoxes} selectedId={null} onSelect={() => {}} onGeometryChange={() => {}} missingFonts={missingFonts} className="h-full w-full" /> : (
            <div className="flex h-full items-center justify-center p-6 text-center text-[12px] text-muted-foreground">Enter a width and height to see the preview.</div>
          )}
        </div>

        <fieldset disabled={busy} className="min-w-0 space-y-5">
          <div>
            <span className={ui.label}>Format</span>
            <div className="grid grid-cols-2 gap-1.5">
              {formats.map(([name, x, y]) => (
                <button key={name} type="button" aria-pressed={x === w && y === h} onClick={() => { setWidth(String(x)); setHeight(String(y)) }}
                  className="flex h-10 items-center gap-2.5 rounded-xl bg-white/[0.03] px-3 text-left text-[11.5px] text-muted-foreground ring-1 ring-white/[0.06] transition-colors hover:text-foreground aria-pressed:bg-primary/[0.12] aria-pressed:text-primary aria-pressed:ring-primary/30">
                  <span className="flex w-4 shrink-0 justify-center"><Ratio w={x} h={y} /></span>
                  <span className="min-w-0 leading-tight"><span className="block truncate font-medium">{name}</span><span className="block text-[9.5px] opacity-70">{x} × {y}</span></span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={ui.label}>Custom size</span>
            <div className="flex items-center gap-2">
              {([['Width', width, setWidth, 'W'], ['Height', height, setHeight, 'H']] as const).map(([label, value, set, short]) => (
                <label key={label} className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[10.5px] font-semibold text-muted-foreground">{short}</span>
                  <input aria-label={`${label} in pixels`} className={`${ui.input} pl-7 pr-8 font-mono tabular-nums`} inputMode="numeric" value={value} onChange={e => set(e.target.value.replace(/[^0-9]/g, ''))} />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">px</span>
                </label>
              ))}
            </div>
            {!doc ? <p role="alert" className="mt-2 text-[11px] text-amber-300">Use whole pixels from 64 to 8000.</p> : null}
          </div>

          {backdrop ? (
            <div>
              <span className={ui.label}>Background crop</span>
              <input aria-label="Background crop position" type="range" min="-1" max="1" step="0.02" className="block w-full accent-[hsl(var(--primary))]" value={Number(backdrop.legacy.resizeFocus) || 0} onChange={e => setFocus(Number(e.target.value))} />
              <div className="mt-1 flex justify-between text-[10px] text-muted-foreground"><span>Start</span><span>Centre</span><span>End</span></div>
            </div>
          ) : null}

          <div>
            <span className={ui.label}>Layer pins</span>
            <p className="mb-2 text-[11px] leading-4 text-muted-foreground">Auto keeps the original spacing. Pin a layer to hold it near an edge or the centre.</p>
            <ul className={`${ui.card} max-h-56 divide-y divide-white/[0.05] overflow-y-auto slim-scroll`}>
              {[...targets].map(([key, name]) => (
                <li key={key} className="flex items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-[11.5px]" title={name}>{name}</span>
                  <SpydaSelect
                    ariaLabel={'Pin ' + name}
                    value={pins[key] || 'Auto'}
                    options={anchors.map(a => ({ value: a, label: a }))}
                    onChange={value => setPins({ ...pins, [key]: value as Anchor })}
                    className={`flex h-7 w-[104px] shrink-0 rounded-full px-3 text-[11px] hover:bg-white/[0.08] ${pins[key] && pins[key] !== 'Auto' ? 'bg-primary/[0.12] text-primary' : 'bg-white/[0.05]'}`}
                    menuWidth={150}
                  />
                </li>
              ))}
              {!targets.size ? <li className="px-3 py-3 text-[11px] text-muted-foreground">No layers to pin.</li> : null}
            </ul>
          </div>
        </fieldset>
      </div>
      {error ? <p role="alert" className="mt-4 rounded-xl bg-red-500/10 px-3 py-2 text-[11.5px] text-red-200">{error}</p> : null}
    </EditorDialog>
  )
}
