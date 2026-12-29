/**
 * Chèn công thức LaTeX vào PDF dưới dạng ảnh vector-độ-nét-cao (PNG).
 *
 * Dùng KaTeX render công thức thành HTML rồi vẽ sang canvas (html2canvas đã có
 * sẵn trong dự án), xuất PNG trong suốt để đóng lên trang PDF bằng pdf-lib.
 * Chạy hoàn toàn trong trình duyệt, không gọi server.
 */

import katexCss from 'katex/dist/katex.min.css?inline'

let cssInjected = false

function ensureKatexCss() {
  if (cssInjected) return
  const style = document.createElement('style')
  style.setAttribute('data-katex-css', '')
  style.textContent = katexCss
  document.head.appendChild(style)
  cssInjected = true
}

/** Render một công thức LaTeX thành data URL PNG (nền trong suốt). */
export async function renderLatexToPng(
  latex: string,
  options?: { displayMode?: boolean; fontSize?: number; color?: string },
): Promise<{ dataUrl: string; width: number; height: number }> {
  const source = latex.trim()
  if (!source) throw new Error('Hãy nhập công thức LaTeX trước.')

  ensureKatexCss()
  const [{ default: katex }, { default: html2canvas }] = await Promise.all([
    import('katex'),
    import('html2canvas'),
  ])

  const host = document.createElement('div')
  host.style.cssText = [
    'position:fixed',
    'left:0',
    'top:0',
    'display:inline-block',
    'padding:8px',
    'background:transparent',
    'pointer-events:none',
    'z-index:-1',
    `color:${options?.color ?? '#000000'}`,
    `font-size:${options?.fontSize ?? 32}px`,
    'line-height:1.2',
  ].join(';')

  try {
    katex.render(source, host, {
      displayMode: options?.displayMode ?? true,
      throwOnError: true,
      strict: 'ignore',
      output: 'html',
    })
  } catch (error) {
    host.remove()
    const message = error instanceof Error ? error.message : 'Công thức không hợp lệ.'
    throw new Error(`Không đọc được công thức: ${message}`)
  }

  document.body.appendChild(host)
  try {
    const rect = host.getBoundingClientRect()
    const canvas = await html2canvas(host, {
      backgroundColor: null,
      scale: 3,
      logging: false,
      useCORS: true,
      width: Math.ceil(rect.width),
      height: Math.ceil(rect.height),
      windowWidth: Math.ceil(rect.width),
      windowHeight: Math.ceil(rect.height),
      scrollX: 0,
      scrollY: 0,
      x: 0,
      y: 0,
    })
    const dataUrl = canvas.toDataURL('image/png')
    const width = canvas.width
    const height = canvas.height
    canvas.width = 0
    canvas.height = 0
    return { dataUrl, width, height }
  } finally {
    host.remove()
  }
}
