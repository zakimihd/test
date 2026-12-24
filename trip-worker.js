// build-standalone.mjs replaces the version with a content hash, moves the modules to a folder named after it
// and fills in the digests, so files of two builds can never be combined.
const version = '192e3a7f636d'
const digests = Object.fromEntries(Object.entries({"trip.html":"sha256-x2zpjXB+tOQ1c8wDieLcYwjDQZx4CfZzTF4Y5bMaJFg=","v-192e3a7f636d/trip-ui.mjs":"sha256-M6cBrK1wJxFdLbFVO+8wseGRn/92xC9wlEdKpsZppWk=","v-192e3a7f636d/trip.mjs":"sha256-4UiWER0DM2zfG2RV2U3a3g9Ec1883/0OyELxte0VgU0=","v-192e3a7f636d/itinerary-validation.mjs":"sha256-RgwRLFol2rJ2y4GLYeHui6bgbFbt5s6DYOs6lZSTsng=","v-192e3a7f636d/weather-status.mjs":"sha256-T8whNIGQRz3IZFbgrBELqhvgx5OMPVa6y73+mSEFZ5Q=","v-192e3a7f636d/itinerary-history.mjs":"sha256-arUA0gcCYFUA6yKFyj6SoDvNWtTfHTsmrDOwyC3j8ac=","v-192e3a7f636d/itinerary-change.mjs":"sha256-bl1uHb5+O0QvcADzm//CB1XlmW+5RVi2ZJr/apFwZdk=","v-192e3a7f636d/proximity-ui.mjs":"sha256-DSN6QaWaPNB3azEeo9g4IosRo1tUZke06XUtG4Xtyg0=","v-192e3a7f636d/proximity.mjs":"sha256-AD58IFTHmEdnSdvvc0SVuQPsXL+c9OxUvZVaCm48M1M=","v-192e3a7f636d/trip-calendar.mjs":"sha256-Lb/J6pdEemsAlB9PcqTBHe6y00Nq4C73jGhPnkidZpI=","v-192e3a7f636d/trip-map.mjs":"sha256-UOKVF72p+NSomOv5R3ws7JhHFJlWucrbGVpK19WaJHU=","v-192e3a7f636d/trip-readonly.mjs":"sha256-Bc1KIsLwpzZ9rh8SM5fBuZkXYat7kd+xR9mXlLAtm5k=","v-192e3a7f636d/meal-guides.mjs":"sha256-h+n7xeB6i3VK+6eV96VNYyV+nmf+Ou6O6tVuNut+hoU=","v-192e3a7f636d/meal-view.mjs":"sha256-cImzNxhUVDGxcfyDVEQAnJzY1HlOq5VDI21lVvIV6go=","v-192e3a7f636d/start-guide.mjs":"sha256-t6Nxz/y1VK4HLTtdtCaYDnDH9fI+rL0arqwCd7C6ukw="})
  .map(([name, digest]) => [new URL(name, self.location.href).href, digest]))
const cachePrefix = 'trip-shell-' + new URL('./', self.location.href).pathname + ' '
const cacheName = cachePrefix + version
const urls = ["trip.html","v-192e3a7f636d/trip-ui.mjs","v-192e3a7f636d/trip.mjs","v-192e3a7f636d/itinerary-validation.mjs","v-192e3a7f636d/weather-status.mjs","v-192e3a7f636d/itinerary-history.mjs","v-192e3a7f636d/itinerary-change.mjs","v-192e3a7f636d/proximity-ui.mjs","v-192e3a7f636d/proximity.mjs","v-192e3a7f636d/trip-calendar.mjs","v-192e3a7f636d/trip-map.mjs","v-192e3a7f636d/trip-readonly.mjs","v-192e3a7f636d/meal-guides.mjs","v-192e3a7f636d/meal-view.mjs","v-192e3a7f636d/start-guide.mjs"]
  .map(name => new URL(name, self.location.href).href)
// Past the browser's own HTTP cache, which may still hold files of the previous build.
const fresh = url => new Request(url, { cache:'reload', integrity:digests[url] ?? '' })
async function missingFiles(cache) {
  const entries = await Promise.all(urls.map(url => cache.match(url)))
  return urls.filter((_, i) => !usableShellResponse(entries[i], urls[i]))
}
function usableShellResponse(response, url) {
  if (!response?.ok || response.status !== 200 || !response.body) return false
  const mime = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
  // A cached HTML login/error response must never count as a saved JS module.
  return url === urls[0] || mime !== 'text/html'
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls.map(fresh))))
})
self.addEventListener('activate', event => event.waitUntil((async () => {
  try {
    // Runs only once no page uses the previous build any more.
    const old = (await caches.keys()).filter(name => name.startsWith(cachePrefix) && name !== cacheName)
    await Promise.all(old.map(name => caches.delete(name)))
  } catch {
    // Leftover files are harmless: each build reads its own cache only.
  }
  await self.clients.claim()
})()))
self.addEventListener('message', event => {
  if (event.data?.type !== 'TRIP_OFFLINE_CHECK' || !event.ports[0]) return
  const reply = event.ports[0]
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(cacheName)
      const absent = await missingFiles(cache)
      if (absent.length && event.data.repair === true) await cache.addAll(absent.map(fresh))
      reply.postMessage({ ready: (await missingFiles(cache)).length === 0 })
    } catch {
      reply.postMessage({ ready: false })
    }
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  // A bookmarked itinerary may carry a query. Only the static document is
  // independent of those parameters. Keep module and other request keys exact.
  let key = request
  if (request.mode === 'navigate') {
    const page = new URL(request.url)
    page.search = ''
    page.hash = ""
    if (page.href === urls[0]) key = page.href
    else return
  } else if (!urls.includes(request.url)) return
  event.respondWith((async () => {
    let cached
    try {
      const cache = await caches.open(cacheName)
      // A page whose modules are not all saved would break or need files of another build.
      if (request.mode !== 'navigate' || !(await missingFiles(cache)).length) cached = await cache.match(key)
    } catch {
      // Cache storage may be unavailable; an online request can still succeed.
    }
    if (usableShellResponse(cached, key.url ?? key)) return cached
    try {
      // Refresh remains explicit: do not persist unverified network responses.
      return await fetch(event.request, request.mode === 'navigate' ? { cache:'no-cache' } : undefined)
    } catch {
      const message = request.mode === 'navigate'
        ? '圏外で保存した旅行画面を開けません。通信できる場所でオフライン保存を更新してください。'
        : '圏外で保存済みファイルを開けません。'
      return new Response(message, { status: 503, headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store'
      } })
    }
  })())
})
