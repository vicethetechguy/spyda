/**
 * Background noise removal for voice-overs, run on this device.
 *
 * It listens to the quietest moments of the take (the gaps between words) to
 * learn what the noise sounds like, hiss, hum, fans, room tone, then takes
 * that sound out of every moment, frequency by frequency. The amount removed
 * is smoothed across time and pitch, so the voice stays natural and the
 * leftover noise does not "twinkle". Rumble below the voice is cut as well.
 */

export type DenoiseOptions = {
  /** 0 (gentle) to 1 (strongest). */
  strength?: number
  repair?: boolean
  onRepair?: (report: RepairReport) => void
  /** 0 to 1, as the work goes on. */
  onProgress?: (done: number) => void
  signal?: AbortSignal
}

export const NOISE_LEVELS = [
  { id: 'light', label: 'Light', strength: 0.35, blurb: 'Takes the edge off hiss and room tone.' },
  { id: 'balanced', label: 'Balanced', strength: 0.6, blurb: 'Clears most background noise. Best for most takes.' },
  { id: 'strong', label: 'Strong', strength: 0.9, blurb: 'For loud fans, traffic or hum.' },
] as const

/** An in-place radix-2 FFT of `re`/`im` (length a power of two). */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t
      t = im[i]; im[i] = im[j]; im[j] = t
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = ((inverse ? 2 : -2) * Math.PI) / size
    const wr = Math.cos(step), wi = Math.sin(step)
    for (let start = 0; start < n; start += size) {
      let cr = 1, ci = 0
      for (let k = 0; k < size / 2; k++) {
        const a = start + k, b = a + size / 2
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr; im[b] = im[a] - ti
        re[a] += tr; im[a] += ti
        const next = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = next
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
}

const frameSizeFor = (rate: number) => (rate > 32000 ? 2048 : rate > 16000 ? 1024 : 512)
const pause = () => new Promise(resolve => setTimeout(resolve, 0))

export type RepairReport = { peaks: number; clicks: number; severe: number }

/** Work on a copy. Only bridge an impulse if both sides agree and the
 * surrounding slopes are much smaller than the jump. */
export function repairVoice(source: Float32Array, rate: number, report: RepairReport) {
  const x = source.slice()
  const maxGap = Math.ceil(rate * 0.0001)
  for (let i = 5; i < x.length - 5; i++) {
    const jump = x[i] - x[i - 1]
    if (Math.abs(jump) < 0.08) continue
    for (let j = i + 1; j <= i + maxGap && j < x.length - 4; j++) {
      const fall = x[j] - x[j - 1]
      if (jump * fall >= 0) continue
      const edge = Math.min(Math.abs(jump), Math.abs(fall))
      if (Math.abs(x[j] - x[i - 1]) > edge * 0.25) continue
      let local = 0
      for (let d = 1; d <= 4; d++) local = Math.max(local,
        Math.abs(x[i - d] - x[i - d - 1]), Math.abs(x[j + d] - x[j + d - 1]))
      if (edge < Math.max(0.08, 6 * local)) continue
      for (let k = i; k < j; k++) x[k] = x[i - 1] + (x[j] - x[i - 1]) * (k - i + 1) / (j - i + 1)
      report.clicks++
      i = j
      break
    }
  }

  // Hard clipping can survive a volume change. Look for plateaus at either
  // polarity's ceiling and extrapolate the slopes just outside the flat top.
  let high = 0, low = 0
  for (const v of x) { high = Math.max(high, v); low = Math.min(low, v) }
  for (let i = 2; i < x.length - 3; i++) {
    const sign = Math.sign(x[i])
    const limit = sign > 0 ? high : -low
    if (limit < 0.1 || Math.abs(x[i]) < limit - 0.00003) continue
    let end = i + 1
    while (end < x.length && sign * x[end] >= limit - 0.00003) end++
    const n = end - i
    if (n >= 3 && end + 1 < x.length) {
      const up = sign * (x[i - 1] - x[i - 2])
      const down = sign * (x[end] - x[end + 1])
      if (n > rate * 0.003) report.severe++
      else if (up > 0.0001 && down > 0.0001) {
        // Cubic Hermite bridge with bounded overshoot.
        const span = n + 1
        const scale = Math.min(1, 1.6 * limit / (span * Math.max(up, down)))
        for (let k = i; k < end; k++) {
          const t = (k - i + 1) / span
          const base = x[i - 1] + (x[end] - x[i - 1]) * t * t * (3 - 2 * t)
          const arc = span * t * (1 - t) * ((1 - t) * up + t * down)
          x[k] = sign * Math.max(limit, sign * base + scale * arc)
        }
        report.peaks++
      }
    }
    i = end - 1
  }
  return x
}

/** Cleans each channel of a take. The result has the same length and rate. */
export async function denoise(channels: Float32Array[], rate: number, options: DenoiseOptions = {}): Promise<Float32Array<ArrayBuffer>[]> {
  const strength = Math.max(0, Math.min(1, options.strength ?? 0.6))
  const size = frameSizeFor(rate), hop = size / 4, bins = size / 2 + 1
  const window = new Float64Array(size)
  for (let i = 0; i < size; i++) window[i] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))

  // How hard to push: over-subtraction, and how far down the noise goes (about 12 to 30 dB).
  const over = 1 + 2 * strength
  const floor = Math.pow(10, -(12 + 18 * strength) / 20)
  const report = { peaks: 0, clicks: 0, severe: 0 }
  const check = () => { if (options.signal?.aborted) throw new DOMException('Stopped', 'AbortError') }
  check()

  const length = channels[0]?.length ?? 0
  const frames = Math.max(1, Math.ceil((length + size) / hop))
  const total = frames * channels.length * 2
  let done = 0
  const tick = async () => {
    done++
    if (done % 256 === 0) {
      check()
      options.onProgress?.(done / total)
      await pause()
    }
  }

  const out: Float32Array<ArrayBuffer>[] = []
  const re = new Float64Array(size), im = new Float64Array(size)
  for (const channel of channels) {
    const input = options.repair === false ? channel : repairVoice(channel, rate, report)
    // Rank complete frames in the time domain. Padded edges are artificially
    // quiet. Keep only frame energies, not a spectrogram of the whole take.
    const energy = new Float64Array(frames)
    for (let f = 4; f * hop <= length; f++) {
      let sum = 0
      for (let i = f * hop - size; i < f * hop; i++) sum += input[i] * input[i]
      energy[f] = sum / size
      await tick()
    }
    const order = [...energy.keys()].filter(f => energy[f] > 1e-12).sort((a, b) => energy[a] - energy[b])
    const quiet = order.slice(0, Math.max(1, Math.round(order.length * 0.15)))
    const noise = new Float64Array(bins)
    const analyse = (start: number) => {
      for (let i = 0; i < size; i++) {
        const at = start + i
        re[i] = at >= 0 && at < length ? input[at] * window[i] : 0
        im[i] = 0
      }
      fft(re, im)
    }
    for (let i = 0; i < quiet.length; i++) {
      analyse(quiet[i] * hop - size)
      for (let k = 0; k < bins; k++) noise[k] += (re[k] ** 2 + im[k] ** 2) / quiet.length
      if (i % 256 === 255) { await pause(); check() }
    }
    // With little dynamic range there may be no gaps between words.
    // Cap the profile at the local spectral floor to protect sustained vowels.
    if (quiet.length && energy[quiet[quiet.length - 1]] * 12 > energy[order[Math.floor(order.length * 0.9)]]) {
      const profile = noise.slice()
      const region = new Float64Array(17)
      for (let k = 0; k < bins; k++) {
        const first = Math.max(0, Math.min(bins - region.length, k - 8))
        region.set(profile.subarray(first, first + region.length))
        noise[k] = Math.min(profile[k], region.sort()[8] * 0.65)
      }
    }

    // Pass 2: the gain of every bin, smoothed, then the cleaned sound.
    const result = new Float64Array(length + size * 2)
    const norm = new Float64Array(length + size * 2)
    const previous = new Float64Array(bins).fill(1)
    const raw = new Float64Array(bins), gain = new Float64Array(bins)
    for (let f = 0; f < frames; f++) {
      const start = f * hop - size
      analyse(start)
      for (let k = 0; k < bins; k++) {
        const p = re[k] ** 2 + im[k] ** 2
        raw[k] = p > 0 ? Math.max(0, 1 - (over * noise[k]) / p) : 0
      }
      // Across pitch: a short blur, so single bins do not pop in and out.
      for (let k = 0; k < bins; k++) {
        let sum = 0, weight = 0
        for (let d = -2; d <= 2; d++) {
          const j = k + d
          if (j < 0 || j >= bins) continue
          const w = 3 - Math.abs(d)
          sum += raw[j] * w; weight += w
        }
        const g = sum / weight
        // Across time: open at once for a word, close gently after it.
        const smooth = g > previous[k] ? g : previous[k] * 0.6 + g * 0.4
        previous[k] = smooth
        const highPass = k === 0 ? 0 : 1 / Math.sqrt(1 + (65 * size / (rate * k)) ** 6)
        gain[k] = highPass * (floor + (1 - floor) * smooth)
      }
      for (let k = 0; k < bins; k++) {
        re[k] *= gain[k]; im[k] *= gain[k]
        if (k > 0 && k < size / 2) { re[size - k] = re[k]; im[size - k] = -im[k] }
      }
      fft(re, im, true)
      for (let i = 0; i < size; i++) {
        const at = start + i + size
        result[at] += re[i] * window[i]
        norm[at] += window[i] * window[i]
      }
      await tick()
    }
    const cleaned = new Float32Array(length)
    for (let i = 0; i < length; i++) {
      const n = norm[i + size]
      cleaned[i] = n > 1e-6 ? result[i + size] / n : 0
    }
    out.push(cleaned)
  }
  check()
  // One gain for all channels preserves stereo balance and leaves WAV headroom.
  let peak = 0
  for (const channel of out) for (const v of channel) peak = Math.max(peak, Math.abs(v))
  if (peak > 0.89) for (const channel of out) {
    for (let i = 0; i < channel.length; i++) channel[i] *= 0.89 / peak
  }
  options.onRepair?.(report)
  options.onProgress?.(1)
  return out
}

/** Cleans an AudioBuffer into a new one. */
export async function denoiseBuffer(buffer: AudioBuffer, options: DenoiseOptions = {}): Promise<AudioBuffer> {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel))
  const cleaned = await denoise(channels, buffer.sampleRate, options)
  const result = new AudioBuffer({ length: buffer.length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate })
  cleaned.forEach((data, channel) => result.copyToChannel(data, channel))
  return result
}
