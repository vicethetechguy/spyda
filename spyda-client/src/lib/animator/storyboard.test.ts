import { it, expect } from 'vitest'
import { newReel, projectSchema, item, snapTime, putKey } from '../showcase'
import { capture, openScene, schedule, sequenceTracks } from './storyboard'
import { peaks, syncStarts } from './timing'

it('saves independent scenes, limits overlap and restores the global soundtrack',()=>{
  const s=newReel()
  s.audio='data:audio/wav;base64,AA=='
  s.layers=[item('star','First')]
  s.seconds=2
  s.scenes=[capture(s)]
  s.layers=[item('circle','Second')]
  s.scenes.push({...capture(s),overlap:2})
  const restored=projectSchema.parse(JSON.parse(JSON.stringify(s)))
  expect(restored.scenes[0]).not.toHaveProperty('audio')
  expect(restored.scenes[0]).not.toHaveProperty('scenes')
  expect(schedule(restored).length).toBe(3)
  expect(openScene(restored,restored.scenes[0]).layers[0].name).toBe('First')
  expect(openScene(restored,restored.scenes[0]).audio).toBe(s.audio)
  restored.scenes[1].join='Cut'
  expect(schedule(restored).length).toBe(4)
})
it('maps per-scene audio to the overlapping movie clock',()=>{
  const s=newReel()
  s.seconds=4
  s.scenes=[capture(s)]
  s.tracks=[{name:'Clip',id:'A',src:'data:audio/wav;base64,AA==',start:0.25,end:1,offset:0.3,muted:false,volume:1,fade:0}]
  s.scenes.push({...capture(s),overlap:1})
  const [clip]=sequenceTracks(s)
  expect(clip.start).toBeCloseTo(4/7)
  expect(clip.end).toBe(1)
  expect(clip.offset).toBe(0.3)
})
it('finds transients across loops and ignores silence',()=>{
  const levels=new Float32Array(100)
  expect(peaks(levels,2)).toEqual([])
  levels[20]=1;levels[23]=0.7;levels[64]=0.8
  expect(peaks(levels,2)).toEqual([0.2,0.64,1.2,1.64])
})
it('snaps to markers and protects keyed layers and backgrounds',()=>{
  const s=newReel()
  const keyed=item('circle','Key')
  keyed.keys=putKey(keyed,0,keyed)
  s.layers=[item('bar','Background'),keyed,item('text','Title')]
  s.markers=[{at:0.25,label:'First'}]
  expect(snapTime(s,2.01,800)).toBeCloseTo(2)
  expect(syncStarts(s).map(l=>l.start)).toEqual([0,0,0.25])
})
