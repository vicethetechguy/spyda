// Builds src/lib/element-icons.generated.ts: the flyer icons in the Elements
// library, copied from the filled ("bold") Solar SVGs in Font/ with the words
// people search them by. Run: node scripts/build-element-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** [file name, display name, search words] */
const ICONS = [
  ['phone', 'Phone', 'call contact number mobile'],
  ['phone-calling', 'Calling', 'call phone ring contact'],
  ['letter', 'Email', 'mail envelope message contact'],
  ['global', 'Website', 'web globe internet www link'],
  ['map-point', 'Location', 'pin map address place venue'],
  ['map', 'Map', 'directions route location'],
  ['routing-2', 'Route', 'directions path delivery'],
  ['calendar', 'Calendar', 'date event day schedule'],
  ['calendar-mark', 'Date', 'calendar event day'],
  ['clock-circle', 'Time', 'clock hour schedule opening'],
  ['ticket', 'Ticket', 'event entry pass admission'],
  ['ticket-sale', 'Ticket sale', 'event discount entry'],
  ['confetti', 'Party', 'celebrate confetti event'],
  ['balloon', 'Balloon', 'party birthday celebrate'],
  ['gift', 'Gift', 'present birthday giveaway reward'],
  ['crown', 'Crown', 'king queen vip premium'],
  ['crown-star', 'VIP', 'crown premium star'],
  ['medal-ribbon', 'Medal', 'award winner prize'],
  ['cup-star', 'Trophy', 'award winner cup champion'],
  ['star', 'Star', 'rating favourite review'],
  ['stars', 'Sparkle', 'stars shine new magic'],
  ['star-shine', 'Shine', 'star sparkle highlight'],
  ['heart', 'Heart', 'love like favourite'],
  ['hearts', 'Hearts', 'love valentine'],
  ['like', 'Like', 'thumbs up approve'],
  ['fire', 'Hot', 'fire trending popular spicy'],
  ['bolt', 'Bolt', 'lightning energy fast power'],
  ['sale', 'Sale', 'discount percent offer deal'],
  ['tag-price', 'Price tag', 'price cost label sale'],
  ['tag', 'Tag', 'label price'],
  ['dollar', 'Dollar', 'money price cash pay'],
  ['money-bag', 'Money bag', 'cash price savings'],
  ['wallet', 'Wallet', 'pay money payment'],
  ['card', 'Card', 'payment credit debit pay'],
  ['hand-money', 'Payment', 'pay cash money hand'],
  ['cart-large', 'Cart', 'shop buy basket order'],
  ['bag', 'Shopping bag', 'shop buy store'],
  ['shop', 'Shop', 'store market business'],
  ['delivery', 'Delivery', 'truck shipping order'],
  ['bus', 'Bus', 'transport travel'],
  ['home', 'Home', 'house property'],
  ['buildings', 'Building', 'office city company'],
  ['cup-hot', 'Coffee', 'drink cafe tea hot'],
  ['chef-hat', 'Chef', 'food cook restaurant kitchen'],
  ['donut', 'Donut', 'food dessert bakery sweet'],
  ['wineglass', 'Drinks', 'wine bar glass party'],
  ['music-note', 'Music', 'song note party sound'],
  ['music-notes', 'Music notes', 'song concert party'],
  ['microphone', 'Microphone', 'mic speaker karaoke podcast'],
  ['headphones-round', 'Headphones', 'music audio listen dj'],
  ['play-circle', 'Play', 'video watch stream'],
  ['videocamera', 'Video', 'camera film record'],
  ['camera', 'Camera', 'photo picture photography'],
  ['gamepad', 'Gaming', 'game controller play'],
  ['dumbbell', 'Fitness', 'gym workout dumbbell'],
  ['running-2', 'Running', 'sport run fitness'],
  ['book', 'Book', 'read study school'],
  ['bookmark', 'Bookmark', 'save mark'],
  ['palette', 'Art', 'paint colour design creative'],
  ['lightbulb', 'Idea', 'light bulb tip creative'],
  ['rocket-2', 'Launch', 'rocket start launch new'],
  ['target', 'Target', 'goal aim focus'],
  ['hand-shake', 'Partnership', 'deal agreement handshake'],
  ['hand-heart', 'Charity', 'care donate love support'],
  ['users-group-rounded', 'People', 'team community group users'],
  ['user', 'Person', 'user profile account'],
  ['chat-round-dots', 'Chat', 'message talk comment'],
  ['bell', 'Notification', 'bell alert reminder'],
  ['shield-check', 'Secure', 'shield safe trust verified'],
  ['verified-check', 'Verified', 'check badge approved'],
  ['check-circle', 'Check', 'done yes tick ok'],
  ['close-circle', 'Cross', 'no close cancel'],
  ['info-circle', 'Info', 'information about'],
  ['danger-triangle', 'Warning', 'alert caution attention'],
  ['share', 'Share', 'social send'],
  ['link-round', 'Link', 'url web chain'],
  ['wi-fi-router', 'Wi-Fi', 'wifi internet router'],
  ['sun', 'Sun', 'summer weather day bright'],
  ['moon', 'Moon', 'night sleep evening'],
  ['moon-stars', 'Night', 'moon stars evening'],
  ['cloud', 'Cloud', 'weather sky'],
  ['leaf', 'Leaf', 'nature eco green plant organic'],
  ['planet', 'Planet', 'space world'],
  ['smile-circle', 'Smile', 'happy face emoji'],
]

const lines = ICONS.map(([file, name, tags]) => {
  const svg = readFileSync(join(root, 'Font', `${file}-bold.svg`), 'utf8')
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim()
  return `  { id: ${JSON.stringify(file)}, name: ${JSON.stringify(name)}, tags: ${JSON.stringify(tags)}, svg: ${JSON.stringify(inner)} },`
})

writeFileSync(join(root, 'src/lib/element-icons.generated.ts'), `// Generated by scripts/build-element-icons.mjs from Font/*-bold.svg. Do not edit.
/** Filled flyer icons for the Elements library: 24×24 SVG markup drawn in currentColor. */
export type ElementIcon = { id: string; name: string; tags: string; svg: string }

export const ELEMENT_ICONS: ElementIcon[] = [
${lines.join('\n')}
]
`)
console.log(`Wrote ${ICONS.length} icons.`)
