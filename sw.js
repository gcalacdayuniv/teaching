const CACHE_NAME = 'portal-cache-v1';
const API_BASE = 'https://teachapi.plv.workers.dev';

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
    // A fetch handler is the absolute minimum requirement to satisfy Chrome/Android installability criteria
    event.respondWith(
        fetch(event.request).catch(() => caches.match(event.request))
    );
});

// Push reminders arrive with no payload; ask the API what is waiting for this device.
// A notification is always shown (iOS and Chrome both require it), with generic text if the API is unreachable.
self.addEventListener('push', (event) => {
    event.waitUntil((async () => {
        let title = 'My Finances';
        let body = 'Open the app to review your bills and loans.';
        try {
            const sub = await self.registration.pushManager.getSubscription();
            if (sub) {
                const res = await fetch(`${API_BASE}/api/action`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'get_push_summary', endpoint: sub.endpoint })
                });
                const data = await res.json();
                if (data && data.status === 'success') {
                    title = data.title || title;
                    body = data.body || body;
                }
            }
        } catch (e) { /* keep the fallback text */ }
        await self.registration.showNotification(title, {
            body,
            tag: 'mf-daily',
            renotify: true,
            icon: 'https://cdn-icons-png.flaticon.com/512/3135/3135679.png',
            data: { url: '/#/finance' }
        });
    })());
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const target = (event.notification.data && event.notification.data.url) || '/#/finance';
    event.waitUntil((async () => {
        const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of all) {
            if ('focus' in c) {
                try { if ('navigate' in c) await c.navigate(target); } catch (e) { /* ignore */ }
                return c.focus();
            }
        }
        return self.clients.openWindow(target);
    })());
});
