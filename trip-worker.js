const cacheName = 'trip-shell-v26'
const urls = ['trip.html','trip-ui.mjs','trip.mjs','itinerary-validation.mjs','weather-status.mjs',
  'itinerary-history.mjs','itinerary-change.mjs','proximity-ui.mjs','proximity.mjs','trip-calendar.mjs','trip-map.mjs','trip-readonly.mjs','meal-guides.mjs','meal-view.mjs']
  .map(name => new URL(name, self.location.href).href)
function usableShellResponse(response, url) {
  if (!response?.ok || response.status !== 200 || !response.body) return false
  const mime = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
  // A cached HTML login/error response must never count as a saved JS module.
  return url === urls[0] || mime !== 'text/html'
}
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(urls)))
})
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('message', event => {
  if (event.data?.type !== 'TRIP_OFFLINE_CHECK' || !event.ports[0]) return
  const reply = event.ports[0]
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(cacheName)
      async function missing() {
        const entries = await Promise.all(urls.map(url => cache.match(url)))
        return urls.filter((_, i) => !usableShellResponse(entries[i], urls[i]))
      }
      const absent = await missing()
      if (absent.length && event.data.repair === true) await cache.addAll(absent)
      reply.postMessage({ ready: (await missing()).length === 0 })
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
      cached = await (await caches.open(cacheName)).match(key)
    } catch {
      // Cache storage may be unavailable; an online request can still succeed.
    }
    if (usableShellResponse(cached, key.url ?? key)) return cached
    try {
      // Refresh remains explicit: do not persist unverified network responses.
      return await fetch(event.request)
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
