import sharp from 'sharp'
import { it, expect } from 'vitest'
import handler, { renderCover, validCover } from '../../api/template-preview.js'

it('renders a visibly marked thumbnail, stripping the original metadata', async () => {
  const data = await sharp({create:{width:1600,height:1000,channels:3,background:'#808080'}}).withMetadata().png().toBuffer()
  const output=await renderCover(data)
  const info=await sharp(output).metadata()
  expect([info.width,info.height,info.format]).toEqual([640,400,'jpeg'])
  expect(info.exif).toBeUndefined()
  const {channels}=await sharp(output).stats()
  expect(channels[0].stdev).toBeGreaterThan(4)
})
it('rejects non-image input and paths outside the listing owner folder',async()=>{
  const uid='11111111-1111-1111-1111-111111111111'
  expect(validCover(uid,uid+'/2026-original.png')).toBe(true)
  for(const path of ['https://example.com/photo.jpg','other/photo.jpg',uid+'/../../different.jpg',uid+'/%2E%2E.jpg'])expect(validCover(uid,path)).toBe(false)
  await expect(renderCover(Buffer.from('not an image'))).rejects.toThrow()
})
it('accepts only a listing UUID and GET requests',async()=>{
  const response={statusCode:0,setHeader(){},status(n:number){this.statusCode=n;return this},end(){}}
  await handler({method:'GET',url:'/api/template-preview?path=some.jpg'},response)
  expect(response.statusCode).toBe(400)
  await handler({method:'POST',url:'/api/template-preview'},response)
  expect(response.statusCode).toBe(405)
})
