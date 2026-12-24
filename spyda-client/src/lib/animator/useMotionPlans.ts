import { useState } from 'react'
import { readDirections, type Direction, type DirectionInput } from '../../core/motion-direction'

export function useMotionPlans(){
  const [result,setResult]=useState<{key:string;plans:Direction[]}>()
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  async function generate(input:DirectionInput,key:string){
    setLoading(true)
    setError('')
    try {
      const {call}=await import('../video/cut-ai')
      const raw=await call({action:'animator',...input})
      setResult({key,plans:readDirections(raw,input)})
    } catch(e){
      setError(e instanceof Error?e.message:'Could not generate motion.')
    } finally {setLoading(false)}
  }
  return {result,loading,error,generate}
}

