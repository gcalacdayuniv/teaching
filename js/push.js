import { CONFIG, State, API } from './globals.js';

// Push alerts (bills to confirm, loans due), sent once each when detected. See worker/worker.js "Web Push".
// Installed app: switched on by default (unless the user turned it off or the phone blocks it).
const OFF_KEY = 'mf_push_off';
const store = {
    get: () => { try { return localStorage.getItem(OFF_KEY) === '1'; } catch (e) { return false; } },
    set: (on) => { try { on ? localStorage.setItem(OFF_KEY, '1') : localStorage.removeItem(OFF_KEY); } catch (e) { /* ignore */ } }
};
const urlB64ToBytes = (s) => {
    const pad = '='.repeat((4 - (s.length % 4)) % 4);
    return Uint8Array.from(atob((s + pad).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
};

export const PushManagerUI = {
    supported() {
        return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    },
    isIos() {
        return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    },
    isStandalone() {
        return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
    },
    async getSub() {
        if (!this.supported()) return null;
        const reg = await navigator.serviceWorker.ready;
        return reg.pushManager.getSubscription();
    },

    async enable() {
        store.set(false);
        const reg = await navigator.serviceWorker.ready;
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Notifications are blocked. Allow them in the browser or phone settings.');
        const keyRes = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_push_key' });
        if (keyRes.status !== 'success') throw new Error(keyRes.message || 'Could not get the push key.');
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(keyRes.key) });
        const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_push_subscription', subscription: sub.toJSON() });
        if (res.status !== 'success') throw new Error(res.message || 'Could not save the subscription.');
    },

    async disable() {
        store.set(true);
        const sub = await this.getSub();
        if (!sub) return;
        try { await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'remove_push_subscription', endpoint: sub.endpoint }); } catch (e) { /* still unsubscribe locally */ }
        await sub.unsubscribe();
    },

    async test() {
        const sub = await this.getSub();
        if (!sub) throw new Error('Turn notifications on first.');
        const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'push_test', endpoint: sub.endpoint });
        if (res.status !== 'success') throw new Error(res.message || 'Test failed.');
    },

    async refresh() {
        const btn = document.getElementById('pushToggleBtn');
        const hint = document.getElementById('pushHint');
        const test = document.getElementById('pushTestBtn');
        if (!btn || !hint) return;
        if (!this.supported()) {
            btn.disabled = true;
            btn.textContent = 'Not available';
            hint.textContent = this.isIos() && !this.isStandalone()
                ? 'On iPhone/iPad: Share → Add to Home Screen, then open the app from there.'
                : 'This browser does not support push notifications.';
            return;
        }
        let on = false;
        try { on = !!(await this.getSub()) && Notification.permission === 'granted'; } catch (e) { /* treat as off */ }
        btn.disabled = false;
        btn.textContent = on ? 'On' : 'Off';
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.className = 'shrink-0 text-xs font-bold px-3 py-1 rounded-full ' + (on ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600');
        if (test) test.style.display = on ? '' : 'none';
        hint.textContent = Notification.permission === 'denied'
            ? 'Blocked in settings. Allow notifications for this app, then try again.'
            : 'Alerts when a bill needs confirming or a loan is due. Quiet 10 PM to 7 AM.';
    },

    // Default-on for the installed app. A phone only allows the permission prompt after a tap (iOS always), so the
    // first tap anywhere asks once; if permission was already granted it just (re)links this device to the account.
    _auto: false,
    async autoEnable() {
        if (this._auto || !this.supported() || !State.currentUser || store.get()) return;
        if (!this.isStandalone() || Notification.permission === 'denied') return;
        this._auto = true;
        try {
            if (Notification.permission === 'granted') {
                const sub = await this.getSub();
                if (sub) await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_push_subscription', subscription: sub.toJSON() });
                else await this.enable();
            } else {
                await this.enable();
            }
        } catch (e) { /* user can still switch it on in Profile */ }
        this.refresh();
    },

    init() {
        const tryAuto = () => { if (!this._auto) this.autoEnable(); };
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') setTimeout(tryAuto, 1500);
        ['pointerup', 'keydown'].forEach(ev => document.addEventListener(ev, tryAuto, { passive: true }));
        const btn = document.getElementById('pushToggleBtn');
        if (!btn) return;
        const hint = document.getElementById('pushHint');
        const say = (m) => { if (hint) hint.textContent = m; };
        btn.addEventListener('click', async () => {
            if (!State.currentUser) return say('Sign in first.');
            btn.disabled = true;
            try {
                if (btn.getAttribute('aria-pressed') === 'true') await this.disable();
                else await this.enable();
                await this.refresh();
            } catch (e) {
                await this.refresh();
                say(e.message || 'Could not change notifications.');
            }
            btn.disabled = false;
        });
        document.getElementById('pushTestBtn')?.addEventListener('click', async (ev) => {
            const b = ev.currentTarget;
            b.disabled = true;
            say('Sending test…');
            try { await this.test(); say('Test sent. It should arrive in a few seconds.'); }
            catch (e) { say(e.message || 'Test failed.'); }
            b.disabled = false;
        });
        this.refresh();
    }
};
