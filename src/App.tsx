import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, m, useReducedMotion } from 'motion/react'
import { CompressPdfPanel } from './components/CompressPdfPanel'
import { DragOverlay } from './components/DragOverlay'
import { EditPdfPanel } from './components/EditPdfPanel'
import { ImageToPdfPanel } from './components/ImageToPdfPanel'
import { PdfMergerPanel } from './components/PdfMergerPanel'
import { PdfToImagesPanel } from './components/PdfToImagesPanel'
import { PdfToWordPanel } from './components/PdfToWordPanel'
import { SplitPdfPanel } from './components/SplitPdfPanel'
import { Tabs } from './components/Tabs'
import { ThemeToggle } from './components/ThemeToggle'
import { WordPanel } from './components/WordPanel'
import { useExportShortcut, type ExportRef } from './hooks/useExportShortcut'
import { useGlobalDrag } from './hooks/useGlobalDrag'
import { useTheme } from './hooks/useTheme'
import { isDocxFile, isImageFile, isPdfFile } from './lib/errors'
import { TAB_INFO } from './lib/tabs'
import type { IncomingFiles, TabKey } from './types'

const PDF_TABS: ReadonlySet<TabKey> = new Set(['pdf', 'split', 'compress', 'edit', 'pdf2img', 'pdf2word'])

export default function App() {
  const [tab, setTab] = useState<TabKey>('pdf')
  const [incoming, setIncoming] = useState<IncomingFiles>({ files: [], token: 0, target: 'pdf' })
  const [notice, setNotice] = useState('')
  const sequence = useRef(0)
  const exportRef = useRef<(() => void) | null>(null) as ExportRef
  const { preference, cycle } = useTheme()
  const reduce = useReducedMotion()

  useExportShortcut(exportRef)

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const handleFiles = (files: File[]) => {
    if (!files.length) return
    const pdfs = files.filter(isPdfFile)
    const docs = files.filter(isDocxFile)
    const images = files.filter(isImageFile)

    if (images.length && (pdfs.length || docs.length)) {
      const target: TabKey = tab === 'pdf2word' ? 'pdf2word' : 'image'
      setTab(target)
      setNotice('Đã bỏ qua file khác loại — kéo riêng từng loại nhé')
      setIncoming({ files: images, token: ++sequence.current, target })
      return
    }

    if (images.length) {
      if (tab === 'pdf2word') {
        setNotice('')
        setIncoming({ files: images, token: ++sequence.current, target: 'pdf2word' })
        return
      }
      if (tab !== 'image') {
        setTab('image')
        setNotice('Đã chuyển sang Ảnh → PDF')
      } else {
        setNotice('')
      }
      setIncoming({ files: images, token: ++sequence.current, target: 'image' })
      return
    }

    if (docs.length && !pdfs.length) {
      if (tab !== 'word') {
        setTab('word')
        setNotice('Đã chuyển sang Word → PDF')
      } else {
        setNotice('')
      }
      setIncoming({ files: docs, token: ++sequence.current, target: 'word' })
      return
    }

    if (pdfs.length && !docs.length) {
      const target: TabKey = PDF_TABS.has(tab) ? tab : 'pdf'
      if (target !== tab) {
        setTab(target)
        setNotice('Đã chuyển sang Cắt & Gộp PDF')
      } else {
        setNotice('')
      }
      setIncoming({ files: pdfs, token: ++sequence.current, target })
      return
    }

    if (pdfs.length && docs.length) {
      const target: TabKey = PDF_TABS.has(tab) ? tab : 'pdf'
      setTab(target)
      setNotice('Đã bỏ qua file .docx — hãy kéo riêng vào mục Word → PDF')
      setIncoming({ files: pdfs, token: ++sequence.current, target })
      return
    }

    setNotice('Chỉ hỗ trợ file PDF, Word (.docx) hoặc ảnh (JPG, PNG, WebP)')
  }

  const dragging = useGlobalDrag(handleFiles)
  const currentTab = TAB_INFO[tab]

  return (
    <main className="flex h-dvh w-full flex-col overflow-hidden bg-surface">
      {/* Thanh trên mảnh: thương hiệu + trạng thái + đổi giao diện */}
      <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] bg-accent text-white"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" className="h-3 w-3">
              <path d="M5 3.5h6.5L15 7v9.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-13Z" strokeLinejoin="round" />
              <path d="M11.5 3.5V7H15" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-text">Tài liệu PDF</span>
          <span className="hidden truncate text-[11px] text-faint sm:inline">· {currentTab.label}</span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="hidden items-center gap-1.5 text-[10.5px] text-muted sm:inline-flex">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
            Trên máy
          </span>
          <ThemeToggle preference={preference} onCycle={cycle} />
        </div>
      </header>

      {/* Dải tab ngang */}
      <div className="flex h-11 shrink-0 items-stretch border-b border-line bg-surface px-1.5">
        <Tabs active={tab} onChange={setTab} />
      </div>

      <h1 className="sr-only">Cắt gộp PDF, tách file, nén PDF, chỉnh trang, xuất ảnh, chuyển PDF và Word</h1>

      <AnimatePresence>
        {notice && (
          <m.div
            role="status"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="fixed left-1/2 top-16 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 rounded-full border border-line bg-surface/92 px-4 py-2.5 text-center text-xs font-medium text-text shadow-[var(--shadow)] backdrop-blur-2xl"
          >
            {notice}
          </m.div>
        )}
      </AnimatePresence>

      {/* Vùng làm việc tràn viền */}
      <div className="mac-scroll min-h-0 flex-1 overflow-y-auto">
          <div id="panel-pdf" role="tabpanel" aria-labelledby="tab-pdf" className={`p-4 ${tab === 'pdf' ? '' : 'hidden'}`}>
            <PdfMergerPanel incoming={incoming} onFiles={handleFiles} active={tab === 'pdf'} exportRef={exportRef} />
          </div>
          <div id="panel-split" role="tabpanel" aria-labelledby="tab-split" className={`p-4 ${tab === 'split' ? '' : 'hidden'}`}>
            <SplitPdfPanel incoming={incoming} onFiles={handleFiles} active={tab === 'split'} exportRef={exportRef} />
          </div>
          <div id="panel-compress" role="tabpanel" aria-labelledby="tab-compress" className={`p-4 ${tab === 'compress' ? '' : 'hidden'}`}>
            <CompressPdfPanel incoming={incoming} onFiles={handleFiles} active={tab === 'compress'} exportRef={exportRef} />
          </div>
          <div id="panel-edit" role="tabpanel" aria-labelledby="tab-edit" className={`p-4 ${tab === 'edit' ? '' : 'hidden'}`}>
            <EditPdfPanel incoming={incoming} onFiles={handleFiles} active={tab === 'edit'} exportRef={exportRef} />
          </div>
          <div id="panel-pdf2img" role="tabpanel" aria-labelledby="tab-pdf2img" className={`p-4 ${tab === 'pdf2img' ? '' : 'hidden'}`}>
            <PdfToImagesPanel incoming={incoming} onFiles={handleFiles} active={tab === 'pdf2img'} exportRef={exportRef} />
          </div>
          <div id="panel-pdf2word" role="tabpanel" aria-labelledby="tab-pdf2word" className={`p-4 ${tab === 'pdf2word' ? '' : 'hidden'}`}>
            <PdfToWordPanel incoming={incoming} onFiles={handleFiles} active={tab === 'pdf2word'} exportRef={exportRef} />
          </div>
          <div id="panel-word" role="tabpanel" aria-labelledby="tab-word" className={`p-4 ${tab === 'word' ? '' : 'hidden'}`}>
            <WordPanel incoming={incoming} onFiles={handleFiles} active={tab === 'word'} exportRef={exportRef} />
          </div>
          <div id="panel-image" role="tabpanel" aria-labelledby="tab-image" className={`p-4 ${tab === 'image' ? '' : 'hidden'}`}>
            <ImageToPdfPanel incoming={incoming} onFiles={handleFiles} active={tab === 'image'} exportRef={exportRef} />
          </div>
      </div>

      {/* Thanh trạng thái dưới */}
      <footer className="flex h-6 shrink-0 items-center justify-between border-t border-line bg-surface px-3 text-[10.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
          Sẵn sàng · xử lý trên máy
        </span>
        <span className="tabular text-faint">Bản {__BUILD_STAMP__} · ≤ 500 MB</span>
      </footer>

      <DragOverlay visible={dragging} />
    </main>
  )
}
