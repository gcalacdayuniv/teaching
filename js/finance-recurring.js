import { CONFIG, API, Utils } from './globals.js';

const FREQ_LABELS = {
    weekly: 'Weekly',
    biweekly: 'Every 2 weeks',
    monthly: 'Monthly',
    quarterly: 'Every 3 months',
    yearly: 'Yearly'
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FinanceRecurring = {
    recurringRules: [],
    recurringEditingId: null,

    initRecurring() {
        this.injectRecurringUI();

        document.getElementById('finRecurringBtn')?.addEventListener('click', () => this.openRecurringModal());
        document.getElementById('finRecurringCloseBtn')?.addEventListener('click', () => this.closeRecurringModal());
        document.getElementById('finRecurringNewBtn')?.addEventListener('click', () => this.showRecurringForm(null));
        document.getElementById('finRecurringBackBtn')?.addEventListener('click', () => this.showRecurringList());
        document.getElementById('finRecurringForm')?.addEventListener('submit', (e) => this.submitRecurring(e));
        document.getElementById('finRecPrev')?.addEventListener('change', (e) => {
            const rec = this.recurringSourceRecords().find(r => String(r.id) === e.target.value);
            if (rec) this.fillRecurringFromRecord(rec);
        });
        document.getElementById('finRecurringList')?.addEventListener('click', (e) => this.handleRecurringListClick(e));
    },

    injectRecurringUI() {
        if (document.getElementById('financeRecurringModal')) return;

        const recordBtn = document.querySelector('#financePanel button[onclick="FinanceManager.openRecordForm()"]');
        if (recordBtn && !document.getElementById('finRecurringBtn')) {
            recordBtn.insertAdjacentHTML('beforebegin', `
                <button id="finRecurringBtn" type="button" title="Recurring transactions" class="group relative bg-white border border-amber-200 hover:border-amber-400 text-amber-600 hover:bg-amber-50 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm flex items-center gap-1.5">
                    <i class="fas fa-rotate group-hover:rotate-90 transition-transform"></i> <span class="hidden sm:inline">Recurring</span>
                </button>
            `);
        }

        document.getElementById('main-view').insertAdjacentHTML('beforeend', `
            <div id="financeRecurringModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
                <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
                    <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-center shrink-0">
                        <div class="flex items-center gap-2 min-w-0">
                            <button type="button" id="finRecurringBackBtn" class="hidden text-slate-400 hover:text-slate-700 mr-1" aria-label="Back"><i class="fas fa-chevron-left"></i></button>
                            <h2 id="finRecurringTitle" class="text-slate-800 font-bold text-base truncate"><i class="fas fa-rotate mr-2 text-amber-500"></i>Recurring Transactions</h2>
                        </div>
                        <button type="button" id="finRecurringCloseBtn" class="text-slate-400 hover:text-slate-700 shrink-0"><i class="fas fa-times text-lg"></i></button>
                    </div>

                    <div id="finRecurringMsg" class="hidden mx-4 mt-3 text-xs font-semibold rounded-xl px-3 py-2"></div>

                    <div id="finRecurringListView" class="p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50 space-y-3">
                        <p class="text-[11px] text-slate-500 leading-relaxed">Rules book themselves into your ledger on each due date (Manila time), including any dates missed while you were away.</p>
                        <div id="finRecurringList" class="space-y-2"></div>
                        <button type="button" id="finRecurringNewBtn" class="w-full py-2.5 border-2 border-dashed border-amber-300 text-amber-600 bg-amber-50/50 rounded-xl hover:border-amber-500 transition text-sm font-semibold"><i class="fas fa-plus mr-1"></i> New Recurring Rule</button>
                    </div>

                    <form id="finRecurringForm" class="hidden flex-col flex-1 overflow-hidden">
                        <div class="p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50 space-y-3">
                            <div id="finRecPrevWrap">
                                <label class="block text-xs font-semibold text-slate-600 mb-1">Start from a previous record <span class="text-slate-400 font-normal">(optional)</span></label>
                                <select id="finRecPrev" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></select>
                            </div>
                            <div class="grid grid-cols-2 gap-3">
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                                    <select id="finRecType" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500">
                                        <option value="Expense">Expense</option>
                                        <option value="Income">Income</option>
                                    </select>
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1">Amount</label>
                                    <input type="text" data-num="calc" id="finRecAmount" data-min="0.01" required class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500" placeholder="0.00">
                                </div>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-600 mb-1">Group path</label>
                                <input type="text" id="finRecGroup" required list="dl_MainGroup" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500" placeholder="Main Group > Sub Group 1 > Sub Group 2">
                                <p class="text-[10px] text-slate-400 mt-1">Separate levels with &gt;. Up to 6 levels, e.g. Housing &gt; Rent</p>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-600 mb-1">Description <span class="text-slate-400 font-normal">(optional)</span></label>
                                <input type="text" id="finRecDesc" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500" placeholder="Defaults to the main group">
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-600 mb-1">Project <span class="text-slate-400 font-normal">(optional)</span></label>
                                <select id="finRecProject" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></select>
                            </div>
                            <div class="grid grid-cols-2 gap-3">
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1">Regularity</label>
                                    <select id="finRecReg" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"><option value="">Not tagged</option><option value="Fixed" selected>Fixed</option><option value="Regular">Regular</option><option value="Occasional">Occasional</option><option value="One-time">One-time</option></select>
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1">Need / want</label>
                                    <select id="finRecNec" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"><option value="">Not tagged</option><option value="Need">Need</option><option value="Want">Want</option><option value="Savings">Savings</option></select>
                                </div>
                            </div>
                            <div class="grid grid-cols-2 gap-3">
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1">Repeats</label>
                                    <select id="finRecFrequency" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-400">
                                        ${Object.entries(FREQ_LABELS).map(([v, l]) => `<option value="${v}"${v === 'monthly' ? ' selected' : ''}>${l}</option>`).join('')}
                                    </select>
                                </div>
                                <div>
                                    <label class="block text-xs font-semibold text-slate-600 mb-1">Starts on</label>
                                    <input type="date" id="finRecStart" required class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-slate-100 disabled:text-slate-400">
                                </div>
                            </div>
                            <div>
                                <label class="block text-xs font-semibold text-slate-600 mb-1">Ends on <span class="text-slate-400 font-normal">(optional)</span></label>
                                <input type="date" id="finRecEnd" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500">
                            </div>
                            <p id="finRecLockNote" class="hidden text-[11px] text-slate-500 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">The schedule is locked so entries already booked are never repeated. To change it, delete this rule and create a new one.</p>
                        </div>
                        <div class="p-3 border-t border-slate-100 flex gap-3 bg-white shrink-0">
                            <button type="button" id="finRecurringCancelBtn" class="flex-1 px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl font-semibold hover:bg-slate-200 transition">Cancel</button>
                            <button type="submit" id="finRecurringSaveBtn" class="flex-1 px-4 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 text-white rounded-xl font-semibold hover:from-amber-600 hover:to-amber-700 transition shadow-sm">Save Rule</button>
                        </div>
                    </form>
                </div>
            </div>
        `);

        document.getElementById('finRecurringCancelBtn')?.addEventListener('click', () => this.showRecurringList());
    },

    setRecurringMsg(text, isError = true) {
        const el = document.getElementById('finRecurringMsg');
        if (!el) return;
        if (!text) {
            el.classList.add('hidden');
            el.textContent = '';
            return;
        }
        el.textContent = text;
        el.className = `mx-4 mt-3 text-xs font-semibold rounded-xl px-3 py-2 ${isError ? 'bg-red-50 text-red-600 border border-red-100' : 'bg-emerald-50 text-emerald-700 border border-emerald-100'}`;
    },

    async openRecurringModal() {
        document.getElementById('financeRecurringModal').classList.remove('hidden');
        this.showRecurringList();
        await this.loadRecurringRules();
    },

    closeRecurringModal() {
        document.getElementById('financeRecurringModal').classList.add('hidden');
    },

    async loadRecurringRules() {
        const list = document.getElementById('finRecurringList');
        list.innerHTML = '<p class="text-xs text-slate-400 text-center py-4"><i class="fas fa-spinner fa-spin mr-1"></i> Loading...</p>';
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_recurring' });
            if (res.status !== 'success') throw new Error(res.message || 'Failed to load rules.');
            this.recurringRules = res.rules || [];
            this.renderRecurringList();
        } catch (err) {
            this.recurringRules = [];
            list.innerHTML = '';
            this.setRecurringMsg(err.message || 'Failed to load rules.');
        }
    },

    renderRecurringList() {
        const list = document.getElementById('finRecurringList');
        if (!this.recurringRules.length) {
            list.innerHTML = '<p class="text-center text-slate-400 text-sm italic py-6">No recurring rules yet.</p>';
            return;
        }

        const projects = this.rawData?.projects || [];
        list.innerHTML = this.recurringRules.map(r => {
            const income = r.Type === 'Income';
            const active = !!r.Is_Active;
            const path = [r.Main_Group, r.Sub_Group_1, r.Sub_Group_2, r.Sub_Group_3, r.Sub_Group_4, r.Sub_Group_5].filter(Boolean).join(' › ');
            const proj = r.Project_ID ? projects.find(p => p.Project_ID === r.Project_ID) : null;
            const finished = !r.Next_Due && r.End_Date;
            const status = !active ? '<span class="text-amber-600">Paused</span>'
                : finished ? '<span class="text-slate-500">Ended</span>'
                : `Next: <span class="text-slate-600 font-semibold">${esc(r.Next_Due)}</span>`;

            return `
            <div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-3 flex items-start gap-3 ${active && !finished ? '' : 'opacity-70'}">
                <span class="w-9 h-9 rounded-xl ${income ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'} flex items-center justify-center shrink-0"><i class="fas fa-rotate text-sm"></i></span>
                <div class="min-w-0 flex-1">
                    <p class="font-semibold text-sm text-slate-800 truncate">${esc(r.Description)}</p>
                    <p class="text-[11px] text-slate-500 truncate">${esc(path)}${proj ? ` · ${esc(proj.Name)}` : ''}</p>
                    <p class="text-[11px] text-slate-400 mt-0.5">${esc(FREQ_LABELS[r.Frequency] || r.Frequency)} · ${status}</p>
                </div>
                <div class="text-right shrink-0">
                    <p class="font-bold text-sm ${income ? 'text-emerald-600' : 'text-rose-600'}">${income ? '+' : '-'}₱${this.formatMoney(r.Amount)}</p>
                    <div class="flex gap-1 justify-end mt-1.5">
                        ${active && r.Next_Due ? `<button type="button" data-act="postnow" data-id="${esc(r.Recurring_ID)}" class="h-7 px-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 text-[11px] font-bold" title="Record the next one today">${r.Next_Due > this.manilaToday() ? 'Post now' : 'Post'}</button>` : ''}
                        ${active && r.Next_Due ? `<button type="button" data-act="skip" data-id="${esc(r.Recurring_ID)}" class="h-7 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-bold" title="Skip the next one">Skip</button>` : ''}
                        <button type="button" data-act="toggle" data-id="${esc(r.Recurring_ID)}" class="w-7 h-7 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-500 text-xs" title="${active ? 'Pause' : 'Resume'}"><i class="fas ${active ? 'fa-pause' : 'fa-play'}"></i></button>
                        <button type="button" data-act="edit" data-id="${esc(r.Recurring_ID)}" class="w-7 h-7 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-500 text-xs" title="Edit"><i class="fas fa-pen"></i></button>
                        <button type="button" data-act="delete" data-id="${esc(r.Recurring_ID)}" class="w-7 h-7 rounded-lg bg-red-50 hover:bg-red-100 text-red-500 text-xs" title="Delete"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            </div>`;
        }).join('');
    },

    showRecurringList() {
        this.recurringEditingId = null;
        this.setRecurringMsg('');
        document.getElementById('finRecurringListView').classList.remove('hidden');
        const form = document.getElementById('finRecurringForm');
        form.classList.add('hidden');
        form.classList.remove('flex');
        document.getElementById('finRecurringBackBtn').classList.add('hidden');
        document.getElementById('finRecurringTitle').innerHTML = '<i class="fas fa-rotate mr-2 text-amber-500"></i>Recurring Transactions';
    },

    // Previous records that can seed a rule: this user's own saved transactions, newest first
    // (imported/external rows belong to another database and are left out).
    recurringSourceRecords() {
        return (this.rawData?.transactions || [])
            .filter(t => !t.isExternal)
            .map(t => ({
                id: t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id || null,
                date: this.getGMT8Date(t.Date), type: t.Type === 'Income' ? 'Income' : 'Expense',
                amount: parseFloat(t.Amount) || 0, desc: t.Description || '', projectId: t.Project_ID || '', regularity: t.Regularity || '', necessity: t.Necessity || '',
                path: [t.Main_Group, t.Sub_Group_1, t.Sub_Group_2, t.Sub_Group_3, t.Sub_Group_4, t.Sub_Group_5].filter(Boolean)
            }))
            .filter(r => r.id && r.path.length)
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))
            .slice(0, 200);
    },

    fillRecurringFromRecord(rec) {
        const set = (id, v) => { document.getElementById(id).value = v; };
        set('finRecType', rec.type);
        set('finRecAmount', rec.amount);
        set('finRecGroup', rec.path.join(' > '));
        set('finRecDesc', rec.desc === rec.path[0] ? '' : rec.desc);
        set('finRecProject', rec.projectId);
        set('finRecReg', rec.regularity || 'Fixed');
        set('finRecNec', rec.necessity || '');
        // Start today, or the day after the record when it is dated today/future,
        // so the rule never books a copy of the record that already exists.
        const today = this.manilaToday();
        let start = today;
        if (rec.date >= today) {
            const d = new Date(`${rec.date}T00:00:00Z`);
            d.setUTCDate(d.getUTCDate() + 1);
            start = d.toISOString().slice(0, 10);
        }
        set('finRecStart', start);
    },

    // The repeat button on a ledger row: open the rule form already filled from that record
    async openRecurringFromRecord(rawId) {
        const rec = this.recurringSourceRecords().find(r => String(r.id) === String(rawId));
        if (!rec) { window.Toast.show('This record cannot be made recurring.', { kind: 'error' }); return; }
        await this.openRecurringModal();
        this.showRecurringForm(null, rec);
    },

    showRecurringForm(rule, prefill = null) {
        this.setRecurringMsg('');
        this.recurringEditingId = rule ? rule.Recurring_ID : null;

        const projects = this.rawData?.projects || [];
        document.getElementById('finRecProject').innerHTML = '<option value="">No project</option>' +
            projects.map(p => `<option value="${esc(p.Project_ID)}">${esc(p.Name)}</option>`).join('');

        const set = (id, v) => { document.getElementById(id).value = v; };
        if (rule) {
            set('finRecType', rule.Type);
            set('finRecAmount', rule.Amount);
            set('finRecGroup', [rule.Main_Group, rule.Sub_Group_1, rule.Sub_Group_2, rule.Sub_Group_3, rule.Sub_Group_4, rule.Sub_Group_5].filter(Boolean).join(' > '));
            set('finRecDesc', rule.Description === rule.Main_Group ? '' : (rule.Description || ''));
            set('finRecProject', rule.Project_ID || '');
            set('finRecReg', rule.Regularity || '');
            set('finRecNec', rule.Necessity || '');
            set('finRecFrequency', rule.Frequency);
            set('finRecStart', rule.Start_Date);
            set('finRecEnd', rule.End_Date || '');
        } else {
            set('finRecType', 'Expense');
            set('finRecAmount', '');
            set('finRecGroup', '');
            set('finRecDesc', '');
            set('finRecProject', '');
            set('finRecReg', 'Fixed');
            set('finRecNec', '');
            set('finRecFrequency', 'monthly');
            set('finRecStart', Utils.formatDateYYYYMMDD(new Date()));
            set('finRecEnd', '');
        }

        const prevSel = document.getElementById('finRecPrev');
        const prevRecs = this.recurringSourceRecords();
        prevSel.innerHTML = '<option value="">Choose a record to copy…</option>' + prevRecs.map(r =>
            `<option value="${esc(r.id)}">${esc(r.date)} · ${esc(r.path.join(' > '))} · ${r.type === 'Income' ? '+' : '-'}₱${this.formatMoney(r.amount)}</option>`).join('');
        prevSel.value = prefill ? String(prefill.id) : '';
        document.getElementById('finRecPrevWrap').classList.toggle('hidden', !!rule || !prevRecs.length);
        if (prefill && !rule) this.fillRecurringFromRecord(prefill);

        const locked = !!rule;
        document.getElementById('finRecFrequency').disabled = locked;
        document.getElementById('finRecStart').disabled = locked;
        document.getElementById('finRecLockNote').classList.toggle('hidden', !locked);

        document.getElementById('finRecurringListView').classList.add('hidden');
        const form = document.getElementById('finRecurringForm');
        form.classList.remove('hidden');
        form.classList.add('flex');
        document.getElementById('finRecurringBackBtn').classList.remove('hidden');
        document.getElementById('finRecurringTitle').innerHTML = `<i class="fas fa-rotate mr-2 text-amber-500"></i>${rule ? 'Edit Rule' : 'New Rule'}`;
    },

    parseGroupPath(text) {
        return String(text || '').split(/>|›/).map(s => s.trim()).filter(Boolean).slice(0, 6);
    },

    buildRulePayload(rule, overrides = {}) {
        // Turns a stored rule row into the payload save_recurring expects
        return {
            id: rule.Recurring_ID,
            type: rule.Type,
            group: rule.Main_Group,
            subGroup1: rule.Sub_Group_1, subGroup2: rule.Sub_Group_2, subGroup3: rule.Sub_Group_3,
            subGroup4: rule.Sub_Group_4, subGroup5: rule.Sub_Group_5,
            description: rule.Description,
            amount: rule.Amount,
            projectId: rule.Project_ID,
            endDate: rule.End_Date,
            active: !!rule.Is_Active,
            ...overrides
        };
    },

    async handleRecurringListClick(e) {
        const btn = e.target.closest('button[data-act]');
        if (!btn) return;
        const rule = this.recurringRules.find(r => r.Recurring_ID === btn.dataset.id);
        if (!rule) return;

        if (btn.dataset.act === 'edit') {
            this.showRecurringForm(rule);
            return;
        }

        try {
            if (btn.dataset.act === 'skip') {
                const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'skip_recurring', id: rule.Recurring_ID });
                if (res.status !== 'success') throw new Error(res.message || 'Could not skip it.');
            } else if (btn.dataset.act === 'postnow') {
                const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'post_recurring_now', id: rule.Recurring_ID });
                if (res.status !== 'success') throw new Error(res.message || 'Could not post it.');
            } else if (btn.dataset.act === 'toggle') {
                const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, {
                    action: 'save_recurring',
                    rule: this.buildRulePayload(rule, { active: !rule.Is_Active })
                });
                if (res.status !== 'success') throw new Error(res.message || 'Update failed.');
            } else if (btn.dataset.act === 'delete') {
                if (!confirm('Delete this rule? Entries it already booked stay in your ledger.')) return;
                const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_recurring', id: rule.Recurring_ID });
                if (res.status !== 'success') throw new Error(res.message || 'Delete failed.');
            }
            await this.loadRecurringRules();
            this.refreshLedger();
        } catch (err) {
            this.setRecurringMsg(err.message || 'Something went wrong.');
        }
    },

    async submitRecurring(e) {
        e.preventDefault();
        this.setRecurringMsg('');

        const path = this.parseGroupPath(document.getElementById('finRecGroup').value);
        if (!path.length) {
            this.setRecurringMsg('Enter at least a main group.');
            return;
        }

        const rule = {
            id: this.recurringEditingId,
            type: document.getElementById('finRecType').value,
            group: path[0],
            subGroup1: path[1] || '', subGroup2: path[2] || '', subGroup3: path[3] || '',
            subGroup4: path[4] || '', subGroup5: path[5] || '',
            description: document.getElementById('finRecDesc').value.trim(),
            amount: parseFloat(document.getElementById('finRecAmount').value),
            projectId: document.getElementById('finRecProject').value || null,
            regularity: document.getElementById('finRecReg').value || null,
            necessity: document.getElementById('finRecNec').value || null,
            frequency: document.getElementById('finRecFrequency').value,
            startDate: document.getElementById('finRecStart').value,
            endDate: document.getElementById('finRecEnd').value || null
        };

        // Keep the paused state when editing an existing rule
        if (this.recurringEditingId) {
            const existing = this.recurringRules.find(r => r.Recurring_ID === this.recurringEditingId);
            rule.active = existing ? !!existing.Is_Active : true;
        }

        const btn = document.getElementById('finRecurringSaveBtn');
        const orig = btn.innerText;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Saving...';
        btn.disabled = true;

        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_recurring', rule });
            if (res.status !== 'success') throw new Error(res.message || 'Save failed.');
            this.showRecurringList();
            await this.loadRecurringRules();
            // The worker books anything already due when the ledger loads
            this.refreshLedger();
        } catch (err) {
            this.setRecurringMsg(err.message || 'Save failed. Please check your connection.');
        } finally {
            btn.innerText = orig;
            btn.disabled = false;
        }
    }
};
