import { useCallback, useEffect, useRef } from 'react'

type Props = {
  color: string
  onChange: (dataUrl: string | null) => void
}

const WIDTH = 640
const HEIGHT = 220

export function SignaturePad({ color, onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const lastPoint = useRef<{ x: number; y: number } | null>(null)
  const colorRef = useRef(color)

  useEffect(() => {
    colorRef.current = color
  }, [color])

  const ctxOf = () => {
    const canvas = canvasRef.current
    if (!canvas) return null
    return canvas.getContext('2d')
  }

  const clear = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = ctxOf()
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    onChange(null)
  }, [onChange])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = ctxOf()
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    onChange(null)
  }, [onChange])

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * HEIGHT,
    }
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = ctxOf()
    if (!ctx) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = pointFromEvent(event)
    drawing.current = true
    lastPoint.current = point
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = colorRef.current
    ctx.fillStyle = colorRef.current
    ctx.lineWidth = 4.5
    ctx.beginPath()
    ctx.arc(point.x, point.y, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const ctx = ctxOf()
    const prev = lastPoint.current
    if (!ctx || !prev) return
    const point = pointFromEvent(event)
    ctx.strokeStyle = colorRef.current
    ctx.lineWidth = 4.5
    ctx.beginPath()
    ctx.moveTo(prev.x, prev.y)
    ctx.lineTo(point.x, point.y)
    ctx.stroke()
    lastPoint.current = point
  }

  const finishStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    drawing.current = false
    lastPoint.current = null
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* trình duyệt có thể đã tự nhả pointer */
    }
    const canvas = canvasRef.current
    if (canvas) onChange(canvas.toDataURL('image/png'))
  }

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-card border border-dashed border-line bg-surface">
        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          aria-label="Khung vẽ chữ ký"
          className="block h-auto w-full cursor-crosshair touch-none select-none"
          style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
        <span className="pointer-events-none absolute inset-x-0 bottom-3 border-t border-dashed border-line/70" aria-hidden="true" />
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted">Ký bằng chuột, bút cảm ứng hoặc ngón tay trong khung trên.</p>
        <button
          type="button"
          onClick={clear}
          className="min-h-11 rounded-control border border-line bg-surface px-3 text-[12px] text-text transition-colors hover:border-line-strong hover:bg-surface-hover"
        >
          Xóa nét
        </button>
      </div>
    </div>
  )
}
