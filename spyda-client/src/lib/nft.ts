import { strToU8, zipSync } from 'fflate'

export const styles = {
  'Sculpture': 'A tactile designer sculpture, realistic material micro-detail, sculpted highlights, soft studio bounce and cinematic rim light.',
  'Illustration': 'Collectible character illustration with precise silhouettes, dramatic cel shading, deliberate line weights and rich layers of colour.',
  'Fine art': 'Painterly contemporary gallery artwork, expressive strokes, subtle canvas grain, layered pigments and dramatic light.',
  'Pixel art': 'Hand-crafted pixel art, crisp square clusters, selective outlines, intricate intentional dithering and a tightly curated palette.',
  'Reference style': 'Match the visual medium, textures, proportions and rendering language of the reference closely.',
}

export type Trait = { trait_type: string; value: string }
/** `traits` is missing on artwork made before traits existed. */
export type Artwork = { image: string; palette: string; motif: string; traits?: Trait[] }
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

/**
 * What changes from one artwork to the next, the way a PFP collection works:
 * the same character, each time in a different pose, mood, outfit and shot.
 * Each list is walked with its own step, and the lengths are chosen so that no
 * two of the first 50 artworks share the same pose and expression.
 */
const poses = [
  'arms crossed in a confident three-quarter stance',
  'one hand raised in a friendly wave',
  'leaning in toward the viewer, elbows forward',
  'glancing back over one shoulder',
  'caught mid-jump, full of motion',
  'sitting back relaxed, seen in side profile',
  'hands in pockets with a slight head tilt',
  'pointing straight at the viewer',
  'chin resting on one hand, deep in thought',
  'flashing a peace sign beside the face',
  'heroic power stance, fists clenched',
  'mid-dance move, one arm up',
  'stretching with both arms behind the head',
  'saluting with two fingers from the brow',
]
const expressions = ['sly smirk', 'open-mouthed laugh', 'fierce determination', 'wide-eyed surprise', 'calm with eyes closed', 'playful wink', 'cool unbothered stare', 'joyful grin', 'mysterious half-smile', 'focused battle face']
const outfits = ['oversized streetwear hoodie', 'sharp tailored suit', 'ornate engraved armour', 'flowing silk kimono', 'worn leather jacket', 'sleek space suit', 'vintage sports jersey', 'royal velvet robe', 'neon cyberpunk techwear', 'patched denim overalls', 'desert nomad wraps']
const headwear = ['no headwear', 'jewelled crown', 'knit beanie', 'cap worn backwards', 'floating halo', 'studio headphones', 'tied bandana', 'silk top hat', 'flower crown', 'tinted visor']
const accessories = ['heavy gold chain', 'reflective shades', 'glowing earrings', 'long trailing scarf', 'a floating energy orb', 'a skateboard', 'a sheathed katana', 'a steaming coffee cup', 'a vintage microphone', 'a butterfly perched on one hand', 'nothing extra']
const shots = ['close-up portrait', 'waist-up shot', 'full-body shot', 'low-angle hero shot', 'slightly tilted dynamic angle']

/**
 * Rarity by a fixed spread over every 24 pieces: 2 legendary, 3 epic, 8 rare,
 * the rest common. The step of 7 spaces them out, so the first legendary is #9.
 */
function rarityOf(index: number) {
  const roll = (index * 7 + 5) % 24
  if (roll === 0 || roll === 13) return 'Legendary'
  if (roll % 6 === 1) return 'Epic'
  if (roll % 3 === 2) return 'Rare'
  return 'Common'
}
const rarityTreatment: Record<string, string> = {
  Legendary: 'Legendary piece: add a radiant gold-and-holographic aura, rim-lit particles and the most dramatic lighting of the set.',
  Epic: 'Epic piece: add a vivid glowing aura and richer special-effect lighting.',
  Rare: 'Rare piece: add a subtle glow accent behind the character.',
  Common: '',
}

export function traitsFor(index: number): Trait[] {
  return [
    { trait_type: 'Pose', value: poses[index % poses.length] },
    { trait_type: 'Expression', value: expressions[(index * 3 + 1) % expressions.length] },
    { trait_type: 'Outfit', value: outfits[(index * 4 + 2) % outfits.length] },
    { trait_type: 'Headwear', value: headwear[(index * 7 + 3) % headwear.length] },
    { trait_type: 'Accessory', value: accessories[(index * 5 + 4) % accessories.length] },
    { trait_type: 'Shot', value: shots[(index * 2 + Math.floor(index / shots.length)) % shots.length] },
    { trait_type: 'Rarity', value: rarityOf(index) },
  ]
}

export const traitValue = (traits: Trait[] | undefined, type: string) => traits?.find(trait => trait.trait_type === type)?.value

export function artDirection(collection: Collection, index: number) {
  const palette = palettes[index % palettes.length]
  const motif = motifs[(index * 3 + Math.floor(index / palettes.length)) % motifs.length]
  const traits = traitsFor(index)
  const trait = (type: string) => traitValue(traits, type)!
  const instruction = [
    'Create a single original square digital collectible (a PFP-style NFT) of the character in the supplied reference image.',
    'Keep the character recognisably the same: species or face, skin, fur or surface colours, signature markings and overall proportions.',
    'Do NOT copy the reference pose, expression, outfit, camera angle or background. This piece must look clearly different from the others in the series:',
    '- Pose: ' + trait('Pose') + '.',
    '- Expression: ' + trait('Expression') + '.',
    '- Outfit: ' + trait('Outfit') + '.',
    '- Headwear: ' + trait('Headwear') + '.',
    '- Accessory: ' + trait('Accessory') + '.',
    '- Framing: ' + trait('Shot') + ', the character as the clear hero of the frame.',
    styles[collection.style],
    'Art brief: ' + collection.description.trim(),
    'Background: a ' + palette + ' palette with ' + motif.toLowerCase() + ' as a supporting motif.',
    rarityTreatment[trait('Rarity')],
    'Strong silhouette and a clear focal point at thumbnail size. Full bleed. No frame, card mockup, grid, lettering, numbers, signature or watermark.',
  ].filter(Boolean).join('\n')
  return { palette, motif, traits, instruction }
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
          ...(piece.traits ?? []),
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
