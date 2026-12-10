/**
 * Spyda's built-in sound effects, in the style of today's edits: layered,
 * stereo, with sub-bass, saturation, movement and a reverb tail. Each one is
 * synthesized in the browser (no downloads, no licences) and turned into a
 * short WAV file, so it imports and exports exactly like a song the user
 * dropped in. Ids from the first set are kept, so older projects still find
 * their effects (now with the new sound).
 */

export type SoundCategory = 'Transitions' | 'Impacts' | 'Risers' | 'Glitch' | 'UI & social' | 'Comedy' | 'Cinematic'
export type SoundEffect = { id: string; name: string; category: SoundCategory; duration: number; render: (kit: Kit) => void }
export const SOUND_CATEGORIES: SoundCategory[] = ['Transitions', 'Impacts', 'Risers', 'Glitch', 'UI & social', 'Comedy', 'Cinematic']

const RATE = 44100
type Points = Array<[number, number]>
type Route = {
  /** Gain over time, absolute seconds. Decays between two non-zero points are exponential, so tails sound natural. */
  gain: Points
  pan?: number | Points
  /** How much goes to the reverb (0 to 1). */
  verb?: number
  /** Saturation, 0 (clean) to 1 (crushed). */
  drive?: number
  filter?: { type: BiquadFilterType; freq: number | Points; q?: number }
  at?: number
}
type NoiseOptions = Route & { length: number; color?: 'white' | 'pink' | 'brown'; seed?: number }
type OscOptions = Route & { type: OscillatorType; freq: number | Points; length: number; detune?: number }
export type Kit = {
  ctx: OfflineAudioContext
  noise: (options: NoiseOptions) => void
  osc: (options: OscOptions) => void
  /** Seeded, so every effect is identical each time it is made. */
  rand: () => number
}

function seeded(seed: number) {
  let state = seed >>> 0 || 1
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

function setCurve(param: AudioParam, value: number | Points, exponential: boolean) {
  if (typeof value === 'number') { param.setValueAtTime(value, 0); return }
  param.setValueAtTime(value[0][1], value[0][0])
  for (let i = 1; i < value.length; i++) {
    const [time, next] = value[i], previous = value[i - 1][1]
    if (exponential && next > 0 && previous > 0) param.exponentialRampToValueAtTime(next, time)
    else param.linearRampToValueAtTime(next, time)
  }
}

function driveCurve(amount: number) {
  const k = amount * 60
  const curve = new Float32Array(1024)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x))
  }
  return curve
}

function noiseBuffer(ctx: BaseAudioContext, seconds: number, color: 'white' | 'pink' | 'brown', seed: number) {
  const buffer = ctx.createBuffer(2, Math.max(1, Math.ceil(seconds * ctx.sampleRate)), ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    const random = seeded(seed + channel * 7919)
    let b0 = 0, b1 = 0, b2 = 0, brown = 0
    for (let i = 0; i < data.length; i++) {
      const white = random() * 2 - 1
      if (color === 'pink') {
        b0 = 0.99765 * b0 + white * 0.099046; b1 = 0.963 * b1 + white * 0.2965222; b2 = 0.57 * b2 + white * 1.0526913
        data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.18
      } else if (color === 'brown') {
        brown = (brown + 0.02 * white) / 1.02
        data[i] = brown * 3.5
      } else data[i] = white
    }
  }
  return buffer
}

/** A stereo room: decaying noise, a touch wider on the right. */
function impulse(ctx: BaseAudioContext, seconds: number, decay: number) {
  const buffer = ctx.createBuffer(2, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel)
    const random = seeded(4242 + channel)
    for (let i = 0; i < data.length; i++) data[i] = (random() * 2 - 1) * Math.pow(1 - i / data.length, decay)
  }
  return buffer
}

function makeKit(ctx: OfflineAudioContext, room: number): Kit {
  // Everything meets in a gentle compressor, like a mix bus.
  const bus = ctx.createDynamicsCompressor()
  bus.threshold.value = -14; bus.ratio.value = 3; bus.attack.value = 0.004; bus.release.value = 0.2
  bus.connect(ctx.destination)
  const reverb = ctx.createConvolver()
  reverb.buffer = impulse(ctx, room, 3)
  const wet = ctx.createGain(); wet.gain.value = 0.6
  reverb.connect(wet).connect(bus)
  const random = seeded(99)

  const route = (source: AudioNode, options: Route, start: number) => {
    let node: AudioNode = source
    if (options.filter) {
      const filter = ctx.createBiquadFilter()
      filter.type = options.filter.type
      filter.Q.value = options.filter.q ?? 0.8
      setCurve(filter.frequency, options.filter.freq, true)
      node.connect(filter); node = filter
    }
    if (options.drive) {
      const shaper = ctx.createWaveShaper()
      shaper.curve = driveCurve(options.drive)
      shaper.oversample = '4x'
      node.connect(shaper); node = shaper
    }
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, 0)
    setCurve(gain.gain, options.gain.map(([time, value]) => [Math.max(start, time), value]), true)
    node.connect(gain)
    const panner = ctx.createStereoPanner()
    setCurve(panner.pan, options.pan ?? 0, false)
    gain.connect(panner)
    panner.connect(bus)
    const send = ctx.createGain(); send.gain.value = options.verb ?? 0.15
    panner.connect(send).connect(reverb)
  }

  return {
    ctx,
    rand: random,
    noise: options => {
      const source = ctx.createBufferSource()
      source.buffer = noiseBuffer(ctx, options.length, options.color ?? 'white', options.seed ?? 1234567)
      const start = options.at ?? options.gain[0][0]
      route(source, options, start)
      source.start(start)
      source.stop(start + options.length)
    },
    osc: options => {
      const osc = ctx.createOscillator()
      osc.type = options.type
      if (options.detune) osc.detune.value = options.detune
      setCurve(osc.frequency, options.freq, true)
      const start = options.at ?? options.gain[0][0]
      route(osc, options, start)
      osc.start(start)
      osc.stop(start + options.length)
    },
  }
}

// A few shapes used by many effects.
const hit = (peak: number, at: number, decay: number): Points => [[at, 0], [at + 0.003, peak], [at + decay, 0.0005]]
const swell = (peak: number, rise: number, end: number): Points => [[0, 0.0005], [rise, peak], [end, 0.0005]]

export const SOUND_EFFECTS: SoundEffect[] = [
  // Transitions
  { id: 'whoosh', name: 'Cinematic whoosh', category: 'Transitions', duration: 1.6, render: k => {
    k.noise({ length: 1.5, color: 'pink', gain: swell(1, 0.62, 1.45), pan: [[0, -0.85], [1.4, 0.85]], verb: 0.3, filter: { type: 'bandpass', freq: [[0, 250], [0.62, 3600], [1.45, 500]], q: 1.4 } })
    k.noise({ length: 1.5, color: 'white', gain: swell(0.25, 0.6, 1.2), pan: [[0, -0.5], [1.2, 0.6]], filter: { type: 'highpass', freq: [[0, 3000], [0.6, 9000], [1.2, 4000]] } })
    k.osc({ type: 'sine', freq: [[0, 70], [0.62, 110], [1.4, 55]], length: 1.5, gain: swell(0.35, 0.62, 1.4) })
  } },
  { id: 'swipe', name: 'Quick swoosh', category: 'Transitions', duration: 0.5, render: k => {
    k.noise({ length: 0.45, gain: [[0, 0], [0.09, 0.9], [0.42, 0.0005]], pan: [[0, 0.7], [0.4, -0.7]], verb: 0.12, filter: { type: 'bandpass', freq: [[0, 900], [0.1, 5200], [0.42, 1600]], q: 1.8 } })
  } },
  { id: 'reverse-swell', name: 'Reverse swell', category: 'Transitions', duration: 1.7, render: k => {
    k.noise({ length: 1.62, color: 'pink', gain: [[0, 0.0005], [1.55, 1], [1.6, 0]], verb: 0.4, filter: { type: 'bandpass', freq: [[0, 300], [1.55, 6000]], q: 1.1 } })
    for (const [i, f] of [110, 165, 220].entries()) k.osc({ type: 'sawtooth', freq: f, detune: i * 6 - 6, length: 1.62, gain: [[0, 0.0005], [1.55, 0.12], [1.6, 0]], filter: { type: 'lowpass', freq: [[0, 300], [1.55, 4000]] }, pan: i - 1 })
  } },
  { id: 'whip-pan', name: 'Whip pan', category: 'Transitions', duration: 0.7, render: k => {
    k.noise({ length: 0.65, gain: [[0, 0], [0.22, 1], [0.6, 0.0005]], pan: [[0, -1], [0.45, 1]], verb: 0.2, filter: { type: 'bandpass', freq: [[0, 600], [0.22, 4200], [0.6, 1100]], q: 1.2 } })
    k.osc({ type: 'sine', freq: [[0, 760], [0.5, 380]], length: 0.6, gain: [[0, 0], [0.2, 0.18], [0.55, 0.0005]], pan: [[0, -0.8], [0.5, 0.8]] })
  } },
  { id: 'zoom-in', name: 'Zoom in', category: 'Transitions', duration: 1.1, render: k => {
    k.noise({ length: 1, gain: [[0, 0.0005], [0.95, 0.8], [1, 0]], filter: { type: 'lowpass', freq: [[0, 400], [0.95, 9000]] }, verb: 0.2 })
    k.osc({ type: 'sawtooth', freq: [[0, 180], [0.95, 2200]], length: 1, gain: [[0, 0.0005], [0.95, 0.18], [1, 0]], filter: { type: 'lowpass', freq: [[0, 600], [0.95, 6000]] } })
    k.noise({ length: 0.05, gain: hit(0.8, 0.97, 0.05), filter: { type: 'highpass', freq: 3000 } })
  } },
  { id: 'zoom-out', name: 'Zoom out', category: 'Transitions', duration: 1.1, render: k => {
    k.noise({ length: 1, gain: [[0, 0], [0.04, 0.8], [1, 0.0005]], filter: { type: 'lowpass', freq: [[0, 9000], [1, 300]] }, verb: 0.25 })
    k.osc({ type: 'sawtooth', freq: [[0, 2000], [1, 120]], length: 1, gain: [[0, 0], [0.04, 0.16], [1, 0.0005]], filter: { type: 'lowpass', freq: [[0, 6000], [1, 400]] } })
  } },

  // Impacts
  { id: 'impact', name: 'Cinematic boom', category: 'Impacts', duration: 3.6, render: k => {
    k.osc({ type: 'sine', freq: [[0, 72], [2.2, 30]], length: 3, gain: hit(1, 0, 2.8), drive: 0.15, verb: 0.35 })
    k.osc({ type: 'sine', freq: [[0, 170], [0.3, 60]], length: 0.5, gain: hit(0.7, 0, 0.45), drive: 0.3 })
    k.noise({ length: 0.6, color: 'pink', gain: hit(0.9, 0, 0.5), filter: { type: 'lowpass', freq: [[0, 7000], [0.5, 250]] }, verb: 0.6 })
  } },
  { id: 'trailer-hit', name: 'Trailer hit', category: 'Impacts', duration: 3.4, render: k => {
    k.osc({ type: 'sine', freq: [[0, 58], [2.5, 36]], length: 3, gain: hit(1, 0, 3), drive: 0.25 })
    for (const [i, f] of [196, 293, 417, 588, 831].entries()) {
      k.osc({ type: i % 2 ? 'triangle' : 'square', freq: f, length: 2.2, gain: hit(0.16, 0, 1.6 - i * 0.18), filter: { type: 'bandpass', freq: f * 1.5, q: 3 }, pan: (i - 2) * 0.3, verb: 0.7 })
    }
    k.noise({ length: 0.4, gain: hit(1, 0, 0.35), filter: { type: 'bandpass', freq: [[0, 5000], [0.35, 900]], q: 0.7 }, verb: 0.8 })
  } },
  { id: 'bass-drop', name: '808 drop', category: 'Impacts', duration: 2.4, render: k => {
    k.osc({ type: 'sine', freq: [[0, 165], [0.08, 110], [2, 36]], length: 2.3, gain: [[0, 0], [0.004, 1], [1.4, 0.7], [2.25, 0.0005]], drive: 0.45, filter: { type: 'lowpass', freq: 1100 } })
    k.noise({ length: 0.03, gain: hit(0.6, 0, 0.03), filter: { type: 'highpass', freq: 2500 } })
  } },
  { id: 'thud', name: 'Deep thud', category: 'Impacts', duration: 1, render: k => {
    k.osc({ type: 'sine', freq: [[0, 115], [0.4, 42]], length: 0.9, gain: hit(1, 0, 0.85), drive: 0.2 })
    k.noise({ length: 0.12, color: 'brown', gain: hit(0.8, 0, 0.1), filter: { type: 'lowpass', freq: 900 } })
  } },
  { id: 'punch', name: 'Punch', category: 'Impacts', duration: 0.6, render: k => {
    k.osc({ type: 'sine', freq: [[0, 220], [0.14, 58]], length: 0.5, gain: hit(1, 0, 0.45), drive: 0.5 })
    k.noise({ length: 0.08, gain: hit(0.9, 0, 0.07), filter: { type: 'bandpass', freq: 2200, q: 0.9 }, verb: 0.2 })
  } },

  // Risers
  { id: 'riser', name: 'Tension riser', category: 'Risers', duration: 4, render: k => {
    for (const [i, cents] of [-12, 0, 9].entries()) {
      k.osc({ type: 'sawtooth', freq: [[0, 110], [3.95, 880]], detune: cents, length: 4, gain: [[0, 0.0005], [3.9, 0.14], [3.97, 0]], filter: { type: 'lowpass', freq: [[0, 400], [3.9, 7000]], q: 2 }, pan: (i - 1) * 0.7, verb: 0.25 })
    }
    k.noise({ length: 4, gain: [[0, 0.0005], [3.9, 0.7], [3.97, 0]], filter: { type: 'highpass', freq: [[0, 500], [3.9, 9000]] }, verb: 0.3 })
  } },
  { id: 'uplifter', name: 'Noise uplifter', category: 'Risers', duration: 3, render: k => {
    k.noise({ length: 3, gain: [[0, 0.0005], [2.85, 1], [2.97, 0]], filter: { type: 'bandpass', freq: [[0, 300], [2.85, 9000]], q: 2.2 }, pan: [[0, -0.4], [2.9, 0.4]], verb: 0.4 })
  } },
  { id: 'downlifter', name: 'Downlifter', category: 'Risers', duration: 2.6, render: k => {
    k.noise({ length: 2.5, gain: [[0, 0], [0.03, 0.9], [2.5, 0.0005]], filter: { type: 'bandpass', freq: [[0, 8000], [2.5, 200]], q: 1.6 }, verb: 0.45 })
    k.osc({ type: 'sine', freq: [[0, 600], [2.4, 45]], length: 2.5, gain: [[0, 0], [0.03, 0.4], [2.4, 0.0005]] })
  } },

  // Glitch
  { id: 'glitch', name: 'Digital glitch', category: 'Glitch', duration: 0.9, render: k => {
    let at = 0
    for (let i = 0; i < 11; i++) {
      const length = 0.025 + k.rand() * 0.05
      if (k.rand() > 0.25) {
        k.osc({ type: k.rand() > 0.5 ? 'square' : 'sawtooth', freq: 120 + k.rand() * 2400, length, gain: [[at, 0], [at + 0.002, 0.35], [at + length, 0]], drive: 0.8, pan: k.rand() * 2 - 1, at })
        k.noise({ length, seed: i * 131, gain: [[at, 0], [at + 0.002, 0.3], [at + length, 0]], filter: { type: 'bandpass', freq: 800 + k.rand() * 6000, q: 4 }, at })
      }
      at += length + k.rand() * 0.03
    }
  } },
  { id: 'stutter', name: 'Data stutter', category: 'Glitch', duration: 1, render: k => {
    let at = 0, gap = 0.09
    for (let i = 0; i < 12; i++) {
      k.osc({ type: 'square', freq: 520, length: 0.03, gain: [[at, 0], [at + 0.002, 0.3], [at + 0.028, 0]], filter: { type: 'bandpass', freq: 1600, q: 2 }, at, drive: 0.5 })
      k.noise({ length: 0.03, seed: 77, gain: [[at, 0], [at + 0.002, 0.35], [at + 0.028, 0]], filter: { type: 'highpass', freq: 2500 }, at })
      at += gap; gap *= 0.84
    }
  } },
  { id: 'static', name: 'Static burst', category: 'Glitch', duration: 0.7, render: k => {
    for (let i = 0; i < 14; i++) {
      const at = i * 0.045
      k.noise({ length: 0.035, seed: i * 17, gain: [[at, 0], [at + 0.002, 0.25 + k.rand() * 0.5], [at + 0.033, 0]], filter: { type: 'bandpass', freq: 2500 + k.rand() * 3000, q: 0.8 }, pan: k.rand() - 0.5, at })
    }
  } },
  { id: 'tape-stop', name: 'Tape stop', category: 'Glitch', duration: 1.3, render: k => {
    for (const [i, f] of [110, 165, 220, 277].entries()) {
      k.osc({ type: 'sawtooth', freq: [[0, f], [1.2, f / 9]], length: 1.25, gain: [[0, 0], [0.01, 0.16], [1.2, 0.0005]], filter: { type: 'lowpass', freq: [[0, 5000], [1.2, 200]] }, pan: (i - 1.5) * 0.4 })
    }
  } },
  { id: 'rewind', name: 'Rewind', category: 'Glitch', duration: 1.4, render: k => {
    for (let i = 0; i < 18; i++) {
      const at = i * 0.07
      k.noise({ length: 0.07, seed: i * 31, gain: [[at, 0], [at + 0.01, 0.5], [at + 0.068, 0]], filter: { type: 'bandpass', freq: [[at, 900 + i * 180], [at + 0.068, 2400 + i * 260]], q: 3 }, at, pan: i % 2 ? 0.3 : -0.3 })
    }
    k.osc({ type: 'sawtooth', freq: [[0, 300], [1.3, 1400]], length: 1.35, gain: [[0, 0], [0.05, 0.08], [1.3, 0.0005]], filter: { type: 'bandpass', freq: 1500, q: 1 } })
  } },

  // UI & social
  { id: 'pop', name: 'Bubble pop', category: 'UI & social', duration: 0.3, render: k => {
    k.osc({ type: 'sine', freq: [[0, 380], [0.03, 1500], [0.2, 900]], length: 0.25, gain: hit(0.9, 0, 0.2), verb: 0.12 })
    k.noise({ length: 0.01, gain: hit(0.4, 0, 0.01), filter: { type: 'highpass', freq: 4000 } })
  } },
  { id: 'click', name: 'Soft click', category: 'UI & social', duration: 0.12, render: k => {
    k.osc({ type: 'sine', freq: [[0, 2300], [0.02, 1200]], length: 0.05, gain: hit(0.8, 0, 0.04) })
    k.noise({ length: 0.008, gain: hit(0.5, 0, 0.007), filter: { type: 'bandpass', freq: 5000, q: 1.5 } })
  } },
  { id: 'chime', name: 'Notification', category: 'UI & social', duration: 1.4, render: k => {
    for (const [i, f] of [1046.5, 1568].entries()) {
      const at = i * 0.12
      k.osc({ type: 'sine', freq: f, length: 1.2, gain: hit(0.5, at, 1), verb: 0.35, at, pan: i ? 0.25 : -0.25 })
      k.osc({ type: 'sine', freq: f * 4, length: 0.3, gain: hit(0.08, at, 0.25), at })
    }
  } },
  { id: 'ding', name: 'Success', category: 'UI & social', duration: 1.8, render: k => {
    for (const [i, f] of [1046.5, 1318.5, 1568, 2093].entries()) {
      const at = i * 0.075
      k.osc({ type: 'triangle', freq: f, length: 1.5, gain: hit(0.35, at, 1.3), verb: 0.45, at, pan: (i - 1.5) * 0.3 })
      k.osc({ type: 'sine', freq: f * 2.76, length: 0.4, gain: hit(0.06, at, 0.35), at })
    }
  } },
  { id: 'error', name: 'Wrong buzzer', category: 'UI & social', duration: 0.8, render: k => {
    for (const at of [0, 0.32]) {
      for (const f of [174, 185]) k.osc({ type: 'square', freq: f, length: 0.26, gain: [[at, 0], [at + 0.01, 0.25], [at + 0.22, 0.2], [at + 0.25, 0]], filter: { type: 'lowpass', freq: 1400 }, at })
    }
  } },
  { id: 'like', name: 'Like tap', category: 'UI & social', duration: 0.45, render: k => {
    k.osc({ type: 'sine', freq: [[0, 600], [0.04, 1250]], length: 0.15, gain: hit(0.7, 0, 0.13) })
    k.osc({ type: 'sine', freq: [[0.1, 900], [0.14, 1900]], length: 0.2, gain: hit(0.6, 0.1, 0.18), verb: 0.25, at: 0.1 })
  } },
  { id: 'message-sent', name: 'Message sent', category: 'UI & social', duration: 0.6, render: k => {
    k.noise({ length: 0.25, gain: [[0, 0], [0.18, 0.5], [0.24, 0]], filter: { type: 'bandpass', freq: [[0, 800], [0.22, 5000]], q: 1.4 }, pan: [[0, -0.4], [0.24, 0.4]] })
    k.osc({ type: 'sine', freq: [[0.2, 880], [0.24, 1760]], length: 0.35, gain: hit(0.55, 0.2, 0.3), verb: 0.2, at: 0.2 })
  } },
  { id: 'sparkle', name: 'Sparkle', category: 'UI & social', duration: 1.8, render: k => {
    const scale = [2093, 2349, 2637, 3136, 3520, 4186, 4699, 5274]
    for (let i = 0; i < 10; i++) {
      const at = i * 0.055 + k.rand() * 0.02
      k.osc({ type: 'sine', freq: scale[Math.floor(k.rand() * scale.length)], length: 0.8, gain: hit(0.22, at, 0.7), verb: 0.6, pan: k.rand() * 1.6 - 0.8, at })
    }
  } },
  { id: 'coin', name: 'Cash in', category: 'UI & social', duration: 1.2, render: k => {
    for (const [i, f] of [1975, 2637].entries()) k.osc({ type: 'sine', freq: f, length: 1, gain: hit(0.45, i * 0.07, 0.9), verb: 0.4, at: i * 0.07 })
    k.noise({ length: 0.3, gain: hit(0.15, 0.07, 0.25), filter: { type: 'highpass', freq: 7000 }, verb: 0.5, at: 0.07 })
  } },
  { id: 'shutter', name: 'Camera shutter', category: 'UI & social', duration: 0.5, render: k => {
    k.noise({ length: 0.05, gain: hit(1, 0, 0.045), filter: { type: 'bandpass', freq: 3600, q: 1.6 }, verb: 0.1 })
    k.osc({ type: 'sawtooth', freq: 140, length: 0.08, gain: [[0.02, 0], [0.025, 0.12], [0.09, 0]], filter: { type: 'lowpass', freq: 900 }, at: 0.02 })
    k.noise({ length: 0.05, gain: hit(0.8, 0.11, 0.045), filter: { type: 'bandpass', freq: 1900, q: 1.6 }, at: 0.11 })
    k.osc({ type: 'sine', freq: [[0.12, 3000], [0.45, 6500]], length: 0.35, gain: [[0.12, 0], [0.16, 0.04], [0.45, 0]], at: 0.12 })
  } },
  { id: 'typing', name: 'Keyboard typing', category: 'UI & social', duration: 1.7, render: k => {
    let at = 0.02
    for (let i = 0; i < 13; i++) {
      const space = i === 6
      k.noise({ length: 0.04, seed: i * 53, gain: hit(space ? 0.5 : 0.7, at, 0.035), filter: { type: 'bandpass', freq: space ? 900 : 1600 + k.rand() * 2000, q: 2 }, pan: k.rand() * 0.6 - 0.3, at, verb: 0.05 })
      k.osc({ type: 'sine', freq: space ? 120 : 190 + k.rand() * 40, length: 0.05, gain: hit(0.35, at, 0.045), at })
      at += 0.08 + k.rand() * 0.07
    }
  } },

  // Comedy
  { id: 'dramatic-boom', name: 'Dramatic boom', category: 'Comedy', duration: 2.6, render: k => {
    k.osc({ type: 'sine', freq: [[0, 62], [2, 50]], length: 2.5, gain: [[0, 0], [0.004, 1], [0.4, 0.8], [2.4, 0.0005]], drive: 0.85, filter: { type: 'lowpass', freq: 700 }, verb: 0.5 })
    k.osc({ type: 'triangle', freq: [[0, 124], [2, 100]], length: 1.5, gain: hit(0.3, 0, 1.4), drive: 0.6 })
  } },
  { id: 'record-scratch', name: 'Record scratch', category: 'Comedy', duration: 0.6, render: k => {
    const sweep: Points = [[0, 1200], [0.12, 3600], [0.22, 700], [0.34, 2800], [0.5, 900]]
    k.noise({ length: 0.55, gain: [[0, 0], [0.02, 0.8], [0.22, 0.5], [0.3, 0.9], [0.52, 0]], filter: { type: 'bandpass', freq: sweep, q: 5 } })
    k.osc({ type: 'sawtooth', freq: sweep.map(([t, f]) => [t, f / 6] as [number, number]), length: 0.55, gain: [[0, 0], [0.02, 0.12], [0.5, 0]], filter: { type: 'lowpass', freq: 2000 } })
  } },
  { id: 'heartbeat', name: 'Heartbeat', category: 'Comedy', duration: 1.8, render: k => {
    for (const beat of [0, 0.85]) {
      for (const [offset, peak] of [[0, 1], [0.22, 0.7]] as const) {
        const at = beat + offset
        k.osc({ type: 'sine', freq: [[at, 85], [at + 0.15, 40]], length: 0.25, gain: hit(peak, at, 0.22), drive: 0.2, at })
      }
    }
  } },

  // Cinematic
  { id: 'suspense', name: 'Suspense sting', category: 'Cinematic', duration: 3, render: k => {
    for (const [i, f] of [233, 247, 370, 494].entries()) {
      k.osc({ type: 'sawtooth', freq: f, detune: i * 5, length: 2.9, gain: [[0, 0.0005], [0.6, 0.12], [2.2, 0.1], [2.9, 0.0005]], filter: { type: 'lowpass', freq: [[0, 500], [1.5, 2400], [2.9, 600]], q: 1.2 }, pan: (i - 1.5) * 0.5, verb: 0.6 })
    }
    k.osc({ type: 'sine', freq: 58, length: 2.9, gain: [[0, 0.0005], [0.8, 0.4], [2.9, 0.0005]] })
  } },
  { id: 'drone-hit', name: 'Dark drone hit', category: 'Cinematic', duration: 3.5, render: k => {
    k.osc({ type: 'sawtooth', freq: [[0, 55], [3.4, 52]], length: 3.4, gain: hit(0.5, 0, 3.3), filter: { type: 'lowpass', freq: [[0, 1800], [3.3, 200]] }, drive: 0.3, verb: 0.5 })
    k.osc({ type: 'sine', freq: 41, length: 3.4, gain: hit(0.8, 0, 3.2) })
    k.noise({ length: 0.5, color: 'brown', gain: hit(0.9, 0, 0.45), filter: { type: 'lowpass', freq: 2000 }, verb: 0.7 })
  } },
  { id: 'shimmer', name: 'Magic shimmer', category: 'Cinematic', duration: 2.6, render: k => {
    for (let i = 0; i < 6; i++) {
      const f = [1568, 2093, 2349, 3136, 3520, 4186][i]
      k.osc({ type: 'sine', freq: f, length: 2.4, gain: [[i * 0.12, 0.0005], [i * 0.12 + 0.3, 0.14], [2.4, 0.0005]], pan: (i % 2 ? 1 : -1) * 0.5, verb: 0.8, at: i * 0.12 })
    }
    k.noise({ length: 2.4, gain: [[0, 0.0005], [0.9, 0.12], [2.4, 0.0005]], filter: { type: 'highpass', freq: 8000 }, verb: 0.8 })
  } },
]

/** A 16-bit stereo WAV of the samples. */
function toWav(buffer: AudioBuffer) {
  const channels = Math.min(2, buffer.numberOfChannels)
  const data = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel))
  const frames = buffer.length
  const view = new DataView(new ArrayBuffer(44 + frames * channels * 2))
  const write = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)) }
  write(0, 'RIFF'); view.setUint32(4, 36 + frames * channels * 2, true); write(8, 'WAVE')
  write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true)
  write(36, 'data'); view.setUint32(40, frames * channels * 2, true)
  // Normalise so every effect sits at a similar loudness, without clipping.
  let peak = 0
  for (const samples of data) for (const value of samples) peak = Math.max(peak, Math.abs(value))
  const gain = peak > 0 ? 0.89 / peak : 1
  let offset = 44
  for (let i = 0; i < frames; i++) {
    for (const samples of data) { view.setInt16(offset, Math.max(-1, Math.min(1, samples[i] * gain)) * 0x7fff, true); offset += 2 }
  }
  return new Blob([view], { type: 'audio/wav' })
}

/** Renders one effect to a stereo WAV file. */
export async function renderSoundEffect(effect: SoundEffect): Promise<File> {
  // A short reverb tail runs past the effect itself.
  const room = effect.category === 'UI & social' ? 0.8 : 2.2
  const ctx = new OfflineAudioContext(2, Math.ceil((effect.duration + room * 0.5) * RATE), RATE)
  effect.render(makeKit(ctx, room))
  const buffer = await ctx.startRendering()
  return new File([toWav(buffer)], `${effect.name}.wav`, { type: 'audio/wav' })
}

/** Renders every sound effect to a WAV file. */
export async function renderSoundEffects(): Promise<Array<{ effect: SoundEffect; file: File }>> {
  if (typeof OfflineAudioContext === 'undefined') return []
  const files = await Promise.all(SOUND_EFFECTS.map(effect => renderSoundEffect(effect).catch(() => null)))
  return SOUND_EFFECTS.flatMap((effect, index) => files[index] ? [{ effect, file: files[index]! }] : [])
}
