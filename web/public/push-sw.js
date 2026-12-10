// Push notifications, loaded into the generated service worker (workbox.importScripts in
// vite.config.ts). The API sends { title, body, tag, data: { url } } (src/notifications/push-sender.ts).

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'ImmoBoost', {
      body: message.body || '',
      // One notification per tag: a newer one replaces the older, and still buzzes.
      tag: message.tag,
      renotify: Boolean(message.tag),
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: message.data || {},
    }),
  );
});

// Opens the app on the notification's page, in a window that is already open if there is one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        if (open.url !== url && 'navigate' in open) await open.navigate(url).catch(() => undefined);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
