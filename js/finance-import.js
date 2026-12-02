import { CONFIG, API } from './globals.js';

const SHEETJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

const HEADER_ALIASES = {
    date: ['date', 'transactiondate'],
    type: ['type', 'transactiontype'],
    amount: ['amount', 'total', 'value'],
    group: ['maingroup', 'group', 'category'],
    sub1: ['subgroup1', 'sub1', 'subgroup'],
    sub2: ['subgroup2', 'sub2'],
    sub3: ['subgroup3', 'sub3'],
    sub4: ['subgroup4', 'sub4'],
    sub5: ['subgroup5', 'sub5'],
    desc: ['description', 'desc', 'details', 'particulars', 'notes'],
    project: ['project', 'projectname', 'event']
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normHeader = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function parseCSV(text) {
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { cell += '"'; i++; }
                else inQuotes = false;
            } else cell += ch;
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === ',') {
            row.push(cell); cell = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); cell = '';
            rows.push(row); row = [];
        } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
}

function normalizeDate(val) {
    if (val === null || val === undefined || val === '') return '';
    let d;
    if (val instanceof Date) {
        d = new Date(val.getTime() + 12 * 3600 * 1000); // guards against SheetJS timezone drift
        if (isNaN(d.getTime())) return '';
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    d = new Date(s);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseAmount(val) {
    if (typeof val === 'number') return val;
    let s = String(val ?? '').trim();
    if (!s) return NaN;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    s = s.replace(/[^0-9.\-]/g, '');
    if (!s || s === '-' || s === '.') return NaN;
    const n = parseFloat(s);
    return negative ? -Math.abs(n) : n;
}

function loadSheetJS() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = SHEETJS_URL;
        s.onload = resolve;
        s.onerror = () => reject(new Error('Failed to load Excel parser. Check your connection.'));
        document.head.appendChild(s);
    });
}

export const FinanceImport = {
    importRows: [],

    initImport() {
        this.injectImportUI();

        document.getElementById('finImportBtn')?.addEventListener('click', () => this.openImportModal());
        document.getElementById('finImportCloseBtn')?.addEventListener('click', () => this.closeImportModal());
        document.getElementById('finImportCancelBtn')?.addEventListener('click', () => this.closeImportModal());
        document.getElementById('finImportFile')?.addEventListener('change', (e) => this.handleImportFile(e));
        document.getElementById('finImportConfirmBtn')?.addEventListener('click', () => this.submitImport());
        document.getElementById('finImportTemplateBtn')?.addEventListener('click', () => this.downloadImportTemplate());
    },

    injectImportUI() {
        if (document.getElementById('financeImportModal')) return;

        const recordBtn = document.querySelector('#financePanel button[onclick="FinanceManager.openRecordForm()"]');
        if (recordBtn && !document.getElementById('finImportBtn')) {
            recordBtn.insertAdjacentHTML('beforebegin', `
                <button id="finImportBtn" type="button" class="group relative bg-white border border-green-200 hover:border-green-400 text-green-600 hover:bg-green-50 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm flex items-center gap-1.5">
                    <i class="fas fa-file-import group-hover:scale-110 transition-transform"></i> <span class="hidden sm:inline">Import</span>
                </button>
            `);
        }

        document.getElementById('main-view').insertAdjacentHTML('beforeend', `
            <div id="financeImportModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
                <div class="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
                    <div class="bg-green-700 p-3 flex justify-between items-center shrink-0">
                        <h2 class="text-white font-bold text-base"><i class="fas fa-file-import mr-2"></i>Import Transactions</h2>
                        <button type="button" id="finImportCloseBtn" class="text-green-200 hover:text-white"><i class="fas fa-times text-lg"></i></button>
                    </div>
                    <div class="p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50 space-y-3">
                        <div class="flex flex-col sm:flex-row gap-2 sm:items-center">
                            <input type="file" id="finImportFile" accept=".csv,.xlsx,.xls" class="flex-1 text-xs border rounded-lg p-2 bg-white">
                            <button type="button" id="finImportTemplateBtn" class="px-3 py-2 text-xs font-bold text-green-700 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 transition"><i class="fas fa-download mr-1"></i>Template</button>
                        </div>
                        <p class="text-[10px] text-gray-500">Columns: Date, Type, Amount, Main Group, Sub Group 1-5, Description, Project. Required: Date, Amount, Main Group.</p>
                        <div id="finImportSummary" class="text-xs font-bold text-gray-700"></div>
                        <div id="finImportPreview" class="overflow-x-auto bg-white border rounded-lg hidden"></div>
                    </div>
                    <div class="p-3 border-t flex gap-3 bg-white shrink-0">
                        <button type="button" id="finImportCancelBtn" class="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-xl font-semibold hover:bg-gray-300 transition">Cancel</button>
                        <button type="button" id="finImportConfirmBtn" disabled class="flex-1 px-4 py-2 bg-green-600 text-white rounded-xl font-semibold hover:bg-green-700 transition disabled:opacity-50 disabled:cursor-not-allowed">Import</button>
                    </div>
                </div>
            </div>
        `);
    },

    openImportModal() {
        this.importRows = [];
        document.getElementById('finImportFile').value = '';
        document.getElementById('finImportSummary').innerHTML = '';
        const prev = document.getElementById('finImportPreview');
        prev.innerHTML = '';
        prev.classList.add('hidden');
        document.getElementById('finImportConfirmBtn').disabled = true;
        document.getElementById('financeImportModal').classList.remove('hidden');
    },

    closeImportModal() {
        document.getElementById('financeImportModal').classList.add('hidden');
    },

    downloadImportTemplate() {
        const csv = [
            'Date,Type,Amount,Main Group,Sub Group 1,Sub Group 2,Sub Group 3,Sub Group 4,Sub Group 5,Description,Project',
            '2026-12-01,Expense,250.50,Food,Groceries,,,,,Weekly groceries,',
            '2026-12-02,Income,1500,Salary,,,,,,December pay,',
            '2026-12-03,Expense,3200,Travel,Flights,,,,,Manila to Siargao,Siargao Trip'
        ].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'transactions_template.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },

    async handleImportFile(e) {
        const file = e.target.files[0];
        if (!file) return;

        const summary = document.getElementById('finImportSummary');
        summary.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Reading file...';

        try {
            const ext = file.name.split('.').pop().toLowerCase();
            let matrix;

            if (ext === 'csv') {
                matrix = parseCSV(await file.text());
            } else if (ext === 'xlsx' || ext === 'xls') {
                await loadSheetJS();
                const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
                const ws = wb.Sheets[wb.SheetNames[0]];
                matrix = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
            } else {
                throw new Error('Unsupported file type. Use .csv, .xlsx or .xls.');
            }

            this.importRows = this.buildImportRows(matrix);
            this.renderImportPreview();
        } catch (err) {
            this.importRows = [];
            summary.innerHTML = `<span class="text-red-600">${esc(err.message || 'Failed to read file.')}</span>`;
            document.getElementById('finImportPreview').classList.add('hidden');
            document.getElementById('finImportConfirmBtn').disabled = true;
        }
    },

    buildImportRows(matrix) {
        const nonEmpty = matrix.filter(r => r.some(c => String(c ?? '').trim() !== ''));
        if (nonEmpty.length < 2) throw new Error('File has no data rows.');

        const headerMap = {};
        nonEmpty[0].forEach((h, i) => {
            const n = normHeader(h);
            for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
                if (aliases.includes(n) && headerMap[field] === undefined) headerMap[field] = i;
            }
        });

        const missing = ['date', 'amount', 'group'].filter(f => headerMap[f] === undefined);
        if (missing.length) {
            const labels = { date: 'Date', amount: 'Amount', group: 'Main Group' };
            throw new Error('Missing required column(s): ' + missing.map(m => labels[m]).join(', '));
        }

        const get = (row, field) => headerMap[field] === undefined ? '' : row[headerMap[field]];
        const text = (v) => String(v ?? '').trim();

        return nonEmpty.slice(1).map((row, i) => {
            const errors = [];
            const date = normalizeDate(get(row, 'date'));
            if (!date) errors.push('Invalid date');

            let amount = parseAmount(get(row, 'amount'));
            if (isNaN(amount) || amount === 0) errors.push('Invalid amount');

            const typeRaw = text(get(row, 'type')).toLowerCase();
            let type = '';
            if (typeRaw) {
                if (['income', 'in', 'credit', 'cr'].includes(typeRaw)) type = 'Income';
                else if (['expense', 'out', 'debit', 'dr'].includes(typeRaw)) type = 'Expense';
                else errors.push('Invalid type');
            } else if (!isNaN(amount)) {
                type = amount < 0 ? 'Expense' : 'Income';
            }
            if (!isNaN(amount)) amount = Math.abs(amount);

            const group = text(get(row, 'group'));
            if (!group) errors.push('Missing main group');

            return {
                line: i + 2,
                errors,
                data: {
                    date, type, amount: isNaN(amount) ? '' : amount.toFixed(2), group,
                    subGroup1: text(get(row, 'sub1')),
                    subGroup2: text(get(row, 'sub2')),
                    subGroup3: text(get(row, 'sub3')),
                    subGroup4: text(get(row, 'sub4')),
                    subGroup5: text(get(row, 'sub5')),
                    description: text(get(row, 'desc')) || group,
                    project: text(get(row, 'project'))
                }
            };
        });
    },

    renderImportPreview() {
        const valid = this.importRows.filter(r => r.errors.length === 0);
        const invalid = this.importRows.length - valid.length;

        document.getElementById('finImportSummary').innerHTML =
            `<span class="text-green-700">${valid.length} valid</span>` +
            (invalid ? ` · <span class="text-red-600">${invalid} with errors (skipped)</span>` : '');

        const MAX_SHOWN = 200;
        const rowsHtml = this.importRows.slice(0, MAX_SHOWN).map(r => {
            const d = r.data;
            const bad = r.errors.length > 0;
            const path = [d.group, d.subGroup1, d.subGroup2, d.subGroup3, d.subGroup4, d.subGroup5].filter(Boolean).join(' › ');
            return `
            <tr class="border-b ${bad ? 'bg-red-50' : ''}">
                <td class="px-2 py-1.5 text-gray-400">${r.line}</td>
                <td class="px-2 py-1.5 whitespace-nowrap">${esc(d.date)}</td>
                <td class="px-2 py-1.5 ${d.type === 'Income' ? 'text-green-600' : 'text-red-600'} font-bold">${esc(d.type)}</td>
                <td class="px-2 py-1.5 text-right font-bold whitespace-nowrap">${esc(d.amount)}</td>
                <td class="px-2 py-1.5">${esc(path)}${d.project ? `<div class="text-[9px] text-indigo-600">${esc(d.project)}</div>` : ''}</td>
                <td class="px-2 py-1.5">${bad ? `<span class="text-red-600 font-bold">${esc(r.errors.join(', '))}</span>` : esc(d.description)}</td>
            </tr>`;
        }).join('');

        const more = this.importRows.length > MAX_SHOWN
            ? `<p class="text-[10px] text-gray-400 text-center py-2">Showing first ${MAX_SHOWN} of ${this.importRows.length} rows.</p>` : '';

        const prev = document.getElementById('finImportPreview');
        prev.innerHTML = `
            <table class="w-full text-left text-[11px] text-gray-700">
                <thead class="bg-gray-50 uppercase text-[9px] font-bold text-gray-500">
                    <tr><th class="px-2 py-1.5">#</th><th class="px-2 py-1.5">Date</th><th class="px-2 py-1.5">Type</th><th class="px-2 py-1.5 text-right">Amount</th><th class="px-2 py-1.5">Group</th><th class="px-2 py-1.5">Description</th></tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
            </table>${more}`;
        prev.classList.remove('hidden');

        const btn = document.getElementById('finImportConfirmBtn');
        btn.disabled = valid.length === 0;
        btn.innerText = valid.length ? `Import ${valid.length} Record${valid.length > 1 ? 's' : ''}` : 'Import';
    },

    async submitImport() {
        const valid = this.importRows.filter(r => r.errors.length === 0);
        if (!valid.length) return;

        const btn = document.getElementById('finImportConfirmBtn');
        const origText = btn.innerText;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Importing...';
        btn.disabled = true;

        try {
            // Resolve projects (create any that don't exist yet)
            const projectNames = [...new Set(valid.map(r => r.data.project).filter(Boolean))];
            const findProj = (name) => (this.rawData.projects || []).find(p => p.Name.toLowerCase() === name.toLowerCase());
            const toCreate = projectNames.filter(n => !findProj(n));

            if (toCreate.length) {
                for (const name of toCreate) {
                    await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'create_project', name });
                }
                const projRes = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_projects' });
                if (projRes.status === 'success') this.rawData.projects = projRes.projects;
            }

            const records = valid.map(r => {
                const d = r.data;
                const proj = d.project ? findProj(d.project) : null;
                return {
                    id: null,
                    date: d.date, type: d.type, group: d.group,
                    subGroup1: d.subGroup1, subGroup2: d.subGroup2, subGroup3: d.subGroup3,
                    subGroup4: d.subGroup4, subGroup5: d.subGroup5,
                    description: d.description, amount: d.amount,
                    projectId: proj ? proj.Project_ID : null,
                    attachment: null
                };
            });

            const CHUNK = 50;
            for (let i = 0; i < records.length; i += CHUNK) {
                const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, {
                    action: 'add_finance_records',
                    records: records.slice(i, i + CHUNK)
                });
                if (data.status !== 'success') {
                    throw new Error(`Saved ${i} of ${records.length} records. Error: ${data.message || 'Unknown error'}`);
                }
            }

            this.closeImportModal();
            this.refreshLedger();
            alert(`Imported ${records.length} record(s) successfully.`);
        } catch (err) {
            alert(err.message || 'Import failed. Please check your connection.');
            this.refreshLedger();
        } finally {
            btn.innerText = origText;
            btn.disabled = false;
        }
    }
};
