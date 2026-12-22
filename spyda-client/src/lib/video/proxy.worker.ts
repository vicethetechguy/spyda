import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat, getFirstEncodableVideoCodec } from 'mediabunny'
import type { ProxyJob, ProxyMessage } from './preview'

const send = (message: ProxyMessage) => self.postMessage(message)

self.onmessage = async ({ data: { url, width, height } }: MessageEvent<ProxyJob>) => {
  try {
    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9'], { width, height })
    if (!codec) throw new Error('No proxy encoder')
    const mp4 = codec === 'avc'
    const input = new Input({ source: new BlobSource(await (await fetch(url)).blob()), formats: ALL_FORMATS })
    const target = new BufferTarget()
    const output = new Output({ format: mp4 ? new Mp4OutputFormat() : new WebMOutputFormat(), target })
    const conversion = await Conversion.init({
      input, output, tracks: 'primary', showWarnings: false,
      video: { width, height, fit: 'contain', codec, bitrate: 1_600_000, keyFrameInterval: 0.5 },
    })
    // Never substitute a silent proxy when an audio track could not be converted.
    if (!conversion.isValid || conversion.discardedTracks.length) throw new Error('Incomplete proxy')
    let last = -1
    conversion.onProgress = value => {
      const progress = Math.floor(value * 100)
      if (progress !== last) send({ progress })
      last = progress
    }
    await conversion.execute()
    if (!target.buffer?.byteLength) throw new Error('Empty proxy')
    send({ blob: new Blob([target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' }) })
  } catch { send({ failed: true }) }
}
