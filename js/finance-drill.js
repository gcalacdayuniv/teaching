const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
import { dimValue, dimLabel } from './finance-insight-filters.js';
const REG = ['Fixed', 'Regular', 'Occasional', 'One-time'];
const NEC = ['Need', 'Want', 'Savings'];

// Tap a bar or card in Charts & reports to see the records behind that number.
// The renderer that drew the numbers sets this._drillRows (the rows it used), so the list always adds up to what was tapped.
const MATCH = {
    spreg: (r, v) => r.type === 'Expense' && (REG.includes(r.regularity) ? r.regularity : 'Untagged') === v,
    spnec: (r, v) => r.type === 'Expense' && (NEC.includes(r.necessity) ? r.necessity : 'Untagged') === v,
    increg: (r, v) => r.type === 'Income' && (REG.includes(r.regularity) ? r.regularity : 'Untagged') === v,
    group: (r, v) => r.type === 'Expense' && r.group === v,
    dim: (r, v) => { const i = v.indexOf('|'); return r.type === 'Expense' && dimValue(r, v.slice(0, i)) === v.slice(i + 1); },
    rc: (r) => r.type === 'Expense' && ['Fixed', 'Regular'].includes(r.regularity),
    nrc: (r) => r.type === 'Expense' && !['Fixed', 'Regular'].includes(r.regularity),
    ri: (r) => r.type === 'Income' && ['Fixed', 'Regular'].includes(r.regularity),
    nri: (r) => r.type === 'Income' && !['Fixed', 'Regular'].includes(r.regularity)
};
const TITLES = {
    spreg: (v) => `Spending · ${v}`, spnec: (v) => `Spending · ${v}`, increg: (v) => `Income · ${v}`, group: (v) => v,
    dim: (v) => { const i = v.indexOf('|'); const d = v.slice(0, i), x = v.slice(i + 1); return d === 'month' ? x : `${dimLabel(d)} · ${x}`; },
    rc: () => 'Recurring cost', nrc: () => 'Not recurring', ri: () => 'Regular income', nri: () => 'Irregular income'
};

export const FinanceDrill = {
    drillRows(kind, val) {
        const fn = MATCH[kind];
        if (!fn) return [];
        return (this._drillRows || []).filter(r => fn(r, val)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    },

    initDrill() {
        if (document.getElementById('financeDrillModal')) return;
        document.body.insertAdjacentHTML('beforeend', `
            <div id="financeDrillModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[130] flex items-center justify-center p-4">
                <div class="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
                    <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-start gap-3 shrink-0">
                        <div class="min-w-0">
                            <h2 id="finDrillTitle" class="text-slate-800 font-bold text-base truncate"></h2>
                            <p id="finDrillSub" class="text-xs text-slate-500 mt-0.5"></p>
                        </div>
                        <button type="button" id="finDrillClose" class="text-slate-400 hover:text-slate-700 shrink-0" aria-label="Close"><i class="fas fa-times text-lg"></i></button>
                    </div>
                    <ul id="finDrillList" class="overflow-y-auto flex-1 custom-scrollbar divide-y divide-slate-100 px-3 pb-3"></ul>
                </div>
            </div>`);
        document.getElementById('finDrillClose').addEventListener('click', () => this.closeDrill());
        document.getElementById('financeDrillModal').addEventListener('click', (e) => { if (e.target.id === 'financeDrillModal') this.closeDrill(); });
        // Tapping a record opens it in the edit form, on top of the list
        const list = document.getElementById('finDrillList');
        const edit = (li) => {
            if (!li?.dataset.rid) return;
            document.getElementById('financeRecordModal').style.zIndex = '150'; // above Charts (120) and this list (130)
            this.editRecord(li.dataset.rid);
        };
        list.addEventListener('click', (e) => edit(e.target.closest('li[data-rid]')));
        list.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const li = e.target.closest('li[data-rid]'); if (li) { e.preventDefault(); edit(li); } } });
    },

    openDrill(kind, val) {
        this.initDrill();
        this._drillState = { kind, val };
        const rows = this.drillRows(kind, val);
        const total = rows.reduce((a, r) => a + r.amount, 0);
        const isInc = rows.length ? rows[0].type === 'Income' : (kind === 'increg' || kind === 'ri' || kind === 'nri');
        document.getElementById('finDrillTitle').textContent = (TITLES[kind] || (() => 'Records'))(val);
        document.getElementById('finDrillSub').textContent = `${rows.length} record${rows.length === 1 ? '' : 's'} · ₱${this.formatMoney(total)}`;
        const chip = (t, c) => `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-bold ${c}">${esc(t)}</span>`;
        document.getElementById('finDrillList').innerHTML = rows.length ? rows.map(r => {
            const path = [r.group, ...(r.sub || []).filter(Boolean)].join(' › ');
            const tags = (r.regularity ? chip(r.regularity, 'bg-slate-100 text-slate-600') : '') + (r.necessity ? chip(r.necessity, 'bg-blue-50 text-blue-700') : '');
            return `<li ${r.rawId ? `data-rid="${esc(r.rawId)}" role="button" tabindex="0" aria-label="Edit ${esc(r.description || r.group)}"` : ''} class="flex items-start gap-3 py-2.5 ${r.rawId ? 'cursor-pointer active:bg-slate-50' : ''}">
                <span class="w-12 shrink-0 text-[11px] text-slate-400 pt-0.5">${esc(String(r.date || '').slice(5))}<span class="block">${esc(String(r.date || '').slice(0, 4))}</span></span>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-700 break-words">${esc(r.description || r.group)}</span><span class="block text-[11px] text-slate-400 break-words">${esc(path)}${r.project ? ' · ' + esc(r.project) : ''}</span>${tags ? `<span class="flex gap-1 mt-1">${tags}</span>` : ''}</span>
                <span class="text-sm font-bold whitespace-nowrap ${r.type === 'Income' ? 'text-green-600' : 'text-red-600'}">${r.type === 'Income' ? '+' : '-'}₱${this.formatMoney(r.amount)}</span>
            </li>`;
        }).join('') : '<li class="py-8 text-center text-sm text-slate-400">No records.</li>';
        document.getElementById('financeDrillModal').classList.remove('hidden');
        document.getElementById('finDrillList').scrollTop = 0;
    },

    // After a save the list is rebuilt from fresh data, keeping the scroll place
    refreshDrillIfOpen() {
        const m = document.getElementById('financeDrillModal');
        if (!m || m.classList.contains('hidden') || !this._drillState) return;
        const top = document.getElementById('finDrillList').scrollTop;
        this.openDrill(this._drillState.kind, this._drillState.val);
        document.getElementById('finDrillList').scrollTop = top;
    },

    closeDrill() { this._drillState = null; document.getElementById('financeDrillModal')?.classList.add('hidden'); }
};
