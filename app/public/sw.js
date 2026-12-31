// Present so the app can be installed. Nothing is cached: what you see always
// comes from the server.
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  const { title = 'Jobs', body = '', url = '/app/?scan' } = event.data?.json() || {};
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/app/icon-192.png', data: { url } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(event.notification.data?.url || '/app/'));
});
