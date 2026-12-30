import {afterEach,expect,it,vi} from 'vitest'
import {availableVoices,narrate,requireVoice,speechRequest} from '../../api/_video-voices.js'

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
function configure(){
  vi.stubEnv('VOICESTUDIO_URL','https://voice.example')
  vi.stubEnv('VOICESTUDIO_API_KEY','secret')
  vi.stubEnv('VOICESTUDIO_VOICES',JSON.stringify({iris:{model:'tts-1',voice:'approved'},private:{model:'tts-1',voice:'private'}}))
}
it('only lists explicitly mapped Spyda voices',()=>{
  configure()
  expect(availableVoices()).toEqual(['iris'])
  expect(()=>requireVoice('west')).toThrow(/unavailable/)
  vi.stubEnv('VOICESTUDIO_URL','http://voice.example')
  expect(availableVoices()).toEqual([])
  vi.stubEnv('VOICESTUDIO_URL','http://127.0.0.1:3900')
  expect(availableVoices()).toEqual(['iris'])
  vi.stubEnv('VOICESTUDIO_API_KEY','')
  expect(availableVoices()).toEqual([])
})
it('rejects old voices, blank scripts and oversized scripts',()=>{
  for(const [voice,text] of [['nova','hello'],['iris',' '],['iris','a'.repeat(1201)]])
    expect(speechRequest.safeParse({voice,text}).success).toBe(false)
  expect(speechRequest.parse({voice:'iris',text:' hello ',url:'other'})).toEqual({voice:'iris',text:'hello'})
})
it('keeps server credentials private and rejects invalid or oversized audio',async()=>{
  configure()
  const post=vi.fn().mockResolvedValueOnce(new Response('invalid'.repeat(100))).mockResolvedValueOnce(new Response('ID3'+'a'.repeat(2800000)))
  vi.stubGlobal('fetch',post)
  for(let i=0;i<2;i++)await expect(narrate('iris','Hello')).rejects.toThrow(/narration/)
  expect(post).toHaveBeenCalledWith('https://voice.example/v1/audio/speech',expect.objectContaining({redirect:'error',
    headers:expect.objectContaining({Authorization:'Bearer secret'})}))
})
