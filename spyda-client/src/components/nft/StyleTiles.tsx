import { styles, type Collection } from '../../lib/nft'

/**
 * The art styles as moving pictures: one character, seen in each style. The
 * loops are recordings (scripts/nft-style-art), so they cost a phone nothing.
 * "Reference style" plays with the person's own picture once there is one.
 */

type Style = Collection['style']
const NAMES = Object.keys(styles) as Style[]
/** How the person's picture is shown on each card: whole, then closer. */
const CARDS = [
  { left: '19%', height: '64%', tilt: '-5deg', from: '1', at: '50% 50%', framed: true },
  { left: '52%', height: '76%', tilt: '2deg', from: '1.3', at: '50% 25%', framed: false },
  { left: '82%', height: '68%', tilt: '5deg', from: '1.7', at: '62% 35%', framed: false },
]

function Preview({ style }: { style: Style }) {
  const file = '/nft-styles/' + style.toLowerCase().replaceAll(' ', '-')
  const pixels = style === 'Pixel art'
  return (
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcSet={file + '-still.webp'} />
      {pixels ? <source srcSet={file + '.webp'} type="image/webp" /> : <source srcSet={file + '.avif'} type="image/avif" />}
      <img src={file + '-still.webp'} alt="" draggable={false} decoding="async" className="size-full object-cover" style={pixels ? { imageRendering: 'pixelated' } : undefined} />
    </picture>
  )
}

function OwnPicture({ src }: { src: string }) {
  return (
    <span className="absolute inset-0 bg-[linear-gradient(120deg,#3a2a63,#15324a)]">
      {CARDS.map((card, index) => (
        <span key={index} className="nft-style-card absolute top-1/2 aspect-square" style={{ left: card.left, height: card.height, ['--tilt' as string]: card.tilt, animationDelay: `${index * -1.7}s` }}>
          <span className={`block size-full overflow-hidden rounded-[9%] shadow-[0_6px_16px_rgba(0,0,0,0.45)] ${card.framed ? 'bg-white p-[4%]' : ''}`}>
            <span className="block size-full overflow-hidden rounded-[7%]">
              <img src={src} alt="" draggable={false} className="nft-style-zoom size-full object-cover" style={{ ['--from' as string]: card.from, transformOrigin: card.at, animationDelay: `${index * -2.3}s` }} />
            </span>
          </span>
        </span>
      ))}
    </span>
  )
}

export default function StyleTiles({ value, reference, disabled, onPick }: { value: Style; reference: string; disabled: boolean; onPick: (style: Style) => void }) {
  return (
    <div role="radiogroup" aria-label="Art direction" className="grid grid-cols-2 gap-2">
      {NAMES.map(style => {
        const wide = style === 'Reference style', on = value === style
        return (
          <button key={style} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onPick(style)}
            className={`min-w-0 select-none rounded-2xl p-1.5 text-left transition-[background-color,transform] duration-150 [-webkit-touch-callout:none] active:scale-[0.97] ${wide ? 'col-span-2' : ''} ${on ? 'bg-primary text-primary-foreground' : 'bg-white/[0.04] enabled:hover:bg-white/[0.09]'}`}>
            <span aria-hidden="true" className={`relative block w-full overflow-hidden rounded-[11px] bg-black/40 ${wide ? 'aspect-[8/3]' : 'aspect-[4/3]'}`}>
              {wide && reference ? <OwnPicture src={reference} /> : <Preview style={style} />}
            </span>
            <span className="block truncate px-1.5 pb-0.5 pt-1.5 text-[13px] font-semibold">{style}</span>
          </button>
        )
      })}
    </div>
  )
}
