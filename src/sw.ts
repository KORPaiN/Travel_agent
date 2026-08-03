/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { StaleWhileRevalidate } from 'workbox-strategies'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<{ url: string; revision?: string }> }

self.skipWaiting()
clientsClaim()
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/TravelAgent/'),
  new StaleWhileRevalidate({ cacheName: 'travelagent-app-shell' }),
)

self.addEventListener('push', (event) => {
  let payload: { title?: string; body?: string; tag?: string; url?: string } = {}
  try { payload = event.data?.json() ?? {} } catch { payload = { body: event.data?.text() } }
  const url = payload.url || self.registration.scope
  event.waitUntil(self.registration.showNotification(payload.title || '여행 에이전트', {
    body: payload.body || '항공편 정보가 변경되었습니다.',
    icon: `${self.registration.scope}icon.svg`, badge: `${self.registration.scope}icon.svg`,
    tag: payload.tag || 'flight-status', data: { url },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || self.registration.scope, self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin) as WindowClient | undefined
    if (existing) { await existing.navigate(target); return existing.focus() }
    return self.clients.openWindow(target)
  })())
})
