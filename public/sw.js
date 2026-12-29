const cacheName = 'quantdeck-v5'
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(cacheName)
      .then((c) =>
        c.addAll(['/', '/mark.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest']),
      )
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('quantdeck-') && k !== cacheName).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (url.origin !== location.origin || e.request.method !== 'GET' || url.pathname.startsWith('/api/'))
    return
  e.respondWith(
    (async () => {
      try {
        const r = await fetch(e.request)
        if (r.ok) {
          const c = await caches.open(cacheName)
          await c.put(e.request, r.clone())
        }
        return r
      } catch {
        return (await caches.match(e.request)) || (e.request.mode === 'navigate' && (await caches.match('/'))) || Response.error()
      }
    })(),
  )
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.openWindow('/#alerts'))
})
