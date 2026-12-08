/**
 * Cleans rich text before Spyda Docs shows it. Pasted web pages and imported
 * .html or .docx files can carry scripts, event handlers and tracking pixels;
 * only plain document markup and a few text styles survive.
 */

const ALLOWED_TAGS = new Set([
  'p', 'div', 'br', 'span', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sub', 'sup', 'mark', 'code', 'pre', 'blockquote',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'a', 'img', 'hr', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'font', 'input', 'label',
])

/** Elements dropped together with everything inside them. */
const DROP_WITH_CONTENT = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'head', 'title', 'meta', 'link', 'button', 'select', 'textarea', 'form'])

const ALLOWED_STYLES = new Set(['color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line', 'text-align', 'font-size', 'font-family', 'margin-left', 'padding-left', 'width', 'height', 'vertical-align', 'line-height'])

const SAFE_URL = /^(https?:|mailto:|tel:|#)/i
const SAFE_IMAGE = /^(data:image\/(png|jpe?g|gif|webp);base64,|blob:|https?:)/i

function cleanStyle(value: string) {
  const out: string[] = []
  for (const part of value.split(';')) {
    const index = part.indexOf(':')
    if (index === -1) continue
    const name = part.slice(0, index).trim().toLowerCase()
    const val = part.slice(index + 1).trim()
    if (!ALLOWED_STYLES.has(name)) continue
    if (/url\s*\(|expression\s*\(|javascript:|[<>]/i.test(val)) continue
    out.push(`${name}: ${val}`)
  }
  return out.join('; ')
}

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '')
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const element = node as Element
  const tag = element.tagName.toLowerCase()
  if (DROP_WITH_CONTENT.has(tag)) return null
  const children = () => { const fragment = doc.createDocumentFragment(); for (const child of [...element.childNodes]) { const clean = cleanNode(child, doc); if (clean) fragment.append(clean) } return fragment }
  if (!ALLOWED_TAGS.has(tag)) return children()
  if (tag === 'input' && element.getAttribute('type') !== 'checkbox') return null
  const out = doc.createElement(tag)
  for (const attr of [...element.attributes]) {
    const name = attr.name.toLowerCase()
    const value = attr.value
    if (name === 'style') { const style = cleanStyle(value); if (style) out.setAttribute('style', style) }
    else if (name === 'href' && tag === 'a') { if (SAFE_URL.test(value.trim())) { out.setAttribute('href', value.trim()); out.setAttribute('target', '_blank'); out.setAttribute('rel', 'noopener noreferrer') } }
    else if (name === 'src' && tag === 'img') { if (SAFE_IMAGE.test(value.trim())) out.setAttribute('src', value.trim()) }
    else if (['alt', 'width', 'height', 'colspan', 'rowspan', 'start', 'align'].includes(name)) out.setAttribute(name, value)
    else if (name === 'color' && tag === 'font') out.setAttribute('color', value)
    else if (name === 'type' && tag === 'input') out.setAttribute('type', 'checkbox')
    else if (name === 'checked' && tag === 'input') out.setAttribute('checked', '')
    else if (name === 'class' && /^(checklist|checked)$/.test(value)) out.setAttribute('class', value)
    else if (name === 'data-checked') out.setAttribute('data-checked', value === 'true' ? 'true' : 'false')
  }
  if (tag === 'img' && !out.getAttribute('src')) return null
  out.append(children())
  return out
}

export function sanitizeHtml(html: string) {
  if (!html) return ''
  const parsed = new DOMParser().parseFromString(`<!doctype html><body>${html}`, 'text/html')
  const doc = document.implementation.createHTMLDocument('')
  const container = doc.createElement('div')
  for (const child of [...parsed.body.childNodes]) { const clean = cleanNode(child, doc); if (clean) container.append(clean) }
  return container.innerHTML
}

export function escapeHtml(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Plain text as paragraphs. */
export function textToHtml(text: string) {
  return text.replace(/\r\n?/g, '\n').split(/\n/).map(line => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<p><br></p>')).join('')
}

/** A small Markdown reader: headings, lists, quotes, code, bold, italic, links. */
export function markdownToHtml(md: string) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  let code: string[] | null = null
  const inline = (text: string) => escapeHtml(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => (SAFE_URL.test(href) ? `<a href="${href}">${label}</a>` : label))
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null } }
  for (const line of lines) {
    if (code) { if (/^```/.test(line)) { out.push(`<pre>${escapeHtml(code.join('\n'))}</pre>`); code = null } else code.push(line); continue }
    if (/^```/.test(line)) { closeList(); code = []; continue }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) { closeList(); const level = Math.min(3, heading[1].length); out.push(`<h${level}>${inline(heading[2])}</h${level}>`); continue }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      const kind = bullet ? 'ul' : 'ol'
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind }
      out.push(`<li>${inline((bullet ?? numbered)![1])}</li>`)
      continue
    }
    closeList()
    if (/^>\s?/.test(line)) { out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`); continue }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { out.push('<hr>'); continue }
    out.push(line.trim() ? `<p>${inline(line)}</p>` : '')
  }
  if (code) out.push(`<pre>${escapeHtml(code.join('\n'))}</pre>`)
  closeList()
  return out.filter(Boolean).join('')
}

/** Markdown from Docs HTML, for the .md download. */
export function htmlToMarkdown(html: string) {
  const root = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ')
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const el = node as Element
    const inner = [...el.childNodes].map(inline).join('')
    switch (el.tagName.toLowerCase()) {
      case 'b': case 'strong': return inner.trim() ? `**${inner}**` : inner
      case 'i': case 'em': return inner.trim() ? `*${inner}*` : inner
      case 's': case 'strike': case 'del': return `~~${inner}~~`
      case 'code': return `\`${inner}\``
      case 'a': return `[${inner}](${el.getAttribute('href') ?? ''})`
      case 'br': return '\n'
      case 'img': return `![${el.getAttribute('alt') ?? ''}](image)`
      default: return inner
    }
  }
  const blocks: string[] = []
  const walk = (el: Element, depth = 0) => {
    for (const child of [...el.children]) {
      const tag = child.tagName.toLowerCase()
      if (/^h[1-6]$/.test(tag)) blocks.push(`${'#'.repeat(Number(tag[1]))} ${inline(child).trim()}`)
      else if (tag === 'ul' || tag === 'ol') {
        let n = 1
        for (const li of [...child.children]) {
          const nested = [...li.children].filter(item => /^(ul|ol)$/i.test(item.tagName))
          const text = [...li.childNodes].filter(item => !(item instanceof Element && /^(ul|ol)$/i.test(item.tagName))).map(inline).join('').trim()
          blocks.push(`${'  '.repeat(depth)}${tag === 'ol' ? `${n++}.` : '-'} ${text}`)
          for (const list of nested) walk({ children: [list] } as unknown as Element, depth + 1)
        }
      } else if (tag === 'blockquote') blocks.push(`> ${inline(child).trim()}`)
      else if (tag === 'pre') blocks.push('```\n' + (child.textContent ?? '') + '\n```')
      else if (tag === 'hr') blocks.push('---')
      else if (tag === 'table') {
        const rows = [...child.querySelectorAll('tr')].map(tr => `| ${[...tr.children].map(cell => inline(cell).trim().replace(/\|/g, '\\|')).join(' | ')} |`)
        if (rows.length) { const cols = child.querySelector('tr')?.children.length ?? 1; rows.splice(1, 0, `|${' --- |'.repeat(cols)}`); blocks.push(rows.join('\n')) }
      } else if (tag === 'div' && child.children.length && [...child.children].every(item => /^(p|h\d|ul|ol|div|table|blockquote|pre)$/i.test(item.tagName))) walk(child, depth)
      else { const text = inline(child).trim(); if (text) blocks.push(text) }
    }
  }
  walk(root)
  return blocks.join('\n\n') + '\n'
}
