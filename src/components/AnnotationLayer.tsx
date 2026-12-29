import { useCallback, useEffect, useRef, useState } from 'react'
import type { Annotation, AnnotationKind } from '../lib/annotations'

type Props = {
  annotations: Annotation[]
  page: number
  /** Công cụ đang chọn để vẽ đối tượng mới (null = chỉ chọn/kéo). */
  tool: AnnotationKind | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  onChange: (id: string, patch: Partial<Annotation>) => void
  onCreate: (a: Annotation) => void
  onDelete: (id: string) => void
  /** Bề rộng trang (pt) để quy đổi cỡ chữ hiển thị. */
  pageWidth: number
}

type DragState =
  | { mode: 'move'; id: string; startX: number; startY: number; orig: Annotation }
  | { mode: 'resize'; id: string; startX: number; startY: number; orig: Annotation }
  | { mode: 'draw'; kind: AnnotationKind; startX: number; startY: number; x: number; y: number }
  | null

const MIN_SIZE = 0.02

/**
 * Lớp phủ tương tác trên trang PDF: hiển thị đối tượng, cho phép chọn, kéo,
 * đổi cỡ, và vẽ đối tượng mới trực tiếp trên trang.
 */
export function AnnotationLayer({
  annotations,
  page,
  tool,
  selectedId,
  onSelect,
  onChange,
  onCreate,
  onDelete,
  pageWidth,
}: Props) {
  const layerRef = useRef<HTMLDivElement>(null)
  const [pxPerPt, setPxPerPt] = useState(1)
  const [drag, setDrag] = useState<DragState>(null)
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

  // Đo tỉ lệ pixel màn hình / pt của trang để cỡ chữ hiển thị đúng như khi xuất.
  useEffect(() => {
    const layer = layerRef.current
    if (!layer) return
    const update = () => {
      const w = layer.getBoundingClientRect().width
      if (w > 0 && pageWidth > 0) setPxPerPt(w / pageWidth)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(layer)
    return () => observer.disconnect()
  }, [pageWidth])

  const pageItems = annotations.filter((a) => a.page === page)

  const toPct = useCallback((clientX: number, clientY: number) => {
    const rect = layerRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    }
  }, [])

  // Phím Delete/Backspace xoá đối tượng đang chọn.
  useEffect(() => {
    if (!selectedId) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        onDelete(selectedId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDelete, selectedId])

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    const hitId = target.dataset.anId
    const handleId = target.dataset.handleId
    const p = toPct(event.clientX, event.clientY)

    if (handleId) {
      const orig = annotations.find((a) => a.id === handleId)
      if (!orig) return
      event.stopPropagation()
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      setDrag({ mode: 'resize', id: handleId, startX: p.x, startY: p.y, orig })
      return
    }

    if (hitId) {
      const orig = annotations.find((a) => a.id === hitId)
      if (!orig) return
      event.stopPropagation()
      onSelect(hitId)
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      setDrag({ mode: 'move', id: hitId, startX: p.x, startY: p.y, orig })
      return
    }

    // Bấm vào vùng trống.
    if (tool) {
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      setDrag({ mode: 'draw', kind: tool, startX: p.x, startY: p.y, x: p.x, y: p.y })
      setDraft({ x: p.x, y: p.y, w: 0, h: 0 })
      onSelect(null)
    } else {
      onSelect(null)
    }
  }

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag) return
    const p = toPct(event.clientX, event.clientY)
    if (drag.mode === 'move') {
      const dx = p.x - drag.startX
      const dy = p.y - drag.startY
      onChange(drag.id, {
        x: Math.min(1 - drag.orig.w, Math.max(0, drag.orig.x + dx)),
        y: Math.min(1 - drag.orig.h, Math.max(0, drag.orig.y + dy)),
      })
    } else if (drag.mode === 'resize') {
      const w = Math.max(MIN_SIZE, Math.min(1 - drag.orig.x, drag.orig.w + (p.x - drag.startX)))
      const h = Math.max(MIN_SIZE, Math.min(1 - drag.orig.y, drag.orig.h + (p.y - drag.startY)))
      onChange(drag.id, { w, h })
    } else if (drag.mode === 'draw') {
      setDrag({ ...drag, x: p.x, y: p.y })
      setDraft({
        x: Math.min(drag.startX, p.x),
        y: Math.min(drag.startY, p.y),
        w: Math.abs(p.x - drag.startX),
        h: Math.abs(p.y - drag.startY),
      })
    }
  }

  const finish = () => {
    if (!drag) return
    if (drag.mode === 'draw') {
      const x = Math.min(drag.startX, drag.x)
      const y = Math.min(drag.startY, drag.y)
      const w = Math.max(MIN_SIZE, Math.abs(drag.x - drag.startX))
      const h = Math.max(MIN_SIZE, Math.abs(drag.y - drag.startY))
      const id = `an-${crypto.randomUUID()}`
      const base: Annotation = {
        id,
        kind: drag.kind,
        page,
        x,
        y,
        w: drag.kind === 'text' ? Math.max(0.18, w) : w,
        h: drag.kind === 'text' ? Math.max(0.035, h) : h,
        color: '#1d1d1f',
        strokeWidth: 2,
        fontSize: 14,
      }
      if (drag.kind === 'text') base.text = 'Chữ mới'
      if (drag.kind === 'formula') base.latex = '\\frac{a}{b}'
      onCreate(base)
      onSelect(id)
    }
    setDrag(null)
    setDraft(null)
  }

  return (
    <div
      ref={layerRef}
      className={`absolute inset-0 ${tool ? 'cursor-crosshair' : 'cursor-default'}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
    >
      {pageItems.map((a) => {
        const selected = a.id === selectedId
        const style: React.CSSProperties = {
          left: `${a.x * 100}%`,
          top: `${a.y * 100}%`,
          width: `${a.w * 100}%`,
          height: `${a.h * 100}%`,
        }
        return (
          <div
            key={a.id}
            data-an-id={a.id}
            style={style}
            className={`absolute select-none ${selected ? 'ring-2 ring-accent ring-offset-1' : 'hover:ring-1 hover:ring-accent/50'}`}
          >
            {a.kind === 'text' && (
              <span
                data-an-id={a.id}
                className="block h-full w-full truncate leading-none"
                style={{
                  color: a.color ?? '#1d1d1f',
                  fontSize: `${Math.max(6, (a.fontSize ?? 14) * pxPerPt)}px`,
                  fontWeight: a.bold ? 600 : 400,
                }}
              >
                {a.text}
              </span>
            )}
            {(a.kind === 'formula' || a.kind === 'image') && a.dataUrl && (
              <img data-an-id={a.id} src={a.dataUrl} alt="" className="block h-full w-full object-contain" draggable={false} />
            )}
            {a.kind === 'rect' && (
              <div
                data-an-id={a.id}
                className="h-full w-full"
                style={{ border: `${a.strokeWidth ?? 2}px solid ${a.color ?? '#1d1d1f'}` }}
              />
            )}
            {a.kind === 'ellipse' && (
              <div
                data-an-id={a.id}
                className="h-full w-full rounded-full"
                style={{ border: `${a.strokeWidth ?? 2}px solid ${a.color ?? '#1d1d1f'}` }}
              />
            )}
            {(a.kind === 'line' || a.kind === 'arrow') && (
              <svg data-an-id={a.id} viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full overflow-visible">
                <line
                  x1="0"
                  y1="0"
                  x2="100"
                  y2="100"
                  stroke={a.color ?? '#1d1d1f'}
                  strokeWidth={a.strokeWidth ?? 2}
                  strokeLinecap="round"
                />
                {a.kind === 'arrow' && <polygon points="100,100 78,92 92,78" fill={a.color ?? '#1d1d1f'} />}
              </svg>
            )}
            {selected && (
              <span
                data-handle-id={a.id}
                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-accent shadow"
              />
            )}
          </div>
        )
      })}

      {draft && (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-accent bg-accent-soft"
          style={{
            left: `${draft.x * 100}%`,
            top: `${draft.y * 100}%`,
            width: `${draft.w * 100}%`,
            height: `${draft.h * 100}%`,
          }}
        />
      )}
    </div>
  )
}
