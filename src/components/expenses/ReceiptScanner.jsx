// On-device receipt OCR with tesseract.js. The photo never leaves the phone;
// only the OCR engine and English model are downloaded (once, then cached by
// the service worker).
import { useRef, useState } from 'react'
import { Camera, Check, FileText, ImageUp, RotateCcw } from 'lucide-react'
import { Button, Sheet, cx, inputCls } from '../ui/primitives.jsx'
import { MoneyInput } from './SplitEditor.jsx'
import { parseReceiptText } from '../../lib/receiptParser.js'
import { uuid } from '../../lib/ids.js'

async function loadImage(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file)
    } catch {
      /* fall through (e.g. HEIC in some browsers) */
    }
  }
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read that image'))
    img.src = URL.createObjectURL(file)
  })
}

/** Scale to a sensible size and boost contrast; OCR gets faster and more accurate. */
async function preprocess(file) {
  const img = await loadImage(file)
  const w0 = img.width
  const h0 = img.height
  const target = 1800
  const scale = Math.min(2, target / Math.max(w0, h0))
  const w = Math.round(w0 * scale)
  const h = Math.round(h0 * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(img, 0, 0, w, h)
  const data = ctx.getImageData(0, 0, w, h)
  const px = data.data
  let min = 255
  let max = 0
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]
    px[i] = g
    if (g < min) min = g
    if (g > max) max = g
  }
  const range = Math.max(1, max - min)
  for (let i = 0; i < px.length; i += 4) {
    const v = ((px[i] - min) / range) * 255
    px[i] = px[i + 1] = px[i + 2] = v
  }
  ctx.putImageData(data, 0, 0)
  return canvas
}

export default function ReceiptScanner({ currency, onApply, onClose, hasItems }) {
  const [preview, setPreview] = useState(null)
  const [phase, setPhase] = useState('pick') // pick | working | review | error
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState(0)
  const [rows, setRows] = useState([])
  const [tax, setTax] = useState('')
  const [tip, setTip] = useState('')
  const [parsed, setParsed] = useState(null)
  const [raw, setRaw] = useState('')
  const [showRaw, setShowRaw] = useState(false)
  const [error, setError] = useState('')
  const [replace, setReplace] = useState(true)
  const camRef = useRef(null)
  const libRef = useRef(null)

  const run = async (file) => {
    if (!file) return
    setPreview(URL.createObjectURL(file))
    setPhase('working')
    setStatus('Preparing image…')
    setProgress(0)
    let worker
    try {
      const canvas = await preprocess(file)
      setStatus('Loading text recognition…')
      const { createWorker } = await import('tesseract.js')
      worker = await createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            setStatus('Reading receipt…')
            setProgress(m.progress || 0)
          } else if (m.status) {
            setStatus(m.status.charAt(0).toUpperCase() + m.status.slice(1) + '…')
          }
        },
      })
      const { data } = await worker.recognize(canvas)
      const result = parseReceiptText(data.text)
      setRaw(data.text)
      setParsed(result)
      setRows(result.items.map((it) => ({ id: uuid(), name: it.name, price: it.price.toFixed(2), keep: true })))
      setTax(result.tax ? result.tax.toFixed(2) : '')
      setTip(result.tip ? result.tip.toFixed(2) : '')
      setPhase('review')
    } catch (e) {
      setError(e?.message || 'Text recognition failed. Check your connection the first time you scan (the OCR model downloads once).')
      setPhase('error')
    } finally {
      worker?.terminate().catch(() => {})
    }
  }

  const kept = rows.filter((r) => r.keep)
  const apply = () => {
    onApply({ items: kept.map(({ id, name, price }) => ({ id, name, price })), tax, tip, replace })
    onClose()
  }

  return (
    <Sheet title="Scan receipt" onClose={onClose} full z={60} footer={phase === 'review' && <Button size="lg" className="w-full" onClick={apply} disabled={!kept.length && !tax && !tip}><Check className="h-5 w-5" /> Use {kept.length} item{kept.length === 1 ? '' : 's'}</Button>}>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => run(e.target.files?.[0])} />
      <input ref={libRef} type="file" accept="image/*" className="hidden" onChange={(e) => run(e.target.files?.[0])} />

      {phase === 'pick' && (
        <div className="space-y-3 py-6 text-center">
          <p className="text-zinc-600 dark:text-zinc-400">Take a flat, well-lit photo of the whole receipt. Recognition runs on your phone.</p>
          <Button size="lg" className="w-full" onClick={() => camRef.current?.click()}>
            <Camera className="h-5 w-5" /> Take photo
          </Button>
          <Button size="lg" variant="secondary" className="w-full" onClick={() => libRef.current?.click()}>
            <ImageUp className="h-5 w-5" /> Choose from library
          </Button>
        </div>
      )}

      {preview && phase !== 'pick' && (
        <img src={preview} alt="Receipt" className={cx('mx-auto mb-4 rounded-xl object-contain ring-1 ring-black/10', phase === 'review' ? 'max-h-40' : 'max-h-72')} />
      )}

      {phase === 'working' && (
        <div className="space-y-2 text-center">
          <p className="font-medium">{status}</p>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <p className="text-[13px] text-zinc-500">The first scan downloads the OCR model (a few MB).</p>
        </div>
      )}

      {phase === 'error' && (
        <div className="space-y-3 text-center">
          <p className="text-red-600">{error}</p>
          <Button variant="secondary" onClick={() => setPhase('pick')}>
            <RotateCcw className="h-4 w-4" /> Try again
          </Button>
        </div>
      )}

      {phase === 'review' && (
        <div className="space-y-3">
          {parsed?.warnings.map((w) => (
            <p key={w} className="rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {w}
            </p>
          ))}
          <p className="text-[13px] text-zinc-500">Untick anything that isn’t an item, and fix names or prices. You’ll choose who had what next.</p>
          {rows.map((r, i) => (
            <div key={r.id} className="flex items-center gap-2">
              <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={r.keep} onChange={() => setRows(rows.map((x, k) => (k === i ? { ...x, keep: !x.keep } : x)))} aria-label={`Keep ${r.name}`} />
              <input className={cx(inputCls, 'min-w-0 flex-1 py-2', !r.keep && 'opacity-50')} value={r.name} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
              <MoneyInput currency={currency} className={cx('w-28', !r.keep && 'opacity-50')} value={r.price} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, price: v } : x)))} />
            </div>
          ))}
          <div className="grid grid-cols-2 gap-3 pt-2">
            <label className="text-[13px] text-zinc-500">
              Tax
              <MoneyInput currency={currency} value={tax} onChange={setTax} className="mt-1 w-full" />
            </label>
            <label className="text-[13px] text-zinc-500">
              Tip
              <MoneyInput currency={currency} value={tip} onChange={setTip} className="mt-1 w-full" />
            </label>
          </div>
          {parsed?.total != null && <p className="text-sm text-zinc-500">Receipt total detected: <b className="text-zinc-800 dark:text-zinc-200">{parsed.total.toFixed(2)}</b></p>}
          {hasItems && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-5 w-5 accent-emerald-600" checked={replace} onChange={() => setReplace(!replace)} />
              Replace the items already entered
            </label>
          )}
          <button type="button" className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400" onClick={() => setShowRaw(!showRaw)}>
            <FileText className="h-4 w-4" /> {showRaw ? 'Hide' : 'Show'} recognized text
          </button>
          {showRaw && <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-zinc-100 p-3 text-[12px] dark:bg-zinc-900">{raw}</pre>}
          <Button variant="ghost" className="w-full" onClick={() => setPhase('pick')}>
            <RotateCcw className="h-4 w-4" /> Scan another photo
          </Button>
        </div>
      )}
    </Sheet>
  )
}
