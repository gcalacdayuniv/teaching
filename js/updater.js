import { APP_VERSION } from './version.js';

const CHECK_EVERY_MS = 5 * 60 * 1000;
const RETRY_BUSY_MS = 10 * 1000;

// Keeps an open (or installed) copy of the site current: it compares its own version with the live
// js/version.js and, when they differ, reloads the page. It waits while a sheet or window is open
// so nothing a person is typing is lost.
export const Updater = {
    busyTimer: null,
    waitingSince: 0,
    checking: false,

    init() {
        const check = () => this.check();
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
        window.addEventListener('focus', check);
        window.addEventListener('online', check);
        window.addEventListener('pageshow', (e) => { if (e.persisted) check(); });
        setInterval(check, CHECK_EVERY_MS);
        setTimeout(check, 3000);
        window.__appVersion = APP_VERSION;
    },

    async liveVersion() {
        const res = await fetch(`./js/version.js?_=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return null;
        const m = (await res.text()).match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
        return m ? m[1] : null;
    },

    async check() {
        if (this.checking || !navigator.onLine) return;
        this.checking = true;
        try {
            const live = await this.liveVersion();
            if (live && live !== APP_VERSION) this.apply(live);
        } catch (e) { /* offline or blocked: try again next time */ }
        finally { this.checking = false; }
    },

    // A window counts as open only when it is really on screen (a window hidden by style, not by the
    // `hidden` class, must not hold an update back forever).
    windowOpen() {
        return [...document.querySelectorAll('.fixed.inset-0[id$="Modal"]:not(.hidden)')].some(el => {
            const cs = getComputedStyle(el);
            return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getClientRects().length > 0;
        });
    },

    // Used by Profile > Check for updates: reports what it found
    async manualCheck() {
        if (!navigator.onLine) return { state: 'offline', current: APP_VERSION };
        try {
            const live = await this.liveVersion();
            if (!live) return { state: 'error', current: APP_VERSION };
            if (live === APP_VERSION) return { state: 'latest', current: APP_VERSION, live };
            try { sessionStorage.removeItem('appUpdateTry'); } catch (e) { /* ignore */ }
            this.apply(live, true);
            return { state: 'updating', current: APP_VERSION, live };
        } catch (e) { return { state: 'error', current: APP_VERSION }; }
    },

    async apply(live, manual = false) {
        // Never reload more than once per target version within a minute (guards against a CDN lag loop)
        try {
            const last = JSON.parse(sessionStorage.getItem('appUpdateTry') || '{}');
            if (last.v === live && Date.now() - last.t < 60000) return;
        } catch (e) { /* storage unavailable */ }

        if (this.windowOpen()) {
            clearTimeout(this.busyTimer);
            this.busyTimer = setTimeout(() => this.check(), RETRY_BUSY_MS);
            // Waiting for a window to close: say so, and offer to update right away
            this.waitingSince = this.waitingSince || Date.now();
            if (manual || Date.now() - this.waitingSince > 45000) this.showReadyPill(live);
            return;
        }
        this.waitingSince = 0;

        try { sessionStorage.setItem('appUpdateTry', JSON.stringify({ v: live, t: Date.now() })); } catch (e) { /* ignore */ }
        this.showBanner();
        try {
            const reg = await navigator.serviceWorker?.getRegistration();
            await reg?.update();
        } catch (e) { /* ignore */ }
        try { await Promise.all((await caches.keys()).map(k => caches.delete(k))); } catch (e) { /* ignore */ }
        setTimeout(() => {
            // Navigate to a fresh URL so the page itself is re-fetched from the server
            const u = new URL(location.href);
            u.searchParams.set('v', live);
            location.replace(u.toString());
        }, 900);
    },

    showReadyPill(live) {
        if (document.getElementById('appUpdateReady')) return;
        document.body.insertAdjacentHTML('beforeend', `
            <button id="appUpdateReady" type="button" class="fixed top-3 inset-x-3 z-[500] mx-auto max-w-sm bg-blue-600 text-white text-sm font-semibold px-4 py-2.5 rounded-full shadow-xl flex items-center justify-center gap-2"><i class="fas fa-rotate"></i> Update ready · tap to refresh</button>`);
        document.getElementById('appUpdateReady').addEventListener('click', () => {
            document.getElementById('appUpdateReady')?.remove();
            document.querySelectorAll('.fixed.inset-0[id$="Modal"]').forEach(el => el.classList.add('hidden'));
            this.apply(live, true);
        });
    },

    showBanner() {
        if (document.getElementById('appUpdateBanner')) return;
        document.body.insertAdjacentHTML('beforeend', `
            <div id="appUpdateBanner" role="status" class="fixed top-3 inset-x-3 z-[500] flex justify-center pointer-events-none">
                <div class="bg-slate-900 text-white text-sm font-semibold px-4 py-2.5 rounded-full shadow-xl flex items-center gap-2">
                    <i class="fas fa-rotate fa-spin"></i> New version found. Updating…
                </div>
            </div>`);
    }
};
