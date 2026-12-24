const CACHE_NAME = 'portal-cache-v2';
const API_BASE = 'https://teachapi.plv.workers.dev';

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        // Drop caches from older versions of this worker
        for (const k of await caches.keys()) if (k !== CACHE_NAME) await caches.delete(k);
        await self.clients.claim();
    })());
});

// Network first, so updates always win; every good response is kept so the app can still open with no signal.
self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET' || !/^https?:/.test(req.url) || req.url.startsWith(API_BASE)) return; // API calls are never cached here
    event.respondWith((async () => {
        try {
            const res = await fetch(req);
            if (res && (res.ok || res.type === 'opaque')) {
                const copy = res.clone();
                caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
        } catch (err) {
            const hit = await caches.match(req);
            if (hit) return hit;
            if (req.mode === 'navigate') {
                const shell = (await caches.match('/')) || (await caches.match('/index.html')) || (await caches.match(req, { ignoreSearch: true }));
                if (shell) return shell;
            }
            return Response.error();
        }
    })());
});

// Push reminders arrive with no payload; ask the API what is waiting for this device.
// A notification is always shown (iOS and Chrome both require it), with generic text if the API is unreachable.
self.addEventListener('push', (event) => {
    event.waitUntil((async () => {
        let title = 'My Finances';
        let body = 'Open the app to review your bills and loans.';
        let url = '/#/finance';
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
                    if (typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//')) url = data.url;
                }
            }
        } catch (e) { /* keep the fallback text */ }
        await self.registration.showNotification(title, {
            body,
            tag: 'mf-daily',
            renotify: true,
            icon: 'https://cdn-icons-png.flaticon.com/512/3135/3135679.png',
            data: { url }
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
