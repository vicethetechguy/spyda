import { describe, expect, it } from 'vitest'
import { item, newReel, projectSchema, putKey } from '../showcase'
import { copyMotion, pasteMotion, starter, templates } from './templates'
import { sceneName, frameZip } from './batch'

describe('Production tools',()=>{
  it.each(templates)('creates a separate editable %s project',name=>{
    const source=newReel()
    source.layers=[item('art','Artwork','data:image/png;base64,AA==')]
    const next=starter(name,source)
    expect(next.id).not.toBe(source.id)
    expect(next.layers.length).toBeGreaterThan(1)
    expect(next.layers.every(l=>l.id!==source.layers[0].id)).toBe(true)
    expect(projectSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(next)
    expect(source.layers[0].move).toBe('Still')
  })
  it('leaves hidden artwork out of a gallery',()=>{
    const source=newReel()
    source.layers=[{...item('art','Secret','data:image/png;base64,AA=='),hidden:true}]
    expect(()=>starter('Gallery tour',source)).toThrow('Add at least one')
  })
  it('rebases keyframes and leaves target artwork and links intact',()=>{
    const from=item('text','Original')
    from.keys=putKey(from,0.4,{...from,x:55,y:20})
    from.path=[{x:1,y:2},{x:10,y:6},{x:14,y:0}]
    from.move='Typewriter'
    const target=item('art','Destination','data:image/png;base64,AA==')
    target.x=20
    target.link={id:'parent',x:10,y:10,rotation:0,scale:1}
    const clip=copyMotion(from)
    expect(clip).not.toHaveProperty('text')
    const result=pasteMotion(target,clip)
    expect(result).toMatchObject({id:target.id,link:target.link,name:target.name,src:target.src,move:'Fade',path:from.path})
    expect(result.keys[0]).toMatchObject({x:25,y:55})
    expect(target.keys).toEqual([])
  })
  it('makes distinct safe file names and rejects empty frame ranges',async()=>{
    expect(sceneName(0,'../Ads: one','mp4')).not.toMatch(/[/:]/)
    expect(sceneName(1,'','webm')).toBe('02 - Scene.webm')
    await expect(frameZip(newReel(),{first:3,last:1,transparent:true},()=>{})).rejects.toThrow('valid frame range')
  })
})
