/**
 * OCR offline cho trang PDF scan, chạy hoàn toàn trong trình duyệt.
 *
 * Dùng Tesseract.js (WASM). Mọi asset (worker, core WASM, gói tiếng Việt) nằm
 * cùng origin trong /ocr/ nên không gọi CDN và dùng được khi không có mạng.
 * Tesseract tự cache gói ngôn ngữ vào IndexedDB sau lần nhận diện đầu tiên.
 *
 * Không gửi ảnh trang đi đâu cả — mọi thứ ở lại máy người dùng.
 */

export type OcrProgress = (label: string) => void

export type OcrLanguage = 'vie' | 'eng' | 'vie+eng'

const LANG_CODES: Record<OcrLanguage, string[]> = {
  vie: ['vie'],
  eng: ['eng'],
  'vie+eng': ['vie', 'eng'],
}

/** Thư mục asset OCR cùng origin (xem public/ocr/). */
const OCR_BASE = '/ocr'

let workerPromise: Promise<import('tesseract.js').Worker> | null = null
let workerLang: OcrLanguage | '' = ''

async function getWorker(lang: OcrLanguage, onProgress?: OcrProgress) {
  if (workerPromise && workerLang === lang) return workerPromise

  if (workerPromise) {
    const old = await workerPromise.catch(() => null)
    await old?.terminate().catch(() => {})
    workerPromise = null
  }

  workerLang = lang
  workerPromise = (async () => {
    const { createWorker } = await import('tesseract.js')
    const langs = LANG_CODES[lang] ?? ['vie']

    onProgress?.('Đang nạp bộ nhận diện chữ (lần đầu có thể chậm)…')

    const worker = await createWorker(langs, 1, {
      workerPath: `${location.origin}${OCR_BASE}/worker.min.js`,
      corePath: `${location.origin}${OCR_BASE}/tesseract-core-simd-lstm.wasm.js`,
      langPath: `${location.origin}${OCR_BASE}`,
      gzip: true,
      // Tesseract lưu gói ngôn ngữ vào IndexedDB để lần sau không phải tải lại.
      cacheMethod: 'write',
      logger: () => {},
    })

    return worker
  })()

  return workerPromise
}

/** OCR một ảnh (canvas hoặc Blob) thành văn bản thuần. */
export async function recognizeImage(
  image: HTMLCanvasElement | Blob,
  lang: OcrLanguage = 'vie+eng',
  onProgress?: OcrProgress,
): Promise<string> {
  const worker = await getWorker(lang, onProgress)
  onProgress?.('Đang nhận diện chữ trên máy…')
  const { data } = await worker.recognize(image as never)
  return (data.text ?? '').replace(/\r\n/g, '\n').trim()
}

/** Giải phóng worker (gọi khi rời trang hoặc đổi ngôn ngữ). */
export async function disposeOcr(): Promise<void> {
  if (!workerPromise) return
  const w = await workerPromise.catch(() => null)
  await w?.terminate().catch(() => {})
  workerPromise = null
  workerLang = ''
}
