/* Evenly service worker
 *
 * - App shell (index.html, manifest, icons) is precached on install.
 * - Navigations: network first, falling back to the cached shell when offline,
 *   so a fresh deploy is picked up as soon as the phone is online.
 * - Hashed build assets (/assets/*): cache first (they never change).
 * - OCR engine + language data from the CDN: cache first, so receipt scanning
 *   works offline after the first scan.
 * - Supabase and exchange-rate APIs are never cached here (the app keeps its
 *   own data cache in localStorage).
 *
 * Bump VERSION to force every installed copy to drop its caches.
 */
const VERSION = 'v1'
const SHELL_CACHE = `evenly-shell-${VERSION}`
const ASSET_CACHE = `evenly-assets-${VERSION}`
const CDN_CACHE = `evenly-cdn-${VERSION}`
const SHELL = ['./', './index.html', './manifest.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png']
const CDN_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'tessdata.projectnaptha.com']
const MAX_ASSETS = 80

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, ASSET_CACHE, CDN_CACHE])
      for (const key of await caches.keys()) if (key.startsWith('evenly-') && !keep.has(key)) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok || res.type === 'opaque') {
    cache.put(request, res.clone())
    if (cacheName === ASSET_CACHE) trim(ASSET_CACHE, MAX_ASSETS)
  }
  return res
}

async function networkFirstShell(request) {
  const cache = await caches.open(SHELL_CACHE)
  try {
    const res = await fetch(request)
    if (res.ok) cache.put('./index.html', res.clone())
    return res
  } catch {
    return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error()
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL_CACHE)
  const hit = await cache.match(request)
  const net = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone())
      return res
    })
    .catch(() => hit)
  return hit || net
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)

  if (url.origin !== self.location.origin) {
    if (CDN_HOSTS.includes(url.hostname)) event.respondWith(cacheFirst(request, CDN_CACHE))
    return // Supabase, exchange rates, etc. go straight to the network.
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request))
    return
  }
  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE))
    return
  }
  event.respondWith(staleWhileRevalidate(request))
})
