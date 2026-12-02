// The whole on-device scan: clean up the photo, OCR it, parse it, and if the
// items don't add up to the receipt's subtotal, try the next clean-up and keep
// the better read. Kept out of the component so it can be tested on real photos.
import { parseReceiptText, receiptScore } from './receiptParser.js'
import { adaptiveThreshold, loadImage, stretchContrast, toCanvas } from './receiptImage.js'

// OCR results swing a lot with image size and clean-up, and no single setting wins on
// every photo, so each later pass is a different "second opinion". They only run while
// the items don't add up to the receipt's subtotal.
export const PASSES = [
  { label: 'Reading receipt…', prepare: (img, rotate) => stretchContrast(toCanvas(img, { rotate })) },
  { label: 'Double-checking against the subtotal…', prepare: (img, rotate) => stretchContrast(toCanvas(img, { rotate, target: 1200, maxPixels: 3e6 })) },
  { label: 'Taking one more look…', prepare: (img, rotate) => adaptiveThreshold(toCanvas(img, { rotate })) },
]

// A quick, low-resolution read used only to tell which way a sideways photo is turned.
const PROBE = { label: 'Turning the photo…', prepare: (img, rotate) => stretchContrast(toCanvas(img, { rotate, target: 900, maxPixels: 1.2e6 })) }
const MAX_READS = 3 // full-size reads, a few seconds each on a phone

// Better read first: a higher score, then more confident OCR.
const better = (a, b) => !b || a.score > b.score || (a.score === b.score && a.confidence > b.confidence)

/**
 * Scan a photo (File/Blob). Returns { result, text, score, confidence, rotate, attempts }
 * where attempts holds every read that ran. `all: true` runs every pass even when
 * the first one adds up (for testing).
 */
export async function scanReceipt(file, { onStatus = () => {}, onProgress = () => {}, all = false } = {}) {
  onStatus('Preparing image…')
  const img = await loadImage(file)
  onStatus('Loading text recognition…')
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress(m.progress || 0)
      else if (m.status) onStatus(m.status.charAt(0).toUpperCase() + m.status.slice(1) + '…')
    },
  })
  const attempts = []
  let best = null
  let fullReads = 0
  const read = async (pass, rotate, label = pass.label) => {
    onStatus(label)
    onProgress(0)
    const { data } = await worker.recognize(pass.prepare(img, rotate))
    const result = parseReceiptText(data.text)
    const attempt = { result, text: data.text, score: receiptScore(result), confidence: data.confidence, rotate }
    attempts.push(attempt)
    if (pass !== PROBE) fullReads++
    if (better(attempt, best)) best = attempt
    return attempt
  }
  try {
    const first = await read(PASSES[0], 0)
    // Nothing that looks like a receipt line: the photo is probably sideways. Try both
    // turns on a small copy (quick), then read the more readable one properly.
    if (first.score === 0) {
      let turn = null
      for (const rotate of [90, 270]) {
        const probe = await read(PROBE, rotate)
        if (better(probe, turn)) turn = probe
      }
      if (turn.score > 0 || turn.confidence > first.confidence) await read(PASSES[0], turn.rotate)
    }
    for (const pass of PASSES.slice(1)) {
      if (best.score >= 3 && !all) break // adds up exactly; no need for another read
      if (fullReads >= MAX_READS && !all) break // don't keep the user waiting
      await read(pass, best.rotate)
    }
    return { ...best, attempts }
  } finally {
    worker.terminate().catch(() => {})
  }
}
