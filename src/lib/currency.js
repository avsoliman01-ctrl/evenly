// Exchange rates: fetched from free, key-less APIs, cached on the device for
// 12 hours, with a built-in approximate table for first launch while offline.
// Each expense stores the rate that was used, so balances never shift later
// and all three phones compute identical numbers.

const CACHE_KEY = 'evenly:fx'
const MAX_AGE_MS = 12 * 60 * 60 * 1000

// Rough USD-based rates, only used until the first successful fetch.
export const FALLBACK_RATES = {
  USD: 1, EUR: 0.86, GBP: 0.76, JPY: 155, CAD: 1.4, AUD: 1.53, MXN: 18.4, CHF: 0.8,
  CNY: 7.1, INR: 88.5, BRL: 5.35, KRW: 1450, SEK: 9.45, NOK: 10.1, DKK: 6.45, NZD: 1.76,
  SGD: 1.3, HKD: 7.78, ZAR: 17.3, AED: 3.6725, SAR: 3.75, EGP: 47.5, TRY: 42.3, PLN: 3.66, THB: 32.4,
}

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    if (v && v.rates && typeof v.rates.USD === 'number') return v
  } catch {
    /* ignore */
  }
  return null
}

let snapshot = (typeof localStorage !== 'undefined' && load()) || {
  base: 'USD',
  rates: FALLBACK_RATES,
  fetchedAt: 0,
  source: 'built-in (approximate)',
}
const listeners = new Set()
let inflight = null

export function getRates() {
  return snapshot
}

export function subscribeRates(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function set(next) {
  snapshot = next
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(next))
  } catch {
    /* storage full or unavailable */
  }
  listeners.forEach((fn) => fn(next))
}

async function fetchJSON(url) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(url, { signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(t)
  }
}

export async function refreshRates({ force = false } = {}) {
  if (!force && Date.now() - snapshot.fetchedAt < MAX_AGE_MS) return snapshot
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return snapshot
  if (inflight) return inflight
  inflight = (async () => {
    try {
      const j = await fetchJSON('https://open.er-api.com/v6/latest/USD')
      if (j.result !== 'success' || !j.rates) throw new Error('bad payload')
      set({ base: 'USD', rates: { ...FALLBACK_RATES, ...j.rates }, fetchedAt: Date.now(), source: 'open.er-api.com' })
    } catch {
      try {
        const j = await fetchJSON('https://api.frankfurter.app/latest?from=USD')
        set({ base: 'USD', rates: { ...FALLBACK_RATES, ...j.rates, USD: 1 }, fetchedAt: Date.now(), source: 'frankfurter.app (ECB)' })
      } catch {
        /* keep the cached snapshot */
      }
    }
    inflight = null
    return snapshot
  })()
  return inflight
}

/** How many `to` units one `from` unit buys. */
export function convertRate(from, to, snap = snapshot) {
  if (from === to) return 1
  const r = snap.rates
  if (!r[from] || !r[to]) return null
  return r[to] / r[from]
}

/** Round a rate to a sensible number of significant digits for display/storage. */
export function tidyRate(rate) {
  if (!rate) return rate
  return Number(rate.toPrecision(8))
}
