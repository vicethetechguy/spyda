import { strToU8, zipSync } from 'fflate'

export const styles = {
  'Sculpture': 'A tactile designer sculpture, realistic material micro-detail, sculpted highlights, soft studio bounce and cinematic rim light.',
  'Illustration': 'Collectible character illustration with precise silhouettes, dramatic cel shading, deliberate line weights and rich layers of colour.',
  'Fine art': 'Painterly contemporary gallery artwork, expressive strokes, subtle canvas grain, layered pigments and dramatic light.',
  'Pixel art': 'Hand-crafted pixel art, crisp square clusters, selective outlines, intricate intentional dithering and a tightly curated palette.',
  'Reference style': 'Match the visual medium, textures, proportions and rendering language of the reference closely.',
}

export type Artwork = { image: string; palette: string; motif: string }
export type Collection = {
  id: string
  name: string
  description: string
  reference: string
  style: keyof typeof styles
  supply: number
  editions: number
  art: Artwork[]
}

export const validBatch = (supply: number, editions: number) =>
  Number.isInteger(supply) && supply >= 1 && supply <= 50 &&
  Number.isInteger(editions) && editions >= 1 && editions <= 200

const palettes = ['Jade and champagne', 'Indigo and copper', 'Ivory and crimson', 'Midnight and electric blue', 'Orchid and amber', 'Obsidian and gold', 'Coral and turquoise', 'Silver and violet', 'Cobalt and lemon', 'Rose and graphite']
const motifs = ['Celestial arcs', 'Botanical tracery', 'Prismatic shards', 'Solar halo', 'Flowing ribbons', 'Orbital rings', 'Geometric lattice', 'Drifting embers', 'Tidal ripples', 'Cloud formations']

export function artDirection(collection: Collection, index: number) {
  const palette = palettes[index % palettes.length]
  const motif = motifs[(index * 3 + Math.floor(index / palettes.length)) % motifs.length]
  const instruction = [
    'Create a single original square digital collectible using the supplied image as the visual reference.',
    'Preserve the defining subject identity, pose, facial features, proportions and framing across the series.',
    styles[collection.style],
    'Art brief: ' + collection.description.trim(),
    'This variation uses a ' + palette + ' palette and ' + motif + ' as a distinctive supporting motif. Use these for styling, surroundings and lighting.',
    'Strong hierarchy and a clear focal point at thumbnail size. Full bleed. No frame, card mockup, grid, lettering, numbers, signature or watermark.',
  ].join('\n')
  return { palette, motif, instruction }
}

export const serial = (n: number) => String(n).padStart(4, '0')

export async function collectionZip(collection: Collection, report: (fraction: number, label: string) => void) {
  const { name, description, supply, editions, style, art } = collection
  if (!validBatch(supply, editions) || art.length !== supply) throw new Error('Finish the collection before exporting.')
  const files: Record<string, Uint8Array> = {}
  const tokens = []
  for (const [index, piece] of art.entries()) {
    const match = /^data:image\/(webp|png|jpeg);base64,(.+)$/.exec(piece.image)
    if (!match) throw new Error('The artwork could not be read. Please regenerate piece ' + (index + 1) + '.')
    const path = 'images/' + serial(index + 1) + '.' + (match[1] === 'jpeg' ? 'jpg' : match[1])
    const raw = atob(match[2])
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    files[path] = bytes
    for (let edition = 1; edition <= editions; edition++) {
      const token = index * editions + edition
      const metadata = 'metadata/' + serial(token) + '.json'
      const title = name + ' #' + serial(index + 1) + (editions > 1 ? ' (' + edition + '/' + editions + ')' : '')
      files[metadata] = strToU8(JSON.stringify({
        name: title, description, image: '../' + path,
        attributes: [
          { trait_type: 'Style', value: style },
          { trait_type: 'Palette', value: piece.palette },
          { trait_type: 'Motif', value: piece.motif },
          { trait_type: 'Edition', value: edition },
          { trait_type: 'Edition size', value: editions },
        ],
      }, null, 2))
      tokens.push({ token, artwork: index + 1, edition, image: path, metadata })
    }
    report((index + 1) / supply * 0.9, 'Packing artwork ' + (index + 1) + ' of ' + supply)
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  files['collection.json'] = strToU8(JSON.stringify({ name, description, supply, editions, total: tokens.length, tokens }, null, 2))
  report(0.95, 'Finishing ZIP')
  const archive = zipSync(files, { level: 0 })
  return new Blob([archive as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
}
