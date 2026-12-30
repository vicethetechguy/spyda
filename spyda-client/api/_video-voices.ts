import { z } from 'zod'
import { profiles, speechLimit, type VoiceId } from '../src/core/video-voices.js'
import { HttpError } from './_billing.js'

const binding=z.object({model:z.string().trim().min(1).max(160),voice:z.string().trim().min(1).max(200)})
export const voiceId=z.enum(profiles.map(([id])=>id))
export const speechRequest=z.object({voice:voiceId,text:z.string().trim().min(1).max(speechLimit)})

function configuration(){
  const key=process.env.VOICESTUDIO_API_KEY?.trim()
  if(!key||!process.env.VOICESTUDIO_URL)return
  try{
    const base=new URL(process.env.VOICESTUDIO_URL)
    if(base.username||base.password||base.search||base.hash)return
    if(base.protocol!=='https:'&&!(base.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(base.hostname)))return
    const voices=z.record(z.string(),binding).parse(JSON.parse(process.env.VOICESTUDIO_VOICES||'{}'))
    return {key,url:base.href.replace(/\/$/,'')+'/v1/audio/speech',voices}
  }catch{return}
}

export function availableVoices(){
  const config=configuration()
  return profiles.map(([id])=>id).filter(id=>config?.voices[id])
}

export function requireVoice(id:VoiceId){
  const config=configuration()
  if(!config?.voices[id])throw new HttpError(503,'This VoiceStudio profile is unavailable. Choose another voice or record your own.')
  return {...config.voices[id],url:config.url,key:config.key}
}

export async function narrate(id:VoiceId,input:string){
  const {url,key,voice,model}=requireVoice(id)
  try{
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,voice,input,response_format:'mp3'})})
    if(!response.ok||!response.body)throw new Error()
    const reader=response.body.getReader()
    const chunks:Uint8Array[]=[]
    let length=0
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      length+=value.byteLength
      if(length>2800000){await reader.cancel();throw new Error()}
      chunks.push(value)
    }
    const bytes=Buffer.concat(chunks)
    if(bytes.length<128||!(bytes.toString('ascii',0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224)))throw new Error()
    return bytes.toString('base64')
  }catch{
    throw new HttpError(502,'VoiceStudio could not render this narration. Check the voice server or try a shorter script.')
  }
}
