import type { DesignObject } from '../../core/design-document'
import { GLOW_PRESETS, type Aura } from '../../lib/color-glow'
import { ColorSwatch } from '../ui/ColorPicker'
import { Plus, X } from '../ui/icons'

/** A small round preview of a glow's colours, as soft overlapping clouds. */
export function GlowSwatch({ colors, className = '' }: { colors: string[]; className?: string }) {
  const spots = colors.length === 1
    ? [`radial-gradient(circle at 50% 50%, ${colors[0]} 0%, transparent 70%)`]
    : colors.map((color, i) => {
        const angle = (i / colors.length) * Math.PI * 2 - Math.PI / 2
        return `radial-gradient(circle at ${50 + Math.cos(angle) * 18}% ${50 + Math.sin(angle) * 18}%, ${color} 0%, transparent 62%)`
      })
  return <span aria-hidden="true" className={`block rounded-full ${className}`} style={{ backgroundImage: spots.join(', '), backgroundColor: '#ffffff' }} />
}

const MODES: ReadonlyArray<{ blend: NonNullable<NonNullable<DesignObject['style']['fx']>['blend']>; label: string; hint: string }> = [
  { blend: 'normal', label: 'Paint', hint: 'Solid colour cloud' },
  { blend: 'screen', label: 'Light', hint: 'Glows like light on top of what is under it' },
  { blend: 'soft-light', label: 'Tint', hint: 'Tints the picture or shapes under it, keeping their detail' },
  { blend: 'color', label: 'Colour', hint: 'Recolours what is under it' },
  { blend: 'multiply', label: 'Shade', hint: 'Darkens what is under it with colour' },
]

/**
 * The inspector for colour glows. On a glow layer: its colours, softness, how
 * it mixes with what is under it, and where it sits. On any other layer: one
 * tap wraps it in a glow, like the light around the person on a flyer.
 */
export default function GlowPanel({ object, disabled, onFx, onGlowBehind, onSendTo, onBlend }: {
  object: DesignObject
  disabled: boolean
  onFx: (patch: Record<string, unknown>) => void
  onGlowBehind?: (colors: string[]) => void
  onSendTo?: (where: 'back' | 'front') => void
  onBlend: (blend: string) => void
}) {
  const aura = object.style.fx?.aura as Aura | null | undefined
  const blend = object.style.fx?.blend ?? 'normal'
  const button = 'flex h-7 items-center justify-center rounded-md text-[10.5px] font-medium transition-colors disabled:opacity-40'

  if (!aura) {
    if (!onGlowBehind || object.kind === 'background') return null
    return (
      <section className="space-y-1.5 border-t border-white/[0.06] pt-3">
        <h3 className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">Colour glow behind</h3>
        <p className="text-[10px] leading-4 text-muted-foreground">Wraps this layer in soft colour that spills onto the background. Works best on a cut-out photo.</p>
        <div className="grid grid-cols-6 gap-1.5">
          {GLOW_PRESETS.map(preset => (
            <button key={preset.id} type="button" disabled={disabled} onClick={() => onGlowBehind(preset.colors)} title={preset.name} aria-label={`Add a ${preset.name} glow behind`}
              className="aspect-square rounded-full p-0.5 ring-1 ring-white/10 transition-transform hover:scale-110 hover:ring-primary/60 disabled:opacity-40">
              <GlowSwatch colors={preset.colors} className="h-full w-full" />
            </button>
          ))}
        </div>
      </section>
    )
  }

  const setAura = (patch: Partial<Aura>) => onFx({ aura: { ...aura, ...patch } })
  const setColor = (index: number, color: string | null) => {
    if (!color) return
    setAura({ colors: aura.colors.map((value, i) => (i === index ? color : value)) })
  }

  return (
    <section className="space-y-2.5 border-t border-white/[0.06] pt-3">
      <h3 className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">Colour glow</h3>
      <div>
        <p className="mb-1 text-[10px] text-muted-foreground">Colours</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {aura.colors.map((color, index) => (
            <span key={index} className="group relative">
              <ColorSwatch label={`Glow colour ${index + 1}`} size={28} value={color} allowNone={false} onChange={next => setColor(index, next)} />
              {aura.colors.length > 1 ? (
                <button type="button" disabled={disabled} onClick={() => setAura({ colors: aura.colors.filter((_, i) => i !== index) })} aria-label={`Remove glow colour ${index + 1}`}
                  className="absolute -right-1 -top-1 hidden h-4 w-4 place-items-center rounded-full bg-black text-white ring-1 ring-white/30 group-hover:grid [@media(hover:none)]:grid">
                  <X className="h-2.5 w-2.5" />
                </button>
              ) : null}
            </span>
          ))}
          {aura.colors.length < 4 ? (
            <button type="button" disabled={disabled} onClick={() => setAura({ colors: [...aura.colors, '#ffb36b'] })} aria-label="Add a glow colour" title="Add a colour"
              className="grid h-7 w-7 place-items-center rounded-full border border-dashed border-white/25 text-muted-foreground hover:border-primary hover:text-primary disabled:opacity-40">
              <Plus className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>
      <div>
        <p className="mb-1 text-[10px] text-muted-foreground">Palettes</p>
        <div className="grid grid-cols-6 gap-1.5">
          {GLOW_PRESETS.map(preset => (
            <button key={preset.id} type="button" disabled={disabled} onClick={() => setAura({ colors: preset.colors })} title={preset.name} aria-label={`Use the ${preset.name} palette`}
              className="aspect-square rounded-full p-0.5 ring-1 ring-white/10 transition-transform hover:scale-110 hover:ring-primary/60 disabled:opacity-40">
              <GlowSwatch colors={preset.colors} className="h-full w-full" />
            </button>
          ))}
        </div>
      </div>
      <label className="block">
        <span className="mb-1 flex justify-between text-[10px] text-muted-foreground"><span>Softness</span><span className="font-mono">{Math.round(aura.softness * 100)}%</span></span>
        <input type="range" min={0} max={100} value={Math.round(aura.softness * 100)} disabled={disabled}
          onChange={event => setAura({ softness: Number(event.target.value) / 100 })} aria-label="Glow softness" className="w-full accent-[#9dfab0]" />
      </label>
      <div>
        <p className="mb-1 text-[10px] text-muted-foreground">Mix with what is under it</p>
        <div className="grid grid-cols-5 gap-1">
          {MODES.map(mode => (
            <button key={mode.blend} type="button" disabled={disabled} onClick={() => onBlend(mode.blend)} title={mode.hint} aria-pressed={blend === mode.blend}
              className={`${button} ${blend === mode.blend ? 'bg-primary/20 text-primary ring-1 ring-primary/40' : 'bg-white/[0.04] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground'}`}>
              {mode.label}
            </button>
          ))}
        </div>
      </div>
      {onSendTo ? (
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" disabled={disabled} onClick={() => onSendTo('back')} className={`${button} bg-white/[0.04] text-foreground/85 hover:bg-white/[0.08]`}>Behind everything</button>
          <button type="button" disabled={disabled} onClick={() => onSendTo('front')} className={`${button} bg-white/[0.04] text-foreground/85 hover:bg-white/[0.08]`}>Over everything</button>
        </div>
      ) : null}
      <p className="text-[10px] leading-4 text-muted-foreground">Behind everything colours the background; over everything with Tint or Light spills the colour onto people and shapes.</p>
    </section>
  )
}
