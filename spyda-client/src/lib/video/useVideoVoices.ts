import { useEffect, useState } from 'react'
import { profiles, type VoiceId } from '../../core/video-voices'
import { call } from './cut-ai'

export function useVideoVoices(){
  const [ids,setIds]=useState<VoiceId[]>()
  const [error,setError]=useState('')
  useEffect(()=>{
    let live=true
    call<{voices:VoiceId[]}>({action:'voices'}).then(result=>{
      if(live)setIds(result.voices)
    }).catch(()=>{if(live)setError('Could not load VoiceStudio. Sign in and reopen to retry.')})
    return ()=>{live=false}
  },[])
  return {voices:profiles.filter(([id])=>ids?.includes(id)),
    status:error??'' ,loading:!ids&&!error}
}
