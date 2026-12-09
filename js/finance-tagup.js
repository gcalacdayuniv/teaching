import { CONFIG, API } from './globals.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const REG = ['Fixed', 'Regular', 'Occasional', 'One-time'];
const NEC = ['Need', 'Want', 'Savings'];
const txId = (t) => t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id;

// Tag cleanup: your untagged records grouped by description, biggest first. One tap tags every
// record in the group, so a few taps cover most of your history.
export const FinanceTagUp = {
    _tagGroups: [],

    untaggedRecords() {
        return (this.rawData?.transactions || []).filter(t => !t.isExternal && txId(t) && !(t.Regularity && (t.Type === 'Income' || t.Necessity)));
    },

    untaggedCount() { return this.untaggedRecords().length; },

    buildTagGroups() {
        const map = new Map();
        this.untaggedRecords().forEach(t => {
            const type = t.Type === 'Income' ? 'Income' : 'Expense';
            const label = (t.Description || t.Main_Group || 'No description').trim();
            const key = `${type}|${label.toLowerCase()}`;
            if (!map.has(key)) map.set(key, { key, type, label, group: t.Main_Group || '', total: 0, ids: [] });
            const g = map.get(key);
            g.total += Number(t.Amount) || 0;
            g.ids.push(String(txId(t)));
        });
        return [...map.values()].sort((a, b) => b.total - a.total).slice(0, 40);
    },

    initTagUp() {
        if (document.getElementById('financeTagUpModal')) return;
        // On the page itself (not the main view) so it also opens above the full-screen Charts window, where its button lives
        document.body.insertAdjacentHTML('beforeend', `
            <div id="financeTagUpModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[130] flex items-center justify-center p-4">
                <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
                    <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-center shrink-0">
                        <h2 class="text-slate-800 font-bold text-base"><i class="fas fa-tags mr-2 text-violet-500"></i>Tag cleanup</h2>
                        <button type="button" id="finTagUpClose" class="text-slate-400 hover:text-slate-700" aria-label="Close"><i class="fas fa-times text-lg"></i></button>
                    </div>
                    <div id="finTagUpMsg" class="hidden mx-4 mt-3 text-xs font-semibold rounded-xl px-3 py-2 bg-red-50 text-red-700"></div>
                    <div id="finTagUpBody" class="p-3 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50 space-y-2"></div>
                </div>
            </div>`);
        document.getElementById('finTagUpClose').addEventListener('click', () => this.closeTagUp());
        document.getElementById('financeTagUpModal').addEventListener('click', (e) => { if (e.target.id === 'financeTagUpModal') this.closeTagUp(); });
        document.getElementById('finTagUpBody').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-tag]');
            if (b) this.applyTagToGroup(b.dataset.key, b.dataset.dim, b.dataset.tag);
        });
    },

    openTagUp() {
        this.initTagUp();
        this._tagGroups = this.buildTagGroups();
        document.getElementById('finTagUpMsg').classList.add('hidden');
        this.renderTagUp();
        document.getElementById('financeTagUpModal').classList.remove('hidden');
    },

    closeTagUp() {
        document.getElementById('financeTagUpModal')?.classList.add('hidden');
        this.applyFilter?.();
        this.renderInsights?.(); // charts behind it show the new tags
    },

    groupState(g) {
        const rows = (this.rawData.transactions || []).filter(t => g.ids.includes(String(txId(t))));
        const reg = rows.length && rows.every(t => t.Regularity === rows[0].Regularity) ? (rows[0].Regularity || '') : '';
        const nec = rows.length && rows.every(t => t.Necessity === rows[0].Necessity) ? (rows[0].Necessity || '') : '';
        return { reg, nec, done: rows.every(t => t.Regularity && (g.type === 'Income' || t.Necessity)) };
    },

    renderTagUp() {
        const body = document.getElementById('finTagUpBody');
        const groups = this._tagGroups;
        if (!groups.length) {
            body.innerHTML = '<p class="text-sm text-slate-400 py-10 text-center"><i class="fas fa-circle-check text-green-500 mr-1.5"></i>Everything is tagged.</p>';
            return;
        }
        const left = groups.filter(g => !this.groupState(g).done).length;
        const chip = (g, dim, v, on) => `<button type="button" data-key="${esc(g.key)}" data-dim="${dim}" data-tag="${v}" aria-pressed="${on}" class="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border ${on ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-gray-200 text-slate-600'}">${v}</button>`;
        body.innerHTML = `<p class="text-[11px] text-slate-500 leading-relaxed">Tapping a tag applies it to every record with the same description. ${left} of ${groups.length} still need tags.</p>` + groups.map(g => {
            const s = this.groupState(g);
            return `<div class="rounded-2xl bg-white border border-slate-100 p-3 ${s.done ? 'opacity-70' : ''}">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0"><p class="font-bold text-slate-800 text-sm truncate">${s.done ? '<i class="fas fa-check text-green-600 mr-1"></i>' : ''}${esc(g.label)}</p><p class="text-[11px] text-slate-400 truncate">${esc(g.group)} · ${g.ids.length} record${g.ids.length === 1 ? '' : 's'}</p></div>
                    <p class="shrink-0 text-sm font-bold ${g.type === 'Income' ? 'text-green-600' : 'text-red-600'}">${g.type === 'Income' ? '+' : '-'}₱${this.formatMoney(g.total)}</p>
                </div>
                <div class="flex gap-1 mt-2 overflow-x-auto scrollbar-hide">${REG.map(v => chip(g, 'reg', v, s.reg === v)).join('')}</div>
                ${g.type === 'Expense' ? `<div class="flex gap-1 mt-1.5">${NEC.map(v => chip(g, 'nec', v, s.nec === v)).join('')}</div>` : ''}
            </div>`;
        }).join('');
    },

    async applyTagToGroup(key, dim, tag) {
        const g = this._tagGroups.find(x => x.key === key);
        if (!g) return;
        const rows = (this.rawData.transactions || []).filter(t => g.ids.includes(String(txId(t))));
        const field = dim === 'reg' ? 'Regularity' : 'Necessity';
        const before = rows.map(t => t[field]);
        rows.forEach(t => { t[field] = tag; });
        this.renderTagUp();
        try {
            const records = rows.map(t => ({ ...this.recordToPayload(t), id: String(txId(t)), attachment: null }));
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'add_finance_records', records });
            if (res.status !== 'success') throw new Error(res.message || 'Could not save.');
        } catch (err) {
            rows.forEach((t, i) => { t[field] = before[i]; });
            this.renderTagUp();
            const m = document.getElementById('finTagUpMsg');
            m.textContent = err.message || 'Could not save. Check your connection.';
            m.classList.remove('hidden');
        }
    }
};
