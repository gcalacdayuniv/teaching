import { CONFIG, API, State } from './globals.js';

// Offline logging: new transactions made with no signal wait on this device and are sent when the connection returns.
// Each record carries a client-made id, so a retry can never store it twice. The last ledger is also kept so the
// Finances tab still opens (read only) while offline.
const QK = (u) => `mf_offline_q_${u}`;
const CK = (u) => `mf_ledger_cache_${u}`;
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));

export const OfflineSync = {
    _flushing: false,

    uid() { return State.currentUser?.id || null; },
    newId,
    isNetworkError(e) { return e instanceof TypeError || navigator.onLine === false; },

    queue() { const u = this.uid(); return u ? read(QK(u), []) : []; },
    saveQueue(q) { const u = this.uid(); if (u) write(QK(u), q); },

    // Keep records on this device. Returns false if they could not be stored.
    add(records) {
        const u = this.uid(); if (!u) return false;
        const q = this.queue();
        for (const r of records) q.push({ cid: r.clientId || newId(), rec: { ...r, clientId: r.clientId || newId() }, at: Date.now() });
        return write(QK(u), q);
    },

    // Waiting records shaped like ledger rows (no Transaction_ID, so they can't be edited until they sync)
    asTransactions() {
        return this.queue().map(({ rec: r }) => ({
            Date: r.date, Type: r.type, Main_Group: r.group, Sub_Group_1: r.subGroup1, Sub_Group_2: r.subGroup2, Sub_Group_3: r.subGroup3,
            Sub_Group_4: r.subGroup4, Sub_Group_5: r.subGroup5, Description: r.description, Amount: r.amount, Project_ID: r.projectId,
            Attachment: null, Regularity: r.regularity, Necessity: r.necessity, Exclude_From_Total: r.excluded ? 1 : 0, _pending: true
        }));
    },

    cacheLedger(ledger, projects) {
        const u = this.uid(); if (!u) return;
        const slim = (ledger.transactions || []).map((t) => (t.Attachment ? { ...t, Attachment: null } : t));
        write(CK(u), { transactions: slim, teachingHours: ledger.teachingHours || [], projects: projects || [], at: Date.now() });
    },
    cachedLedger() { const u = this.uid(); return u ? read(CK(u), null) : null; },

    async flush({ refresh = true } = {}) {
        if (this._flushing || navigator.onLine === false || !this.uid()) return 0;
        this._flushing = true;
        let synced = 0;
        try {
            for (const item of this.queue()) {
                if (item.err) continue;
                try {
                    const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'add_finance_records', records: [item.rec] });
                    const q = this.queue();
                    if (res.status === 'success') { this.saveQueue(q.filter((x) => x.cid !== item.cid)); synced++; }
                    else { const m = q.find((x) => x.cid === item.cid); if (m) { m.err = res.message || 'Rejected'; this.saveQueue(q); } }
                } catch (e) {
                    if (this.isNetworkError(e)) break; // still offline: try again later
                    const q = this.queue(); const m = q.find((x) => x.cid === item.cid); if (m) { m.err = e.message || 'Failed'; this.saveQueue(q); }
                }
            }
        } finally { this._flushing = false; }
        if (synced) {
            window.FinanceManager?.showToast?.(`${synced} offline ${synced === 1 ? 'transaction' : 'transactions'} synced`, null);
            if (refresh) window.FinanceManager?.refreshLedger?.();
        }
        this.updateBar();
        return synced;
    },

    // Small strip above the list: offline / waiting / needs attention
    updateBar() {
        const box = document.getElementById('financeGroupsContainer');
        if (!box) return;
        let bar = document.getElementById('finOfflineBar');
        if (!bar) {
            box.insertAdjacentHTML('beforebegin', '<button type="button" id="finOfflineBar" class="hidden w-full text-left px-3 py-2 rounded-xl text-xs font-semibold border"></button>');
            bar = document.getElementById('finOfflineBar');
            bar.addEventListener('click', () => this.onBarClick());
        }
        const q = this.queue(), waiting = q.filter((i) => !i.err).length, bad = q.length - waiting;
        const off = navigator.onLine === false || !!window.FinanceManager?._offlineView;
        const parts = [];
        if (off) parts.push('<i class="fas fa-cloud-slash mr-1"></i>Offline · showing saved data');
        if (waiting) parts.push(`<i class="fas fa-clock mr-1"></i>${waiting} waiting to sync`);
        if (bad) parts.push(`<i class="fas fa-triangle-exclamation mr-1"></i>${bad} couldn't sync · tap to review`);
        bar.classList.toggle('hidden', !parts.length);
        bar.className = `${parts.length ? '' : 'hidden '}w-full text-left px-3 py-2 rounded-xl text-xs font-semibold border ${bad ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-amber-50 border-amber-200 text-amber-800'}`;
        bar.innerHTML = parts.join(' &nbsp;·&nbsp; ');
    },

    async onBarClick() {
        const q = this.queue(), bad = q.filter((i) => i.err);
        if (bad.length) {
            for (const item of bad) {
                const r = item.rec;
                if (confirm(`Couldn't sync "${r.description}" (₱${r.amount}, ${r.date}):\n${item.err}\n\nDiscard it? Cancel keeps it and retries.`)) this.saveQueue(this.queue().filter((x) => x.cid !== item.cid));
                else { const cur = this.queue(); const m = cur.find((x) => x.cid === item.cid); if (m) { delete m.err; this.saveQueue(cur); } }
            }
            this.updateBar();
        }
        await this.flush();
    },

    init() {
        window.addEventListener('online', () => { this.flush(); });
        window.addEventListener('offline', () => this.updateBar());
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.flush(); });
        setTimeout(() => this.flush(), 2500);
    }
};
