import { inferRole, type Reel } from '../showcase'

// Short-window RMS for waveform display and rising-energy transients.
// Only samples from the user's uploaded audio are read.
export function envelope(buffer:AudioBuffer){
  const rate=100, count=Math.ceil(buffer.duration*rate)
  const values=new Float32Array(count)
  for(let channel=0;channel<buffer.numberOfChannels;channel++){
    const data=buffer.getChannelData(channel)
    for(let i=0;i<count;i++){
      const start=Math.floor(i*buffer.sampleRate/rate)
      const end=Math.min(data.length,Math.floor((i+1)*buffer.sampleRate/rate))
      let total=0
      for(let j=start;j<end;j++)total+=data[j]*data[j]
      values[i]=Math.max(values[i],Math.sqrt(total/Math.max(1,end-start)))
    }
  }
  return values
}

export function peaks(values:Float32Array,seconds:number){
  const wave=Array.from({length:Math.ceil(seconds*100)},(_,i)=>values[i%values.length]||0)
  const max=Math.max(0,...wave)
  if(max<0.001)return []
  const hits:number[]=[]
  let last=-30
  for(let i=0;i<wave.length;i++){
    const history=wave.slice(Math.max(0,i-12),i)
    const average=history.reduce((a,b)=>a+b,0)/Math.max(1,history.length)
    if(i-last>=22&&wave[i]>max*0.15&&wave[i]>average*1.65&&wave[i]>(wave[i-1]??0)){
      hits.push(i/100)
      last=i
    }
  }
  return hits
}

export function syncStarts(s:Reel){
  const markers=s.markers.map(m=>m.at).sort((a,b)=>a-b)
  const layers=s.layers.filter(l=>!l.hidden&&!l.link&&!l.sourceRange&&!l.keys.length&&inferRole(l)!=='Background')
    .sort((a,b)=>a.start-b.start||a.y-b.y||a.x-b.x)
  const timing=new Map<string,number>()
  for(const l of layers){
    const at=markers[timing.size]
    if(at!==undefined&&at+1/(s.seconds*s.fps)<l.end)timing.set(l.id,at)
  }
  return s.layers.map(l=>timing.has(l.id)?{...l,start:timing.get(l.id)!}:l)
}
