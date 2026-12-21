import { State, CONFIG, API } from './globals.js';

// Remembers Finance screen preferences per account, so they follow the person to any device.
// The screens keep reading and writing localStorage as before; this module mirrors the keys below
// to the account (Worker actions get_settings / save_settings) and applies them on a new device.
const SYNCED = ['finLedgerView', 'finLevelOrder2', 'finPinnedTemplates', 'finCollapse', 'finDateRange', 'finRecRange', 'finProjSplit', 'finProjDate'];
const PUSH_DELAY_MS = 1200;

export const FinanceSettings = {
    _settingsUser: null,
    _settingsReady: false,
    _pushTimer: null,
    _rangeInit: false,

    initSettings() {
        if (this._settingsPatched) return;
        this._settingsPatched = true;
        // Any change to a synced key is queued for saving (screens need no changes)
        const proto = Object.getPrototypeOf(localStorage);
        const origSet = proto.setItem, origRemove = proto.removeItem;
        const self = this;
        proto.setItem = function (k, v) { origSet.call(this, k, v); if (this === localStorage && SYNCED.includes(k)) self.queueSettingsPush(); };
        proto.removeItem = function (k) { origRemove.call(this, k); if (this === localStorage && SYNCED.includes(k)) self.queueSettingsPush(); };
        this._rawSet = (k, v) => origSet.call(localStorage, k, v);
        window.addEventListener('pagehide', () => this.pushSettingsNow(true));
        // iPhone often skips pagehide when the app is swiped away; going to the background is the reliable signal
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.pushSettingsNow(true); });
        // Coming back to the app picks up settings changed on another device
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !this._settingsReady) this.ensureSettings(); });
    },

    currentUserId() {
        try { return State.currentUser?.id || JSON.parse(localStorage.getItem('teachingPortalUser') || 'null')?.id || null; } catch (e) { return null; }
    },

    localSettings() {
        const o = {};
        for (const k of SYNCED) {
            try { const v = localStorage.getItem(k); if (v !== null) o[k] = v; } catch (e) { /* ignore */ }
        }
        return o;
    },

    // Once per signed-in user: fetch the saved settings and apply them. Never blocks or breaks the ledger.
    async ensureSettings() {
        const uid = this.currentUserId();
        if (!uid || this._settingsUser === uid) return;
        if (this._settingsLoading) return;
        this._settingsLoading = true;
        this._settingsReady = false;
        let loaded = false;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_settings' });
            if (res.status === 'success') {
                loaded = true;
                const remote = res.settings || {};
                if (Object.keys(remote).length) {
                    for (const k of SYNCED) if (typeof remote[k] === 'string') this._rawSet(k, remote[k]);
                    this.applySettingsToUi();
                } else if (Object.keys(this.localSettings()).length) {
                    this._dirty = true; // first time on this account: keep what this device has
                }
            }
        } catch (e) { /* offline: local values stay in use */ }
        this._settingsLoading = false;
        // Not reached the account (offline, cold start): stay "not ready" so this device's defaults are never
        // pushed over the saved settings, and try again on the next refresh.
        if (!loaded) return;
        this._settingsUser = uid;
        this._settingsReady = true;
        if (this._dirty) this.queueSettingsPush();
    },

    queueSettingsPush() {
        if (!this._settingsReady) return;
        this._dirty = true;
        clearTimeout(this._pushTimer);
        this._pushTimer = setTimeout(() => this.pushSettingsNow(), PUSH_DELAY_MS);
    },

    async pushSettingsNow(leaving = false) {
        if (!this._dirty || !this._settingsReady || !this.currentUserId()) return;
        this._dirty = false;
        clearTimeout(this._pushTimer);
        try {
            if (leaving) {
                // The page is closing: a keepalive request outlives it
                fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'save_settings', userId: this.currentUserId(), settings: this.localSettings() }) }).catch(() => {});
            } else {
                await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_settings', settings: this.localSettings() });
            }
        } catch (e) { this._dirty = true; }
    },

    // Re-read the stored values into the screen (view, group order, open sections, pins)
    applySettingsToUi() {
        try {
            this.loadViewPrefs?.();
            this.paintViewSwitch?.();
            this.applyCollapsePrefs?.();
            if (this._rangeInit) { this.restoreDateRange(); }
            if (this.rawData?.transactions) this.applyFilter();
            window.RecordsManager?.applySettings?.();
        } catch (e) { console.warn('Could not apply saved settings', e); }
    },

    // ---- date range: "current month" is remembered as a rule, anything else as exact dates ----
    saveDateRange() {
        if (!this._rangeInit) return;
        const from = document.getElementById('finFilterFrom')?.value || '';
        const to = document.getElementById('finFilterTo')?.value || '';
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const first = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
        const last = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}`;
        const val = (from === first && to === last) ? { mode: 'month' } : { mode: 'custom', from, to };
        const str = JSON.stringify(val);
        try { if (localStorage.getItem('finDateRange') !== str) localStorage.setItem('finDateRange', str); } catch (e) { /* ignore */ }
    },

    // Returns true when a saved range was applied
    restoreDateRange() {
        let o = null;
        try { o = JSON.parse(localStorage.getItem('finDateRange') || 'null'); } catch (e) { return false; }
        const fromEl = document.getElementById('finFilterFrom'), toEl = document.getElementById('finFilterTo');
        if (!o || !fromEl || !toEl) return false;
        if (o.mode === 'month') {
            const now = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            fromEl.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
            toEl.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}`;
            return true;
        }
        if (o.mode === 'custom') { fromEl.value = o.from || ''; toEl.value = o.to || ''; return true; }
        return false;
    }
};
