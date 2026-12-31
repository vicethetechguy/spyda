// Records the moving style previews of the NFT Maker into public/nft-styles.
// 1. npx vite   2. node scripts/nft-style-art/record.mjs   3. open /scripts/nft-style-art/record.html
// Needs ffmpeg. Change the character in art.ts, then record again.
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const work = mkdtempSync(join(tmpdir(), 'nft-styles-'))
const out = fileURLToPath(new URL('../../public/nft-styles/', import.meta.url))
mkdirSync(out, { recursive: true })
const ffmpeg = (...args) => promisify(execFile)('ffmpeg', ['-y', '-loglevel', 'error', ...args])

async function encode() {
  await Promise.all(readdirSync(work).map(async name => {
    const pixels = name === 'pixel-art', frames = ['-framerate', pixels ? '10' : '20', '-i', join(work, name, '%04d.png')]
    if (pixels) await ffmpeg(...frames, '-c:v', 'libwebp_anim', '-lossless', '1', '-compression_level', '6', '-loop', '0', out + name + '.webp')
    else await ffmpeg(...frames, '-c:v', 'libsvtav1', '-preset', '3', '-crf', { 'fine-art': '42', 'reference-style': '46' }[name] ?? '34', '-pix_fmt', 'yuv420p', '-g', '999', '-loop', '0', out + name + '.avif')
    // The still for older browsers and for people who ask for less motion.
    await ffmpeg('-i', join(work, name, pixels ? '0006.png' : name === 'reference-style' ? '0030.png' : '0012.png'), '-frames:v', '1', '-c:v', 'libwebp', ...(pixels ? ['-lossless', '1'] : ['-quality', '80']), out + name + '-still.webp')
    console.log(name, Math.round(statSync(out + name + (pixels ? '.webp' : '.avif')).size / 1024) + ' KB')
  }))
}

const server = createServer((request, response) => {
  const parts = []
  request.on('data', part => parts.push(part)).on('end', () => {
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.setHeader('Access-Control-Allow-Headers', 'content-type')
    response.end()
    const match = /^\/([a-z-]+)\/(\d{4})$/.exec(request.url)
    if (match) { mkdirSync(join(work, match[1]), { recursive: true }); writeFileSync(join(work, match[1], match[2] + '.png'), Buffer.concat(parts)) }
    if (request.url === '/done') { server.close(); server.closeAllConnections(); void encode().finally(() => rmSync(work, { recursive: true })) }
  })
})
server.listen(5199, 'localhost', () => console.log('Waiting for the page'))
