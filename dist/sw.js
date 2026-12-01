// 🔔 Radar Loyalty Engine — Web Push & Background Notification Service Worker
const CACHE_NAME = 'radar-sw-v2';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    clients.claim().then(() => {
      console.log('[Radar SW] Service Worker active and controlling clients');
    })
  );
});

// Required by Android Chrome WebAPK installability check (network pass-through for navigations)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request));
});

// Handle Push Events (when browser/screen is closed)
self.addEventListener('push', (event) => {
  let data = {
    title: 'إشعار جديد 🔔',
    body: 'لديك رسالة وتنبيه جديد في محفظتك',
    icon: '/icon-192.png',
    badge: '/favicon-32.png',
    tag: 'loyalty-notification',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    } catch (e) {
      data.body = event.data.text() || data.body;
    }
  }

  const options = {
    body: data.body,
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/favicon-32.png',
    vibrate: [200, 100, 200, 100, 200],
    tag: data.tag || 'radar-alert',
    renotify: true,
    data: {
      url: data.url || '/',
      dateOfArrival: Date.now(),
    },
    actions: [
      { action: 'open', title: 'عرض الآن 👁️' },
      { action: 'close', title: 'إغلاق ✕' },
    ],
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

// Handle Notification Click (opens portal or focuses open tab)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'close') {
    return;
  }

  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

// Handle In-App / Background Messages from Window Clients
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SHOW_NOTIFICATION') {
    const data = event.data.payload || {};
    const title = data.title || 'إشعار جديد 🔔';
    const options = {
      body: data.body || '',
      icon: data.icon || '/icon-192.png',
      badge: data.badge || '/favicon-32.png',
      vibrate: data.vibrate || [400, 200, 400, 200, 800],
      tag: data.tag || 'radar-alert',
      renotify: true,
      requireInteraction: data.requireInteraction !== undefined ? data.requireInteraction : true,
      data: {
        url: data.url || '/',
        dateOfArrival: Date.now(),
      },
      actions: [
        { action: 'open', title: 'عرض الآن 👁️' },
        { action: 'close', title: 'إغلاق ✕' },
      ],
    };

    event.waitUntil(self.registration.showNotification(title, options));
  }
});

