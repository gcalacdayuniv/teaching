const HEADERS = ['Date', 'Type', 'Amount', 'Main Group', 'Sub Group 1', 'Sub Group 2', 'Sub Group 3', 'Sub Group 4', 'Sub Group 5', 'Description', 'Project', 'Regularity', 'Need/Want', 'Not Counted'];

// Neutralises spreadsheet formulas in text cells (=, +, -, @ at the start) so an exported
// description can never execute when the file is opened in Excel or Sheets.
const safeText = (v) => {
    const s = String(v ?? '');
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

const csvCell = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const FinanceExport = {
    initExport() {
        this.injectExportUI();

        document.getElementById('finExportBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            document.getElementById('finExportMenu')?.classList.toggle('hidden');
        });
        document.getElementById('finExportMenu')?.addEventListener('click', (e) => {
            const opt = e.target.closest('button[data-format]');
            if (!opt) return;
            document.getElementById('finExportMenu').classList.add('hidden');
            this.exportLedger(opt.dataset.format);
        });
        document.addEventListener('click', () => document.getElementById('finExportMenu')?.classList.add('hidden'));
    },

    injectExportUI() {
        const recordBtn = document.querySelector('#financePanel button[onclick="FinanceManager.openRecordForm()"]');
        if (!recordBtn || document.getElementById('finExportBtn')) return;

        recordBtn.insertAdjacentHTML('beforebegin', `
            <div class="relative">
                <button id="finExportBtn" type="button" title="Export ledger" class="group bg-white border border-sky-200 hover:border-sky-400 text-sky-600 hover:bg-sky-50 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm flex items-center gap-1.5">
                    <i class="fas fa-file-export group-hover:scale-110 transition-transform"></i> <span class="hidden sm:inline">Export</span>
                </button>
                <div id="finExportMenu" class="hidden absolute right-0 mt-2 w-44 bg-white rounded-xl shadow-xl border border-slate-100 py-1 z-30 text-sm">
                    <button type="button" data-format="csv" class="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2"><i class="fas fa-file-csv text-emerald-600 w-4"></i> CSV (.csv)</button>
                </div>
            </div>
        `);
    },

    // Rows in the same column layout the Import feature reads, so an export can be re-imported.
    buildExportMatrix(src) {
        const f = src || this.filtered || { transactions: [], teachingHours: [] };
        const rows = this.normalizeLedger(f.transactions, f.teachingHours, this.rawData.projects, true);
        return rows.map(r => [
            r.date, r.type, Number(r.amount.toFixed(2)), safeText(r.group),
            safeText(r.sub[0]), safeText(r.sub[1]), safeText(r.sub[2]), safeText(r.sub[3]), safeText(r.sub[4]),
            safeText(r.description), safeText(r.project),
            safeText(r.regularity), safeText(r.necessity), r.excluded ? 'Yes' : ''
        ]);
    },

    exportFileName(ext) {
        const from = document.getElementById('finFilterFrom')?.value || 'start';
        const to = document.getElementById('finFilterTo')?.value || 'end';
        return `ledger_${from}_to_${to}.${ext}`;
    },

    downloadBlob(blob, name) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },

    // Every record of one project (whole history, not just the date range), in the same layout Import reads
    exportProject(id) {
        const p = (this.rawData.projects || []).find(x => x.Project_ID === id);
        const tx = (this.rawData.transactions || []).filter(t => t.Project_ID === id);
        const matrix = this.buildExportMatrix({ transactions: tx, teachingHours: [] });
        if (!matrix.length) { window.Toast.show('This project has no records to export yet.'); return; }
        const csv = [HEADERS, ...matrix].map(row => row.map(csvCell).join(',')).join('\r\n');
        const name = String(p?.Name || 'project').replace(/[^\w-]+/g, '_').slice(0, 40) || 'project';
        this.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }), `project_${name}.csv`);
    },

    // Any list of raw records as a CSV download (used by "select several")
    exportRecords(tx, fileName) {
        const matrix = this.buildExportMatrix({ transactions: tx, teachingHours: [] });
        if (!matrix.length) { window.Toast.show('Nothing to export.', { kind: 'info' }); return; }
        const csv = [HEADERS, ...matrix].map(row => row.map(csvCell).join(',')).join('\r\n');
        this.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }), fileName);
    },

    async exportLedger(format) {
        const matrix = this.buildExportMatrix();
        if (!matrix.length) {
            window.Toast.show('There are no records in the current date range to export.', { kind: 'info' });
            return;
        }

        try {
            const csv = [HEADERS, ...matrix].map(row => row.map(csvCell).join(',')).join('\r\n');
            // BOM so Excel opens UTF-8 (₱, accents) correctly
            this.downloadBlob(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }), this.exportFileName('csv'));
        } catch (err) {
            window.Toast.show(err.message || 'Export failed.', { kind: 'error' });
        }
    }
};
