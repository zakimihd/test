// build-standalone.mjs replaces the version with a content hash, moves the modules to a folder named after it
// and fills in the digests, so files of two builds can never be combined.
const version = 'f19756ad6b74'
const digests = Object.fromEntries(Object.entries({"trip.html":"sha256-1bQ6b5rpFWxxnfcGiAr2DB1RN1ureJcU2xL2SDOHfMg=","v-f19756ad6b74/trip-ui.mjs":"sha256-WXSXh7of2t4BQYKBAkaQSjtZaatExMRnYK2Dr2Bay1Y=","v-f19756ad6b74/trip.mjs":"sha256-XtLbuj370DQN4C0EM6hb4TieZRrE2VvAvLT9uKcEUnw=","v-f19756ad6b74/itinerary-validation.mjs":"sha256-RWlVfNghRnRs1tWkM8404aSzagIKyaqzpyUQe0YhVbI=","v-f19756ad6b74/weather-status.mjs":"sha256-T8whNIGQRz3IZFbgrBELqhvgx5OMPVa6y73+mSEFZ5Q=","v-f19756ad6b74/itinerary-history.mjs":"sha256-arUA0gcCYFUA6yKFyj6SoDvNWtTfHTsmrDOwyC3j8ac=","v-f19756ad6b74/itinerary-change.mjs":"sha256-bl1uHb5+O0QvcADzm//CB1XlmW+5RVi2ZJr/apFwZdk=","v-f19756ad6b74/proximity-ui.mjs":"sha256-DSN6QaWaPNB3azEeo9g4IosRo1tUZke06XUtG4Xtyg0=","v-f19756ad6b74/proximity.mjs":"sha256-AD58IFTHmEdnSdvvc0SVuQPsXL+c9OxUvZVaCm48M1M=","v-f19756ad6b74/trip-calendar.mjs":"sha256-Lb/J6pdEemsAlB9PcqTBHe6y00Nq4C73jGhPnkidZpI=","v-f19756ad6b74/trip-map.mjs":"sha256-UOKVF72p+NSomOv5R3ws7JhHFJlWucrbGVpK19WaJHU=","v-f19756ad6b74/trip-readonly.mjs":"sha256-912TGY9M2zxeOxMp3qVflXL31hwU3fCff185ulGGmYY=","v-f19756ad6b74/meal-guides.mjs":"sha256-h+n7xeB6i3VK+6eV96VNYyV+nmf+Ou6O6tVuNut+hoU=","v-f19756ad6b74/meal-view.mjs":"sha256-cImzNxhUVDGxcfyDVEQAnJzY1HlOq5VDI21lVvIV6go="})
  .map(([name, digest]) => [new URL(name, self.location.href).href, digest]))
const cachePrefix = 'trip-shell-' + new URL('./', self.location.href).pathname + ' '
const cacheName = cachePrefix + version
const urls = ["trip.html","v-f19756ad6b74/trip-ui.mjs","v-f19756ad6b74/trip.mjs","v-f19756ad6b74/itinerary-validation.mjs","v-f19756ad6b74/weather-status.mjs","v-f19756ad6b74/itinerary-history.mjs","v-f19756ad6b74/itinerary-change.mjs","v-f19756ad6b74/proximity-ui.mjs","v-f19756ad6b74/proximity.mjs","v-f19756ad6b74/trip-calendar.mjs","v-f19756ad6b74/trip-map.mjs","v-f19756ad6b74/trip-readonly.mjs","v-f19756ad6b74/meal-guides.mjs","v-f19756ad6b74/meal-view.mjs"]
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
