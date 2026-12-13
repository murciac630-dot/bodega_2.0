self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetTab = typeof data.tab === 'string' ? data.tab : 'deliveries';
  const targetOrderId = typeof data.orderId === 'string' ? data.orderId : null;
  const targetUrl =
    typeof data.url === 'string' && data.url
      ? data.url
      : targetOrderId
        ? `./?tab=${encodeURIComponent(targetTab)}&orderId=${encodeURIComponent(targetOrderId)}`
        : `./?tab=${encodeURIComponent(targetTab)}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'OPEN_NOTIFICATION_TARGET',
            tab: targetTab,
            orderId: targetOrderId
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
