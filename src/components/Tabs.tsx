import { useRef, type ReactNode } from 'react'
import { TAB_LIST } from '../lib/tabs'
import type { TabKey } from '../types'

type Props = {
  active: TabKey
  onChange: (tab: TabKey) => void
}

const TAB_ICONS: Record<TabKey, ReactNode> = {
  pdf: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <path d="M6 3h8l4 4v14H6z" strokeLinejoin="round" />
      <path d="M14 3v4h4M9 12h6M9 16h6" strokeLinecap="round" />
    </svg>
  ),
  split: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <path d="M4 6h7v12H4zM13 6h7v12h-7z" strokeLinejoin="round" />
      <path d="M12 3v18" strokeLinecap="round" strokeDasharray="2 3" />
    </svg>
  ),
  compress: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <path d="M6 3h8l4 4v14H6z" strokeLinejoin="round" />
      <path d="M12 9v6m0 0-2.5-2.5M12 15l2.5-2.5M9 18h6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <path d="M9 9h6M9 13h4M9 17h6" strokeLinecap="round" />
    </svg>
  ),
  pdf2img: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m4 17 5-5 4 4 3-3 4 4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  pdf2word: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <path d="M5 4h9l5 5v11H5z" strokeLinejoin="round" />
      <path d="M14 4v5h5M8 13l1.5 4L11 14l1.5 3L14 13" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  word: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <path d="M6 3h8l4 4v14H6z" strokeLinejoin="round" />
      <path d="M14 3v4h4M9 14h6m-3-3 3 3-3 3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  image: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-4 w-4 shrink-0">
      <rect x="3" y="4" width="13" height="12" rx="2.5" />
      <path d="M8 19h11a2 2 0 0 0 2-2V9" strokeLinecap="round" />
      <path d="m6 13 3-3 3 3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
}

/**
 * Thanh tab ngang: mỗi công cụ là một tab có icon + nhãn, tab đang chọn có
 * gạch chân màu nhấn. Cuộn ngang được trên màn hình hẹp.
 */
export function Tabs({ active, onChange }: Props) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([])

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % TAB_LIST.length
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + TAB_LIST.length) % TAB_LIST.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = TAB_LIST.length - 1
    else return

    event.preventDefault()
    onChange(TAB_LIST[next].key)
    buttons.current[next]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label="Chọn công cụ xử lý tài liệu"
      className="flex items-stretch gap-1 overflow-x-auto"
    >
      {TAB_LIST.map((tab, index) => {
        const selected = active === tab.key
        return (
          <button
            key={tab.key}
            ref={(element) => {
              buttons.current[index] = element
            }}
            type="button"
            role="tab"
            id={`tab-${tab.key}`}
            aria-controls={tab.panel}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`relative flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-3 text-[12.5px] transition-colors duration-150 ${
              selected ? 'font-semibold text-accent' : 'font-medium text-muted hover:text-text'
            }`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] ${
                selected ? 'bg-accent text-white' : 'text-muted'
              }`}
            >
              {TAB_ICONS[tab.key]}
            </span>
            {tab.label}
            {selected && (
              <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-accent" />
            )}
          </button>
        )
      })}
    </div>
  )
}
