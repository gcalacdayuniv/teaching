import { APP_VERSION } from './version.js';

const CHECK_EVERY_MS = 5 * 60 * 1000;
const RETRY_BUSY_MS = 10 * 1000;

// Keeps an open (or installed) copy of the site current: it compares its own version with the live
// js/version.js and, when they differ, reloads the page. It waits while a sheet or window is open
// so nothing a person is typing is lost.
export const Updater = {
    busyTimer: null,
    checking: false,

    init() {
        const check = () => this.check();
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
        window.addEventListener('focus', check);
        window.addEventListener('online', check);
        window.addEventListener('pageshow', (e) => { if (e.persisted) check(); });
        setInterval(check, CHECK_EVERY_MS);
        setTimeout(check, 3000);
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

    windowOpen() {
        return !!document.querySelector('.fixed.inset-0[id$="Modal"]:not(.hidden)');
    },

    async apply(live) {
        // Never reload more than once per target version within a minute (guards against a CDN lag loop)
        try {
            const last = JSON.parse(sessionStorage.getItem('appUpdateTry') || '{}');
            if (last.v === live && Date.now() - last.t < 60000) return;
        } catch (e) { /* storage unavailable */ }

        if (this.windowOpen()) {
            clearTimeout(this.busyTimer);
            this.busyTimer = setTimeout(() => this.check(), RETRY_BUSY_MS);
            return;
        }

        try { sessionStorage.setItem('appUpdateTry', JSON.stringify({ v: live, t: Date.now() })); } catch (e) { /* ignore */ }
        this.showBanner();
        try {
            const reg = await navigator.serviceWorker?.getRegistration();
            await reg?.update();
        } catch (e) { /* ignore */ }
        setTimeout(() => location.reload(), 900);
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
