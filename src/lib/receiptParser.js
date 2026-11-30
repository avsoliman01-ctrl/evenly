// Turns raw OCR text from a receipt into line items, tax, tip and total.
// OCR output is noisy, so this is deliberately forgiving: anything it gets
// wrong can be fixed in the itemized editor before saving.
import { parseAmount } from './money.js'

// A price at the end of the line: "12.99", "$12.99", "12,99", "12.99 A" (tax flag), "-3.00"
// (OCR often reads "$" as "S", so "S12.99" counts too.)
const PRICE_AT_END = /(-?\s?(?:[$€£¥]|S(?=\d))?\s?\d{1,5}(?:[.,]\d{3})*[.,]\s?\d{2})\s*-?\s*(?:[A-Z]{1,2}|\*)?\s*$/
const SUBTOTAL = /sub\s*-?\s*tot/i
const TAX = /\b(tax|vat|gst|hst|pst|iva|mwst)\b/i
const TIP = /\b(tip|gratuity|service\s*(charge|fee))\b/i
const TOTAL = /\b(total|amount\s*due|balance\s*due|grand\s*total|to\s*pay)\b/i
const NOT_AN_ITEM =
  /\b(change|cash|visa|master\s*card|mastercard|amex|discover|debit|credit|card|tender(ed)?|payment|paid|auth(orization)?|approval|ref(erence)?|you\s*saved|savings|points|loyalty|balance|account|trans(action)?|terminal|merchant|chip|contactless|tel|phone|www\.|\.com)\b/i
const DISCOUNT = /\b(discount|coupon|promo|off)\b/i

function cleanName(raw) {
  return raw
    .replace(/^\s*\d{5,}\s+/, '') // SKU codes at the start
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

  for (const line of lines) {
    const m = line.match(PRICE_AT_END)
    if (!m) continue
    const price = toNumber(m[1])
    if (!Number.isFinite(price)) continue
    const label = line.slice(0, m.index)

    if (SUBTOTAL.test(label)) {
      subtotal = price
    } else if (TAX.test(label)) {
      tax += price
    } else if (TIP.test(label)) {
      tip += price
    } else if (TOTAL.test(label)) {
      total = total == null ? price : Math.max(total, price)
    } else if (NOT_AN_ITEM.test(label)) {
      continue
    } else {
      let name = cleanName(label)
      let qty = 1
      const q = name.match(/^(\d{1,2})\s*[xX@]?\s+(.+)$/)
      if (q) {
        qty = Number(q[1])
        name = q[2]
      }
      if (!name || name.length < 2 || /^\d+$/.test(name)) name = name || 'Item'
      const isDiscount = DISCOUNT.test(label)
      items.push({ name, price: isDiscount ? -Math.abs(price) : price, qty })
    }
  }

  const warnings = []
  const round = (n) => Math.round(n * 100) / 100
  const itemsSum = round(items.reduce((a, it) => a + it.price, 0))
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
