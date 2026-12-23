import { CONFIG, State } from './globals.js';

const post = async (payload) => (await fetch(`${CONFIG.API_BASE}${CONFIG.ENDPOINTS.POST_ACTION}`, { method: 'POST', body: JSON.stringify({ ...payload, userId: State.currentUser.id }) })).json();
const toast = (m, kind) => window.Toast?.show(m, { kind });

export const BackupManager = {
    summary(b) {
        const t = b.tables || {};
        const n = (k) => (Array.isArray(t[k]) ? t[k].length : 0);
        return `${n('Finance_Transactions')} transactions, ${n('Projects')} projects, ${n('Teaching_Hours')} teaching entries, ${n('Lotto_Bets')} lotto tickets, ${n('Balance_Items')} loans, ${n('Budgets')} budgets, ${n('Recurring_Transactions')} recurring`;
    },

    async download() {
        const btn = document.getElementById('backupDownloadBtn');
        if (btn) btn.disabled = true;
        try {
            const r = await post({ action: 'export_backup' });
            if (r.status !== 'success') return toast(r.message || 'Could not create the backup.', 'error');
            const blob = new Blob([JSON.stringify(r.backup)], { type: 'application/json' });
            const a = document.createElement('a');
            const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
            a.href = URL.createObjectURL(blob);
            a.download = `my-finances-backup-${day}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 4000);
            toast('Backup downloaded. Keep it private: it holds your personal data.', 'success');
        } catch { toast('Connection error while creating the backup.', 'error'); }
        finally { if (btn) btn.disabled = false; }
    },

    async restore(file) {
        if (!file) return;
        let backup;
        try { backup = JSON.parse(await file.text()); } catch { return toast('That file is not a valid backup.', 'error'); }
        if (!backup || backup.app !== 'my-finances-backup') return toast('That file is not a My Finances backup.', 'error');
        const when = backup.createdAt ? new Date(backup.createdAt).toLocaleString() : 'unknown date';
        if (!window.confirm(`Restore backup from ${when}?\n\n${BackupManager.summary(backup)}\n\nItems in the file replace the same items here. Nothing else is deleted.`)) return;
        try {
            const r = await post({ action: 'import_backup', backup });
            if (r.status !== 'success') return toast(r.message || 'Restore failed.', 'error');
            toast('Backup restored. Reloading...', 'success');
            setTimeout(() => location.reload(), 1200);
        } catch { toast('Connection error while restoring.', 'error'); }
    },

    init() {
        window.BackupManager = BackupManager;
        document.getElementById('backupDownloadBtn')?.addEventListener('click', () => BackupManager.download());
        const input = document.getElementById('backupFileInput');
        document.getElementById('backupRestoreBtn')?.addEventListener('click', () => input?.click());
        input?.addEventListener('change', async () => { const f = input.files[0]; input.value = ''; await BackupManager.restore(f); });
    },
};
