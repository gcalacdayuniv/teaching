import { API } from './globals.js';
import { CONFIG } from './globals.js';

const MAX_HISTORY = 30;

// Undo / redo for ledger changes made on this screen (add, edit, delete).
// Each entry is { label, undo(), redo() }; undo/redo keep whatever ids they need in a closure.
export const FinanceHistory = {
    historyStack: { undo: [], redo: [] },
    _toastTimer: null,

    initHistory() {
        if (document.getElementById('finToast')) return;
        document.body.insertAdjacentHTML('beforeend', `
            <div id="finToast" role="status" aria-live="polite" class="hidden fixed left-4 z-[55] max-w-md items-center gap-3 bg-slate-900 text-white rounded-xl shadow-xl pl-4 pr-2 py-2.5" style="right:88px;bottom:calc(58px + env(safe-area-inset-bottom) + 16px)">
                <span id="finToastMsg" class="flex-1 min-w-0 text-sm font-semibold truncate"></span>
                <button type="button" id="finToastAction" class="shrink-0 text-sm font-bold text-blue-300 hover:text-blue-200 px-2 py-1"></button>
                <button type="button" id="finToastClose" class="shrink-0 text-slate-400 hover:text-white w-7 h-7" aria-label="Dismiss"><i class="fas fa-times text-xs"></i></button>
            </div>`);
        document.getElementById('finToastClose').addEventListener('click', () => this.hideToast());
        document.addEventListener('keydown', (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
            if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
            if (!document.getElementById('financePanel') || document.getElementById('financePanel').offsetParent === null) return;
            e.preventDefault();
            e.shiftKey ? this.redoLast() : this.undoLast();
        });
    },

    // ---- helpers shared by the form, undo and redo ----
    recordToPayload(tx) {
        return {
            date: this.getGMT8Date(tx.Date), type: tx.Type, group: tx.Main_Group || '',
            subGroup1: tx.Sub_Group_1 || '', subGroup2: tx.Sub_Group_2 || '', subGroup3: tx.Sub_Group_3 || '',
            subGroup4: tx.Sub_Group_4 || '', subGroup5: tx.Sub_Group_5 || '',
            description: tx.Description || '', amount: tx.Amount, projectId: tx.Project_ID || null,
            attachment: tx.Attachment || null,
            regularity: tx.Regularity || null, necessity: tx.Necessity || null, excluded: Number(tx.Exclude_From_Total) === 1
        };
    },

    findRawRecord(id) {
        return (this.rawData.transactions || []).find(t => (t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id) == id);
    },

    async saveRecordsApi(records) {
        const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'add_finance_records', records });
        if (res.status !== 'success') throw new Error(res.message || 'Could not save.');
        return res.createdIds || [];
    },

    async deleteRecordApi(id) {
        const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_finance_record', recordId: id });
        if (res.status !== 'success') throw new Error(res.message || 'Could not delete.');
    },

    // ---- stack ----
    pushHistory(entry, message) {
        const h = this.historyStack;
        h.undo.push(entry);
        if (h.undo.length > MAX_HISTORY) h.undo.shift();
        h.redo.length = 0;
        this.showToast(message, 'Undo', () => this.undoLast());
        this.refreshHistoryMenu();
    },

    async undoLast() {
        const h = this.historyStack;
        const entry = h.undo.pop();
        if (!entry) return;
        try {
            await entry.undo();
            h.redo.push(entry);
            this.showToast(`Undone: ${entry.label}`, 'Redo', () => this.redoLast());
        } catch (err) {
            h.undo.push(entry);
            this.showToast(err.message || 'Undo failed', null);
        }
        this.refreshHistoryMenu();
        this.refreshLedger();
    },

    async redoLast() {
        const h = this.historyStack;
        const entry = h.redo.pop();
        if (!entry) return;
        try {
            await entry.redo();
            h.undo.push(entry);
            this.showToast(`Redone: ${entry.label}`, 'Undo', () => this.undoLast());
        } catch (err) {
            h.redo.push(entry);
            this.showToast(err.message || 'Redo failed', null);
        }
        this.refreshHistoryMenu();
        this.refreshLedger();
    },

    showToast(message, actionLabel, onAction) {
        const t = document.getElementById('finToast');
        if (!t) return;
        document.getElementById('finToastMsg').textContent = message;
        const a = document.getElementById('finToastAction');
        a.textContent = actionLabel || '';
        a.classList.toggle('hidden', !actionLabel);
        a.onclick = () => { this.hideToast(); onAction?.(); };
        t.classList.remove('hidden');
        t.classList.add('flex');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => this.hideToast(), 7000);
    },

    hideToast() {
        const t = document.getElementById('finToast');
        t?.classList.add('hidden');
        t?.classList.remove('flex');
    },

    // Keeps the header Undo / Redo icons in step with the stacks (tooltip names the action)
    refreshHistoryMenu() {
        const { undo, redo } = this.historyStack;
        const set = (id, stack, verb) => {
            const b = document.getElementById(id);
            if (!b) return;
            const top = stack[stack.length - 1];
            b.disabled = !top;
            const t = top ? `${verb}: ${top.label}` : verb;
            b.title = t;
            b.setAttribute('aria-label', t);
        };
        set('finUndoBtn', undo, 'Undo');
        set('finRedoBtn', redo, 'Redo');
    }
};
