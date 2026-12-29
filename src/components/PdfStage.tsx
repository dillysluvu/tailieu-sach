import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { loadPdfjs } from '../lib/pdfjs'

type Props = {
  /** Bytes của PDF gốc. */
  bytes: Uint8Array | null
  /** Trang đang xem (1-based). */
  page: number
  /** Góc xoay cộng thêm (0/90/180/270) để xem trước. */
  rotation?: 0 | 90 | 180 | 270
  /** Tỉ lệ zoom (1 = vừa khung). */
  zoom?: number
  /** Lớp phủ tương tác vẽ đè lên trang (toạ độ theo % của khung trang). */
  overlay?: React.ReactNode
  /** Bấm vào trang (toạ độ % theo bề rộng/cao trang). */
  onStageClick?: (xPct: number, yPct: number) => void
  /** Đổi trang (để hiện nút trước/sau dưới khung). */
  onPageChange?: (page: number) => void
  /** Kích thước trang (pt) của trang đang xem — để quy đổi toạ độ lớp phủ. */
  onPageSize?: (size: { width: number; height: number }) => void
  /** 'page' = vừa cả trang; 'width' = vừa chiều rộng, cuộn dọc (soạn trực tiếp). */
  fitMode?: 'page' | 'width'
  className?: string
}

/**
 * Khung xem trước PDF trực tiếp: render trang bằng pdf.js, hỗ trợ xoay/zoom
 * và lớp phủ tương tác. Dùng chung cho tab Chỉnh trang.
 */
export function PdfStage({ bytes, page, rotation = 0, zoom = 1, overlay, onStageClick, onPageChange, onPageSize, fitMode = 'page', className = '' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const taskRef = useRef<RenderTask | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [box, setBox] = useState({ w: 0, h: 0 })

  // Nạp tài liệu khi bytes đổi.
  useEffect(() => {
    if (!bytes) {
      setDoc(null)
      setTotal(0)
      return
    }
    let cancelled = false
    let loading: { destroy: () => Promise<void> } | null = null
    setError('')
    void (async () => {
      try {
        const pdfjs = await loadPdfjs()
        const task = pdfjs.getDocument({ data: bytes.slice() })
        loading = task
        const loaded = await task.promise
        if (cancelled) {
          await task.destroy()
          return
        }
        setDoc(loaded)
        setTotal(loaded.numPages)
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Không đọc được PDF.')
      }
    })()
    return () => {
      cancelled = true
      void loading?.destroy()
      setDoc(null)
    }
  }, [bytes])

  // Render trang hiện tại.
  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!doc || !canvas || !wrap) return
    let active = true
    setBusy(true)
    const run = async () => {
      try {
        const pdfPage = await doc.getPage(page)
        if (!active) return
        const base = pdfPage.getViewport({ scale: 1, rotation: (pdfPage.rotate + rotation) % 360 })
        onPageSize?.({ width: base.width, height: base.height })
        const availW = Math.max(240, wrap.clientWidth - 24)
        // 'page' = vừa cả trang; 'width' = vừa chiều rộng (cuộn dọc bên trong khung).
        // Chiều cao khả dụng: từ đỉnh khung (cộng phần nhãn phía trên) tới thanh hành động dưới.
        const top = wrap.getBoundingClientRect().top + 56
        const availH = Math.max(220, Math.min(window.innerHeight - top - 80, 620))
        const fit = fitMode === 'width' ? availW / base.width : Math.min(availW / base.width, availH / base.height)
        const viewport = pdfPage.getViewport({ scale: fit * zoom, rotation: (pdfPage.rotate + rotation) % 360 })
        canvas.width = Math.max(1, Math.ceil(viewport.width))
        canvas.height = Math.max(1, Math.ceil(viewport.height))
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Không tạo được canvas xem trước.')
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        taskRef.current?.cancel()
        taskRef.current = pdfPage.render({ canvas, canvasContext: ctx, viewport })
        await taskRef.current.promise
        if (active) {
          setBox({ w: canvas.width, h: canvas.height })
          setBusy(false)
        }
      } catch (cause) {
        if (!active || (cause as { name?: string })?.name === 'RenderingCancelledException') return
        setError(cause instanceof Error ? cause.message : 'Không hiển thị được trang.')
        setBusy(false)
      }
    }
    void run()
    return () => {
      active = false
      taskRef.current?.cancel()
      taskRef.current = null
    }
  }, [doc, page, rotation, zoom, onPageSize, fitMode])

  // Phím ← / → chuyển trang khi khung đang được chú ý (không cản khi đang gõ trong ô nhập).
  useEffect(() => {
    if (!onPageChange || !total) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        onPageChange(Math.max(1, page - 1))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        onPageChange(Math.min(total, page + 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onPageChange, page, total])

  // Render lại khi đổi kích thước khung.
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let timer = 0
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        setBox((prev) => ({ ...prev }))
        setDoc((prev) => prev)
      }, 160)
    })
    observer.observe(wrap)
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [])

  return (
    <div ref={wrapRef} className={`relative flex flex-col items-center ${className}`}>
      <div
        className="relative flex w-full items-start justify-center overflow-auto rounded-card border border-line bg-bg p-2 shadow-[var(--shadow)]"
        style={{ minWidth: 240, minHeight: 240, maxHeight: fitMode === 'width' ? 'min(calc(100dvh - 560px), 460px)' : undefined }}
      >
        <div
          className="relative"
          style={{ width: box.w || undefined, height: box.h || undefined }}
          onClick={(event) => {
            if (!onStageClick) return
            const rect = event.currentTarget.getBoundingClientRect()
            onStageClick(
              ((event.clientX - rect.left) / rect.width) * 100,
              ((event.clientY - rect.top) / rect.height) * 100,
            )
          }}
        >
          <canvas ref={canvasRef} className="block h-auto max-w-full rounded" aria-label={`Trang ${page}`} />
          {overlay}
        </div>
        {(busy || error) && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-card bg-surface/70 text-[12px] text-muted">
            {error || 'Đang tải trang…'}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[11px] tabular text-muted">
        {onPageChange && (
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            aria-label="Trang trước"
            className="flex h-11 w-11 items-center justify-center rounded-control border border-line bg-surface text-[13px] text-text disabled:opacity-40"
          >
            ←
          </button>
        )}
        <span>
          Trang {page} / {total || '…'}
        </span>
        {onPageChange && (
          <button
            type="button"
            onClick={() => onPageChange(Math.min(total || 1, page + 1))}
            disabled={page >= (total || 1)}
            aria-label="Trang sau"
            className="flex h-11 w-11 items-center justify-center rounded-control border border-line bg-surface text-[13px] text-text disabled:opacity-40"
          >
            →
          </button>
        )}
      </div>
    </div>
  )
}
