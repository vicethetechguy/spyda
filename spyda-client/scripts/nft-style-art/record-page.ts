import { DRAWN_STYLES, StyleArtist } from './art'

/** Draws every frame of every preview and hands them to record.mjs. */
const canvas = document.querySelector<HTMLCanvasElement>('#c')!
const context = canvas.getContext('2d', { willReadFrequently: true })!
const say = (text: string) => { document.querySelector('#state')!.textContent = text }

function card(source: HTMLCanvasElement, x: number, y: number, size: number, angle: number, border: number, smooth: boolean) {
  context.save()
  context.translate(x, y); context.rotate(angle)
  context.shadowColor = 'rgba(0,0,0,.45)'; context.shadowBlur = size * 0.16; context.shadowOffsetY = size * 0.06
  context.fillStyle = border ? '#fff' : '#17131f'
  context.beginPath(); context.roundRect(-size / 2 - border, -size / 2 - border, size + border * 2, size + border * 2, size * 0.09); context.fill()
  context.shadowColor = 'transparent'
  context.beginPath(); context.roundRect(-size / 2, -size / 2, size, size, size * 0.07); context.clip()
  context.imageSmoothingEnabled = smooth
  context.drawImage(source, -size / 2, -size / 2, size, size)
  context.restore()
}

/** A picture on the left, then two pieces that take on its look; a new look every three seconds. */
function reference(artist: StyleArtist, t: number) {
  const { width, height } = canvas, look = 3, turn = 2 * Math.PI / 12
  const round = Math.floor(t / look + 1e-6), at = t - round * look, style = DRAWN_STYLES[round % 4]
  const back = context.createLinearGradient(0, 0, width, height)
  back.addColorStop(0, '#3a2a63'); back.addColorStop(1, '#15324a')
  context.fillStyle = back; context.fillRect(0, 0, width, height)
  const slots = [{ x: 0.19, size: 0.64, angle: -0.09, border: 6, turn: -0.25 }, { x: 0.52, size: 0.74, angle: 0.03, border: 0, turn: 0.45 }, { x: 0.82, size: 0.68, angle: 0.08, border: 0, turn: -0.6 }]
  slots.forEach((slot, index) => {
    const pop = 1 - (1 - Math.min(1, Math.max(0, (at - index * 0.25) / 0.35))) ** 3
    context.globalAlpha = Math.min(pop, (look - at) / 0.2, 1)
    const drawn = artist.draw(style, t + index, 200, 200, { look: index, turn: slot.turn })
    card(drawn, slot.x * width, height * (0.5 + 0.025 * Math.sin(t * 3 * turn + index * 1.7)), slot.size * height * (0.8 + 0.2 * pop), slot.angle + 0.025 * Math.sin(t * 2 * turn + index * 2), slot.border, style !== 'Pixel art')
    context.globalAlpha = 1
  })
}

const send = async (name: string, body: BodyInit = '') => { await fetch('http://localhost:5199/' + name, { method: 'POST', body }) }
const artist = new StyleArtist()
while (!artist.ready()) await new Promise(resolve => setTimeout(resolve, 30))
const jobs = [
  { name: 'sculpture', style: DRAWN_STYLES[0], width: 320, height: 240, fps: 20, seconds: 6 },
  { name: 'illustration', style: DRAWN_STYLES[1], width: 320, height: 240, fps: 20, seconds: 6 },
  { name: 'fine-art', style: DRAWN_STYLES[2], width: 320, height: 240, fps: 20, seconds: 6 },
  { name: 'pixel-art', style: DRAWN_STYLES[3], width: 76, height: 56, fps: 10, seconds: 6 },
  { name: 'reference-style', style: null, width: 512, height: 192, fps: 20, seconds: 12 },
]
// record.html#sculpture records only that one.
for (const job of jobs.filter(item => !location.hash || location.hash === '#' + item.name)) {
  canvas.width = job.width; canvas.height = job.height
  for (let i = 0; i < job.fps * job.seconds; i++) {
    const t = i / job.fps
    if (!job.style) reference(artist, t)
    else if (job.style === 'Pixel art') context.drawImage(artist.draw(job.style, t + 0.001, job.width, job.height), 0, 0)
    else { // Drawn at twice the size, for smooth edges.
      context.imageSmoothingQuality = 'high'
      context.drawImage(artist.draw(job.style, t, job.width * 2, job.height * 2), 0, 0, job.width, job.height)
    }
    await send(`${job.name}/${String(i).padStart(4, '0')}`, await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png')))
    if (i % 20 === 0) say(`${job.name} ${i}`)
  }
}
await send('done')
say('Done')
export {}
