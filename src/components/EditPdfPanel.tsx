import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAsyncTask } from '../hooks/useAsyncTask'
import type { ExportRef } from '../hooks/useExportShortcut'
import { downloadBytes } from '../lib/download'
import {
  addPageNumbersToPdf,
  addWatermarkToPdf,
  applyOrganizePlan,
  cleanPdfMetadata,
  createNupPdf,
  cropPdfMargins,
  detectBlankPages,
  readPdfMetadata,
  removePagesFromPdf,
  renderPageThumbnails,
  rotatePdf,
  standardizePageSize,
  type BlankPageMatch,
  type OrganizePageSpec,
  type PageNumberFormat,
  type PageNumberPosition,
  type PdfMetadataInfo,
} from '../lib/editPdf'
import { isPdfFile, LIMITS, sizeError } from '../lib/errors'
import { outputName } from '../lib/exportOptions'
import { parsePageSelection } from '../lib/pageRange'
import { getPdfPageCount } from '../lib/pdf'
import {
  addHeaderFooterToPdf,
  dataUrlToBytes,
  stampImageOnPdf,
  type HeaderFooterSlots,
  type StampAnchor,
} from '../lib/stampPdf'
import { renderLatexToPng } from '../lib/formulaPdf'
import { AnnotationLayer } from './AnnotationLayer'
import {
  applyAnnotationsToPdf,
  type Annotation,
  type AnnotationKind,
} from '../lib/annotations'
import type { IncomingFiles } from '../types'
import { Dropzone } from './Dropzone'
import { PageStrip } from './PageStrip'
import { PdfPreviewModal } from './PdfPreviewModal'
import { PdfStage } from './PdfStage'
import { SignaturePad } from './SignaturePad'
import { StickyActionBar } from './StickyActionBar'
import { StatusLine } from './StatusLine'

type Props = {
  incoming: IncomingFiles
  onFiles: (files: File[]) => void
  active: boolean
  exportRef: ExportRef
}

type EditTool =
  | 'rotate'
  | 'organize'
  | 'numbers'
  | 'headerfooter'
  | 'watermark'
  | 'signature'
  | 'blank'
  | 'nup'
  | 'pagesize'
  | 'crop'
  | 'formula'
  | 'direct'
  | 'metadata'

const TOOLS: Array<{ value: EditTool; label: string; group: 'page' | 'content' }> = [
  { value: 'rotate', label: 'Xoay trang', group: 'page' },
  { value: 'organize', label: 'Sắp xếp & Xóa', group: 'page' },
  { value: 'blank', label: 'Xóa trang trắng', group: 'page' },
  { value: 'nup', label: 'In gộp trang', group: 'page' },
  { value: 'pagesize', label: 'Chuẩn hóa A4/A5', group: 'page' },
  { value: 'crop', label: 'Cắt lề', group: 'page' },
  { value: 'direct', label: 'Soạn trực tiếp', group: 'content' },
  { value: 'numbers', label: 'Đánh số trang', group: 'content' },
  { value: 'headerfooter', label: 'Đầu & chân trang', group: 'content' },
  { value: 'watermark', label: 'Đóng dấu mờ', group: 'content' },
  { value: 'signature', label: 'Chữ ký & dấu', group: 'content' },
  { value: 'formula', label: 'Công thức', group: 'content' },
  { value: 'metadata', label: 'Thông tin ẩn', group: 'content' },
]

const STAMP_ANCHORS: Array<{ value: StampAnchor; label: string }> = [
  { value: 'top-left', label: 'Trên trái' },
  { value: 'top-center', label: 'Trên giữa' },
  { value: 'top-right', label: 'Trên phải' },
  { value: 'middle-left', label: 'Giữa trái' },
  { value: 'middle-center', label: 'Chính giữa' },
  { value: 'middle-right', label: 'Giữa phải' },
  { value: 'bottom-left', label: 'Dưới trái' },
  { value: 'bottom-center', label: 'Dưới giữa' },
  { value: 'bottom-right', label: 'Dưới phải' },
]

const SIGN_COLORS = [
  { hex: '#111827', label: 'Đen' },
  { hex: '#1d4ed8', label: 'Xanh' },
  { hex: '#b91c1c', label: 'Đỏ' },
]

const SIGN_FONTS = [
  { value: 'script', label: 'Thư pháp', css: '600 76px "Snell Roundhand", "Segoe Script", "URW Chancery L", cursive' },
  { value: 'serif', label: 'Cổ điển', css: 'italic 600 72px Georgia, "Times New Roman", serif' },
  { value: 'sans', label: 'Hiện đại', css: '600 68px "Inter Variable", system-ui, sans-serif' },
] as const

const SIGN_WIDTHS = [
  { value: 20, label: 'Nhỏ · 20%' },
  { value: 30, label: 'Vừa · 30%' },
  { value: 42, label: 'Lớn · 42%' },
] as const

const HF_COLORS = [
  { hex: '#374151', label: 'Xám đậm' },
  { hex: '#111827', label: 'Đen' },
  { hex: '#1d4ed8', label: 'Xanh' },
]

const HF_SLOTS_FIELDS: Array<{ key: keyof HeaderFooterSlots; label: string; placeholder: string }> = [
  { key: 'topLeft', label: 'Trên trái', placeholder: 'Tên trường / lớp' },
  { key: 'topCenter', label: 'Trên giữa', placeholder: 'Tiêu đề tài liệu' },
  { key: 'topRight', label: 'Trên phải', placeholder: 'Mã đề' },
  { key: 'bottomLeft', label: 'Dưới trái', placeholder: 'Ngày {ngay}' },
  { key: 'bottomCenter', label: 'Dưới giữa', placeholder: '{n} / {N}' },
  { key: 'bottomRight', label: 'Dưới phải', placeholder: 'Trang {n}' },
]

const EMPTY_HF_SLOTS: HeaderFooterSlots = {
  topLeft: '',
  topCenter: '',
  topRight: '',
  bottomLeft: '',
  bottomCenter: '',
  bottomRight: '',
}

const POSITIONS: Array<{ value: PageNumberPosition; label: string }> = [
  { value: 'top-left', label: 'Trên trái' },
  { value: 'top-center', label: 'Trên giữa' },
  { value: 'top-right', label: 'Trên phải' },
  { value: 'bottom-left', label: 'Dưới trái' },
  { value: 'bottom-center', label: 'Dưới giữa' },
  { value: 'bottom-right', label: 'Dưới phải' },
]

const WATERMARK_COLORS = [
  { hex: '#6b7280', label: 'Xám' },
  { hex: '#dc2626', label: 'Đỏ' },
  { hex: '#2563eb', label: 'Xanh' },
]

const CROP_PRESETS = [
  { label: 'Viền scan 8 mm', value: '8' },
  { label: 'Lề vừa 15 mm', value: '15' },
  { label: 'Lề rộng 22 mm', value: '22' },
]

function buildInitialPlan(count: number): OrganizePageSpec[] {
  return Array.from({ length: count }, (_, idx) => ({
    kind: 'source',
    id: `src-${idx}-${crypto.randomUUID()}`,
    sourceIndex: idx,
    rotation: 0,
  }))
}

export function EditPdfPanel({ incoming, onFiles, active, exportRef }: Props) {
  const [file, setFile] = useState<File | null>(null)
  const [bytes, setBytes] = useState<Uint8Array | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [tool, setTool] = useState<EditTool>('rotate')
  const [fxLatex, setFxLatex] = useState('\\frac{x^2+1}{x-1}')
  const [fxSize, setFxSize] = useState(20)
  const [fxAnchor, setFxAnchor] = useState<StampAnchor>('top-center')
  const [fxRange, setFxRange] = useState('')
  const [fxError, setFxError] = useState('')
  const [filename, setFilename] = useState('')

  // Rotate state
  const [rotateAngle, setRotateAngle] = useState<0 | 90 | 180 | 270>(0)
  const [rotateRange, setRotateRange] = useState('')

  // Organize state
  const [organizePlan, setOrganizePlan] = useState<OrganizePageSpec[]>([])
  const [organizeThumbs, setOrganizeThumbs] = useState<string[]>([])
  const [organizeLoading, setOrganizeLoading] = useState(false)
  const organizeUrlsRef = useRef<string[]>([])
  const organizeGenRef = useRef(0)

  // Page numbers state
  const [numPosition, setNumPosition] = useState<PageNumberPosition>('bottom-center')
  const [numFormat, setNumFormat] = useState<PageNumberFormat>('trang-x-of-y')
  const [numSize, setNumSize] = useState<10 | 12 | 14>(12)
  const [startNumber, setStartNumber] = useState(1)

  // Watermark state
  const [wmText, setWmText] = useState('TÀI LIỆU THAM KHẢO')
  const [wmAngle, setWmAngle] = useState<-45 | 0 | 45>(-45)
  const [wmOpacity, setWmOpacity] = useState<0.15 | 0.25 | 0.4>(0.25)
  const [wmTile, setWmTile] = useState(false)
  const [wmColor, setWmColor] = useState('#6b7280')
  const [wmRange, setWmRange] = useState('')

  // Blank page removal state
  const [sensitivity, setSensitivity] = useState<60 | 80 | 92>(80)
  const [blankScanned, setBlankScanned] = useState(false)
  const [blankMatches, setBlankMatches] = useState<BlankPageMatch[]>([])
  const [selectedBlanks, setSelectedBlanks] = useState<number[]>([])
  const thumbUrlsRef = useRef<string[]>([])

  // N-up state
  const [nupSheets, setNupSheets] = useState<2 | 4>(2)

  // Standardize page size state
  const [stdSize, setStdSize] = useState<'A4' | 'A5'>('A4')
  const [stdOrient, setStdOrient] = useState<'auto' | 'portrait' | 'landscape'>('auto')
  const [stdMode, setStdMode] = useState<'fit' | 'fill'>('fit')

  // Crop margins state
  const [cropTop, setCropTop] = useState('8')
  const [cropBottom, setCropBottom] = useState('8')
  const [cropLeft, setCropLeft] = useState('8')
  const [cropRight, setCropRight] = useState('8')
  const [cropRange, setCropRange] = useState('')

  // Metadata state
  const [metadataInfo, setMetadataInfo] = useState<PdfMetadataInfo | null>(null)

  // Header/footer state
  const [hfSlots, setHfSlots] = useState<HeaderFooterSlots>(EMPTY_HF_SLOTS)
  const [hfSize, setHfSize] = useState<9 | 10 | 12>(10)
  const [hfColor, setHfColor] = useState('#374151')

  // Signature & stamp state
  const [sigMode, setSigMode] = useState<'draw' | 'type' | 'image'>('draw')
  const [sigColor, setSigColor] = useState('#111827')
  const [sigTypedText, setSigTypedText] = useState('')
  const [sigTypedFont, setSigTypedFont] = useState<(typeof SIGN_FONTS)[number]['value']>('script')
  const [sigDrawData, setSigDrawData] = useState<string | null>(null)
  const [sigImageData, setSigImageData] = useState<string | null>(null)
  const [sigImageName, setSigImageName] = useState('')
  const [sigAnchor, setSigAnchor] = useState<StampAnchor>('bottom-right')
  const [sigWidth, setSigWidth] = useState<20 | 30 | 42>(30)
  const [sigRange, setSigRange] = useState('cuối')
  const [sigError, setSigError] = useState('')

  // Preview state
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)

  // Stage xem trước trực tiếp
  const [viewPage, setViewPage] = useState(1)
  const [viewZoom, setViewZoom] = useState(1)
  const [viewRotation, setViewRotation] = useState<0 | 90 | 180 | 270>(0)

  // Soạn trực tiếp: danh sách đối tượng + lịch sử hoàn tác.
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [annHistory, setAnnHistory] = useState<Annotation[][]>([])
  const [selectedAnn, setSelectedAnn] = useState<string | null>(null)
  const [drawKind, setDrawKind] = useState<AnnotationKind | null>(null)
  const [pageSize, setPageSize] = useState({ width: 595, height: 842 })

  const lastToken = useRef(0)
  const { status, message, run, reset, setMessage } = useAsyncTask()

  const clearBlankThumbnails = useCallback(() => {
    thumbUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
    thumbUrlsRef.current = []
    setBlankMatches([])
    setSelectedBlanks([])
    setBlankScanned(false)
  }, [])

  const clearOrganizeThumbnails = useCallback(() => {
    organizeGenRef.current += 1
    organizeUrlsRef.current.forEach((url) => {
      if (url) URL.revokeObjectURL(url)
    })
    organizeUrlsRef.current = []
    setOrganizeThumbs([])
    setOrganizeLoading(false)
  }, [])

  useEffect(() => {
    return () => {
      clearBlankThumbnails()
      clearOrganizeThumbnails()
    }
  }, [clearBlankThumbnails, clearOrganizeThumbnails])

  // Render chữ ký gõ tay thành ảnh PNG nền trong suốt từ canvas.
  const sigTypedData = useMemo(() => {
    if (sigMode !== 'type' || !sigTypedText.trim()) return null
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const text = sigTypedText.trim()
    const css = SIGN_FONTS.find((font) => font.value === sigTypedFont)?.css ?? SIGN_FONTS[0].css
    ctx.font = css
    const width = Math.min(2400, Math.max(16, Math.ceil(ctx.measureText(text).width) + 64))
    const height = 180
    canvas.width = width
    canvas.height = height
    ctx.font = css
    ctx.fillStyle = sigColor
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 32, height / 2)
    return canvas.toDataURL('image/png')
  }, [sigMode, sigColor, sigTypedFont, sigTypedText])

  const handleSigImage = async (file: File | undefined) => {
    if (!file) return
    setSigError('')
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height, 1))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Không đọc được ảnh dấu.')
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      setSigImageData(canvas.toDataURL('image/png'))
      setSigImageName(file.name)
    } catch {
      setSigImageData(null)
      setSigImageName('')
      setSigError('Không đọc được ảnh. Hãy chọn tệp PNG, JPG hoặc WebP.')
    }
  }

  const loadOrganizeThumbnails = useCallback(
    (pdfBytes: Uint8Array) => {
      const gen = ++organizeGenRef.current
      setOrganizeLoading(true)
      void renderPageThumbnails(pdfBytes)
        .then((urls) => {
          if (gen !== organizeGenRef.current) {
            urls.forEach((url) => {
              if (url) URL.revokeObjectURL(url)
            })
            return
          }
          organizeUrlsRef.current = urls
          setOrganizeThumbs(urls)
        })
        .catch(() => {
          /* giữ giao diện sắp xếp dạng thẻ chữ nếu thiết bị không dựng được thumbnail */
        })
        .finally(() => {
          if (gen === organizeGenRef.current) setOrganizeLoading(false)
        })
    },
    [],
  )

  const acceptFiles = useCallback(
    async (files: File[]) => {
      const pdfs = files.filter(isPdfFile)
      if (!pdfs.length) throw new Error('Hãy chọn một file PDF để chỉnh sửa.')
      if (pdfs.length > 1) throw new Error('Chọn một file PDF mỗi lần.')
      if (pdfs[0].size > LIMITS.maxFileBytes) throw new Error(sizeError(pdfs[0]))

      const raw = new Uint8Array(await pdfs[0].arrayBuffer())
      const count = await getPdfPageCount(raw)
      if (count === 0) throw new Error(`"${pdfs[0].name}" không có trang nào.`)

      clearBlankThumbnails()
      clearOrganizeThumbnails()
      setFile(pdfs[0])
      setBytes(raw)
      setPageCount(count)
      setOrganizePlan(buildInitialPlan(count))
      setFilename(`${pdfs[0].name.replace(/\.pdf$/i, '')}-sua`)
      setRotateRange('')
      setWmRange('')
      setCropRange('')
      setPreviewBytes(null)
      setPreviewOpen(false)
      setViewPage(1)
      setViewZoom(1)
      setViewRotation(0)
      if (organizeThumbs.length === 0) loadOrganizeThumbnails(raw)
      if (tool === 'organize') {
        loadOrganizeThumbnails(raw)
      }
      void readPdfMetadata(raw)
        .then(setMetadataInfo)
        .catch(() => setMetadataInfo(null))
    },
    [clearBlankThumbnails, clearOrganizeThumbnails, loadOrganizeThumbnails, tool],
  )

  useEffect(() => {
    if (incoming.target === 'edit' && incoming.token > lastToken.current && incoming.files.length) {
      lastToken.current = incoming.token
      void run(() => acceptFiles(incoming.files), 'Đã nạp file PDF. Chọn công cụ bên dưới.')
    }
  }, [incoming, acceptFiles, run])

  // Render công thức LaTeX thành ảnh cho đối tượng (khi tạo mới hoặc sửa mã).
  useEffect(() => {
    const pending = annotations.filter((a) => a.kind === 'formula' && a.latex && !a.dataUrl)
    if (!pending.length) return
    let cancelled = false
    void (async () => {
      for (const a of pending) {
        try {
          const rendered = await renderLatexToPng(a.latex ?? '', { displayMode: false, fontSize: 28 })
          if (cancelled) return
          // Đặt hộp theo đúng tỉ lệ ảnh công thức, cao ~5% trang (một dòng công thức).
          const aspect = rendered.width / Math.max(1, rendered.height)
          const targetH = 0.055
          const targetW = Math.min(0.9, (targetH * pageSize.height * aspect) / pageSize.width)
          setAnnotations((prev) =>
            prev.map((x) =>
              x.id === a.id
                ? { ...x, dataUrl: rendered.dataUrl, w: targetW, h: targetH }
                : x,
            ),
          )
        } catch {
          /* công thức chưa hợp lệ — bỏ qua, người dùng sửa lại */
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [annotations])

  // ---- Soạn trực tiếp: thao tác trên danh sách đối tượng ----
  const pushAnnHistory = useCallback((next: Annotation[]) => {
    setAnnHistory((prev) => [...prev.slice(-29), annotations])
    setAnnotations(next)
  }, [annotations])

  const createAnn = useCallback((a: Annotation) => {
    pushAnnHistory([...annotations, a])
  }, [annotations, pushAnnHistory])

  const changeAnn = useCallback((id: string, patch: Partial<Annotation>) => {
    setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
  }, [])

  const deleteAnn = useCallback((id: string) => {
    pushAnnHistory(annotations.filter((a) => a.id !== id))
    setSelectedAnn(null)
  }, [annotations, pushAnnHistory])

  const undoAnn = useCallback(() => {
    setAnnHistory((prev) => {
      if (!prev.length) return prev
      const last = prev[prev.length - 1]
      setAnnotations(last)
      return prev.slice(0, -1)
    })
  }, [])

  const selectTool = (nextTool: EditTool) => {
    setTool(nextTool)
    if (nextTool === 'organize' && bytes && organizeThumbs.length === 0 && !organizeLoading) {
      loadOrganizeThumbnails(bytes)
    }
  }

  // Trang bị xoá theo kế hoạch sắp xếp (để dải thumbnail hiển thị trạng thái).
  const removedPages = useMemo(() => {
    if (tool !== 'organize') return undefined
    const kept = new Set(organizePlan.filter((i) => i.kind === 'source').map((i) => i.sourceIndex + 1))
    const out = new Set<number>()
    for (let p = 1; p <= pageCount; p += 1) if (!kept.has(p)) out.add(p)
    return out
  }, [organizePlan, pageCount, tool])

  // Góc xoay xem trước theo trang (khi ở công cụ Xoay).
  const pageRotations = useMemo(() => {
    if (tool !== 'rotate') return undefined
    const out: Record<number, number> = {}
    for (let p = 1; p <= pageCount; p += 1) out[p] = rotateAngle
    return out
  }, [pageCount, rotateAngle, tool])

  const rangeCheck = useMemo(() => {
    if (!pageCount) return { pages: undefined as number[] | undefined, error: null as string | null }
    const activeInput =
      tool === 'rotate'
        ? rotateRange
        : tool === 'watermark'
          ? wmRange
          : tool === 'crop'
            ? cropRange
            : tool === 'signature'
              ? sigRange
              : tool === 'formula'
                ? fxRange
                : ''
    if (!activeInput.trim()) return { pages: undefined, error: null }
    const parsed = parsePageSelection(activeInput, pageCount)
    return { pages: parsed.pages, error: parsed.error }
  }, [cropRange, fxRange, pageCount, rotateRange, sigRange, tool, wmRange])

  const sigPreviewData = sigMode === 'draw' ? sigDrawData : sigMode === 'type' ? sigTypedData : sigImageData
  const hasHfContent = Object.values(hfSlots).some((value) => value.trim().length > 0)

  const cropNumbers = useMemo(() => {
    const parseVal = (raw: string) => Number(raw.replace(',', '.'))
    const top = parseVal(cropTop)
    const bottom = parseVal(cropBottom)
    const left = parseVal(cropLeft)
    const right = parseVal(cropRight)
    const invalid = [top, bottom, left, right].some((v) => !Number.isFinite(v) || v < 0)
    return { top, bottom, left, right, error: invalid ? 'Nhập số mm hợp lệ (từ 0 trở lên).' : null }
  }, [cropBottom, cropLeft, cropRight, cropTop])

  const busy = status === 'running'
  const outName = outputName(filename, file?.name.replace(/\.pdf$/i, '') ? `${file.name.replace(/\.pdf$/i, '')}-sua` : 'tai-lieu-da-sua')

  const buildEditedPdf = useCallback(async (): Promise<Uint8Array> => {
    if (!bytes) throw new Error('Hãy chọn file PDF trước.')
    if (rangeCheck.error) throw new Error(rangeCheck.error)

    if (tool === 'rotate') {
      if (rotateAngle === 0) throw new Error('Hãy chọn góc xoay (90°, 180° hoặc 270°).')
      setMessage('Đang xoay trang PDF…')
      return rotatePdf(bytes, rotateAngle, rangeCheck.pages)
    }
    if (tool === 'organize') {
      if (!organizePlan.length) throw new Error('Cần giữ lại ít nhất 1 trang để xuất PDF.')
      setMessage('Đang sắp xếp và đóng gói trang PDF…')
      return applyOrganizePlan(bytes, organizePlan)
    }
    if (tool === 'numbers') {
      if (!Number.isInteger(startNumber) || startNumber < 1) {
        throw new Error('Số bắt đầu phải từ 1 trở lên.')
      }
      setMessage('Đang đánh số trang…')
      return addPageNumbersToPdf(bytes, {
        position: numPosition,
        format: numFormat,
        fontSize: numSize,
        startNumber,
      })
    }
    if (tool === 'watermark') {
      if (!wmText.trim()) throw new Error('Hãy nhập nội dung dấu mờ.')
      setMessage('Đang đóng dấu mờ lên tài liệu…')
      return addWatermarkToPdf(bytes, {
        text: wmText,
        fontSize: 36,
        opacity: wmOpacity,
        angle: wmAngle,
        colorHex: wmColor,
        tile: wmTile,
        targetPages: rangeCheck.pages,
      })
    }
    if (tool === 'blank') {
      if (!selectedBlanks.length) {
        throw new Error('Hãy quét và chọn ít nhất 1 trang trắng để xóa.')
      }
      setMessage(`Đang xóa ${selectedBlanks.length} trang trắng…`)
      return removePagesFromPdf(bytes, selectedBlanks)
    }
    if (tool === 'nup') {
      return createNupPdf(bytes, nupSheets, (done, total) => {
        setMessage(`Đang xếp tờ A4 ${done} / ${total}…`)
      })
    }
    if (tool === 'pagesize') {
      return standardizePageSize(
        bytes,
        { size: stdSize, orientation: stdOrient, mode: stdMode },
        (done, total) => setMessage(`Đang chuẩn hóa trang ${done} / ${total}…`),
      )
    }
    if (tool === 'crop') {
      if (cropNumbers.error) throw new Error(cropNumbers.error)
      setMessage('Đang cắt lề các trang PDF…')
      return cropPdfMargins(
        bytes,
        {
          top: cropNumbers.top,
          bottom: cropNumbers.bottom,
          left: cropNumbers.left,
          right: cropNumbers.right,
        },
        rangeCheck.pages,
      )
    }
    if (tool === 'signature') {
      if (!sigPreviewData) throw new Error('Hãy vẽ, gõ hoặc chọn ảnh chữ ký trước.')
      setMessage('Đang chèn chữ ký vào PDF…')
      return stampImageOnPdf(bytes, {
        pngBytes: dataUrlToBytes(sigPreviewData),
        anchor: sigAnchor,
        widthRatio: sigWidth / 100,
        targetPages: rangeCheck.pages,
      })
    }
    if (tool === 'direct') {
      if (!annotations.length) throw new Error('Hãy thêm ít nhất một đối tượng lên trang.')
      setMessage('Đang đóng các đối tượng lên PDF…')
      return applyAnnotationsToPdf(bytes, annotations)
    }
    if (tool === 'formula') {
      setMessage('Đang dàn công thức LaTeX…')
      const rendered = await renderLatexToPng(fxLatex, { displayMode: true, fontSize: 32 })
      setMessage('Đang chèn công thức vào PDF…')
      return stampImageOnPdf(bytes, {
        pngBytes: dataUrlToBytes(rendered.dataUrl),
        anchor: fxAnchor,
        widthRatio: fxSize / 100,
        targetPages: rangeCheck.pages,
      })
    }
    if (tool === 'headerfooter') {
      if (!hasHfContent) throw new Error('Hãy nhập ít nhất một nội dung đầu trang hoặc chân trang.')
      setMessage('Đang tạo đầu trang & chân trang…')
      return addHeaderFooterToPdf(bytes, {
        slots: hfSlots,
        fontSize: hfSize,
        colorHex: hfColor,
      })
    }

    setMessage('Đang xóa thông tin ẩn của file PDF…')
    return cleanPdfMetadata(bytes)
  }, [
    annotations,
    bytes,
    cropNumbers,
    hasHfContent,
    hfColor,
    hfSize,
    hfSlots,
    numFormat,
    numPosition,
    numSize,
    nupSheets,
    organizePlan,
    fxAnchor,
    fxLatex,
    fxSize,
    rangeCheck.error,
    rangeCheck.pages,
    rotateAngle,
    selectedBlanks,
    setMessage,
    sigAnchor,
    sigPreviewData,
    sigWidth,
    startNumber,
    stdMode,
    stdOrient,
    stdSize,
    tool,
    wmAngle,
    wmColor,
    wmOpacity,
    wmText,
    wmTile,
  ])

  const handleScanBlank = () => {
    if (!bytes) return
    void run(async () => {
      clearBlankThumbnails()
      const found = await detectBlankPages(bytes, sensitivity, (done, total) => {
        setMessage(`Đang kiểm tra trang ${done} / ${total}…`)
      })
      thumbUrlsRef.current = found.map((m) => m.thumbnailUrl).filter(Boolean)
      setBlankMatches(found)
      setSelectedBlanks(found.map((m) => m.pageNumber))
      setBlankScanned(true)
    }, 'Đã quét xong trang trắng.')
  }

  const toggleBlankPage = (pageNum: number) => {
    setSelectedBlanks((prev) =>
      prev.includes(pageNum) ? prev.filter((p) => p !== pageNum) : [...prev, pageNum].sort((a, b) => a - b),
    )
  }

  const moveOrganizeItem = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= organizePlan.length) return
    setOrganizePlan((prev) => {
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const rotateOrganizeItem = (index: number) => {
    setOrganizePlan((prev) =>
      prev.map((item, i) => {
        if (i !== index || item.kind !== 'source') return item
        const nextRot = ((item.rotation + 90) % 360) as 0 | 90 | 180 | 270
        return { ...item, rotation: nextRot }
      }),
    )
  }

  const removeOrganizeItem = (index: number) => {
    setOrganizePlan((prev) => prev.filter((_, i) => i !== index))
  }

  // Tương tác trực tiếp trên trang đang xem (dùng cho công cụ Sắp xếp & Xóa).
  const planIndexForPage = (page: number) =>
    organizePlan.findIndex((item) => item.kind === 'source' && item.sourceIndex === page - 1)

  const rotateCurrentPage = () => {
    const idx = planIndexForPage(viewPage)
    if (idx >= 0) rotateOrganizeItem(idx)
  }

  const removeCurrentPage = () => {
    const idx = planIndexForPage(viewPage)
    if (idx >= 0) removeOrganizeItem(idx)
  }

  const duplicateCurrentPage = () => {
    const idx = planIndexForPage(viewPage)
    if (idx < 0) return
    setOrganizePlan((prev) => {
      const item = prev[idx]
      if (!item || item.kind !== 'source') return prev
      const copy = { ...item, id: `dup-${crypto.randomUUID()}` }
      const next = [...prev]
      next.splice(idx + 1, 0, copy)
      return next
    })
  }

  const moveCurrentPage = (delta: -1 | 1) => {
    const idx = planIndexForPage(viewPage)
    if (idx >= 0) moveOrganizeItem(idx, delta)
  }

  const handleExport = useCallback(() => {
    void run(async () => {
      const outBytes = await buildEditedPdf()
      setPreviewBytes(outBytes)
      if (tool === 'metadata') {
        setMetadataInfo({ title: '', author: '', subject: '', creator: '', producer: '', keywords: '' })
      }
      downloadBytes(outBytes, outName)
    }, 'Đã xuất file PDF thành công.')
  }, [buildEditedPdf, outName, run, tool])

  const handlePreview = useCallback(() => {
    void run(async () => {
      const outBytes = await buildEditedPdf()
      setPreviewBytes(outBytes)
      setPreviewOpen(true)
    }, 'Đã dựng xong bản xem trước.')
  }, [buildEditedPdf, run])

  useEffect(() => {
    if (!active) return
    exportRef.current = handleExport
    return () => {
      if (exportRef.current === handleExport) exportRef.current = null
    }
  }, [active, exportRef, handleExport])

  const clear = () => {
    reset()
    clearBlankThumbnails()
    clearOrganizeThumbnails()
    setFile(null)
    setBytes(null)
    setPageCount(0)
    setOrganizePlan([])
    setMetadataInfo(null)
    setPreviewBytes(null)
    setPreviewOpen(false)
  }

  const actionDisabled =
    (tool === 'rotate' && rotateAngle === 0) ||
    !!rangeCheck.error ||
    (tool === 'watermark' && !wmText.trim()) ||
    (tool === 'signature' && !sigPreviewData) ||
    (tool === 'headerfooter' && !hasHfContent) ||
    (tool === 'blank' && selectedBlanks.length === 0) ||
    (tool === 'organize' && organizePlan.length === 0) ||
    (tool === 'crop' && !!cropNumbers.error) ||
    (tool === 'direct' && annotations.length === 0)

  const actionLabel =
    tool === 'rotate'
      ? 'Xoay & Tải PDF'
      : tool === 'organize'
        ? `Xuất ${organizePlan.length} trang`
        : tool === 'numbers'
          ? 'Đánh số & Tải PDF'
          : tool === 'headerfooter'
            ? 'Chèn đầu/chân & Tải PDF'
            : tool === 'watermark'
              ? 'Đóng dấu & Tải PDF'
              : tool === 'signature'
                ? 'Chèn chữ ký & Tải PDF'
                : tool === 'blank'
                  ? `Xóa ${selectedBlanks.length} trang trắng`
                  : tool === 'nup'
                    ? `In gộp ${nupSheets} trang / tờ`
                    : tool === 'pagesize'
                      ? `Chuẩn hóa ${stdSize} & Tải`
                      : tool === 'crop'
                        ? 'Cắt lề & Tải PDF'
                        : tool === 'formula'
                          ? 'Chèn công thức & Tải PDF'
                          : tool === 'direct'
                            ? 'Áp dụng & Tải PDF'
                            : 'Xóa thông tin ẩn & Tải PDF'

  const metadataEntries = metadataInfo
    ? ([
        ['Tiêu đề', metadataInfo.title],
        ['Tác giả', metadataInfo.author],
        ['Chủ đề', metadataInfo.subject],
        ['Phần mềm soạn', metadataInfo.creator],
        ['Trình xuất PDF', metadataInfo.producer],
        ['Từ khóa', metadataInfo.keywords],
      ] as const).filter(([, val]) => val.trim().length > 0)
    : []

  return (
    <section>
      <h2 className="sr-only">Chỉnh trang PDF: xoay, sắp xếp, đánh số, đầu chân trang, đóng dấu mờ, chữ ký, xóa trang trắng, in gộp, chuẩn hóa A4, cắt lề, xóa metadata</h2>

      <div className={file && bytes ? 'hidden' : ''}>
      <Dropzone
        accept=".pdf,application/pdf"
        multiple={false}
        title="Kéo file PDF cần chỉnh trang vào đây"
        hint="hoặc bấm để chọn · xoay, sắp xếp/xóa trang, đánh số, đầu chân trang, dấu mờ, chữ ký, in gộp, chuẩn hóa A4, cắt lề"
        onFiles={onFiles}
        busy={busy}
        compact={Boolean(file)}
        steps={['Chọn PDF', 'Chọn thao tác trên trang', 'Tải PDF đã chỉnh']}
      />
      </div>

      {file && bytes && (
        <>
          <div className="mt-6 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <span className="mt-0.5 shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.08em] text-accent">
                PDF
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium tracking-[-0.01em] text-text" title={file.name}>
                  {file.name}
                </p>
                <p className="mt-0.5 text-[11px] tabular text-muted">{pageCount} trang</p>
              </div>
            </div>
            <button type="button" onClick={clear} className="btn-ghost -mr-2">
              Chọn file khác
            </button>
          </div>

          <div className="mt-5 grid gap-5 pb-24 lg:grid-cols-[minmax(0,1fr)_320px] md:pb-28">
            <div className="min-w-0 space-y-3 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-12rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="shrink-0 whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Xem trước</p>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setViewZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                    className="btn-ghost h-11 w-11 justify-center border border-line px-0"
                    aria-label="Thu nhỏ"
                  >
                    −
                  </button>
                  <span className="w-12 text-center text-[11px] tabular text-muted">{Math.round(viewZoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setViewZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                    className="btn-ghost h-11 w-11 justify-center border border-line px-0"
                    aria-label="Phóng to"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewRotation((r) => ((r + 90) % 360) as 0 | 90 | 180 | 270)}
                    className="btn-ghost h-11 min-w-11 justify-center border border-line px-2 text-[11px]"
                    aria-label="Xoay xem trước"
                  >
                    ↻
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewZoom(1)
                      setViewRotation(0)
                    }}
                    className="btn-ghost h-11 whitespace-nowrap border border-line px-2 text-[11px]"
                  >
                    Vừa trang
                  </button>
                </div>
              </div>

              {tool === 'direct' && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-card border border-line bg-group/70 p-1.5">
                  {(
                    [
                      { kind: 'text', label: 'Aa Chữ' },
                      { kind: 'formula', label: '∑ Công thức' },
                      { kind: 'image', label: '🖼 Ảnh' },
                      { kind: 'rect', label: '▭ Chữ nhật' },
                      { kind: 'ellipse', label: '◯ Elip' },
                      { kind: 'line', label: '╱ Đường' },
                      { kind: 'arrow', label: '➜ Mũi tên' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.kind}
                      type="button"
                      aria-pressed={drawKind === item.kind}
                      onClick={() => {
                        setDrawKind((prev) => (prev === item.kind ? null : item.kind))
                        setSelectedAnn(null)
                      }}
                      className={`flex h-11 items-center gap-1 rounded-control border px-2.5 text-[12px] transition-colors ${
                        drawKind === item.kind
                          ? 'border-accent bg-accent-soft font-semibold text-accent'
                          : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                  <span className="ml-auto flex items-center gap-1.5 pr-1 text-[11px] text-muted">
                    {annotations.length} đối tượng
                    <button
                      type="button"
                      onClick={undoAnn}
                      disabled={!annHistory.length}
                      className="btn-ghost h-11 px-2 text-[11px]"
                    >
                      ↶ Hoàn tác
                    </button>
                  </span>
                </div>
              )}

              <div className="flex gap-3">
                {tool !== 'direct' && (
                  <PageStrip
                    thumbs={organizeThumbs}
                    current={viewPage}
                    onSelect={setViewPage}
                    removed={removedPages}
                    rotations={pageRotations}
                    orientation="col"
                    className="max-h-[420px] w-[76px] shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
              <PdfStage
                bytes={bytes}
                page={viewPage}
                onPageChange={setViewPage}
                onPageSize={setPageSize}
                fitMode={tool === 'direct' ? 'width' : 'page'}
                rotation={tool === 'rotate' ? rotateAngle : viewRotation}
                zoom={viewZoom}
                className="w-full"
                overlay={
                  tool === 'direct' ? (
                    <AnnotationLayer
                      annotations={annotations}
                      page={viewPage}
                      tool={drawKind}
                      selectedId={selectedAnn}
                      onSelect={setSelectedAnn}
                      onChange={changeAnn}
                      onCreate={createAnn}
                      onDelete={deleteAnn}
                      pageWidth={pageSize.width}
                    />
                  ) : null
                }
              />
                </div>
              </div>

              {tool === 'organize' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={rotateCurrentPage}
                    title="Xoay trang này 90°"
                    className="flex h-11 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] text-text hover:border-line-strong"
                  >
                    ↻ Xoay
                  </button>
                  <button
                    type="button"
                    onClick={duplicateCurrentPage}
                    title="Nhân bản trang này"
                    className="flex h-11 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] text-text hover:border-line-strong"
                  >
                    ⧉ Nhân bản
                  </button>
                  <button
                    type="button"
                    onClick={() => moveCurrentPage(-1)}
                    title="Đưa trang lên trước"
                    className="flex h-11 w-11 items-center justify-center rounded-control border border-line bg-surface text-[13px] text-text hover:border-line-strong"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => moveCurrentPage(1)}
                    title="Đưa trang ra sau"
                    className="flex h-11 w-11 items-center justify-center rounded-control border border-line bg-surface text-[13px] text-text hover:border-line-strong"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={removeCurrentPage}
                    title="Xóa trang này"
                    className="flex h-11 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] text-danger hover:border-line-strong"
                  >
                    × Xóa
                  </button>
                </div>
              )}

            </div>

            <div className="min-w-0 space-y-5">
            <div>
              <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Chọn thao tác</p>
              {(['page', 'content'] as const).map((group) => (
                <div key={group} className="mb-3 last:mb-0">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-faint">
                    {group === 'page' ? 'Trang' : 'Nội dung'}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Công cụ chỉnh trang PDF">
                    {TOOLS.filter((item) => item.group === group).map((item) => {
                      const selected = tool === item.value
                      return (
                        <button
                          key={item.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => selectTool(item.value)}
                          className={`flex min-h-11 items-center justify-start rounded-control border px-2.5 text-left text-[12px] leading-tight transition-colors duration-150 ${
                            selected
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {item.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>

            {tool === 'rotate' && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Góc xoay</p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { angle: 90, label: '90° phải' },
                        { angle: 180, label: '180° lật ngược' },
                        { angle: 270, label: '90° trái' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.angle}
                        type="button"
                        aria-pressed={rotateAngle === opt.angle}
                        onClick={() => setRotateAngle(opt.angle)}
                        className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                          rotateAngle === opt.angle
                            ? 'border-accent bg-accent-soft font-semibold text-accent'
                            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                    Trang áp dụng (tùy chọn)
                  </span>
                  <input
                    type="text"
                    value={rotateRange}
                    onChange={(event) => setRotateRange(event.target.value)}
                    placeholder="Để trống = tất cả · vd: 1-3, lẻ, cuối"
                    spellCheck={false}
                    className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                  />
                </label>
              </div>
            )}

            {tool === 'organize' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOrganizePlan((prev) => [...prev].reverse())}
                    className="min-h-11 rounded-control border border-line bg-surface px-3 text-[12px] text-text transition-colors hover:border-line-strong hover:bg-surface-hover"
                  >
                    Đảo ngược thứ tự
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setOrganizePlan((prev) => [...prev, { kind: 'blank', id: `blank-${crypto.randomUUID()}` }])
                    }
                    className="min-h-11 rounded-control border border-line bg-surface px-3 text-[12px] text-text transition-colors hover:border-line-strong hover:bg-surface-hover"
                  >
                    + Chèn trang trắng
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrganizePlan(buildInitialPlan(pageCount))}
                    className="btn-ghost"
                  >
                    Khôi phục gốc
                  </button>
                </div>

                {organizeLoading && (
                  <p className="text-xs text-muted">Đang dựng ảnh thu nhỏ từng trang…</p>
                )}

                {organizePlan.length === 0 ? (
                  <p className="rounded-card border border-line bg-surface px-3.5 py-3 text-xs text-danger">
                    Bạn đã xóa hết mọi trang — hãy bấm &quot;Khôi phục gốc&quot; hoặc chèn trang trắng.
                  </p>
                ) : (
                  <p className="text-[11px] text-muted">
                    Chọn trang trên dải ảnh thu nhỏ, rồi dùng thanh công cụ dưới khung để xoay, nhân bản, đổi chỗ hoặc xóa.
                  </p>
                )}
              </div>
            )}

            {tool === 'numbers' && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Vị trí số trang</p>
                  <div className="grid grid-cols-3 gap-2">
                    {POSITIONS.map((pos) => (
                      <button
                        key={pos.value}
                        type="button"
                        aria-pressed={numPosition === pos.value}
                        onClick={() => setNumPosition(pos.value)}
                        className={`min-h-11 rounded-control border px-2 text-[12px] transition-colors duration-150 ${
                          numPosition === pos.value
                            ? 'border-accent bg-accent-soft font-semibold text-accent'
                            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Kiểu hiển thị</p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { value: 'number', label: '1, 2, 3' },
                          { value: 'x-of-y', label: '1 / N' },
                          { value: 'trang-x-of-y', label: 'Trang 1 / N' },
                        ] as const
                      ).map((fmt) => (
                        <button
                          key={fmt.value}
                          type="button"
                          aria-pressed={numFormat === fmt.value}
                          onClick={() => setNumFormat(fmt.value)}
                          className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                            numFormat === fmt.value
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-4">
                    <div>
                      <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Cỡ chữ</p>
                      <div className="flex gap-1.5">
                        {([10, 12, 14] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            aria-pressed={numSize === sz}
                            onClick={() => setNumSize(sz)}
                            className={`min-h-11 min-w-11 rounded-control border px-2.5 text-[12px] tabular transition-colors duration-150 ${
                              numSize === sz
                                ? 'border-accent bg-accent-soft font-semibold text-accent'
                                : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                            }`}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Bắt đầu từ</span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={Number.isFinite(startNumber) ? startNumber : ''}
                        onChange={(event) => setStartNumber(event.target.value === '' ? 1 : Number(event.target.value))}
                        className="h-11 w-16 rounded-control border border-line bg-surface px-2 text-center text-base tabular text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-sm"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {tool === 'headerfooter' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] leading-relaxed text-muted">
                    Thẻ tự điền:{' '}
                    <code className="rounded bg-group px-1.5 py-0.5 text-[11px] text-text">{'{n}'}</code> số trang ·{' '}
                    <code className="rounded bg-group px-1.5 py-0.5 text-[11px] text-text">{'{N}'}</code> tổng số trang ·{' '}
                    <code className="rounded bg-group px-1.5 py-0.5 text-[11px] text-text">{'{ngay}'}</code> ngày hiện tại.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setHfSlots((prev) => ({ ...prev, bottomCenter: '{n} / {N}' }))}
                      className="min-h-11 rounded-control border border-line bg-surface px-3 text-[12px] text-text transition-colors hover:border-line-strong hover:bg-surface-hover"
                    >
                      Số trang giữa chân
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setHfSlots({ ...EMPTY_HF_SLOTS, bottomLeft: 'Ngày {ngay}', bottomRight: 'Trang {n} / {N}' })
                      }
                      className="min-h-11 rounded-control border border-line bg-surface px-3 text-[12px] text-text transition-colors hover:border-line-strong hover:bg-surface-hover"
                    >
                      Ngày &amp; số trang
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {HF_SLOTS_FIELDS.map((field) => (
                    <label key={field.key} className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">{field.label}</span>
                      <input
                        type="text"
                        value={hfSlots[field.key]}
                        onChange={(event) => setHfSlots((prev) => ({ ...prev, [field.key]: event.target.value }))}
                        placeholder={field.placeholder}
                        className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                      />
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Cỡ chữ</p>
                    <div className="flex flex-wrap gap-2">
                      {([9, 10, 12] as const).map((size) => (
                        <button
                          key={size}
                          type="button"
                          aria-pressed={hfSize === size}
                          onClick={() => setHfSize(size)}
                          className={`min-h-11 min-w-11 rounded-control border px-2.5 text-[12px] tabular transition-colors duration-150 ${
                            hfSize === size
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {size}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Màu chữ</p>
                    <div className="flex flex-wrap gap-2">
                      {HF_COLORS.map((color) => (
                        <button
                          key={color.hex}
                          type="button"
                          aria-pressed={hfColor === color.hex}
                          onClick={() => setHfColor(color.hex)}
                          className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                            hfColor === color.hex
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {color.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tool === 'watermark' && (
              <div className="space-y-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Nội dung dấu mờ</span>
                  <input
                    type="text"
                    value={wmText}
                    onChange={(event) => setWmText(event.target.value)}
                    placeholder="Ví dụ: TÀI LIỆU LƯU HÀNH NỘI BỘ"
                    className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                  />
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Góc &amp; kiểu đặt</p>
                    <div className="flex flex-wrap gap-2">
                      {([-45, 0, 45] as const).map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          aria-pressed={wmAngle === deg}
                          onClick={() => setWmAngle(deg)}
                          className={`min-h-11 min-w-11 rounded-control border px-3 text-[12px] tabular transition-colors duration-150 ${
                            wmAngle === deg
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {deg}°
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-pressed={wmTile}
                        onClick={() => setWmTile((prev) => !prev)}
                        className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                          wmTile
                            ? 'border-accent bg-accent-soft font-semibold text-accent'
                            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                        }`}
                      >
                        {wmTile ? 'Lát kín toàn trang' : 'Giữa trang'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Độ mờ &amp; màu</p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { val: 0.15, label: '15%' },
                          { val: 0.25, label: '25%' },
                          { val: 0.4, label: '40%' },
                        ] as const
                      ).map((op) => (
                        <button
                          key={op.val}
                          type="button"
                          aria-pressed={wmOpacity === op.val}
                          onClick={() => setWmOpacity(op.val)}
                          className={`min-h-11 min-w-11 rounded-control border px-2.5 text-[12px] tabular transition-colors duration-150 ${
                            wmOpacity === op.val
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {op.label}
                        </button>
                      ))}
                      {WATERMARK_COLORS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          aria-pressed={wmColor === c.hex}
                          onClick={() => setWmColor(c.hex)}
                          className={`min-h-11 min-w-11 rounded-control border px-2.5 text-[12px] transition-colors duration-150 ${
                            wmColor === c.hex
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                    Trang áp dụng (tùy chọn)
                  </span>
                  <input
                    type="text"
                    value={wmRange}
                    onChange={(event) => setWmRange(event.target.value)}
                    placeholder="Để trống = tất cả · vd: 1-3, lẻ, cuối"
                    spellCheck={false}
                    className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                  />
                </label>
              </div>
            )}

            {tool === 'signature' && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Kiểu chữ ký</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Kiểu chữ ký">
                    {(
                      [
                        { value: 'draw', label: '✍️ Vẽ tay' },
                        { value: 'type', label: 'Aa Gõ chữ' },
                        { value: 'image', label: '🖼️ Ảnh dấu' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.value}
                        type="button"
                        role="radio"
                        aria-checked={sigMode === mode.value}
                        onClick={() => {
                          setSigMode(mode.value)
                          setSigError('')
                        }}
                        className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                          sigMode === mode.value
                            ? 'border-accent bg-accent-soft font-semibold text-accent'
                            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {sigMode === 'draw' && (
                  <div className="space-y-3">
                    <SignaturePad color={sigColor} onChange={setSigDrawData} />
                    <div>
                      <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Màu mực</p>
                      <div className="flex flex-wrap gap-2">
                        {SIGN_COLORS.map((color) => (
                          <button
                            key={color.hex}
                            type="button"
                            aria-pressed={sigColor === color.hex}
                            onClick={() => setSigColor(color.hex)}
                            className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                              sigColor === color.hex
                                ? 'border-accent bg-accent-soft font-semibold text-accent'
                                : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                            }`}
                          >
                            {color.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {sigMode === 'type' && (
                  <div className="space-y-3">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Tên / chữ ký gõ</span>
                      <input
                        type="text"
                        value={sigTypedText}
                        onChange={(event) => setSigTypedText(event.target.value)}
                        placeholder="Ví dụ: Nguyễn Văn A"
                        className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                      />
                    </label>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Phông chữ</p>
                        <div className="flex flex-wrap gap-2">
                          {SIGN_FONTS.map((font) => (
                            <button
                              key={font.value}
                              type="button"
                              aria-pressed={sigTypedFont === font.value}
                              onClick={() => setSigTypedFont(font.value)}
                              className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                                sigTypedFont === font.value
                                  ? 'border-accent bg-accent-soft font-semibold text-accent'
                                  : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                              }`}
                            >
                              {font.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Màu chữ ký</p>
                        <div className="flex flex-wrap gap-2">
                          {SIGN_COLORS.map((color) => (
                            <button
                              key={color.hex}
                              type="button"
                              aria-pressed={sigColor === color.hex}
                              onClick={() => setSigColor(color.hex)}
                              className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                                sigColor === color.hex
                                  ? 'border-accent bg-accent-soft font-semibold text-accent'
                                  : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                              }`}
                            >
                              {color.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex min-h-28 items-center justify-center rounded-card border border-line bg-surface p-3">
                      {sigTypedData ? (
                        <img src={sigTypedData} alt="Xem trước chữ ký gõ" className="max-h-24 max-w-full object-contain" />
                      ) : (
                        <span className="text-[11px] text-muted">Nhập tên để xem trước chữ ký.</span>
                      )}
                    </div>
                  </div>
                )}

                {sigMode === 'image' && (
                  <div className="space-y-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                        Ảnh dấu / con dấu (PNG, JPG, WebP)
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(event) => void handleSigImage(event.target.files?.[0])}
                        className="block min-h-11 w-full rounded-control border border-line bg-surface px-2 py-1.5 text-[12px] text-muted file:mr-3 file:min-h-9 file:rounded-lg file:border file:border-line file:bg-group file:px-3 file:text-[12px] file:text-text"
                      />
                    </label>
                    {sigImageData && (
                      <div className="flex flex-col items-center gap-1.5 rounded-card border border-line bg-surface p-3">
                        <img src={sigImageData} alt="Xem trước ảnh dấu" className="max-h-28 max-w-full object-contain" />
                        {sigImageName && <span className="max-w-full truncate text-[11px] text-muted">{sigImageName}</span>}
                      </div>
                    )}
                    <p className="text-[11px] text-muted">Dùng PNG nền trong suốt để con dấu không che chữ bên dưới.</p>
                  </div>
                )}

                {sigError && <p className="text-xs text-danger">{sigError}</p>}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Vị trí đặt trên trang</p>
                    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Vị trí đặt chữ ký">
                      {STAMP_ANCHORS.map((anchor) => (
                        <button
                          key={anchor.value}
                          type="button"
                          role="radio"
                          aria-checked={sigAnchor === anchor.value}
                          aria-label={anchor.label}
                          onClick={() => setSigAnchor(anchor.value)}
                          className={`min-h-11 rounded-control border px-1 text-[11px] leading-tight transition-colors duration-150 ${
                            sigAnchor === anchor.value
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {anchor.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Cỡ chữ ký</p>
                      <div className="flex flex-wrap gap-2">
                        {SIGN_WIDTHS.map((size) => (
                          <button
                            key={size.value}
                            type="button"
                            aria-pressed={sigWidth === size.value}
                            onClick={() => setSigWidth(size.value)}
                            className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                              sigWidth === size.value
                                ? 'border-accent bg-accent-soft font-semibold text-accent'
                                : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                            }`}
                          >
                            {size.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                        Trang áp dụng (tùy chọn)
                      </span>
                      <input
                        type="text"
                        value={sigRange}
                        onChange={(event) => setSigRange(event.target.value)}
                        placeholder="Để trống = tất cả · vd: cuối, 1-2"
                        spellCheck={false}
                        className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                      />
                    </label>
                  </div>
                </div>
                <p className="text-[11px] text-muted">
                  Chữ ký được chèn dưới dạng ảnh PNG nền trong suốt, giữ nguyên nội dung gốc của PDF.
                </p>
              </div>
            )}

            {tool === 'blank' && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Độ nhạy nhận diện trang trắng</p>
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { val: 80, label: 'Vừa (khuyên dùng)' },
                        { val: 92, label: 'Chặt (chỉ trang thật trắng)' },
                        { val: 60, label: 'Thoáng (gồm vết mờ nhẹ)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        aria-pressed={sensitivity === opt.val}
                        onClick={() => setSensitivity(opt.val)}
                        className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                          sensitivity === opt.val
                            ? 'border-accent bg-accent-soft font-semibold text-accent'
                            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleScanBlank}
                      className="btn-primary ml-auto px-4"
                    >
                      Quét trang trắng
                    </button>
                  </div>
                </div>

                {blankScanned && blankMatches.length === 0 && (
                  <p className="rounded-card border border-line bg-surface px-3.5 py-2.5 text-xs text-muted">
                    Không phát hiện trang trắng nào trong file này.
                  </p>
                )}

                {blankMatches.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs text-muted">
                      Phát hiện <strong className="text-text">{blankMatches.length}</strong> trang trắng — bấm để giữ lại hoặc xóa:
                    </p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {blankMatches.map((match) => {
                        const checked = selectedBlanks.includes(match.pageNumber)
                        return (
                          <button
                            key={match.pageNumber}
                            type="button"
                            aria-pressed={checked}
                            onClick={() => toggleBlankPage(match.pageNumber)}
                            className={`flex min-h-11 flex-col items-start rounded-card border p-2 text-left transition-colors ${
                              checked
                                ? 'border-danger bg-surface ring-1 ring-danger/40'
                                : 'border-line bg-surface opacity-70 hover:opacity-100'
                            }`}
                          >
                            {match.thumbnailUrl && (
                              <img
                                src={match.thumbnailUrl}
                                alt={`Trang ${match.pageNumber}`}
                                className="aspect-[3/4] w-full rounded bg-bg object-contain"
                              />
                            )}
                            <span className="mt-2 flex w-full items-center justify-between text-[11px] tabular">
                              <span className="font-medium text-text">Trang {match.pageNumber}</span>
                              <span className={checked ? 'font-semibold text-danger' : 'text-muted'}>
                                {checked ? 'Sẽ xóa' : 'Giữ lại'}
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tool === 'nup' && (
              <div>
                <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Số trang trên 1 mặt giấy A4</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="In gộp trang">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={nupSheets === 2}
                    onClick={() => setNupSheets(2)}
                    className={`min-h-11 rounded-card border px-3 py-2.5 text-left transition-colors duration-150 ${
                      nupSheets === 2
                        ? 'border-accent bg-accent-soft text-text'
                        : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                    }`}
                  >
                    <span className={`block text-[12px] font-semibold ${nupSheets === 2 ? 'text-accent' : 'text-text'}`}>
                      2 trang / 1 tờ A4 ngang
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted">Tiện in đề thi tiết kiệm giấy</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={nupSheets === 4}
                    onClick={() => setNupSheets(4)}
                    className={`min-h-11 rounded-card border px-3 py-2.5 text-left transition-colors duration-150 ${
                      nupSheets === 4
                        ? 'border-accent bg-accent-soft text-text'
                        : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                    }`}
                  >
                    <span className={`block text-[12px] font-semibold ${nupSheets === 4 ? 'text-accent' : 'text-text'}`}>
                      4 trang / 1 tờ A4 dọc
                    </span>
                    <span className="mt-0.5 block text-[11px] text-muted">In phiếu ôn tập, slide bài giảng</span>
                  </button>
                </div>
              </div>
            )}

            {tool === 'pagesize' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Khổ giấy đích</p>
                    <div className="flex flex-wrap gap-2">
                      {(['A4', 'A5'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          aria-pressed={stdSize === sz}
                          onClick={() => setStdSize(sz)}
                          className={`min-h-11 min-w-16 rounded-control border px-4 text-[12px] transition-colors duration-150 ${
                            stdSize === sz
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Cách căn trang</p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { val: 'fit', label: 'Vừa khung · giữ đủ chữ' },
                          { val: 'fill', label: 'Lấp đầy khung' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          aria-pressed={stdMode === opt.val}
                          onClick={() => setStdMode(opt.val)}
                          className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                            stdMode === opt.val
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Chiều giấy</p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { val: 'auto', label: 'Tự động theo trang gốc' },
                        { val: 'portrait', label: 'Dọc' },
                        { val: 'landscape', label: 'Ngang' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        aria-pressed={stdOrient === opt.val}
                        onClick={() => setStdOrient(opt.val)}
                        className={`min-h-11 min-w-14 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                          stdOrient === opt.val
                            ? 'border-accent bg-accent-soft font-semibold text-accent'
                            : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tool === 'direct' && (
              <div className="space-y-4">
                <p className="text-[11px] text-muted">
                  Chọn công cụ ở thanh trên khung rồi kéo trên trang để vẽ. Bấm vào đối tượng để chọn, kéo để di chuyển, kéo góc để đổi cỡ, Delete để xoá.
                </p>

                {selectedAnn && (() => {
                  const current = annotations.find((a) => a.id === selectedAnn)
                  if (!current) return null
                  return (
                    <div className="rounded-card border border-line bg-group/70 p-3">
                      <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Đối tượng đang chọn</p>
                      {current.kind === 'text' && (
                        <label className="mb-2 flex flex-col gap-1">
                          <span className="text-[11px] text-muted">Nội dung chữ</span>
                          <input
                            type="text"
                            value={current.text ?? ''}
                            onChange={(event) => changeAnn(current.id, { text: event.target.value })}
                            className="h-11 w-full rounded-control border border-line bg-surface px-2.5 text-[13px] text-text outline-none focus:border-accent"
                          />
                        </label>
                      )}
                      {current.kind === 'formula' && (
                        <label className="mb-2 flex flex-col gap-1">
                          <span className="text-[11px] text-muted">Mã LaTeX</span>
                          <input
                            type="text"
                            value={current.latex ?? ''}
                            onChange={(event) => changeAnn(current.id, { latex: event.target.value })}
                            className="h-11 w-full rounded-control border border-line bg-surface px-2.5 font-mono text-[12px] text-text outline-none focus:border-accent"
                          />
                        </label>
                      )}
                      {current.kind === 'image' && (
                        <label className="mb-2 flex flex-col gap-1">
                          <span className="text-[11px] text-muted">Chọn ảnh</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (event) => {
                              const f = event.target.files?.[0]
                              if (!f) return
                              const dataUrl = await new Promise<string>((resolve, reject) => {
                                const reader = new FileReader()
                                reader.onload = () => resolve(String(reader.result))
                                reader.onerror = () => reject(new Error('Không đọc được ảnh.'))
                                reader.readAsDataURL(f)
                              })
                              changeAnn(current.id, { dataUrl })
                            }}
                            className="text-[11px] text-muted"
                          />
                        </label>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] text-muted">
                          Màu
                          <input
                            type="color"
                            value={current.color ?? '#1d1d1f'}
                            onChange={(event) => changeAnn(current.id, { color: event.target.value })}
                            className="h-8 w-9 rounded border border-line bg-surface"
                          />
                        </label>
                        {(current.kind === 'text' || current.kind === 'formula') && (
                          <label className="flex items-center gap-1.5 text-[11px] text-muted">
                            Cỡ
                            <input
                              type="number"
                              min={8}
                              max={72}
                              value={current.fontSize ?? 14}
                              onChange={(event) => changeAnn(current.id, { fontSize: Number(event.target.value) || 14 })}
                              className="h-8 w-16 rounded-control border border-line bg-surface px-2 text-[12px] text-text"
                            />
                          </label>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteAnn(current.id)}
                          className="ml-auto h-9 rounded-control border border-line bg-surface px-2.5 text-[11px] text-danger"
                        >
                          Xoá
                        </button>
                      </div>
                    </div>
                  )
                })()}

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                      Đối tượng ({annotations.length})
                    </p>
                    <button
                      type="button"
                      onClick={undoAnn}
                      disabled={!annHistory.length}
                      className="btn-ghost h-9 px-2 text-[11px]"
                    >
                      ↶ Hoàn tác
                    </button>
                  </div>
                  {annotations.length === 0 ? (
                    <p className="text-[11px] text-muted">Chưa có đối tượng nào. Chọn công cụ ở trên rồi kéo trên trang.</p>
                  ) : (
                    <ul className="space-y-1">
                      {annotations.map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAnn(a.id)
                              setViewPage(a.page)
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-control border px-2.5 py-1.5 text-left text-[11.5px] ${
                              selectedAnn === a.id ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-muted'
                            }`}
                          >
                            <span className="truncate">
                              {a.kind === 'text' ? `Chữ: ${a.text ?? ''}` : a.kind === 'formula' ? `Công thức: ${a.latex ?? ''}` : a.kind === 'image' ? 'Ảnh' : a.kind === 'rect' ? 'Chữ nhật' : a.kind === 'ellipse' ? 'Elip' : a.kind === 'line' ? 'Đường' : 'Mũi tên'}
                            </span>
                            <span className="shrink-0 tabular text-faint">tr.{a.page}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {tool === 'formula' && (
              <div className="space-y-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Công thức LaTeX</span>
                  <textarea
                    value={fxLatex}
                    onChange={(event) => {
                      setFxLatex(event.target.value)
                      setFxError('')
                    }}
                    rows={3}
                    spellCheck={false}
                    placeholder="Ví dụ: \\frac{a}{b} + \\sqrt{x}"
                    className="w-full rounded-control border border-line bg-surface px-3 py-2 font-mono text-[13px] text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft"
                  />
                </label>
                {fxError && <p className="text-[12px] text-danger">{fxError}</p>}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Vị trí trên trang</p>
                    <div className="flex flex-wrap gap-2">
                      {STAMP_ANCHORS.map((anchor) => (
                        <button
                          key={anchor.value}
                          type="button"
                          aria-pressed={fxAnchor === anchor.value}
                          onClick={() => setFxAnchor(anchor.value)}
                          className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                            fxAnchor === anchor.value
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {anchor.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Cỡ công thức (% bề rộng trang)</p>
                    <div className="flex flex-wrap gap-2">
                      {[20, 35, 50, 70].map((size) => (
                        <button
                          key={size}
                          type="button"
                          aria-pressed={fxSize === size}
                          onClick={() => setFxSize(size)}
                          className={`min-h-11 rounded-control border px-3 text-[12px] transition-colors duration-150 ${
                            fxSize === size
                              ? 'border-accent bg-accent-soft font-semibold text-accent'
                              : 'border-line bg-surface text-muted hover:border-line-strong hover:text-text'
                          }`}
                        >
                          {size}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Trang áp dụng (để trống = tất cả)</span>
                  <input
                    type="text"
                    value={fxRange}
                    onChange={(event) => setFxRange(event.target.value)}
                    placeholder="Ví dụ: 1, 3-5"
                    className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                  />
                </label>
              </div>
            )}

            {tool === 'crop' && (
              <div className="space-y-4">
                <div>
                  <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Chọn nhanh lề cắt (mm)</p>
                  <div className="flex flex-wrap gap-2">
                    {CROP_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => {
                          setCropTop(preset.value)
                          setCropBottom(preset.value)
                          setCropLeft(preset.value)
                          setCropRight(preset.value)
                        }}
                        className="min-h-11 rounded-control border border-line bg-surface px-3 text-[12px] text-text transition-colors hover:border-line-strong hover:bg-surface-hover"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      { label: 'Trên (mm)', val: cropTop, set: setCropTop },
                      { label: 'Dưới (mm)', val: cropBottom, set: setCropBottom },
                      { label: 'Trái (mm)', val: cropLeft, set: setCropLeft },
                      { label: 'Phải (mm)', val: cropRight, set: setCropRight },
                    ] as const
                  ).map((field) => (
                    <label key={field.label} className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">{field.label}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={field.val}
                        onChange={(event) => field.set(event.target.value)}
                        className="h-11 w-full rounded-control border border-line bg-surface px-3 text-center text-base tabular text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-sm"
                      />
                    </label>
                  ))}
                </div>

                {cropNumbers.error && <p className="text-xs text-danger">{cropNumbers.error}</p>}

                <label className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                    Trang áp dụng (tùy chọn)
                  </span>
                  <input
                    type="text"
                    value={cropRange}
                    onChange={(event) => setCropRange(event.target.value)}
                    placeholder="Để trống = tất cả · vd: 1-4, lẻ, cuối"
                    spellCheck={false}
                    className="h-11 w-full rounded-control border border-line bg-surface px-3 text-base text-text outline-none placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent-soft sm:text-[13px]"
                  />
                </label>
              </div>
            )}

            {tool === 'metadata' && (
              <div className="rounded-card border border-line bg-surface p-3.5 text-xs">
                <p className="mb-2 text-[10px] font-medium uppercase tracking-[0.1em] text-faint">
                  Thông tin ẩn đang lưu trong file PDF
                </p>
                {metadataEntries.length === 0 ? (
                  <p className="text-muted">
                    Không phát hiện thông tin tác giả/phần mềm ẩn. Bạn vẫn có thể bấm xóa để làm sạch XMP &amp; mã định danh.
                  </p>
                ) : (
                  <dl className="space-y-1.5">
                    {metadataEntries.map(([label, val]) => (
                      <div key={label} className="flex flex-wrap gap-2">
                        <dt className="w-28 shrink-0 text-muted">{label}:</dt>
                        <dd className="min-w-0 flex-1 break-words font-medium text-text">{val}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            )}

            {rangeCheck.error && <p className="text-xs text-danger">{rangeCheck.error}</p>}

            <label className="flex flex-col gap-1.5 border-t border-line pt-4">
              <span className="text-[10px] font-medium uppercase tracking-[0.1em] text-faint">Tên file xuất</span>
              <div className="flex h-11 items-center rounded-control border border-line bg-surface px-3 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft">
                <input
                  type="text"
                  aria-label="Tên file xuất"
                  value={filename}
                  onChange={(event) => setFilename(event.target.value)}
                  placeholder="tai-lieu-da-sua"
                  spellCheck={false}
                  className="min-h-11 min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-faint"
                />
                <span className="ml-2 shrink-0 text-[11px] text-faint">.pdf</span>
              </div>
            </label>
          </div>

          <StickyActionBar
            busy={busy}
            disabled={actionDisabled}
            label={actionLabel}
            onAction={handleExport}
            secondary={actionDisabled ? undefined : { label: 'Xem trước', onClick: handlePreview }}
            summary={
              <>
                <span className="font-semibold text-text">
                  {tool === 'organize' ? organizePlan.length : pageCount}
                </span>{' '}
                trang · {TOOLS.find((t) => t.value === tool)?.label}
              </>
            }
          />
          </div>
        </>
      )}

      <PdfPreviewModal
        open={previewOpen}
        bytes={previewBytes}
        title="Xem trước kết quả chỉnh trang"
        onClose={() => setPreviewOpen(false)}
        onDownload={() => {
          if (previewBytes) downloadBytes(previewBytes, outName)
          setPreviewOpen(false)
        }}
      />

      <StatusLine message={message} status={status} />
    </section>
  )
}
