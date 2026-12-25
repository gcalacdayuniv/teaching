import { CONFIG, API } from './globals.js';
import { esc } from './format.js';

const SHEETJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';

export const HEADER_ALIASES = {
    date: ['date', 'transactiondate'],
    type: ['type', 'transactiontype'],
    amount: ['amount', 'total', 'value', 'cost', 'price', 'amt'],
    group: ['maingroup', 'group', 'category'],
    sub1: ['subgroup1', 'sub1', 'subgroup'],
    sub2: ['subgroup2', 'sub2'],
    sub3: ['subgroup3', 'sub3'],
    sub4: ['subgroup4', 'sub4'],
    sub5: ['subgroup5', 'sub5'],
    desc: ['description', 'desc', 'details', 'particulars', 'notes', 'item', 'name', 'title', 'expense'],
    project: ['project', 'projectname', 'event'],
    regularity: ['regularity', 'regular', 'recurrence'],
    necessity: ['necessity', 'needwant', 'needorwant', 'needswants', 'need'],
    excluded: ['notcounted', 'excludefromtotal', 'exclude', 'excluded', 'dontcount']
};
export const normHeader = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Excel in many regions saves CSV with ; (or tabs) instead of commas: look at the header line and pick the one used most
function sniffDelimiter(text) {
    const first = text.split(/\r\n|\n|\r/, 1)[0] || '';
    let best = ',', bestN = 0, q = false;
    const n = { ',': 0, ';': 0, '\t': 0 };
    for (const ch of first) { if (ch === '"') q = !q; else if (!q && ch in n) n[ch]++; }
    for (const d of [',', ';', '\t']) if (n[d] > bestN) { best = d; bestN = n[d]; }
    return best;
}

export function parseCSV(text) {
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const delim = sniffDelimiter(text);

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { cell += '"'; i++; }
                else inQuotes = false;
            } else cell += ch;
        } else if (ch === '"') {
            inQuotes = true;
        } else if (ch === delim) {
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

export function normalizeDate(val, fmt = 'mdy') {
    if (val === null || val === undefined || val === '') return '';
    let d;
    if (val instanceof Date) {
        d = new Date(val.getTime() + 12 * 3600 * 1000); // guards against SheetJS timezone drift
        if (isNaN(d.getTime())) return '';
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

    // Numeric dates with / - . separators are read using the selected format
    const toISO = (y, mo, day) => {
        const dt = new Date(Date.UTC(y, mo - 1, day));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== day) return '';
        return `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    };
    let m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    if (m) return toISO(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/);
    if (m) {
        const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
        return fmt === 'dmy' ? toISO(year, +m[2], +m[1]) : toISO(year, +m[1], +m[2]);
    }

    d = new Date(s);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseAmount(val) {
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

export function loadSheetJS() {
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
    importMatrix: null,

    initImport() {
        this.injectImportUI();

        document.getElementById('finImportBtn')?.addEventListener('click', () => this.openImportModal());
        document.getElementById('finImportCloseBtn')?.addEventListener('click', () => this.closeImportModal());
        document.getElementById('finImportCancelBtn')?.addEventListener('click', () => this.closeImportModal());
        document.getElementById('finImportFile')?.addEventListener('change', (e) => this.handleImportFile(e));
        document.getElementById('finImportDateFormat')?.addEventListener('change', () => this.reparseImport());
        ['finImportDefReg', 'finImportDefNec', 'finImportDefExcl'].forEach(id => document.getElementById(id)?.addEventListener('change', () => this.reparseImport()));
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
                    <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-center shrink-0">
                        <h2 class="text-slate-800 font-bold text-base"><i class="fas fa-file-import mr-2 text-emerald-600"></i>Import Transactions</h2>
                        <button type="button" id="finImportCloseBtn" class="text-slate-400 hover:text-slate-700"><i class="fas fa-times text-lg"></i></button>
                    </div>
                    <div class="p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50 space-y-3">
                        <p id="finImportProjNote" class="hidden text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-xl px-3 py-2"></p>
                        <label for="finImportFile" class="flex flex-col items-center justify-center gap-1 border-2 border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/40 rounded-2xl py-6 px-3 cursor-pointer transition text-center bg-white">
                            <i class="fas fa-cloud-arrow-up text-2xl text-slate-400"></i>
                            <span id="finImportFileName" class="text-sm font-semibold text-slate-700 break-all">Choose a CSV or Excel file</span>
                            <span class="text-[11px] text-slate-400">.csv, .xlsx, .xls</span>
                        </label>
                        <input type="file" id="finImportFile" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="hidden">
                        <div class="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
                            <div class="flex items-center gap-2">
                                <label for="finImportDateFormat" class="text-xs font-semibold text-slate-600 whitespace-nowrap">Date format</label>
                                <select id="finImportDateFormat" class="border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500">
                                    <option value="mdy" selected>MM/DD/YYYY</option>
                                    <option value="dmy">DD/MM/YYYY</option>
                                </select>
                            </div>
                            <button type="button" id="finImportTemplateBtn" class="px-3 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl hover:bg-emerald-100 transition"><i class="fas fa-download mr-1"></i>Download Template</button>
                        </div>
                        <div class="rounded-xl bg-white border border-slate-100 p-2.5 space-y-2">
                            <p class="text-[11px] font-bold text-slate-600">Defaults for blank cells <span class="font-normal text-slate-400">(a value in the file always wins)</span></p>
                            <div class="grid grid-cols-2 gap-2">
                                <select id="finImportDefReg" aria-label="Default regularity" class="border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"><option value="">Regularity: none</option><option>Fixed</option><option>Regular</option><option>Occasional</option><option>One-time</option></select>
                                <select id="finImportDefNec" aria-label="Default need or want" class="border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500"><option value="">Need/Want: none</option><option>Need</option><option>Want</option><option>Savings</option></select>
                            </div>
                            <label class="flex items-center gap-2 text-xs font-semibold text-slate-600"><input type="checkbox" id="finImportDefExcl" class="w-4 h-4"> Don't count in net balance</label>
                        </div>
                        <p class="text-[11px] text-slate-500 leading-relaxed">Columns: Date, Type, Amount, Main Group, Sub Group 1-5, Description, Project, plus optional Regularity (Fixed, Regular, Occasional, One-time), Need/Want (Need, Want, Savings) and Not Counted (Yes/No). Required: Date, Amount, Main Group. <span class="text-slate-400">YYYY-MM-DD and Excel date cells are always read correctly.</span></p>
                        <div id="finImportSummary" class="text-xs font-bold text-slate-700"></div>
                        <div id="finImportPreview" class="overflow-x-auto bg-white border border-slate-100 rounded-xl hidden"></div>
                    </div>
                    <div class="p-3 border-t border-slate-100 flex gap-3 bg-white shrink-0">
                        <button type="button" id="finImportCancelBtn" class="flex-1 px-4 py-2.5 bg-slate-100 text-slate-700 rounded-xl font-semibold hover:bg-slate-200 transition">Cancel</button>
                        <button type="button" id="finImportConfirmBtn" disabled class="flex-1 px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-700 text-white rounded-xl font-semibold hover:from-emerald-700 hover:to-emerald-800 transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed">Import</button>
                    </div>
                </div>
            </div>
        `);
    },

    // projectId: import straight into that project (the file's Project column is ignored)
    openImportModal(projectId) {
        this.importProject = (typeof projectId === 'string' && (this.rawData.projects || []).find(x => x.Project_ID === projectId)) || null;
        const note = document.getElementById('finImportProjNote');
        if (note) { note.classList.toggle('hidden', !this.importProject); note.textContent = this.importProject ? `Every row goes into the project "${this.importProject.Name}".` : ''; }
        this.importRows = [];
        this.importMatrix = null;
        document.getElementById('finImportFile').value = '';
        document.getElementById('finImportFileName').textContent = 'Choose a CSV or Excel file';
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
            'Date,Type,Amount,Main Group,Sub Group 1,Sub Group 2,Sub Group 3,Sub Group 4,Sub Group 5,Description,Project,Regularity,Need/Want,Not Counted',
            '2026-12-01,Expense,250.50,Food,Groceries,,,,,Weekly groceries,,Regular,Need,',
            '2026-12-02,Income,1500,Salary,,,,,,December pay,,Fixed,,',
            '2026-12-03,Expense,3200,Travel,Flights,,,,,Manila to Siargao,Siargao Trip,One-time,Want,Yes'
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
        document.getElementById('finImportFileName').textContent = file.name;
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

            this.importMatrix = matrix;
            this.importRows = this.buildImportRows(matrix);
            this.renderImportPreview();
        } catch (err) {
            this.importMatrix = null;
            this.importRows = [];
            summary.innerHTML = `<span class="text-red-600">${esc(err.message || 'Failed to read file.')}</span>`;
            document.getElementById('finImportPreview').classList.add('hidden');
            document.getElementById('finImportConfirmBtn').disabled = true;
        }
    },

    reparseImport() {
        if (!this.importMatrix) return;
        try {
            this.importRows = this.buildImportRows(this.importMatrix);
            this.renderImportPreview();
        } catch (err) {
            document.getElementById('finImportSummary').innerHTML = `<span class="text-red-600">${esc(err.message)}</span>`;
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
            const date = normalizeDate(get(row, 'date'), document.getElementById('finImportDateFormat')?.value || 'mdy');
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
                    project: this.importProject ? this.importProject.Name : text(get(row, 'project')),
                    ...this.resolveImportTags(type, get(row, 'regularity'), get(row, 'necessity'), get(row, 'excluded'))
                }
            };
        });
    },

    // Tags from the file win; blank or unrecognised cells fall back to the defaults chosen in the window
    resolveImportTags(type, reg, nec, excl) {
        const dReg = document.getElementById('finImportDefReg')?.value || '';
        const dNec = document.getElementById('finImportDefNec')?.value || '';
        const dEx = !!document.getElementById('finImportDefExcl')?.checked;
        const flag = this.parseFlag(excl);
        return {
            regularity: this.normRegularity(reg) || dReg,
            necessity: type === 'Expense' ? (this.normNecessity(nec) || dNec) : '',
            excluded: flag === null ? dEx : flag
        };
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
                <td class="px-2 py-1.5">${bad ? `<span class="text-red-600 font-bold">${esc(r.errors.join(', '))}</span>` : esc(d.description)}${(d.regularity || d.necessity || d.excluded) ? `<div class="text-[9px] text-violet-600">${esc([d.regularity, d.necessity, d.excluded ? 'Not counted' : ''].filter(Boolean).join(' · '))}</div>` : ''}</td>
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
                    attachment: null,
                    regularity: d.regularity || null, necessity: d.necessity || null, excluded: !!d.excluded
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
            window.Toast.show(`Imported ${records.length} record(s) successfully.`, { kind: 'success' });
        } catch (err) {
            window.Toast.show(err.message || 'Import failed. Please check your connection.', { kind: 'error' });
            this.refreshLedger();
        } finally {
            btn.innerText = origText;
            btn.disabled = false;
        }
    }
};
