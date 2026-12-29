/**
 * Mô hình "tài liệu sống" cho phần Soạn trực tiếp trên trang PDF.
 *
 * Mỗi đối tượng (Annotation) lưu toạ độ theo tỉ lệ trang (0..1, gốc trên-trái)
 * nên độc lập với zoom và kích thước khung xem. Khi xuất PDF, mỗi đối tượng
 * được vẽ ra ảnh PNG độ nét cao rồi đóng lên trang bằng pdf-lib.
 */

export type AnnotationKind = 'text' | 'formula' | 'image' | 'rect' | 'ellipse' | 'line' | 'arrow'

export type Annotation = {
  id: string
  kind: AnnotationKind
  /** Trang 1-based. */
  page: number
  /** Toạ độ theo tỉ lệ trang (0..1), gốc trên-trái. */
  x: number
  y: number
  w: number
  h: number
  /** Nội dung: chữ, LaTeX, hoặc data URL ảnh. */
  text?: string
  latex?: string
  dataUrl?: string
  /** Cỡ chữ (pt) cho chữ/công thức. */
  fontSize?: number
  color?: string
  strokeWidth?: number
  bold?: boolean
}

export const DEFAULT_COLOR = '#1d1d1f'

export function newId(): string {
  return `an-${crypto.randomUUID()}`
}

/** Kích thước trang (pt) để quy đổi toạ độ tỉ lệ ↔ điểm. */
export type PageSize = { width: number; height: number }

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Không đọc được ảnh đối tượng.'))
    img.src = dataUrl
  })
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Không xuất được ảnh đối tượng.'))
        return
      }
      void blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)))
    }, 'image/png')
  })
}

/** Vẽ một đối tượng ra canvas độ nét cao (dùng chung cho overlay và xuất PDF). */
export async function renderAnnotationToCanvas(
  a: Annotation,
  page: PageSize,
  dpr = 3,
): Promise<HTMLCanvasElement> {
  const wPx = Math.max(1, Math.round(a.w * page.width * dpr))
  const hPx = Math.max(1, Math.round(a.h * page.height * dpr))
  const canvas = document.createElement('canvas')
  canvas.width = wPx
  canvas.height = hPx
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Không tạo được canvas cho đối tượng.')

  if (a.kind === 'text') {
    const fontSize = (a.fontSize ?? 14) * dpr
    ctx.font = `${a.bold ? '600 ' : '400 '}${fontSize}px "Inter Variable", system-ui, -apple-system, Arial, sans-serif`
    ctx.fillStyle = a.color ?? DEFAULT_COLOR
    ctx.textBaseline = 'middle'
    ctx.fillText(a.text ?? '', 0, hPx / 2)
    return canvas
  }

  if (a.kind === 'formula' || a.kind === 'image') {
    if (!a.dataUrl) return canvas
    const img = await loadImage(a.dataUrl)
    // Giữ đúng tỉ lệ ảnh, canh giữa trong hộp (không kéo giãn).
    const scale = Math.min(wPx / img.width, hPx / img.height)
    const dw = img.width * scale
    const dh = img.height * scale
    ctx.drawImage(img, (wPx - dw) / 2, (hPx - dh) / 2, dw, dh)
    return canvas
  }

  // Hình vẽ: nét mảnh, màu theo đối tượng.
  const stroke = a.color ?? DEFAULT_COLOR
  const lw = Math.max(1, (a.strokeWidth ?? 2) * dpr)
  ctx.strokeStyle = stroke
  ctx.fillStyle = stroke
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (a.kind === 'rect') {
    ctx.strokeRect(lw / 2, lw / 2, wPx - lw, hPx - lw)
  } else if (a.kind === 'ellipse') {
    ctx.beginPath()
    ctx.ellipse(wPx / 2, hPx / 2, Math.max(1, wPx / 2 - lw / 2), Math.max(1, hPx / 2 - lw / 2), 0, 0, Math.PI * 2)
    ctx.stroke()
  } else if (a.kind === 'line') {
    ctx.beginPath()
    ctx.moveTo(lw / 2, lw / 2)
    ctx.lineTo(wPx - lw / 2, hPx - lw / 2)
    ctx.stroke()
  } else if (a.kind === 'arrow') {
    const x1 = lw / 2
    const y1 = lw / 2
    const x2 = wPx - lw / 2
    const y2 = hPx - lw / 2
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    const angle = Math.atan2(y2 - y1, x2 - x1)
    const head = Math.max(10 * dpr, lw * 4)
    ctx.beginPath()
    ctx.moveTo(x2, y2)
    ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 7), y2 - head * Math.sin(angle - Math.PI / 7))
    ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 7), y2 - head * Math.sin(angle + Math.PI / 7))
    ctx.closePath()
    ctx.fill()
  }

  return canvas
}

/** Xuất ảnh PNG của một đối tượng (dùng khi vẽ vào PDF). */
export async function annotationToPng(a: Annotation, page: PageSize): Promise<Uint8Array> {
  const canvas = await renderAnnotationToCanvas(a, page, 3)
  const bytes = await canvasToPng(canvas)
  canvas.width = 0
  canvas.height = 0
  return bytes
}

/**
 * Đóng toàn bộ đối tượng lên PDF theo toạ độ tỉ lệ.
 * Trả về bytes PDF mới; PDF gốc không bị sửa.
 */
export async function applyAnnotationsToPdf(
  pdfBytes: Uint8Array,
  annotations: Annotation[],
): Promise<Uint8Array> {
  if (!annotations.length) return pdfBytes
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.load(pdfBytes, { throwOnInvalidObject: false })
  const pages = doc.getPages()

  for (const a of annotations) {
    const page = pages[a.page - 1]
    if (!page) continue
    const size = page.getSize()
    const png = await annotationToPng(a, { width: size.width, height: size.height })
    const image = await doc.embedPng(png)
    const drawW = a.w * size.width
    const drawH = a.h * size.height
    const x = a.x * size.width
    // Toạ độ PDF gốc dưới-trái; đối tượng lưu gốc trên-trái.
    const y = size.height - (a.y + a.h) * size.height
    page.drawImage(image, { x, y, width: drawW, height: drawH })
  }

  return doc.save()
}

/** Đo kích thước chữ để tạo hộp vừa khít (tỉ lệ trang). */
export function measureText(
  text: string,
  fontSize: number,
  page: PageSize,
  bold = false,
): { w: number; h: number } {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return { w: 0.2, h: 0.03 }
  ctx.font = `${bold ? '600 ' : '400 '}${fontSize * 3}px "Inter Variable", system-ui, -apple-system, Arial, sans-serif`
  const metrics = ctx.measureText(text || ' ')
  const widthPt = Math.max(8, metrics.width / 3)
  const heightPt = fontSize * 1.35
  return { w: widthPt / page.width, h: heightPt / page.height }
}
