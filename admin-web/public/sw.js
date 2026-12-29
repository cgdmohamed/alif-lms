/* Admin web push service worker. No secrets or tokens are stored here. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : '' };
  }
  const data = message.data && typeof message.data === 'object' ? message.data : {};
  const route = data.route && typeof data.route === 'object' ? data.route : null;
  const options = {
    body: typeof message.body === 'string' ? message.body : '',
    tag: typeof data.notificationId === 'string' ? data.notificationId : 'alif-notification',
    data: {
      notificationId: typeof data.notificationId === 'string' ? data.notificationId : null,
      route,
    },
  };
  event.waitUntil(
    self.registration.showNotification(typeof message.title === 'string' ? message.title : 'منصة ألف', options),
  );
});

function encodeRoute(route) {
  if (!route) return '';
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(route));
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const route = event.notification.data && event.notification.data.route ? event.notification.data.route : null;
  event.waitUntil(
    (async () => {
      const target = new URL('/admin', self.location.origin);
      const encoded = encodeRoute(route);
      if (encoded) target.searchParams.set('notification', encoded);
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        const url = new URL(client.url);
        if ('focus' in client && url.origin === target.origin &&
            (url.pathname === '/admin' || url.pathname.startsWith('/admin/'))) {
          client.postMessage({ type: 'alif:notification', route });
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(target.toString());
    })(),
  );
});
