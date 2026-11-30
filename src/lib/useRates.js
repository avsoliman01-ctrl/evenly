import { useEffect, useState } from 'react'
import { getRates, refreshRates, subscribeRates } from './currency.js'

/** Current exchange-rate snapshot; refreshes in the background when stale. */
export function useRates() {
  const [rates, setRates] = useState(getRates)
  useEffect(() => {
    const off = subscribeRates(setRates)
    refreshRates()
    return off
  }, [])
  return rates
}
