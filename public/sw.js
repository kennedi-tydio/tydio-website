self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let data = { title: 'Tydio', body: '', url: '/' }
  try {
    data = event.data.json()
  } catch {
    // Non-JSON payload — fall back to the defaults above.
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'Tydio', {
      body: data.body,
      icon: '/icons/icon-192x192.png',
      data: { url: data.url || '/', trackUrl: data.trackUrl || null },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url || '/'
  const trackUrl = event.notification.data?.trackUrl
  // Counts the tap (booking recovery reminders); never holds up opening the app.
  const track = trackUrl ? fetch(trackUrl, { method: 'POST', keepalive: true }).catch(() => {}) : Promise.resolve()
  event.waitUntil(Promise.all([self.clients.openWindow(url), track]))
})
