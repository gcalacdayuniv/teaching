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
                        <h3 id="finSelTitle" class="text-base font-extrabold text-slate-800">Select records</h3>
                        <button type="button" id="finSelClose" class="tap-s w-9 h-9 rounded-full hover:bg-slate-100 text-slate-500" aria-label="Close"><i class="fas fa-xmark"></i></button>
                    </div>
                    <div class="px-4 pb-2 flex gap-2">
                        <input id="finSelSearch" type="search" placeholder="Search records" class="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 text-sm" aria-label="Search records">
                        <button type="button" id="finSelAll" class="h-10 px-3 rounded-xl bg-slate-100 text-xs font-bold text-slate-700 whitespace-nowrap">Select all</button>
                    </div>
                    <p class="px-4 pb-1 text-[11px] text-slate-400">Records in the current filter, grouped. Tap a group to open or close it; tick a group to pick all of it.</p>
                    <div id="finSelList" class="flex-1 overflow-y-auto px-2 border-y border-slate-100" style="min-height:120px"></div>
                    <div class="p-3 flex gap-2" style="padding-bottom:calc(env(safe-area-inset-bottom,0px) + 12px)">
                        <button type="button" id="finSelCancel" class="h-11 px-3 rounded-xl border border-slate-200 text-sm font-bold text-slate-600">Cancel</button>
                        <button type="button" id="finSelExport" class="flex-1 h-11 rounded-xl bg-sky-600 text-white text-sm font-bold disabled:opacity-40"><i class="fas fa-file-export mr-1.5"></i><span id="finSelExportText">Export</span></button>
                        <button type="button" id="finSelDelete" class="flex-1 h-11 rounded-xl bg-red-600 text-white text-sm font-bold disabled:opacity-40"><i class="fas fa-trash-can mr-1.5"></i><span id="finSelDeleteText">Delete</span></button>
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
                const gcb = e.target.closest('input[data-sel-grp]');
                if (gcb) {
                    const ids = (this._selGroups[gcb.dataset.selGrp] || []);
                    ids.forEach(id => { if (gcb.checked) this.selected.add(id); else this.selected.delete(id); });
                    return this.renderSelectList();
                }
                const cb = e.target.closest('input[data-sel-id]'); if (!cb) return;
                if (cb.checked) this.selected.add(cb.dataset.selId); else this.selected.delete(cb.dataset.selId);
                this.updateSelectCount();
            });
            document.getElementById('finSelList').addEventListener('click', (e) => {
                const t = e.target.closest('[data-sel-tog]'); if (!t) return;
                const k = t.dataset.selTog;
                if (this._selClosed.has(k)) this._selClosed.delete(k); else this._selClosed.add(k);
                this.renderSelectList();
            });
            document.getElementById('finSelAll').addEventListener('click', () => {
                const ids = this.visibleSelectIds();
                const all = ids.length && ids.every(id => this.selected.has(id));
                ids.forEach(id => { if (all) this.selected.delete(id); else this.selected.add(id); });
                this.renderSelectList();
            });
            document.getElementById('finSelDelete').addEventListener('click', () => this.deleteSelected());
            document.getElementById('finSelExport').addEventListener('click', () => this.exportSelected());
            document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !m.classList.contains('hidden')) close(); });
        }
        document.getElementById('finSelSearch').value = '';
        // Groups start closed (easier to pick whole groups), except the one holding the record that was tapped; a short list starts open
        this._selClosed = new Set();
        if (this._selAll.length > 25) {
            const open = firstId && this._selAll.find(t => this.recordKey(t) === String(firstId));
            this.selGroupTree(this._selAll).forEach(g => {
                if (!open || this.mainOf(open) !== g.name) this._selClosed.add('m|' + g.name);
                else g.subs.forEach(sg => { if (sg.name && sg.rows.every(t => this.recordKey(t) !== String(firstId))) this._selClosed.add('s|' + g.name + '|' + sg.name); });
            });
        }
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

    mainOf(t) { return String(t.Main_Group || '').trim() || '(No group)'; },

    // Main group > sub-group 1 > records (the sub level only when a group really has sub-groups)
    selGroupTree(rows) {
        const map = new Map();
        rows.forEach(t => {
            const g = this.mainOf(t); if (!map.has(g)) map.set(g, new Map());
            const sub = String(t.Sub_Group_1 || '').trim(), sm = map.get(g);
            if (!sm.has(sub)) sm.set(sub, []);
            sm.get(sub).push(t);
        });
        return [...map].map(([name, sm]) => {
            const subs = [...sm].map(([n, r]) => ({ name: n, rows: r }));
            return { name, subs, rows: subs.flatMap(x => x.rows), nested: subs.some(x => x.name) };
        });
    },

    renderSelectList() {
        const box = document.getElementById('finSelList');
        const rows = this.selectRowsShown();
        const searching = !!(document.getElementById('finSelSearch')?.value || '').trim();
        const scroll = box.scrollTop;
        this._selGroups = {};
        const money = (t) => { const inc = t.Type === 'Income'; return `<span class="text-sm font-bold shrink-0 ${inc ? 'text-emerald-600' : 'text-slate-700'}">${inc ? '+' : '-'}₱${this.formatMoney(Math.abs(parseFloat(t.Amount) || 0))}</span>`; };
        const row = (t) => {
            const id = this.recordKey(t);
            const sub = [this.getGMT8Date(t.Date), t.Sub_Group_1].filter(Boolean).join(' · ');
            return `<label class="flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" data-sel-id="${esc(id)}" class="w-5 h-5 shrink-0 accent-red-600" ${this.selected.has(id) ? 'checked' : ''}>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(t.Description || t.Main_Group || '(no description)')}</span><span class="block text-[11px] text-slate-400 truncate">${esc(sub)}</span></span>
                ${money(t)}
            </label>`;
        };
        const net = (rs) => rs.reduce((a, t) => a + (t.Type === 'Income' ? 1 : -1) * Math.abs(parseFloat(t.Amount) || 0), 0);
        const head = (key, label, rs, level) => {
            this._selGroups[key] = rs.map(t => this.recordKey(t));
            const n = rs.filter(t => this.selected.has(this.recordKey(t))).length;
            const closed = !searching && this._selClosed.has(key);
            const v = net(rs);
            return `<div class="flex items-center gap-2 px-2 py-2 ${level ? 'ml-5' : 'bg-slate-50 rounded-xl'}">
                <input type="checkbox" data-sel-grp="${esc(key)}" aria-label="Select all in ${esc(label)}" class="w-5 h-5 shrink-0 accent-red-600" ${n === rs.length ? 'checked' : ''} data-partial="${n > 0 && n < rs.length ? 1 : 0}">
                <button type="button" data-sel-tog="${esc(key)}" aria-expanded="${!closed}" class="flex-1 min-w-0 flex items-center gap-2 text-left h-7"><span class="flex-1 min-w-0 truncate text-sm ${level ? 'font-semibold text-slate-700' : 'font-extrabold text-slate-800'}">${esc(label)}</span><span class="text-[11px] text-slate-400 shrink-0"><span data-sel-cnt="${esc(key)}">${n ? n + '/' : ''}</span>${rs.length} · ${v < 0 ? '-' : '+'}₱${this.formatMoney(Math.abs(v))}</span><i class="fas fa-chevron-${closed ? 'down' : 'up'} text-[10px] text-slate-400 w-3"></i></button>
            </div>`;
        };
        box.innerHTML = rows.length ? this.selGroupTree(rows).map((g) => {
            const mk = 'm|' + g.name, closed = !searching && this._selClosed.has(mk);
            let body = '';
            if (!closed) body = g.nested
                ? g.subs.map((sg) => { const sk = 's|' + g.name + '|' + sg.name, sc = !searching && this._selClosed.has(sk); return head(sk, sg.name || '(No sub-group)', sg.rows, 1) + (sc ? '' : `<div class="ml-5">${sg.rows.map(row).join('')}</div>`); }).join('')
                : `<div class="ml-2">${g.rows.map(row).join('')}</div>`;
            return `<div class="py-1">${head(mk, g.name, g.rows, 0)}${body}</div>`;
        }).join('') : '<p class="text-center text-sm text-slate-400 py-10">No records to show.</p>';
        box.querySelectorAll('input[data-partial="1"]').forEach(c => { c.indeterminate = true; });
        box.scrollTop = scroll;
        this.updateSelectCount();
    },

    updateSelectCount() {
        const n = this.selected.size;
        const d = document.getElementById('finSelDelete');
        if (d) d.disabled = !n;
        const t = document.getElementById('finSelDeleteText');
        if (t) t.textContent = n ? `Delete ${n}` : 'Delete';
        // group tickboxes and counts follow the row ticks without redrawing the list
        document.querySelectorAll('#finSelList input[data-sel-grp]').forEach((c) => {
            const ids = this._selGroups[c.dataset.selGrp] || [], k = ids.filter(id => this.selected.has(id)).length;
            c.checked = !!ids.length && k === ids.length; c.indeterminate = k > 0 && k < ids.length;
            const sp = document.querySelector(`#finSelList [data-sel-cnt="${CSS.escape(c.dataset.selGrp)}"]`); if (sp) sp.textContent = k ? k + '/' : '';
        });
        const x = document.getElementById('finSelExport'); if (x) x.disabled = !n;
        const xt = document.getElementById('finSelExportText'); if (xt) xt.textContent = n ? `Export ${n}` : 'Export';
        const all = document.getElementById('finSelAll');
        if (all) { const ids = this.visibleSelectIds(); all.textContent = ids.length && ids.every(id => this.selected.has(id)) ? 'Clear all' : 'Select all'; }
    },

    // Selected records as a CSV in the same layout Import reads
    exportSelected() {
        const ids = [...this.selected];
        const tx = ids.map(id => this.findRawRecord(id)).filter(Boolean);
        if (!tx.length) return;
        this.exportRecords(tx, `records_${new Date().toISOString().slice(0, 10)}_${tx.length}.csv`);
        window.Toast.show(`${tx.length} record${tx.length === 1 ? '' : 's'} exported.`, { kind: 'success' });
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
