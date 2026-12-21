/**
 * Voice styles for recordings: the same take, made to sound like a narrator,
 * a radio host, a robot or a chipmunk. Everything runs in the browser: the
 * pitch is moved with a WSOLA time-stretch plus resampling (so the length
 * stays the same), then a small Web Audio chain (EQ, compression, drive,
 * modulation, echo, room) gives each style its character.
 *
 * Nine styles are free. The other ten are unlocked once per account with
 * Spyda credits; the prices here must match `unlock_voice` on the server.
 */

export type VoiceTier = 'free' | 'paid'
export type VoiceMood = 'Professional' | 'Broadcast' | 'Cinematic' | 'Playful' | 'Character'

type Band = { type: BiquadFilterType; freq: number; gain?: number; q?: number }
export type VoiceRecipe = {
  /** Semitones; 0 keeps the pitch. */
  pitch?: number
  deEss?: number
  eq?: Band[]
  /** 0 to 1. */
  drive?: number
  compress?: { threshold: number; ratio: number }
  /** Ring modulator (robots, aliens), in Hz. */
  ring?: { freq: number; mix: number; wobble?: number }
  /** Volume wobble, in Hz. */
  tremolo?: { rate: number; depth: number }
  echo?: { time: number; feedback: number; mix: number }
  /** Seconds of room, and how much of it. */
  room?: { size: number; mix: number }
  /** Hiss and crackle, 0 to 1. */
  noise?: { level: number; crackle?: boolean }
  /** A squelch click at the start and end (walkie-talkie). */
  squelch?: boolean
}

export type VoiceStyle = { id: string; name: string; mood: VoiceMood; tier: VoiceTier; blurb: string; recipe: VoiceRecipe }

/** Credits to unlock one paid voice, or all ten at once. Kept in step with the server. */
export const VOICE_PRICE = 200
export const VOICE_BUNDLE_PRICE = 1500

export const VOICE_STYLES: VoiceStyle[] = [
  { id: 'natural', name: 'Studio clean', mood: 'Professional', tier: 'free', blurb: 'Your voice, cleaned up and evened out', recipe: {
    eq: [{ type: 'highpass', freq: 85 }, { type: 'peaking', freq: 250, gain: -2, q: 1 }, { type: 'highshelf', freq: 6000, gain: 3 }],
    compress: { threshold: -22, ratio: 3 },
  } },
  { id: 'luxury', name: 'Luxury campaign', mood: 'Professional', tier: 'free', blurb: 'Velvety lows and a soft, airy finish for brand films', recipe: {
    deEss: 0.55, eq: [{ type: 'highpass', freq: 65 }, { type: 'lowshelf', freq: 175, gain: 2.5 }, { type: 'peaking', freq: 420, gain: -2, q: 1 }, { type: 'highshelf', freq: 10500, gain: 2 }],
    compress: { threshold: -23, ratio: 2.5 }, room: { size: 0.38, mix: 0.045 },
  } },
  { id: 'documentary', name: 'Documentary', mood: 'Professional', tier: 'free', blurb: 'Grounded and clear over music, with a natural pitch', recipe: {
    deEss: 0.4, eq: [{ type: 'highpass', freq: 68 }, { type: 'peaking', freq: 145, gain: 1.5, q: 0.85 }, { type: 'peaking', freq: 320, gain: -2.5, q: 1.1 }, { type: 'peaking', freq: 2500, gain: 2, q: 0.9 }],
    compress: { threshold: -25, ratio: 3 },
  } },
  { id: 'audiobook', name: 'Audiobook', mood: 'Professional', tier: 'free', blurb: 'Gentle consonants and even volume for longer reads', recipe: {
    deEss: 0.62, eq: [{ type: 'highpass', freq: 75 }, { type: 'peaking', freq: 270, gain: -1.5, q: 0.8 }, { type: 'peaking', freq: 1600, gain: 1, q: 0.9 }, { type: 'highshelf', freq: 7800, gain: -1.5 }],
    compress: { threshold: -28, ratio: 3.2 },
  } },
  { id: 'commercial', name: 'Commercial', mood: 'Broadcast', tier: 'free', blurb: 'Bright, up-front delivery for short ads and promos', recipe: {
    deEss: 0.5, eq: [{ type: 'highpass', freq: 88 }, { type: 'peaking', freq: 360, gain: -2, q: 1 }, { type: 'peaking', freq: 3500, gain: 3.5, q: 0.85 }, { type: 'highshelf', freq: 9500, gain: 1.5 }],
    compress: { threshold: -29, ratio: 4.5 },
  } },
  { id: 'podcast', name: 'Warm podcast', mood: 'Professional', tier: 'free', blurb: 'Close, warm and full, like a good mic', recipe: {
    eq: [{ type: 'highpass', freq: 70 }, { type: 'lowshelf', freq: 180, gain: 4 }, { type: 'peaking', freq: 3200, gain: 2, q: 0.9 }, { type: 'highshelf', freq: 9000, gain: -2 }],
    compress: { threshold: -26, ratio: 4 }, drive: 0.08,
  } },
  { id: 'narrator', name: 'Narrator', mood: 'Professional', tier: 'free', blurb: 'A touch deeper, calm and confident', recipe: {
    pitch: -2, eq: [{ type: 'highpass', freq: 60 }, { type: 'lowshelf', freq: 150, gain: 3 }, { type: 'peaking', freq: 2500, gain: 2.5, q: 1 }],
    compress: { threshold: -24, ratio: 3.5 }, room: { size: 0.6, mix: 0.08 },
  } },
  { id: 'radio', name: 'Radio host', mood: 'Broadcast', tier: 'free', blurb: 'Punchy, bright, on air', recipe: {
    eq: [{ type: 'highpass', freq: 110 }, { type: 'peaking', freq: 140, gain: 3, q: 1.2 }, { type: 'peaking', freq: 4000, gain: 5, q: 0.8 }],
    compress: { threshold: -30, ratio: 8 }, drive: 0.18,
  } },
  { id: 'phone', name: 'Phone call', mood: 'Broadcast', tier: 'free', blurb: 'Thin and boxy, like a call on speaker', recipe: {
    eq: [{ type: 'highpass', freq: 380, q: 0.9 }, { type: 'lowpass', freq: 3200, q: 0.9 }, { type: 'peaking', freq: 1500, gain: 5, q: 1.4 }],
    compress: { threshold: -24, ratio: 6 }, drive: 0.3,
  } },
  { id: 'trailer', name: 'Movie trailer', mood: 'Cinematic', tier: 'paid', blurb: 'Huge, deep and echoing: "In a world…"', recipe: {
    pitch: -5, eq: [{ type: 'lowshelf', freq: 120, gain: 6 }, { type: 'peaking', freq: 3000, gain: 2, q: 1 }],
    compress: { threshold: -28, ratio: 5 }, drive: 0.12, room: { size: 2.6, mix: 0.3 }, echo: { time: 0.32, feedback: 0.25, mix: 0.12 },
  } },
  { id: 'stadium', name: 'Stadium announcer', mood: 'Cinematic', tier: 'paid', blurb: 'Booming across a full arena', recipe: {
    pitch: -1, eq: [{ type: 'highpass', freq: 150 }, { type: 'peaking', freq: 2000, gain: 4, q: 0.8 }],
    compress: { threshold: -26, ratio: 6 }, drive: 0.2, echo: { time: 0.21, feedback: 0.42, mix: 0.3 }, room: { size: 3.2, mix: 0.35 },
  } },
  { id: 'old-film', name: 'Old film', mood: 'Cinematic', tier: 'paid', blurb: '1940s newsreel, with crackle', recipe: {
    eq: [{ type: 'highpass', freq: 300 }, { type: 'lowpass', freq: 4200 }, { type: 'peaking', freq: 1200, gain: 4, q: 1 }],
    compress: { threshold: -22, ratio: 4 }, drive: 0.35, noise: { level: 0.05, crackle: true }, tremolo: { rate: 0.8, depth: 0.08 },
  } },
  { id: 'megaphone', name: 'Megaphone', mood: 'Character', tier: 'paid', blurb: 'Loud, crunchy and urgent', recipe: {
    eq: [{ type: 'highpass', freq: 600, q: 1 }, { type: 'lowpass', freq: 3800, q: 1.2 }, { type: 'peaking', freq: 1800, gain: 8, q: 2 }],
    drive: 0.7, compress: { threshold: -20, ratio: 10 }, room: { size: 0.9, mix: 0.12 },
  } },
  { id: 'walkie', name: 'Walkie-talkie', mood: 'Character', tier: 'paid', blurb: 'Crackly radio, with the squelch', recipe: {
    eq: [{ type: 'highpass', freq: 500, q: 1 }, { type: 'lowpass', freq: 2600, q: 1 }],
    drive: 0.55, compress: { threshold: -20, ratio: 8 }, noise: { level: 0.035 }, squelch: true,
  } },
  { id: 'robot', name: 'Robot', mood: 'Character', tier: 'paid', blurb: 'Metallic and mechanical', recipe: {
    pitch: -1, ring: { freq: 55, mix: 0.75 }, eq: [{ type: 'peaking', freq: 1400, gain: 5, q: 3 }],
    echo: { time: 0.018, feedback: 0.6, mix: 0.35 }, compress: { threshold: -24, ratio: 5 },
  } },
  { id: 'monster', name: 'Monster', mood: 'Character', tier: 'paid', blurb: 'Giant, growling and scary', recipe: {
    pitch: -9, eq: [{ type: 'lowshelf', freq: 150, gain: 7 }, { type: 'highshelf', freq: 4000, gain: -6 }],
    drive: 0.45, room: { size: 1.8, mix: 0.2 }, compress: { threshold: -26, ratio: 4 },
  } },
  { id: 'alien', name: 'Alien', mood: 'Playful', tier: 'paid', blurb: 'Warbling, from another planet', recipe: {
    pitch: 3, ring: { freq: 320, mix: 0.45, wobble: 6 }, tremolo: { rate: 7, depth: 0.25 },
    echo: { time: 0.09, feedback: 0.45, mix: 0.25 }, room: { size: 1.4, mix: 0.18 },
  } },
  { id: 'cartoon', name: 'Cartoon hero', mood: 'Playful', tier: 'paid', blurb: 'Bright, bouncy and upbeat', recipe: {
    pitch: 4, eq: [{ type: 'highpass', freq: 160 }, { type: 'peaking', freq: 3000, gain: 4, q: 1 }],
    compress: { threshold: -22, ratio: 4 }, room: { size: 0.5, mix: 0.08 },
  } },
  { id: 'chipmunk', name: 'Chipmunk', mood: 'Playful', tier: 'paid', blurb: 'Tiny, squeaky and fast-talking', recipe: {
    pitch: 8, eq: [{ type: 'highpass', freq: 250 }, { type: 'highshelf', freq: 5000, gain: 2 }],
    compress: { threshold: -20, ratio: 4 },
  } },
]

export const FREE_VOICES = VOICE_STYLES.filter(voice => voice.tier === 'free').map(voice => voice.id)
export const PAID_VOICES = VOICE_STYLES.filter(voice => voice.tier === 'paid').map(voice => voice.id)

/**
 * Time-stretch by `factor` (2 = twice as long) with WSOLA: overlapping
 * windows, each placed where it best lines up with the last, so voices do
 * not phase or flutter.
 */
export function timeStretch(input: Float32Array, factor: number, rate: number): Float32Array {
  if (Math.abs(factor - 1) < 1e-3 || input.length < 2) return input.slice()
  const frame = Math.round(rate * 0.04)
  const hop = frame >> 1
  const search = Math.round(rate * 0.012)
  const outLength = Math.round(input.length * factor)
  const output = new Float32Array(outLength + frame)
  const weight = new Float32Array(outLength + frame)
  const window = new Float32Array(frame)
  for (let i = 0; i < frame; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (frame - 1))
  let previous = 0
  for (let out = 0; out < outLength; out += hop) {
    const ideal = Math.round(out / factor)
    let best = Math.min(Math.max(0, ideal), Math.max(0, input.length - frame))
    if (out > 0) {
      // The natural continuation of the last frame, and the window that matches it best.
      const target = previous + hop
      let bestScore = -Infinity
      const from = Math.max(0, ideal - search), to = Math.min(input.length - frame, ideal + search)
      for (let start = from; start <= to; start += 2) {
        let score = 0
        for (let i = 0; i < hop; i += 4) {
          const a = input[start + i] ?? 0, b = input[target + i] ?? 0
          score += a * b
        }
        if (score > bestScore) { bestScore = score; best = start }
      }
    }
    for (let i = 0; i < frame && out + i < output.length; i++) {
      output[out + i] += (input[best + i] ?? 0) * window[i]
      weight[out + i] += window[i]
    }
    previous = best
  }
  const result = new Float32Array(outLength)
  for (let i = 0; i < outLength; i++) result[i] = weight[i] > 1e-3 ? output[i] / weight[i] : 0
  return result
}

/** Linear resampling to `length` samples. */
export function resample(input: Float32Array, length: number): Float32Array {
  const output = new Float32Array(length)
  const ratio = (input.length - 1) / Math.max(1, length - 1)
  for (let i = 0; i < length; i++) {
    const at = i * ratio, low = Math.floor(at), mix = at - low
    output[i] = (input[low] ?? 0) * (1 - mix) + (input[low + 1] ?? input[low] ?? 0) * mix
  }
  return output
}

/** Moves the pitch by `semitones` and keeps the length. */
export function shiftPitch(input: Float32Array, semitones: number, rate: number): Float32Array {
  if (!semitones) return input.slice()
  const factor = Math.pow(2, semitones / 12)
  return resample(timeStretch(input, factor, rate), input.length)
}

function seeded(seed: number) {
  let state = seed >>> 0 || 1
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 0x100000000 }
}

function impulse(ctx: BaseAudioContext, seconds: number) {
  const buffer = ctx.createBuffer(2, Math.max(1, Math.ceil(seconds * ctx.sampleRate)), ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel), random = seeded(77 + channel)
    for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * Math.pow(1 - i / data.length, 3)
  }
  return buffer
}

function driveCurve(amount: number) {
  const k = amount * 50, curve = new Float32Array(1024)
  for (let i = 0; i < curve.length; i++) { const x = (i / 1023) * 2 - 1; curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x)) }
  return curve
}

/** The recording, mixed down to one channel. */
export function mono(buffer: AudioBuffer): Float32Array {
  const out = new Float32Array(buffer.length)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < out.length; i++) out[i] += data[i] / buffer.numberOfChannels
  }
  return out
}

/** Subtract only the sibilant band when it dominates the signal.
 * A unity-peak bandpass feeds a fast detector and a slower release. */
export function deEss(samples: Float32Array, rate: number, amount: number) {
  if (rate < 12000) return
  const w = 2 * Math.PI * Math.min(6500, rate * 0.37) / rate
  const alpha = Math.sin(w) / (2 * 1.35)
  const b = alpha / (1 + alpha), a1 = -2 * Math.cos(w) / (1 + alpha), a2 = (1 - alpha) / (1 + alpha)
  const track = 1 - Math.exp(-1 / (0.003 * rate))
  const attack = 1 - Math.exp(-1 / (0.001 * rate)), release = 1 - Math.exp(-1 / (0.035 * rate))
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, full = 0, band = 0, reduction = 0
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i], y = b * (x - x2) - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    full += track * (x * x - full)
    band += track * (y * y - band)
    const target = amount * Math.max(0, Math.min(1, (band / (full + 0.00001) - 0.12) / 0.48))
    reduction += (target > reduction ? attack : release) * (target - reduction)
    samples[i] = x - reduction * y
  }
}

/** Renders the take in a style. `seconds` limits it, for quick previews. */
export async function applyVoice(source: AudioBuffer, style: VoiceStyle, seconds?: number): Promise<AudioBuffer> {
  const rate = source.sampleRate
  let samples = mono(source)
  if (seconds) samples = samples.slice(0, Math.min(samples.length, Math.round(seconds * rate)))
  const recipe = style.recipe
  if (recipe.deEss) deEss(samples, rate, recipe.deEss)
  if (recipe.pitch) samples = shiftPitch(samples, recipe.pitch, rate)
  const tail = (recipe.room?.size ?? 0) * 0.8 + (recipe.echo ? recipe.echo.time * 6 : 0) + (recipe.squelch ? 0.25 : 0)
  const ctx = new OfflineAudioContext(2, samples.length + Math.ceil(tail * rate), rate)
  const input = ctx.createBuffer(1, samples.length, rate)
  input.getChannelData(0).set(samples)
  const player = ctx.createBufferSource()
  player.buffer = input
  const start = recipe.squelch ? 0.12 : 0

  let node: AudioNode = player
  const chain = (next: AudioNode) => { node.connect(next); node = next; return next }
  for (const band of recipe.eq ?? []) {
    const filter = ctx.createBiquadFilter()
    filter.type = band.type; filter.frequency.value = Math.min(rate * 0.49, band.freq)
    if (band.gain != null) filter.gain.value = band.gain
    if (band.q != null) filter.Q.value = band.q
    chain(filter)
  }
  if (recipe.ring) {
    // Ring modulation: the voice times a sine wave; `wobble` sweeps the sine.
    const wet = ctx.createGain(); wet.gain.value = 0
    const carrier = ctx.createOscillator(); carrier.frequency.value = recipe.ring.freq
    if (recipe.ring.wobble) {
      const lfo = ctx.createOscillator(); lfo.frequency.value = recipe.ring.wobble
      const depth = ctx.createGain(); depth.gain.value = recipe.ring.freq * 0.3
      lfo.connect(depth).connect(carrier.frequency); lfo.start()
    }
    carrier.connect(wet.gain); carrier.start()
    const dry = ctx.createGain(); dry.gain.value = 1 - recipe.ring.mix
    const wetLevel = ctx.createGain(); wetLevel.gain.value = recipe.ring.mix * 1.6
    const join = ctx.createGain()
    node.connect(dry).connect(join)
    node.connect(wet).connect(wetLevel).connect(join)
    node = join
  }
  if (recipe.drive) {
    const shaper = ctx.createWaveShaper(); shaper.curve = driveCurve(recipe.drive); shaper.oversample = '4x'
    chain(shaper)
  }
  if (recipe.tremolo) {
    const amp = chain(ctx.createGain()) as GainNode
    amp.gain.value = 1 - recipe.tremolo.depth
    const lfo = ctx.createOscillator(); lfo.frequency.value = recipe.tremolo.rate
    const depth = ctx.createGain(); depth.gain.value = recipe.tremolo.depth
    lfo.connect(depth).connect(amp.gain); lfo.start()
  }
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = recipe.compress?.threshold ?? -18
  compressor.ratio.value = recipe.compress?.ratio ?? 2
  compressor.attack.value = 0.005; compressor.release.value = 0.15
  chain(compressor)

  const out = ctx.createGain()
  node.connect(out)
  if (recipe.echo) {
    const delay = ctx.createDelay(1); delay.delayTime.value = recipe.echo.time
    const feedback = ctx.createGain(); feedback.gain.value = recipe.echo.feedback
    const mix = ctx.createGain(); mix.gain.value = recipe.echo.mix
    node.connect(delay); delay.connect(feedback).connect(delay); delay.connect(mix).connect(out)
  }
  if (recipe.room) {
    const reverb = ctx.createConvolver(); reverb.buffer = impulse(ctx, recipe.room.size)
    const mix = ctx.createGain(); mix.gain.value = recipe.room.mix
    node.connect(reverb).connect(mix).connect(out)
  }
  out.connect(ctx.destination)
  player.start(start)

  if (recipe.noise) {
    const length = samples.length / rate + start
    const hiss = ctx.createBuffer(1, Math.ceil(length * rate), rate)
    const data = hiss.getChannelData(0), random = seeded(31)
    for (let i = 0; i < data.length; i++) {
      data[i] = (random() * 2 - 1) * recipe.noise.level
      if (recipe.noise.crackle && random() < 0.0004) data[i] += (random() * 2 - 1) * 0.5
    }
    const noise = ctx.createBufferSource(); noise.buffer = hiss
    const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 2400; band.Q.value = 0.6
    noise.connect(band).connect(ctx.destination); noise.start(0)
  }
  if (recipe.squelch) {
    const click = (at: number) => {
      const length = 0.1, burst = ctx.createBuffer(1, Math.ceil(length * rate), rate)
      const data = burst.getChannelData(0), random = seeded(Math.round(at * 1000) + 5)
      for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * 0.35 * (1 - i / data.length)
      const source = ctx.createBufferSource(); source.buffer = burst
      const band = ctx.createBiquadFilter(); band.type = 'bandpass'; band.frequency.value = 1800; band.Q.value = 1.2
      source.connect(band).connect(ctx.destination); source.start(at)
    }
    click(0); click(start + samples.length / rate + 0.02)
  }
  return trimTail(normalise(await ctx.startRendering()))
}

/** Cuts the silent end of an echo or reverb tail, keeping a short fade. */
export function trimTail(buffer: AudioBuffer, floor = 0.003): AudioBuffer {
  let last = 0
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = data.length - 1; i > last; i--) if (Math.abs(data[i]) > floor) { last = i; break }
  }
  const keep = Math.min(buffer.length, last + Math.round(buffer.sampleRate * 0.05))
  if (keep >= buffer.length - 1) return buffer
  const out = new AudioBuffer({ length: Math.max(1, keep), numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate })
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) out.copyToChannel(buffer.getChannelData(channel).subarray(0, keep), channel)
  return out
}

/** Brings the peak to just under full scale, so every style sits at a similar loudness. */
export function normalise(buffer: AudioBuffer, target = 0.89): AudioBuffer {
  let peak = 0
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) for (const value of buffer.getChannelData(channel)) peak = Math.max(peak, Math.abs(value))
  if (peak > 0) {
    const gain = target / peak
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel)
      for (let i = 0; i < data.length; i++) data[i] *= gain
    }
  }
  return buffer
}

/** A 16-bit WAV file of the buffer. */
export function toWav(buffer: AudioBuffer): Blob {
  const channels = Math.min(2, buffer.numberOfChannels), frames = buffer.length
  const data = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel))
  const view = new DataView(new ArrayBuffer(44 + frames * channels * 2))
  const write = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)) }
  write(0, 'RIFF'); view.setUint32(4, 36 + frames * channels * 2, true); write(8, 'WAVE')
  write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true)
  write(36, 'data'); view.setUint32(40, frames * channels * 2, true)
  let offset = 44
  for (let i = 0; i < frames; i++) for (const samples of data) { view.setInt16(offset, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true); offset += 2 }
  return new Blob([view], { type: 'audio/wav' })
}
