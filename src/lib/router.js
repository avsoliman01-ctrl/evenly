// Minimal hash router: #/groups, #/group/<id>, #/expense/<id>?x=y ...
// Hash routing needs no server config, so it works on GitHub Pages.
import { useEffect, useState } from 'react'

const NAV_EVENT = 'evenly:navigate'

export function parseHash(hash = window.location.hash) {
  const h = hash.replace(/^#\/?/, '')
  const [path, qs] = h.split('?')
  return { path: '/' + path, parts: path.split('/').filter(Boolean), query: Object.fromEntries(new URLSearchParams(qs || '')) }
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseHash())
  useEffect(() => {
    const update = () => setRoute(parseHash())
    window.addEventListener('popstate', update)
    window.addEventListener('hashchange', update)
    window.addEventListener(NAV_EVENT, update)
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener('hashchange', update)
      window.removeEventListener(NAV_EVENT, update)
    }
  }, [])
  return route
}

export function navigate(path, { replace = false } = {}) {
  const url = '#' + (path.startsWith('/') ? path : '/' + path)
  if (url === window.location.hash) return
  const idx = (window.history.state?.idx || 0) + (replace ? 0 : 1)
  if (replace) window.history.replaceState({ idx }, '', url)
  else window.history.pushState({ idx }, '', url)
  window.dispatchEvent(new Event(NAV_EVENT))
}

/** Go back if we navigated here inside the app, otherwise go to `fallback`. */
export function goBack(fallback = '/groups') {
  if ((window.history.state?.idx || 0) > 0) window.history.back()
  else navigate(fallback, { replace: true })
}
