import { API } from './globals.js';
import { CONFIG } from './globals.js';

const MAX_HISTORY = 30;

// Undo / redo for ledger changes made on this screen (add, edit, delete).
// Each entry is { label, undo(), redo() }; undo/redo keep whatever ids they need in a closure.
export const FinanceHistory = {
    historyStack: { undo: [], redo: [] },

    initHistory() {
        if (this._historyInit) return;
        this._historyInit = true;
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

    // Shown through the shared toast stack (js/toast.js); Undo / Redo ride along as the action
    showToast(message, actionLabel, onAction) {
        window.Toast.show(message, { actions: actionLabel ? [{ label: actionLabel, run: onAction }] : [], kind: /fail|could not|error/i.test(message) ? 'error' : 'info' });
    },
    hideToast() {},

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
