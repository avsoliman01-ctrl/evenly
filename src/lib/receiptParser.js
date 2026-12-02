// Turns raw OCR text from a receipt into line items, tax, tip and total.
// OCR output is noisy, so this is deliberately forgiving: anything it gets
// wrong can be fixed in the itemized editor before saving.
import { parseAmount } from './money.js'

// A price: "12.99", "$12.99", "12,99", "-3.00", "1,234.56". OCR often reads "$" as "S".
const MONEY = String.raw`-?\s?(?:[$€£¥]|S(?=\d))?\s?\d{1,5}(?:[.,]\d{3})*`
const PRICE = new RegExp(String.raw`(?<![\d.,])(${MONEY}[.,]\s?\d{2})(?!\d)`, 'g')
// OCR also turns the decimal point into ":" or a space ("113:14", "5 99"). Only trusted on
// subtotal/tax/total lines, or in a retry that has to make the items add up.
const PRICE_LOOSE = new RegExp(String.raw`(?<![\d.,:])(${MONEY}(?:[.,:]\s?|\s)\d{2})(?!\d)`, 'g')
// "SUBTOTAL", "Sub-total", OCR's "SJBTOTAL"; Publix calls it "Order Total".
const SUBTOTAL = /\b\w{0,3}b\s*-?\s*t[o0]t(al)?\b|\border\s*total\b/i
const TAX = /\b(tax(able)?|vat|gst|hst|pst|iva|mwst)\d*\b/i // "TAX", "TAX1", "Sales Tax", "B-Taxable @1.000%"
// A barcode / UPC / SKU: a run of 6+ digits (Walmart prints it between name and price).
const CODE = /\S*\d{6,}\S*/
const TIP = /\b(tip|gratuity|service\s*(charge|fee))\b/i
const TOTAL = /\b(total|amount\s*due|balance\s*due|grand\s*total|to\s*pay)\b/i
const NOT_AN_ITEM =
  /\b(change|cash|visa|master\s*card|mastercard|amex|discover|debit|credit|card|tend(er|ered)?|payment|paid|auth(orization)?|approval|ref(erence)?|you\s*saved|save[dr]|savings|points|loyalty|balance|account|trans(action)?|terminal|merchant|chip|contactless|tel|phone|www\.|\.com)\b/i
const DISCOUNT = /\b(discount|coupon|promo|off)\b/i
// A line that is only a quantity, weight or unit price ("2 AT 1 FOR 4.87", "6 @ 8.99",
// "2.21 lb. @ 1 lb. /0.46"): the item's name is on the line above.
const QTY_LINE_WORDS = /\b(at|for|ea|each|x|lbs?|kg|oz|net|wt)\b\.?|[@$\d.,/\s]/gi
const QTY_MARK = /@|\b(at|for|ea|each|x|lbs?|kg|oz)\b/i
const LEADING_QTY = /^(\d{1,3})\s*(?:@|(?:AT|X|FOR)\b)/i

/**
 * The price a line ends with, as { value, label, tail }, or null. Tax flags and OCR
 * noise may follow it ("2.29 F3", "7.98 N as", "3.20-A"), words may not; unit
 * prices ("/0.46", "0.48/lb") don't count.
 */
function findPrice(line, loose = false) {
  const re = loose ? PRICE_LOOSE : PRICE
  re.lastIndex = 0
  let m
  let last = null
  while ((m = re.exec(line))) last = m
  if (!last) return null
  const label = line.slice(0, last.index)
  let tail = line.slice(last.index + last[0].length)
  let negative = /^\s*-/.test(last[1])
  const minus = tail.match(/^-/) // "3.00-", "3.20-A": a discount (a detached " -" is usually OCR noise)
  if (minus) {
    negative = true
    tail = tail.slice(minus[0].length)
  }
  tail = tail.trim()
  // (A lone "X" after the price is Walmart's tax flag, not "× quantity".)
  if (/\/\s*$/.test(label) || /^(\/|@|ea\b|each\b|lbs?\b|kg\b|oz\b)/i.test(tail)) return null
  if (tail && ((tail.match(/[A-Za-z0-9]/g) || []).length > 6 || tail.split(/\s+/).length > 4)) return null
  const raw = last[1]
    .trim()
    .replace(/^-\s?/, '')
    .replace(/^(?:[$€£¥]|S)\s?/, '')
    .replace(/(\d)(?::\s?|\s)(\d{2})$/, '$1.$2')
    .replace(/([.,])\s(\d{2})$/, '$1$2')
  const value = parseAmount(raw)
  if (!Number.isFinite(value)) return null
  return { value: negative ? -Math.abs(value) : value, label, tail }
}

function cleanName(raw) {
  return raw
    .replace(/^[^A-Za-z0-9/]+/, '') // OCR junk at the start
    .replace(/^(?:[A-Za-z]{1,2}\s+\d{4,}|\d{5,})\s+/, '') // "E 1199652 BUTER CROISS": tax flag + item number
    .replace(/^[A-Z]\s+(?=\d)/, '') // "E 3 WHOLE MILK": just the flag
    .replace(new RegExp(`\\s+${CODE.source}(\\s+\\S{1,4})?\\s*$`), '') // UPC at the end (+ OCR junk)
    .replace(/[|_~=*#]+/g, ' ')
    .replace(/[.\s:$€£-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/**
 * How trustworthy a parse is, using the receipt's own subtotal as a checksum.
 * 3 = items add up exactly, 2 = add up but one price was filled in,
 * 1.5–1.99 = don't add up (higher = closer to the subtotal), 1–1.4 = no subtotal
 * to check against (more items = higher), 0 = nothing found.
 */
export function receiptScore(result) {
  if (!result.items.length) return 0
  const cents = (n) => Math.round(n * 100)
  const items = result.items.reduce((a, it) => a + cents(it.price), 0)
  const target = result.subtotal != null ? cents(result.subtotal) : result.total != null ? cents(result.total - result.tax - result.tip) : null
  if (target == null) return 1 + Math.min(0.4, result.items.length / 250)
  if (items !== target) return 1.5 + 0.49 * Math.max(0, 1 - Math.abs(items - target) / Math.max(1, Math.abs(target)))
  return result.items.some((it) => it.guessed) ? 2 : 3
}

/**
 * @param {string} text OCR output
 * @returns {{ items: {name: string, price: number, qty: number, guessed?: boolean}[], subtotal: number|null, tax: number, tip: number, total: number|null, warnings: string[] }}
 */
export function parseReceiptText(text) {
  const strict = parse(text, false)
  if (receiptScore(strict) >= 3) return strict
  // Didn't add up: maybe OCR dropped a decimal point ("5 99"). Use that reading only if it adds up.
  const loose = parse(text, true)
  return receiptScore(loose) >= 2 && receiptScore(loose) > receiptScore(strict) ? loose : strict
}

function parse(text, loose) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const isTotalsLine = (l) => SUBTOTAL.test(l) || TAX.test(l) || TOTAL.test(l)
  const prices = lines.map((l) => findPrice(l) || (loose || isTotalsLine(l) ? findPrice(l, true) : null))

  const items = []
  let subtotal = null
  let total = null
  let tax = 0
  let tip = 0

  // A line with a name but no price, e.g. "0980202624 MMPLAINYOGR" before "2 AT 1 FOR 4.87  9.74".
  let pendingName = null
  // Item lines (name + barcode) whose price OCR couldn't read, e.g. "2PK WLN SHLF £93735330463 aa".
  const orphans = []
  // 'items' → 'subtotal' (after a SUBTOTAL line: only discounts and voids still count,
  // e.g. Sam's Club prints voided items between two subtotals) → 'totals'.
  let phase = 'items'
  let afterSubtotal = 0
  let voided = false // the line after "** VOIDED ENTRY **" is a cancelled item with no price
  const labels = []

  const itemLines = new Set()
  for (const [lineNo, line] of lines.entries()) {
    const found = prices[lineNo]
    if (!found) {
      const name = cleanName(line)
      const looksLikeName = /[A-Za-z]{2}/.test(name) && name.length <= 40 && !NOT_AN_ITEM.test(line) && !TOTAL.test(line)
      pendingName = looksLikeName ? name : null
      if (looksLikeName && phase === 'items' && CODE.test(line) && !voided) {
        const orphanName = line.replace(/^\s*\d{5,}\s+/, '').replace(new RegExp(`\\s*${CODE.source}.*$`), '').replace(/[^A-Za-z0-9)]+$/, '').trim()
        if ((orphanName.match(/[A-Za-z]/g) || []).length >= 3) orphans.push({ name: orphanName, at: items.length, lineNo })
      }
      voided = /\bvoid(ed)?\b/i.test(line)
      continue
    }
    voided = false
    const before = pendingName
    pendingName = null
    const { label, tail } = found
    let price = found.value

    if (SUBTOTAL.test(label)) {
      subtotal = price
      afterSubtotal = 0
      phase = 'subtotal'
    } else if (TAX.test(label)) {
      // "HI TAX 4.712% on $0.39": that's the taxable amount, not the tax. Same for
      // "Taxable" lines without a rate (a taxable subtotal).
      const isAmount = !/%/.test(tail) && !/\b(on|of)\s*$/i.test(label) && (!/taxable/i.test(label) || /%/.test(label))
      if (isAmount) tax += price
      phase = 'totals'
    } else if (TIP.test(label)) {
      tip += price
    } else if (TOTAL.test(label)) {
      total = total == null ? price : Math.max(total, price)
      phase = 'totals'
    } else if (phase === 'totals' || (phase === 'subtotal' && price >= 0) || NOT_AN_ITEM.test(label)) {
      // Items always come before the subtotal; anything priced after it is payment info.
      // (Also skips payment lines OCR mangles past the keyword list, like "YISA TEND".)
      continue
    } else {
      let name = cleanName(label)
      let qty = 1
      const units = name.replace(/(^|[\s\d.])[1|I]b(s?)(?=[\s.]|$)/g, '$1lb$2') // OCR reads "lb" as "1b"
      const qtyLine = QTY_MARK.test(units) && !units.replace(QTY_LINE_WORDS, '')
      const q = name.match(/^(\d{1,2})\s*[xX@]?\s+(.+)$/)
      if (qtyLine) {
        const multi = name.match(LEADING_QTY)
        qty = multi ? Number(multi[1]) : 1
        // Costco prints "6 @ 8.99" above the item line that carries the 53.94: not an item itself.
        const next = prices[lineNo + 1]
        const unitOnly = !findPrice(label)
        if (unitOnly && qty > 1 && next && Math.abs(next.value - qty * price) < 0.005) continue
        name = before || 'Item'
        // That name line wasn't missing its price after all.
        if (before && orphans.length && orphans[orphans.length - 1].at === items.length) orphans.pop()
      } else if (q) {
        qty = Number(q[1])
        name = q[2]
      }
      if (!/[A-Za-z]/.test(name)) {
        // Costco: "0000227822 /1239521 3.20-A" is a coupon on item 1239521.
        const ref = price < 0 ? name.match(/\/\s*(\d{4,})/) : null
        const target = ref ? labels.findIndex((l) => l.includes(ref[1])) : -1
        name = target >= 0 ? `${items[target].name} discount` : before || (price < 0 ? 'Discount' : 'Item')
      }
      if (DISCOUNT.test(label)) price = -Math.abs(price)
      if (phase === 'subtotal') afterSubtotal += price
      items.push({ name, price, qty })
      labels.push(label)
      itemLines.add(lineNo)
    }
  }

  const warnings = []
  const round = (n) => Math.round(n * 100) / 100
  // Discounts printed after the subtotal bring it down (unless a second subtotal already did).
  if (subtotal != null && afterSubtotal) subtotal = round(subtotal + afterSubtotal)
  // Tax missing or garbled ("$0.02" read as "30.02"): the total and subtotal say what it was.
  if (subtotal != null && total != null) {
    const implied = round(total - subtotal - tip)
    const plausible = (t) => t >= 0 && t <= subtotal * 0.3 + 0.005
    if (plausible(implied) && (!tax || !plausible(tax))) tax = implied
  }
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
