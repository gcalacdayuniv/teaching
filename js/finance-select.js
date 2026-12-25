import { CONFIG, API } from './globals.js';
import { esc } from './format.js';

// "Delete several": a checklist window of the records on screen, so many can be picked and deleted at once (undoable).
export const FinanceSelect = {
    selected: new Set(),

    // Called from a row's menu / swipe bar; that row starts ticked
    enterSelect(firstId) { this.openSelectModal(firstId); },

    selectableRecords() {
        const list = (this.filtered?.transactions || this.rawData.transactions || []).filter(t => !t.isExternal && !t._pending);
        return list.slice().sort((a, b) => String(this.getGMT8Date(b.Date)).localeCompare(String(this.getGMT8Date(a.Date))));
    },

    openSelectModal(firstId) {
        this._selAll = this.selectableRecords();
        this.selected = new Set(firstId ? [String(firstId)] : []);
        let m = document.getElementById('finSelectModal');
        if (!m) {
            document.body.insertAdjacentHTML('beforeend', `
            <div id="finSelectModal" class="hidden fixed inset-0 z-[110] bg-slate-900/50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="finSelTitle">
                <div class="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col" style="max-height:88vh">
                    <div class="flex items-center justify-between px-4 pt-4 pb-2">
                        <h3 id="finSelTitle" class="text-base font-extrabold text-slate-800">Delete several records</h3>
                        <button type="button" id="finSelClose" class="tap-s w-9 h-9 rounded-full hover:bg-slate-100 text-slate-500" aria-label="Close"><i class="fas fa-xmark"></i></button>
                    </div>
                    <div class="px-4 pb-2 flex gap-2">
                        <input id="finSelSearch" type="search" placeholder="Search records" class="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 text-sm" aria-label="Search records">
                        <button type="button" id="finSelAll" class="h-10 px-3 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 whitespace-nowrap">Select all</button>
                    </div>
                    <p class="px-4 pb-1 text-[11px] text-slate-400">Shows the records in the current filter.</p>
                    <div id="finSelList" class="flex-1 overflow-y-auto px-2 border-y border-slate-100" style="min-height:120px"></div>
                    <div class="p-3 flex gap-2" style="padding-bottom:calc(env(safe-area-inset-bottom,0px) + 12px)">
                        <button type="button" id="finSelCancel" class="flex-1 h-11 rounded-xl border border-slate-200 text-sm font-bold text-slate-600">Cancel</button>
                        <button type="button" id="finSelDelete" class="flex-[2] h-11 rounded-xl bg-red-600 text-white text-sm font-bold disabled:opacity-40"><i class="fas fa-trash-can mr-1.5"></i><span id="finSelDeleteText">Delete</span></button>
                    </div>
                </div>
            </div>`);
            m = document.getElementById('finSelectModal');
            const close = () => this.closeSelectModal();
            m.addEventListener('click', (e) => { if (e.target === m) close(); });
            document.getElementById('finSelClose').addEventListener('click', close);
            document.getElementById('finSelCancel').addEventListener('click', close);
            document.getElementById('finSelSearch').addEventListener('input', () => this.renderSelectList());
            document.getElementById('finSelList').addEventListener('change', (e) => {
                const cb = e.target.closest('input[data-sel-id]'); if (!cb) return;
                if (cb.checked) this.selected.add(cb.dataset.selId); else this.selected.delete(cb.dataset.selId);
                this.updateSelectCount();
            });
            document.getElementById('finSelAll').addEventListener('click', () => {
                const ids = this.visibleSelectIds();
                const all = ids.length && ids.every(id => this.selected.has(id));
                ids.forEach(id => { if (all) this.selected.delete(id); else this.selected.add(id); });
                this.renderSelectList();
            });
            document.getElementById('finSelDelete').addEventListener('click', () => this.deleteSelected());
            document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !m.classList.contains('hidden')) close(); });
        }
        document.getElementById('finSelSearch').value = '';
        m.classList.remove('hidden');
        this.renderSelectList();
        const first = firstId && m.querySelector(`input[data-sel-id="${CSS.escape(String(firstId))}"]`);
        first?.closest('label')?.scrollIntoView({ block: 'center' });
    },

    closeSelectModal() {
        document.getElementById('finSelectModal')?.classList.add('hidden');
        this.selected = new Set();
    },

    selectRowsShown() {
        const q = (document.getElementById('finSelSearch')?.value || '').trim().toLowerCase();
        const rows = this._selAll || [];
        if (!q) return rows;
        return rows.filter(t => [t.Description, t.Main_Group, t.Sub_Group_1, t.Sub_Group_2, t.Type, t.Date, t.Amount].join(' ').toLowerCase().includes(q));
    },

    recordKey(t) { return String(t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id); },
    visibleSelectIds() { return this.selectRowsShown().map(t => this.recordKey(t)); },

    renderSelectList() {
        const box = document.getElementById('finSelList');
        const rows = this.selectRowsShown();
        box.innerHTML = rows.length ? rows.map((t) => {
            const id = this.recordKey(t), inc = t.Type === 'Income';
            const what = t.Description || t.Main_Group || '(no description)';
            const sub = [this.getGMT8Date(t.Date), t.Main_Group].filter(Boolean).join(' · ');
            return `<label class="flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" data-sel-id="${esc(id)}" class="w-5 h-5 shrink-0 accent-red-600" ${this.selected.has(id) ? 'checked' : ''}>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(what)}</span><span class="block text-[11px] text-slate-400 truncate">${esc(sub)}</span></span>
                <span class="text-sm font-bold shrink-0 ${inc ? 'text-emerald-600' : 'text-slate-700'}">${inc ? '+' : '-'}₱${this.formatMoney(Math.abs(parseFloat(t.Amount) || 0))}</span>
            </label>`;
        }).join('') : '<p class="text-center text-sm text-slate-400 py-10">No records to show.</p>';
        this.updateSelectCount();
    },

    updateSelectCount() {
        const n = this.selected.size;
        const d = document.getElementById('finSelDelete');
        if (d) d.disabled = !n;
        const t = document.getElementById('finSelDeleteText');
        if (t) t.textContent = n ? `Delete ${n} record${n === 1 ? '' : 's'}` : 'Delete';
        const all = document.getElementById('finSelAll');
        if (all) { const ids = this.visibleSelectIds(); all.textContent = ids.length && ids.every(id => this.selected.has(id)) ? 'Clear all' : 'Select all'; }
    },

    async deleteSelected() {
        const ids = [...this.selected];
        if (!ids.length || this._bulkBusy) return;
        if (!window.confirm(`Delete ${ids.length} record${ids.length === 1 ? '' : 's'}? You can undo it right after.`)) return;
        this._bulkBusy = true;
        const payloads = ids.map(id => this.findRawRecord(id)).filter(Boolean).map(tx => this.recordToPayload(tx));
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_finance_records', ids });
            if (res.status !== 'success') throw new Error(res.message || 'Could not delete.');
            this.closeSelectModal();
            let currentIds = ids;
            if (payloads.length) {
                this.pushHistory({
                    label: `delete ${ids.length} records`,
                    undo: async () => { currentIds = await this.saveRecordsApi(payloads); },
                    redo: async () => { await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_finance_records', ids: currentIds }); }
                }, `${ids.length} record${ids.length === 1 ? '' : 's'} deleted`);
            }
            this.refreshLedger();
        } catch (err) {
            window.Toast.show(err.message || 'Network error while deleting.', { kind: 'error' });
        } finally { this._bulkBusy = false; }
    },

    // ---- whole project ----
    async deleteProject(id, keepRecords) {
        const p = (this.rawData.projects || []).find(x => x.Project_ID === id);
        if (!p) return;
        const n = (this.rawData.transactions || []).filter(t => t.Project_ID === id).length;
        const name = p.Name || 'this project';
        const ok = keepRecords
            ? window.confirm(`Remove the project "${name}"?\n\nIts ${n} record${n === 1 ? '' : 's'} stay in your ledger without a project.`)
            : window.confirm(`Delete the project "${name}" and its ${n} record${n === 1 ? '' : 's'}?\n\nThis cannot be undone. Download a backup first if you are unsure.`);
        if (!ok) return;
        this.closeProjectOptions();
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_project', projectId: id, keepRecords: !!keepRecords });
            if (res.status !== 'success') throw new Error(res.message || 'Could not delete the project.');
            window.Toast.show(keepRecords ? `Project "${name}" removed. Its records were kept.` : `Project "${name}" and ${res.deleted} record${res.deleted === 1 ? '' : 's'} deleted.`, { kind: 'success' });
            this.refreshLedger();
        } catch (err) {
            window.Toast.show(err.message || 'Network error while deleting.', { kind: 'error' });
        }
    }
};
