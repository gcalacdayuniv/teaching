const PIN_KEY = 'finPinnedTemplates';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Quick-add: pinned templates (kept in this browser) and the most recent distinct records.
export const FinanceTemplates = {
    initTemplates() {
        if (document.getElementById('financeTemplatesModal')) return;
        document.body.insertAdjacentHTML('beforeend', `
            <div id="financeTemplatesModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
                <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[85vh] flex flex-col overflow-hidden">
                    <div class="flex items-center justify-between px-4 py-3 border-b border-slate-100">
                        <h3 class="font-bold text-slate-800"><i class="fas fa-bolt text-violet-500 mr-2"></i>Quick add</h3>
                        <button type="button" id="finTemplatesClose" class="text-slate-400 hover:text-slate-700 w-8 h-8" aria-label="Close"><i class="fas fa-times"></i></button>
                    </div>
                    <div id="finTemplatesBody" class="overflow-y-auto p-3 space-y-4"></div>
                </div>
            </div>`);
        const modal = document.getElementById('financeTemplatesModal');
        document.getElementById('finTemplatesClose').addEventListener('click', () => this.closeTemplates());
        modal.addEventListener('click', (e) => {
            if (e.target === modal) return this.closeTemplates();
            const pin = e.target.closest('button[data-pin]');
            if (pin) return this.togglePin(pin.dataset.pin);
            const use = e.target.closest('button[data-use]');
            if (use) this.useTemplate(use.dataset.use);
        });
    },

    templateFromRecord(tx) {
        const p = (this.rawData.projects || []).find(x => x.Project_ID == tx.Project_ID);
        return {
            type: tx.Type === 'Income' ? 'Income' : 'Expense', amount: Number(tx.Amount) || 0,
            desc: tx.Description || '', group: tx.Main_Group || '',
            subs: [tx.Sub_Group_1, tx.Sub_Group_2, tx.Sub_Group_3, tx.Sub_Group_4, tx.Sub_Group_5].map(v => v || ''),
            projectId: tx.Project_ID || '', projectName: p ? p.Name : '',
            regularity: tx.Regularity || '', necessity: tx.Necessity || '', excluded: Number(tx.Exclude_From_Total) === 1
        };
    },

    templateKey(t) {
        return [t.type, t.amount, t.group, ...t.subs, t.desc, t.projectId].join('|');
    },

    pinnedTemplates() {
        try {
            const v = JSON.parse(localStorage.getItem(PIN_KEY) || '[]');
            return Array.isArray(v) ? v : [];
        } catch (e) { return []; }
    },

    recentTemplates(limit = 8) {
        const seen = new Set();
        const out = [];
        const txs = (this.rawData.transactions || []).filter(t => !t.isExternal && t.Main_Group)
            .sort((a, b) => String(this.getGMT8Date(b.Date)).localeCompare(String(this.getGMT8Date(a.Date))));
        for (const tx of txs) {
            const t = this.templateFromRecord(tx);
            const k = this.templateKey(t);
            if (seen.has(k)) continue;
            seen.add(k);
            out.push(t);
            if (out.length >= limit) break;
        }
        return out;
    },

    openTemplates() {
        document.getElementById('financeTemplatesModal')?.classList.remove('hidden');
        this.renderTemplates();
    },

    closeTemplates() {
        document.getElementById('financeTemplatesModal')?.classList.add('hidden');
    },

    renderTemplates() {
        const body = document.getElementById('finTemplatesBody');
        if (!body) return;
        const pinned = this.pinnedTemplates();
        const pinnedKeys = new Set(pinned.map(t => this.templateKey(t)));
        this._tplIndex = new Map();

        const row = (t, isPinned) => {
            const k = this.templateKey(t);
            this._tplIndex.set(k, t);
            const path = [t.group, ...t.subs].filter(Boolean).join(' › ');
            const sign = t.type === 'Income' ? '+' : '-';
            return `
                <div class="flex items-center gap-2 bg-slate-50 rounded-xl pl-1 pr-3 py-1">
                    <button type="button" data-pin="${esc(k)}" class="w-9 h-9 shrink-0 ${isPinned ? 'text-amber-400' : 'text-slate-300 hover:text-amber-400'}" aria-label="${isPinned ? 'Unpin' : 'Pin'} template"><i class="fas fa-star"></i></button>
                    <button type="button" data-use="${esc(k)}" class="flex-1 min-w-0 text-left py-1.5">
                        <span class="block text-sm font-semibold text-slate-800 truncate">${esc(t.desc || path)}</span>
                        <span class="block text-[11px] text-slate-400 truncate">${esc(path)}${t.projectName ? ' · ' + esc(t.projectName) : ''}</span>
                    </button>
                    <span class="shrink-0 text-sm font-bold ${t.type === 'Income' ? 'text-green-600' : 'text-red-600'}">${sign}₱${this.formatMoney(t.amount)}</span>
                </div>`;
        };

        const recent = this.recentTemplates().filter(t => !pinnedKeys.has(this.templateKey(t)));
        let html = '';
        if (pinned.length) html += `<section><h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Pinned</h4><div class="space-y-1.5">${pinned.map(t => row(t, true)).join('')}</div></section>`;
        if (recent.length) html += `<section><h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Recent</h4><div class="space-y-1.5">${recent.map(t => row(t, false)).join('')}</div></section>`;
        if (!html) html = `<div class="text-center py-10 text-slate-400"><i class="fas fa-bolt text-3xl mb-3 text-slate-300"></i><p class="text-sm font-semibold text-slate-500">Nothing to reuse yet</p><p class="text-xs mt-1">Log a transaction and it shows up here for one-tap re-entry.</p></div>`;
        else html += `<p class="text-[11px] text-slate-400 text-center">Tap a row to fill a new transaction dated today. Star to keep it pinned.</p>`;
        body.innerHTML = html;
    },

    togglePin(key) {
        const t = this._tplIndex?.get(key);
        if (!t) return;
        let pinned = this.pinnedTemplates();
        pinned = pinned.some(p => this.templateKey(p) === key) ? pinned.filter(p => this.templateKey(p) !== key) : [t, ...pinned].slice(0, 20);
        try { localStorage.setItem(PIN_KEY, JSON.stringify(pinned)); } catch (e) { /* storage unavailable */ }
        this.renderTemplates();
    },

    useTemplate(key) {
        const t = this._tplIndex?.get(key);
        if (!t) return;
        this.closeTemplates();
        this.openRecordFromTemplate(t);
    },

    // Opens Log Transaction pre-filled from a template, dated today, saved as a NEW record
    openRecordFromTemplate(t, title = 'Log Transaction') {
        this.openRecordForm(t.projectId || null, t.projectName || null, t.group || null);
        document.getElementById('recordModalTitleText').innerText = title;

        const set = (k, v) => { const el = document.getElementById(`${k}_0`); if (el) el.value = v ?? ''; };
        set('finDate', this.manilaToday());
        set('finType', t.type || 'Expense');
        set('finAmt', t.amount || '');
        set('finDesc', t.desc || '');
        set('finGroup', t.group || '');
        set('finProject', t.projectName || '');
        set('finReg', t.regularity || '');
        set('finNec', t.necessity || '');
        const ex = document.getElementById('finExcl_0'); if (ex) ex.checked = !!t.excluded;
        t.subs.forEach((v, i) => {
            const lvl = i + 1;
            if (!v) return;
            if (lvl > 1) this.showNextSubgroup(0, lvl);
            set(`finSubGroup${lvl}`, v);
        });
        document.getElementById('fin-entry-0')?.dispatchEvent(new Event('input'));
    }
};
