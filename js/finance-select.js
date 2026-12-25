import { CONFIG, API } from './globals.js';

// Select several ledger rows and delete them in one go (undoable), from "Select" in a row's menu.
export const FinanceSelect = {
    selecting: false,
    selected: new Set(),

    initSelect() {
        const list = document.getElementById('financeGroupsContainer');
        if (!list || list._selectBound) return;
        list._selectBound = true;
        // While selecting, a tap on a row toggles it instead of opening the editor
        list.addEventListener('click', (e) => {
            if (!this.selecting) return;
            const tr = e.target.closest('tr[data-rid]');
            if (!tr) return;
            e.stopPropagation(); e.preventDefault();
            if (tr.dataset.ext === '1') return window.Toast.show('This row comes from another feature and cannot be deleted here.');
            this.toggleSelected(tr.dataset.rid);
        }, true);
        // Rows are re-drawn on every change: put the marks back
        new MutationObserver(() => { if (this.selecting) this.markSelected(); }).observe(list, { childList: true, subtree: true });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.selecting) this.exitSelect(); });
    },

    enterSelect(firstId) {
        this.initSelect();
        this.selecting = true;
        this.selected = new Set();
        document.getElementById('financeGroupsContainer')?.classList.add('fin-selecting');
        this.ensureSelectBar().classList.remove('hidden');
        if (firstId) this.toggleSelected(firstId); else this.updateSelectBar();
    },

    exitSelect() {
        this.selecting = false;
        this.selected = new Set();
        document.getElementById('financeGroupsContainer')?.classList.remove('fin-selecting');
        document.getElementById('finSelectBar')?.classList.add('hidden');
        this.markSelected();
    },

    toggleSelected(id) {
        if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
        this.markSelected();
        this.updateSelectBar();
    },

    markSelected() {
        document.querySelectorAll('#financeGroupsContainer tr[data-rid]').forEach((tr) => {
            const on = this.selecting && this.selected.has(tr.dataset.rid);
            if (on) { if (tr.dataset.sel !== '1') tr.dataset.sel = '1'; } else if (tr.dataset.sel) delete tr.dataset.sel;
        });
    },

    ensureSelectBar() {
        let bar = document.getElementById('finSelectBar');
        if (bar) return bar;
        document.body.insertAdjacentHTML('beforeend', `
            <div id="finSelectBar" role="toolbar" aria-label="Selected records" class="hidden fixed left-2 right-2 z-[96] bg-slate-800 text-white rounded-2xl shadow-2xl px-2 py-2 flex items-center gap-1" style="bottom:calc(env(safe-area-inset-bottom,0px) + 76px)">
                <span id="finSelectCount" class="flex-1 min-w-0 pl-2 text-sm font-bold truncate" role="status" aria-live="polite"></span>
                <button type="button" id="finSelectAll" class="tap-s h-9 px-3 rounded-xl text-xs font-bold hover:bg-white/10">Select all</button>
                <button type="button" id="finSelectDelete" class="tap-s h-9 px-3 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 disabled:opacity-40"><i class="fas fa-trash-can mr-1"></i>Delete</button>
                <button type="button" id="finSelectCancel" class="tap-s w-9 h-9 rounded-xl hover:bg-white/10" aria-label="Cancel selecting"><i class="fas fa-xmark"></i></button>
            </div>`);
        bar = document.getElementById('finSelectBar');
        document.getElementById('finSelectAll').addEventListener('click', () => {
            const rows = [...document.querySelectorAll('#financeGroupsContainer tr[data-rid]')].filter(tr => tr.dataset.ext !== '1');
            const all = rows.every(tr => this.selected.has(tr.dataset.rid));
            rows.forEach(tr => { if (all) this.selected.delete(tr.dataset.rid); else this.selected.add(tr.dataset.rid); });
            this.markSelected(); this.updateSelectBar();
        });
        document.getElementById('finSelectDelete').addEventListener('click', () => this.deleteSelected());
        document.getElementById('finSelectCancel').addEventListener('click', () => this.exitSelect());
        return bar;
    },

    updateSelectBar() {
        const n = this.selected.size;
        const c = document.getElementById('finSelectCount');
        if (c) c.textContent = n ? `${n} selected` : 'Tap rows to select';
        const d = document.getElementById('finSelectDelete');
        if (d) d.disabled = !n;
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
            this.exitSelect();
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
