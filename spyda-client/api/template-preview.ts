import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

// Only a listed cover in its seller's folder can pass through this renderer.
// Never accept a bucket, object path or external URL from the request.
export function validCover(owner: string, path: string) {
  return uuid.test(owner) && typeof path === 'string' && path.startsWith(owner + '/') &&
    /^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]{1,8}$/.test(path.slice(owner.length + 1))
}

export async function renderCover(bytes: Buffer) {
  if (bytes.length > 12 * 1024 * 1024) throw Error('Oversized cover')
  const input = sharp(bytes, { limitInputPixels: 40000000, pages: 1 })
  const { format } = await input.metadata()
  if (!format || !['jpeg','png','gif','webp','heif'].includes(format)) throw Error('Unsupported cover')
  const {data,info} = await input.rotate().resize(640,640,{fit:'inside',withoutEnlargement:true})
    .flatten({background:'#242528'}).png().toBuffer({resolveWithObject:true})
  const {width,height} = info
  // Vector paths keep the wordmark independent of system fonts in serverless runtimes.
  const size = Math.max(0.04,Math.min(width,height)/440)
  const mark = Buffer.from(`<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs><pattern id="tile" patternUnits="userSpaceOnUse" width="142" height="76" patternTransform="scale(${size}) rotate(-25)">
      <g transform="translate(12 24)" fill="none" stroke-linejoin="round" stroke-linecap="round">
        <path id="word" d="M13 0H0V9H13V18H0 M20 18V0H33V9H20 M40 0L47 9L54 0M47 9V18 M61 0H68Q76 0 76 9T68 18H61Z M82 18L89 0L96 18M85 12H93"/>
        <use href="#word" stroke="black" stroke-width="5" opacity=".34"/>
        <use href="#word" stroke="white" stroke-width="2.8" opacity=".58"/>
      </g></pattern></defs><rect width="100%" height="100%" fill="url(#tile)"/></svg>`)
  return sharp(data).composite([{input:mark}]).jpeg({quality:73}).toBuffer()
}

export default async function handler(req:any,res:any) {
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  if(req.method!=='GET') return res.status(405).end()
  const id = new URL(req.url,'https://localhost').searchParams.get('id')
  if(!id || !uuid.test(id)) return res.status(400).end()
  try {
    const db=createClient(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',process.env.SUPABASE_SERVICE_ROLE_KEY || '',{auth:{persistSession:false,autoRefreshToken:false}})
    const {data:row}=await db.from('marketplace_templates').select('owner_id,image_path').eq('id',id).maybeSingle()
    if(!row || !validCover(row.owner_id,row.image_path)) return res.status(404).end()
    const {data}=await db.storage.from('template-images').download(row.image_path)
    if(!data || data.size>12*1024*1024) return res.status(404).end()
    const preview=await renderCover(Buffer.from(await data.arrayBuffer()))
    res.setHeader('Content-Type','image/jpeg')
    return res.status(200).end(preview)
  } catch { return res.status(503).end() }
}
