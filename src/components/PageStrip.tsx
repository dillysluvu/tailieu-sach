import { useEffect, useRef } from 'react'

type Props = {
  /** Ảnh thu nhỏ từng trang (object URL) theo thứ tự gốc. */
  thumbs: string[]
  /** Trang đang chọn (1-based). */
  current: number
  onSelect: (page: number) => void
  /** Trang bị xoá khỏi kế hoạch xuất (1-based, gốc). */
  removed?: Set<number>
  /** Góc xoay xem trước của từng trang (1-based). */
  rotations?: Record<number, number>
  /** 'row' = dải ngang; 'col' = cột dọc kiểu thanh bên. */
  orientation?: 'row' | 'col'
  className?: string
}

/**
 * Dải thumbnail trang PDF: bấm để nhảy tới trang, hiển thị trạng thái xoá/xoay.
 * Cuộn ngang, tự cuộn tới trang đang chọn.
 */
export function PageStrip({ thumbs, current, onSelect, removed, rotations, orientation = 'row', className = '' }: Props) {
  const stripRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const target = strip.querySelector<HTMLElement>(`[data-thumb="${current}"]`)
    target?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  }, [current])

  if (!thumbs.length) return null

  return (
    <div
      ref={stripRef}
      className={`flex gap-2 ${orientation === 'col' ? 'flex-col overflow-y-auto pr-1' : 'overflow-x-auto pb-1'} ${className}`}
      role="listbox"
      aria-label="Danh sách trang PDF"
    >
      {thumbs.map((url, index) => {
        const page = index + 1
        const active = page === current
        const isRemoved = removed?.has(page)
        const rotation = rotations?.[page] ?? 0
        return (
          <button
            key={page}
            type="button"
            role="option"
            aria-selected={active}
            data-thumb={page}
            onClick={() => onSelect(page)}
            className={`group relative shrink-0 rounded-lg border p-1 transition-colors ${
              active ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:border-line-strong'
            }`}
            title={`Trang ${page}`}
          >
            <span className="flex h-[64px] w-[48px] items-center justify-center overflow-hidden rounded bg-bg">
              {url ? (
                <img
                  src={url}
                  alt={`Trang ${page}`}
                  style={{ transform: `rotate(${rotation}deg)` }}
                  className={`max-h-full max-w-full object-contain transition-transform duration-150 ${
                    isRemoved ? 'opacity-30 grayscale' : ''
                  }`}
                />
              ) : (
                <span className="text-[10px] tabular text-faint">{page}</span>
              )}
            </span>
            <span
              className={`mt-1 block text-center text-[10px] tabular ${
                active ? 'font-semibold text-accent' : 'text-muted'
              }`}
            >
              {page}
            </span>
            {isRemoved && (
              <span className="absolute inset-x-1 top-1 rounded bg-danger/90 px-1 text-[9px] font-semibold text-white">
                xoá
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
