import { describe, expect, it } from 'vitest'

const { extractColors, extractFonts, googleFontFamilies, isPrivateAddress, pageText, websiteUrl } = await import('../../api/_brand-site.js')
const { readStageInput, buildClaudeStageRequest } = await import('../../api/_motion-pipeline.js')

describe('which websites Spyda may read', () => {
  it('adds https:// and accepts public addresses', () => {
    expect(websiteUrl('spydadesign.xyz').href).toBe('https://spydadesign.xyz/')
    expect(websiteUrl('http://example.com/about#team').href).toBe('http://example.com/about')
  })

  it('refuses private, local and odd addresses', () => {
    for (const bad of ['localhost:3000', 'http://127.0.0.1', 'http://10.0.0.5', 'http://192.168.1.1', 'http://169.254.169.254/latest', 'http://[::1]/', 'ftp://example.com', 'http://intranet', 'http://user:pw@example.com', 'https://example.com:8443', 'app.local']) {
      expect(() => websiteUrl(bad), bad).toThrow()
    }
    expect(() => websiteUrl('')).toThrow(/website/)
  })

  it('knows private addresses', () => {
    for (const ip of ['10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '127.0.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    for (const ip of ['8.8.8.8', '172.32.0.1', '104.16.0.1', '2606:4700::1111']) {
      expect(isPrivateAddress(ip), ip).toBe(false)
    }
  })
})

describe('reading a brand from its code', () => {
  const css = `
    :root { --brand-primary: #FF5A1F; --text: #111; --accent: rgb(30, 64, 175); --overlay: rgba(0,0,0,0.2); }
    @font-face { font-family: "Clash Display"; src: url(clash.woff2); }
    h1, h2 { font-family: 'Clash Display', system-ui, sans-serif; color: #ff5a1f; }
    body { font-family: Inter, -apple-system, Roboto, sans-serif; color: #111111; background: #fffaf5; }
    .btn { background: var(--brand-primary); font: 600 14px/1.2 Inter, sans-serif; }
    .icon { font-family: 'Font Awesome 6 Free'; }
  `

  it('finds the fonts, the most used first, without system or icon fonts', () => {
    const fonts = extractFonts(css, googleFontFamilies('<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=Space+Grotesk:wght@700&display=swap">'))
    expect(fonts.slice(0, 3)).toEqual(expect.arrayContaining(['Inter', 'Space Grotesk', 'Clash Display']))
    expect(fonts.join(' ')).not.toMatch(/system|Roboto|Awesome|sans-serif/i)
  })

  it('finds the colours, brand variables first, and skips see-through ones', () => {
    const colors = extractColors(css)
    expect(colors[0]).toMatchObject({ hex: '#ff5a1f', names: ['--brand-primary'] })
    expect(colors.map(color => color.hex)).toEqual(expect.arrayContaining(['#1e40af', '#111111', '#fffaf5']))
    expect(colors.map(color => color.hex)).not.toContain('#000000')
  })

  it('keeps the words, not the scripts', () => {
    const text = pageText('<script>var a=1</script><h1>Cold brew, done right</h1><p>Small batch &amp; slow.</p><style>p{}</style>')
    expect(text).toContain('Cold brew, done right')
    expect(text).toContain('Small batch & slow.')
    expect(text).not.toMatch(/var a|p\{\}/)
  })
})

describe('discovery with a website', () => {
  it('accepts a website on its own, and gives Claude the site and its logo', () => {
    const input = readStageInput({ stage: 'discovery', website: 'brew.example' })
    expect(input.website).toBe('brew.example')
    input.site = {
      url: 'https://brew.example/', name: 'Brew', title: 'Brew', description: 'Cold brew', headings: ['Cold brew, done right'], text: 'Small batch.',
      fonts: ['Clash Display', 'Inter'], googleFonts: ['Inter'], colors: [{ hex: '#ff5a1f', count: 13, names: ['--brand-primary'] }], themeColor: '',
      logo: { dataUrl: 'data:image/png;base64,iVBORw0KGgo=', type: 'image/png', source: 'logo on the page' },
    }
    const request = buildClaudeStageRequest(input)
    const content = request.messages[0].content as any[]
    expect(content[1]).toMatchObject({ type: 'image', source: { media_type: 'image/png' } })
    const prompt = content[content.length - 1].text
    expect(prompt).toContain('#ff5a1f x13 (--brand-primary)')
    expect(prompt).toContain('Clash Display, Inter')
    expect(JSON.stringify(request.output_config.format.schema)).toContain('fonts')
  })

  it('still needs something to go on', () => {
    expect(() => readStageInput({ stage: 'discovery' })).toThrow(/website/)
  })
})
