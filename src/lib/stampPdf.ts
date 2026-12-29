export type StampAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export type HeaderFooterSlots = {
  topLeft: string
  topCenter: string
  topRight: string
  bottomLeft: string
  bottomCenter: string
  bottomRight: string
}

const TEXT_DPR = 3

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1]
  if (!base64) throw new Error('Ảnh chữ ký không hợp lệ. Hãy tạo lại.')
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Chữ ký / con dấu (PNG có nền trong suốt) vào vị trí neo trên các trang PDF. */
export async function stampImageOnPdf(
  pdfBytes: Uint8Array,
  options: {
    pngBytes: Uint8Array
    anchor: StampAnchor
    widthRatio: number
    targetPages?: number[]
    opacity?: number
    marginRatio?: number
  },
): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.load(pdfBytes, { throwOnInvalidObject: false })
  const image = await doc.embedPng(options.pngBytes)
  const targetSet = options.targetPages?.length ? new Set(options.targetPages) : null
  const widthRatio = Math.min(0.95, Math.max(0.03, options.widthRatio))
  const marginRatio = options.marginRatio ?? 0.05
  const opacity = options.opacity ?? 1

  const horizontal = options.anchor.endsWith('left') ? 'left' : options.anchor.endsWith('center') ? 'center' : 'right'
  const vertical = options.anchor.startsWith('top') ? 'top' : options.anchor.startsWith('middle') ? 'middle' : 'bottom'

  doc.getPages().forEach((page, index) => {
    if (targetSet && !targetSet.has(index + 1)) return
    const bounds = page.getCropBox() || page.getMediaBox()
    const { width, height, x: xOffset, y: yOffset } = bounds
    const margin = Math.min(width, height) * marginRatio
    const maxW = Math.max(1, width - margin * 2)
    const maxH = Math.max(1, height - margin * 2)

    let drawW = width * widthRatio
    let drawH = drawW * (image.height / image.width)
    if (drawW > maxW) {
      drawW = maxW
      drawH = drawW * (image.height / image.width)
    }
    if (drawH > maxH) {
      drawH = maxH
      drawW = drawH * (image.width / image.height)
    }

    let x = xOffset + (width - drawW) / 2
    if (horizontal === 'left') x = xOffset + margin
    else if (horizontal === 'right') x = xOffset + width - margin - drawW

    let y = yOffset + (height - drawH) / 2
    if (vertical === 'top') y = yOffset + height - margin - drawH
    else if (vertical === 'bottom') y = yOffset + margin

    x = Math.max(xOffset + 1, Math.min(xOffset + width - drawW - 1, x))
    y = Math.max(yOffset + 1, Math.min(yOffset + height - drawH - 1, y))

    page.drawImage(image, { x, y, width: drawW, height: drawH, opacity })
  })

  return doc.save()
}

async function renderTextLine(
  text: string,
  fontSize: number,
  colorHex: string,
): Promise<{ bytes: Uint8Array; widthPt: number; heightPt: number }> {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Không thể khởi tạo canvas vẽ chữ.')

  try {
    const font = `600 ${fontSize * TEXT_DPR}px "Inter Variable", system-ui, -apple-system, Arial, sans-serif`
    ctx.font = font
    const metrics = ctx.measureText(text)
    const width = Math.max(8, Math.ceil(metrics.width) + 12)
    const height = Math.max(8, Math.ceil(fontSize * TEXT_DPR * 1.5))
    canvas.width = width
    canvas.height = height

    ctx.font = font
    ctx.fillStyle = colorHex
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 6, height / 2)

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Không thể xuất ảnh chữ.'))), 'image/png')
    })
    return {
      bytes: new Uint8Array(await blob.arrayBuffer()),
      widthPt: width / TEXT_DPR,
      heightPt: height / TEXT_DPR,
    }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

function fillTokens(template: string, pageNumber: number, totalPages: number, dateLabel: string): string {
  return template
    .replaceAll('{n}', String(pageNumber))
    .replaceAll('{N}', String(totalPages))
    .replace(/\{ngay\}/gi, dateLabel)
}

/** Tạo đầu trang / chân trang tiếng Việt có dấu (ảnh PNG trong suốt) cho toàn bộ hoặc danh sách trang chọn. */
export async function addHeaderFooterToPdf(
  pdfBytes: Uint8Array,
  options: {
    slots: HeaderFooterSlots
    fontSize: number
    colorHex: string
    targetPages?: number[]
  },
): Promise<Uint8Array> {
  const allEntries: Array<{ text: string; vertical: 'top' | 'bottom'; horizontal: 'left' | 'center' | 'right' }> = [
    { text: options.slots.topLeft.trim(), vertical: 'top', horizontal: 'left' },
    { text: options.slots.topCenter.trim(), vertical: 'top', horizontal: 'center' },
    { text: options.slots.topRight.trim(), vertical: 'top', horizontal: 'right' },
    { text: options.slots.bottomLeft.trim(), vertical: 'bottom', horizontal: 'left' },
    { text: options.slots.bottomCenter.trim(), vertical: 'bottom', horizontal: 'center' },
    { text: options.slots.bottomRight.trim(), vertical: 'bottom', horizontal: 'right' },
  ]
  const entries = allEntries.filter((entry) => entry.text.length > 0)

  if (!entries.length) throw new Error('Hãy nhập ít nhất một nội dung đầu trang hoặc chân trang.')

  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.load(pdfBytes, { throwOnInvalidObject: false })
  const pages = doc.getPages()
  const totalPages = pages.length
  const targetSet = options.targetPages?.length ? new Set(options.targetPages) : null
  const date = new Date()
  const dateLabel = `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`

  const rendered = new Map<string, { bytes: Uint8Array; widthPt: number; heightPt: number }>()
  const embedded = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>()
  const imageFor = async (text: string) => {
    const cached = embedded.get(text)
    if (cached) return cached
    let line = rendered.get(text)
    if (!line) {
      line = await renderTextLine(text, options.fontSize, options.colorHex)
      rendered.set(text, line)
    }
    const image = await doc.embedPng(line.bytes)
    embedded.set(text, image)
    return image
  }

  for (let i = 0; i < totalPages; i += 1) {
    if (targetSet && !targetSet.has(i + 1)) continue
    const page = pages[i]
    const bounds = page.getCropBox() || page.getMediaBox()
    const { width, height, x: xOffset, y: yOffset } = bounds
    const hMargin = Math.max(14, Math.min(36, width * 0.05))
    const vMargin = Math.max(12, Math.min(28, height * 0.03))

    for (const entry of entries) {
      const text = fillTokens(entry.text, i + 1, totalPages, dateLabel)
      if (!text.trim()) continue
      const image = await imageFor(text)
      const line = rendered.get(text)!
      const w = line.widthPt
      const h = line.heightPt
      let x = xOffset + hMargin
      if (entry.horizontal === 'center') x = xOffset + (width - w) / 2
      else if (entry.horizontal === 'right') x = xOffset + width - hMargin - w
      x = Math.max(xOffset + 2, Math.min(xOffset + width - w - 2, x))
      let y = entry.vertical === 'top' ? yOffset + height - vMargin - h : yOffset + vMargin
      y = Math.max(yOffset + 2, Math.min(yOffset + height - h - 2, y))

      page.drawImage(image, { x, y, width: w, height: h })
    }
  }

  return doc.save()
}
