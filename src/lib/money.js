// Money helpers. All arithmetic that must add up exactly is done in integer
// "minor units" (cents, or whole yen for zero-decimal currencies).

export const CURRENCIES = [
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', decimals: 0 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', decimals: 2 },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', decimals: 2 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2 },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2 },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', decimals: 0 },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', decimals: 2 },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', decimals: 2 },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr', decimals: 2 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', decimals: 2 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2 },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', decimals: 2 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', decimals: 2 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', decimals: 2 },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', decimals: 2 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', decimals: 2 },
  { code: 'PLN', name: 'Polish Złoty', symbol: 'zł', decimals: 2 },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', decimals: 2 },
]

const BY_CODE = Object.fromEntries(CURRENCIES.map((c) => [c.code, c]))

export function currencyInfo(code) {
  return BY_CODE[code] || { code, name: code, symbol: code, decimals: 2 }
}

export function decimals(code) {
  return currencyInfo(code).decimals
}

/** 12.345 USD -> 1235 (rounded half away from zero). */
export function toMinor(amount, code = 'USD') {
  const n = Number(amount)
  if (!Number.isFinite(n)) return 0
  const f = 10 ** decimals(code)
  // toFixed(6) strips binary noise such as 1.005 * 100 = 100.49999999.
  const scaled = Number((Math.abs(n) * f).toFixed(6))
  return Math.sign(n) * Math.round(scaled)
}

export function fromMinor(minor, code = 'USD') {
  return minor / 10 ** decimals(code)
}

/** Minor units -> text for an input box, e.g. 173060 -> "1730.60". */
export function minorToInput(minor, code = 'USD') {
  return (minor / 10 ** decimals(code)).toFixed(decimals(code))
}

export function roundMoney(amount, code = 'USD') {
  return fromMinor(toMinor(amount, code), code)
}

/**
 * Split `total` minor units across `weights` with the largest-remainder
 * method, so the parts always add up exactly to `total`.
 * Ties go to the earliest index, which keeps results deterministic.
 */
export function allocate(total, weights) {
  const n = weights.length
  if (n === 0) return []
  const w = weights.map((x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0))
  const sum = w.reduce((a, b) => a + b, 0)
  if (sum === 0) return w.map(() => 0)
  const sign = total < 0 ? -1 : 1
  const abs = Math.abs(total)
  const raw = w.map((x) => (abs * x) / sum)
  const base = raw.map((x) => Math.floor(x + 1e-9))
  let rest = abs - base.reduce((a, b) => a + b, 0)
  const order = raw
    .map((x, i) => ({ i, frac: x - Math.floor(x + 1e-9) }))
    .filter((o) => w[o.i] > 0)
    .sort((a, b) => b.frac - a.frac || a.i - b.i)
  for (let k = 0; rest > 0 && order.length; k = (k + 1) % order.length) {
    base[order[k].i] += 1
    rest -= 1
  }
  return base.map((x) => x * sign)
}

/** Accepts "1,234.50", "1234,5", "$12" etc. Returns NaN when it can't parse. */
export function parseAmount(input) {
  if (typeof input === 'number') return input
  if (input == null) return NaN
  let s = String(input).trim().replace(/[^\d.,-]/g, '')
  if (!s) return NaN
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > -1 && lastDot > -1) {
    // Whichever separator comes last is the decimal separator.
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (lastComma > -1) {
    if (/^-?\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, '') // 1,234 or 1,234,567
    else if (s.indexOf(',') === lastComma) s = s.replace(',', '.') // 12,50
    else return NaN
  } else if ((s.match(/\./g) || []).length > 1) {
    if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '') // 1.234.567
    else return NaN
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

const fmtCache = new Map()
function formatter(code, opts = {}) {
  const key = code + JSON.stringify(opts)
  if (!fmtCache.has(key)) {
    try {
      fmtCache.set(
        key,
        new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: code,
          minimumFractionDigits: opts.compact ? 0 : decimals(code),
          maximumFractionDigits: opts.compact ? 0 : decimals(code),
        }),
      )
    } catch {
      fmtCache.set(key, { format: (n) => `${code} ${n.toFixed(decimals(code))}` })
    }
  }
  return fmtCache.get(key)
}

/** Format a major-unit amount, e.g. formatMoney(12.5, 'USD') -> "$12.50". */
export function formatMoney(amount, code = 'USD', opts = {}) {
  const n = Number(amount) || 0
  const out = formatter(code, opts).format(opts.abs ? Math.abs(n) : n)
  return opts.sign && n > 0 ? `+${out}` : out
}

/** Format integer minor units. */
export function formatMinor(minor, code = 'USD', opts = {}) {
  return formatMoney(fromMinor(minor, code), code, opts)
}

/** Treat anything under half a minor unit as zero. */
export function isZeroMinor(minor) {
  return Math.abs(minor) < 1
}
