// Device-level preferences (not synced): theme and display currency.
import { useEffect, useState } from 'react'

const KEY = 'evenly:prefs'
const defaults = {
  theme: 'system', // 'system' | 'light' | 'dark'
  displayCurrency: import.meta.env?.VITE_DEFAULT_CURRENCY || 'USD',
}

let prefs = { ...defaults, ...safeRead() }
const listeners = new Set()

function safeRead() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {}
  } catch {
    return {}
  }
}

export function getPrefs() {
  return prefs
}

export function setPrefs(patch) {
  prefs = { ...prefs, ...patch }
  localStorage.setItem(KEY, JSON.stringify(prefs))
  listeners.forEach((fn) => fn(prefs))
  applyTheme()
}

export function usePrefs() {
  const [p, setP] = useState(prefs)
  useEffect(() => {
    listeners.add(setP)
    return () => listeners.delete(setP)
  }, [])
  return [p, setPrefs]
}

const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null

export function isDark() {
  return prefs.theme === 'dark' || (prefs.theme === 'system' && !!media?.matches)
}

export function applyTheme() {
  const dark = isDark()
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#09090b' : '#ffffff'))
}

media?.addEventListener?.('change', () => {
  applyTheme()
  listeners.forEach((fn) => fn({ ...prefs }))
})
