/**
 * Minimal dependency-free PDF writer for conversation exports.
 * Produces an uncompressed PDF 1.4 document with Helvetica / Helvetica-Bold,
 * word-wrapped text and automatic pagination. Latin-1 only: characters outside
 * the encoding are transliterated or dropped, never mangled.
 */

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN_X = 56
const MARGIN_TOP = 64
const MARGIN_BOTTOM = 64
const LINE_GAP = 4

interface TextLine {
  text: string
  font: 'regular' | 'bold'
  size: number
  gapBefore: number
}

const HELVETICA_WIDTHS: Record<string, number> = (() => {
  const widths: Record<string, number> = {}
  const base = ' !"#$%&\'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~'
  for (const ch of base) widths[ch] = 556
  for (const ch of 'ijl.,;:!|\'`') widths[ch] = 222
  for (const ch of 'ftrI()[]{}') widths[ch] = 333
  for (const ch of 'mwMW@') widths[ch] = 889
  for (const ch of 'abcdeghknopqsuvxyz') widths[ch] = 500
  for (const ch of 'ABCDEFGHKNPRSTUVXYZ') widths[ch] = 667
  widths[' '] = 278
  widths['m'] = 833
  widths['w'] = 722
  widths['A'] = 667
  widths['J'] = 500
  widths['D'] = 722
  widths['G'] = 778
  widths['H'] = 722
  widths['O'] = 778
  widths['Q'] = 778
  widths['R'] = 722
  widths['M'] = 833
  widths['W'] = 944
  return widths
})()

function charWidth(ch: string, size: number, bold: boolean): number {
  const w = HELVETICA_WIDTHS[ch] ?? 556
  return ((w * (bold ? 1.08 : 1)) / 1000) * size
}

function textWidth(text: string, size: number, bold: boolean): number {
  let total = 0
  for (const ch of text) total += charWidth(ch, size, bold)
  return total
}

function toLatin1(input: string): string {
  return input
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2192/g, '->')
    .replace(/[\u2028\u2029]/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
}

function escapePdf(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

function wrapText(text: string, size: number, bold: boolean, maxWidth: number): string[] {
  const lines: string[] = []
  for (const raw of text.split('\n')) {
    if (raw.trim() === '') {
      lines.push('')
      continue
    }
    let current = ''
    for (const word of raw.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word
      if (textWidth(candidate, size, bold) <= maxWidth) {
        current = candidate
      } else {
        if (current) lines.push(current)
        if (textWidth(word, size, bold) > maxWidth) {
          let chunk = ''
          for (const ch of word) {
            if (textWidth(chunk + ch, size, bold) > maxWidth) {
              lines.push(chunk)
              chunk = ch
            } else {
              chunk += ch
            }
          }
          current = chunk
        } else {
          current = word
        }
      }
    }
    if (current) lines.push(current)
  }
  return lines
}

export function renderConversationPdf(title: string, dateLabel: string, turns: Array<{ who: string; content: string; meta?: string }>): Uint8Array {
  const bodyW = PAGE_W - 2 * MARGIN_X
  const lines: TextLine[] = []

  for (const l of wrapText(toLatin1(title), 17, true, bodyW)) {
    lines.push({ text: l, font: 'bold', size: 17, gapBefore: 0 })
  }
  lines.push({ text: toLatin1(`Exported from AI Hub on ${dateLabel}`), font: 'regular', size: 9, gapBefore: 6 })

  for (const turn of turns) {
    lines.push({ text: toLatin1(turn.who), font: 'bold', size: 12, gapBefore: 14 })
    const clean = toLatin1(turn.content)
    for (const l of wrapText(clean, 10.5, false, bodyW)) {
      lines.push({ text: l, font: 'regular', size: 10.5, gapBefore: 0 })
    }
    if (turn.meta) {
      for (const l of wrapText(toLatin1(turn.meta), 8.5, false, bodyW)) {
        lines.push({ text: l, font: 'regular', size: 8.5, gapBefore: 2 })
      }
    }
  }

  const pages: string[] = []
  let y = 0
  let pageContent: string[] = []
  const flushPage = () => {
    if (pageContent.length === 0) return
    pages.push(pageContent.join('\n'))
    pageContent = []
  }
  y = PAGE_H - MARGIN_TOP
  for (const line of lines) {
    if (y - line.size - line.gapBefore < MARGIN_BOTTOM) {
      flushPage()
      y = PAGE_H - MARGIN_TOP
    }
    y -= line.gapBefore
    y -= line.size
    if (line.text) {
      const font = line.font === 'bold' ? '/F2' : '/F1'
      pageContent.push(`BT ${font} ${line.size} Tf 1 0 0 1 ${MARGIN_X.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdf(line.text)}) Tj ET`)
    }
    y -= LINE_GAP
  }
  flushPage()
  if (pages.length === 0) pages.push('')

  const objects: string[] = []
  const pageCount = pages.length
  // Layout: 1 Catalog, 2 Pages, 3 F1, 4 F2, then page/content pairs.
  // Page i (0-based) is object 5 + 2*i; its content stream is object 6 + 2*i.
  const kids = Array.from({ length: pageCount }, (_, i) => `${5 + i * 2} 0 R`).join(' ')
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  pages.forEach((content, i) => {
    const stream = content || 'BT /F1 10 Tf 1 0 0 1 56 780 Tm () Tj ET'
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`
    )
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
  })

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xrefStart = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) {
    pdf += `${off.toString().padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  return new Uint8Array(Buffer.from(pdf, 'latin1'))
}
