/**
 * The two pictures the previews play with: a warm sunset and a neon city.
 * Painted here (nothing to download), far apart in colour and shape so a
 * transition between them reads at the size of a thumbnail.
 */

const W = 384, H = 216

function random(seed: number) {
  let s = seed
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
}

function sunset(c: CanvasRenderingContext2D) {
  const sky = c.createLinearGradient(0, 0, 0, 142)
  sky.addColorStop(0, '#3b1c6b'); sky.addColorStop(0.42, '#d4417a'); sky.addColorStop(0.78, '#ff9152'); sky.addColorStop(1, '#ffd98a')
  c.fillStyle = sky; c.fillRect(0, 0, W, H)
  const halo = c.createRadialGradient(206, 112, 6, 206, 112, 130)
  halo.addColorStop(0, 'rgba(255,244,200,0.95)'); halo.addColorStop(0.25, 'rgba(255,206,120,0.5)'); halo.addColorStop(1, 'rgba(255,150,90,0)')
  c.fillStyle = halo; c.fillRect(0, 0, W, 150)
  c.fillStyle = '#fff6d8'; c.beginPath(); c.arc(206, 112, 27, 0, 7); c.fill()
  const rnd = random(11)
  for (let i = 0; i < 15; i++) {
    c.fillStyle = `rgba(255,${190 + rnd() * 50},${170 + rnd() * 60},${0.1 + rnd() * 0.16})`
    c.beginPath(); c.ellipse(rnd() * W, 22 + rnd() * 66, 26 + rnd() * 52, 2 + rnd() * 4, 0, 0, 7); c.fill()
  }
  for (const [y, colour, high, seed] of [[136, '#8a2f6d', 34, 3], [144, '#55205c', 24, 8]] as const) {
    const wave = random(seed)
    c.fillStyle = colour; c.beginPath(); c.moveTo(0, H)
    for (let x = 0; x <= W; x += 24) c.lineTo(x, y - Math.abs(Math.sin(x * 0.021 + seed)) * high * (0.5 + wave() * 0.5))
    c.lineTo(W, H); c.fill()
  }
  const sea = c.createLinearGradient(0, 144, 0, H)
  sea.addColorStop(0, '#ff9d66'); sea.addColorStop(0.35, '#b3407c'); sea.addColorStop(1, '#2c1450')
  c.fillStyle = sea; c.fillRect(0, 144, W, H - 144)
  for (let i = 0; i < 46; i++) {
    const y = 146 + (i / 46) ** 1.3 * 66
    c.fillStyle = `rgba(255,236,180,${0.75 - i / 80})`
    c.fillRect(206 - (6 + i * 0.7) * rnd() - 5, y, 8 + rnd() * (14 + i * 0.7), 1.3)
  }
  // A palm on the near shore.
  c.fillStyle = '#170a2b'; c.beginPath(); c.ellipse(52, 224, 128, 32, 0, 0, 7); c.fill()
  c.strokeStyle = '#170a2b'; c.lineWidth = 6; c.lineCap = 'round'
  c.beginPath(); c.moveTo(56, 204); c.quadraticCurveTo(62, 130, 92, 74); c.stroke()
  c.lineWidth = 5
  for (const [dx, dy] of [[-54, 6], [-42, -22], [-10, -36], [32, -30], [54, -4], [40, 26], [-32, 32]]) {
    c.beginPath(); c.moveTo(92, 74); c.quadraticCurveTo(92 + dx * 0.55, 74 + dy - 14, 92 + dx, 74 + dy + 12); c.stroke()
  }
}

function city(c: CanvasRenderingContext2D) {
  const sky = c.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, '#050a2c'); sky.addColorStop(0.55, '#123a78'); sky.addColorStop(0.8, '#18b3c4'); sky.addColorStop(1, '#062033')
  c.fillStyle = sky; c.fillRect(0, 0, W, H)
  const rnd = random(29)
  for (let i = 0; i < 70; i++) { c.fillStyle = `rgba(220,240,255,${rnd() * 0.8})`; c.fillRect(rnd() * W, rnd() * 96, 1.2, 1.2) }
  const moon = c.createRadialGradient(292, 50, 8, 292, 50, 76)
  moon.addColorStop(0, 'rgba(225,250,255,0.9)'); moon.addColorStop(0.3, 'rgba(120,215,255,0.32)'); moon.addColorStop(1, 'rgba(60,160,255,0)')
  c.fillStyle = moon; c.fillRect(200, 0, 184, 140)
  c.fillStyle = '#effcff'; c.beginPath(); c.arc(292, 50, 21, 0, 7); c.fill()
  for (const [base, colour, low, high, step, lit] of [[162, '#0f4675', 34, 78, 26, 0.25], [176, '#081d3f', 46, 124, 38, 0.6]] as const) {
    for (let x = -8; x < W; x += step) {
      const w = step - 3 - rnd() * 5, h = low + rnd() * (high - low)
      c.fillStyle = colour; c.fillRect(x, base - h, w, H - base + h)
      for (let wy = base - h + 6; wy < base - 5; wy += 8) for (let wx = x + 4; wx < x + w - 4; wx += 7) {
        if (rnd() > lit) continue
        c.fillStyle = rnd() > 0.72 ? '#ff4fc3' : rnd() > 0.5 ? '#7df4ff' : '#ffe39a'
        c.globalAlpha = 0.45 + rnd() * 0.55; c.fillRect(wx, wy, 3.4, 4.2); c.globalAlpha = 1
      }
    }
  }
  const road = c.createLinearGradient(0, 176, 0, H)
  road.addColorStop(0, '#0d6f8c'); road.addColorStop(1, '#040a1e')
  c.fillStyle = road; c.fillRect(0, 176, W, H - 176)
  for (let i = 0; i < 44; i++) {
    c.fillStyle = ['#ff4fc3', '#5ff2ff', '#ffe39a'][i % 3]; c.globalAlpha = 0.12 + rnd() * 0.42
    c.fillRect(rnd() * W, 178 + rnd() * 36, 10 + rnd() * 34, 1.6)
  }
  c.globalAlpha = 1
}

let made: [HTMLCanvasElement, HTMLCanvasElement] | null = null
export function previewScenes() {
  made ??= [sunset, city].map(paint => {
    const canvas = document.createElement('canvas')
    canvas.width = W; canvas.height = H
    paint(canvas.getContext('2d')!)
    return canvas
  }) as [HTMLCanvasElement, HTMLCanvasElement]
  return made
}
