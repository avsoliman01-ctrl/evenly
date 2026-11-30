// Turns raw OCR text from a receipt into line items, tax, tip and total.
// OCR output is noisy, so this is deliberately forgiving: anything it gets
// wrong can be fixed in the itemized editor before saving.
import { parseAmount } from './money.js'

// A price at the end of the line: "12.99", "$12.99", "12,99", "-3.00", "3.00-" (discount).
// (OCR often reads "$" as "S", so "S12.99" counts too.)
// Stores print a tax flag after the price ("12.99 O", "4.97 N", "8.00 T"), which OCR
// often garbles into "0", "o", "©" or "©O", so one short trailing token is ignored.
const PRICE_AT_END = /(-?\s?(?:[$€£¥]|S(?=\d))?\s?\d{1,5}(?:[.,]\d{3})*[.,]\s?\d{2})(\s*-)?(?:\s*[^\s\d.,-]{1,2}|\s+\d)?\s*$/
// "2 AT 1 FOR 4.87", "2 @ 4.87", "3 X 1.99": a quantity line whose item name is on the line above.
const MULTI_BUY = /^(\d{1,3})\s*(?:AT|@|X|FOR)\b/i
const SUBTOTAL = /sub\s*-?\s*tot/i
const TAX = /\b(tax|vat|gst|hst|pst|iva|mwst)\d*\b/i // "TAX", "TAX1", "TAX 2"
// A barcode / UPC / SKU: a run of 6+ digits (Walmart prints it between name and price).
const CODE = /\S*\d{6,}\S*/
const TIP = /\b(tip|gratuity|service\s*(charge|fee))\b/i
const TOTAL = /\b(total|amount\s*due|balance\s*due|grand\s*total|to\s*pay)\b/i
const NOT_AN_ITEM =
  /\b(change|cash|visa|master\s*card|mastercard|amex|discover|debit|credit|card|tend(er|ered)?|payment|paid|auth(orization)?|approval|ref(erence)?|you\s*saved|savings|points|loyalty|balance|account|trans(action)?|terminal|merchant|chip|contactless|tel|phone|www\.|\.com)\b/i
const DISCOUNT = /\b(discount|coupon|promo|off)\b/i

function cleanName(raw) {
  return raw
    .replace(/^\s*\d{5,}\s+/, '') // SKU codes at the start
    .replace(new RegExp(`\\s+${CODE.source}(\\s+\\S{1,2})?\\s*$`), '') // UPC at the end (+ OCR junk)
    .replace(/[|_~=*#]+/g, ' ')
    .replace(/[.\s:$€£-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function toNumber(raw) {
  const s = raw.replace(/^(-?)\s?[S$€£¥]/, '$1').replace(/\s/g, '')
  const n = parseAmount(s)
  return Number.isFinite(n) ? n : NaN
}

/**
 * How trustworthy a parse is, using the receipt's own subtotal as a checksum.
 * 3 = items add up exactly, 2 = add up but one price was filled in,
 * 1 = items found but they don't add up (or no subtotal to check), 0 = nothing found.
 */
export function receiptScore(result) {
  if (!result.items.length) return 0
  const cents = (n) => Math.round(n * 100)
  const items = result.items.reduce((a, it) => a + cents(it.price), 0)
  const target = result.subtotal != null ? cents(result.subtotal) : result.total != null ? cents(result.total - result.tax - result.tip) : null
  if (target == null || items !== target) return 1 + Math.min(0.9, result.items.length / 100)
  return result.items.some((it) => it.guessed) ? 2 : 3
}

/**
 * @param {string} text OCR output
 * @returns {{ items: {name: string, price: number, qty: number}[], subtotal: number|null, tax: number, tip: number, total: number|null, warnings: string[] }}
 */
export function parseReceiptText(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)

  const items = []
  let subtotal = null
  let total = null
  let tax = 0
  let tip = 0

  // A line with a name but no price, e.g. "0980202624 MMPLAINYOGR" before "2 AT 1 FOR 4.87  9.74".
  let pendingName = null
  // Item lines (name + barcode) whose price OCR couldn't read, e.g. "2PK WLN SHLF £93735330463 aa".
  const orphans = []
  let inTotals = false

  const itemLines = new Set()
  for (const [lineNo, line] of lines.entries()) {
    const m = line.match(PRICE_AT_END)
    if (!m) {
      const name = cleanName(line)
      const looksLikeName = /[A-Za-z]{2}/.test(name) && name.length <= 40 && !NOT_AN_ITEM.test(line) && !TOTAL.test(line)
      pendingName = looksLikeName ? name : null
      if (looksLikeName && !inTotals && CODE.test(line)) {
        const orphanName = line.replace(/^\s*\d{5,}\s+/, '').replace(new RegExp(`\\s*${CODE.source}.*$`), '').replace(/[^A-Za-z0-9)]+$/, '').trim()
        if ((orphanName.match(/[A-Za-z]/g) || []).length >= 3) orphans.push({ name: orphanName, at: items.length, lineNo })
      }
      continue
    }
    const before = pendingName
    pendingName = null
    let price = toNumber(m[1])
    if (!Number.isFinite(price)) continue
    if (m[2]) price = -Math.abs(price) // trailing minus = discount
    const label = line.slice(0, m.index)

    if (SUBTOTAL.test(label)) {
      subtotal = price
      inTotals = true
    } else if (TAX.test(label)) {
      tax += price
      inTotals = true
    } else if (TIP.test(label)) {
      tip += price
    } else if (TOTAL.test(label)) {
      total = total == null ? price : Math.max(total, price)
      inTotals = true
    } else if (inTotals || NOT_AN_ITEM.test(label)) {
      // Items always come before the subtotal; anything priced after it is payment info.
      // (Also skips payment lines OCR mangles past the keyword list, like "YISA TEND".)
      continue
    } else {
      let name = cleanName(label)
      let qty = 1
      // Only a pure quantity line ("2 AT 1 FOR 4.87") borrows the name above; "2 x Pizza" keeps its own.
      const multi = name.match(MULTI_BUY)
      const qtyOnly = multi && !name.replace(/\b(AT|FOR|EA|EACH|X)\b|[@$\d.,/\s]/gi, '')
      const q = name.match(/^(\d{1,2})\s*[xX@]?\s+(.+)$/)
      if (qtyOnly) {
        qty = Number(multi[1])
        name = before || 'Item'
        // That name line wasn't missing its price after all.
        if (before && orphans.length && orphans[orphans.length - 1].at === items.length) orphans.pop()
      } else if (q) {
        qty = Number(q[1])
        name = q[2]
      }
      if (!name || name.length < 2 || /^\d+$/.test(name)) name = name || 'Item'
      const isDiscount = DISCOUNT.test(label)
      items.push({ name, price: isDiscount ? -Math.abs(price) : price, qty })
      itemLines.add(lineNo)
    }
  }

  const warnings = []
  const round = (n) => Math.round(n * 100) / 100
  let itemsSum = round(items.reduce((a, it) => a + it.price, 0))

  // Exactly one item line lost its price and the subtotal is known: the gap is that price.
  // Only lines sitting right next to real items count (not store-info lines like "ST# 01081 OP# 009003").
  // Neighbouring unreadable lines count as part of the item block too (skip over them).
  const orphanLines = new Set(orphans.map((o) => o.lineNo))
  const touchesItem = (n, step) => {
    let k = n + step
    while (orphanLines.has(k)) k += step
    return itemLines.has(k)
  }
  const lost = orphans.filter((o) => touchesItem(o.lineNo, -1) || touchesItem(o.lineNo, 1))
  if (subtotal != null && lost.length === 1 && round(subtotal - itemsSum) > 0) {
    const gap = round(subtotal - itemsSum)
    const o = lost[0]
    items.splice(o.at, 0, { name: o.name, price: gap, qty: 1, guessed: true })
    itemsSum = round(itemsSum + gap)
    warnings.push(`Couldn’t read the price of “${o.name}”, so it was filled in from the subtotal (${gap.toFixed(2)}). Please check it.`)
  }
  if (subtotal != null && Math.abs(itemsSum - subtotal) > 0.01) {
    warnings.push(`Items add up to ${itemsSum.toFixed(2)} but the receipt subtotal is ${subtotal.toFixed(2)}. Check for missed or misread lines.`)
  }
  if (total != null) {
    const expected = round(itemsSum + tax + tip)
    if (Math.abs(expected - total) > 0.01 && (subtotal == null || Math.abs(round(subtotal + tax + tip) - total) > 0.01)) {
      warnings.push(`Receipt total is ${total.toFixed(2)}; items + tax + tip come to ${expected.toFixed(2)}.`)
    }
  }
  if (!items.length) warnings.push('No line items were recognized. Try a sharper, well-lit photo, or add items by hand.')

  return { items, subtotal, tax: round(tax), tip: round(tip), total, warnings }
}
