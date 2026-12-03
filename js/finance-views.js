const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VIEWS = [
    { id: 'grouped', label: 'By group', icon: 'fa-folder-tree', hint: 'Main group, then sub groups' },
    { id: 'flipped', label: 'Sub first', icon: 'fa-arrow-up-wide-short', hint: 'Sub groups first, main group last' },
    { id: 'daily', label: 'By day', icon: 'fa-calendar-day', hint: 'One block per day with a subtotal' }
];

const STORE_KEY = 'finLedgerView';

export const FinanceViews = {
    ledgerView: 'grouped',

    initViews() {
        try {
            const saved = localStorage.getItem(STORE_KEY);
            if (VIEWS.some(v => v.id === saved)) this.ledgerView = saved;
        } catch (e) { /* storage unavailable: keep default */ }

        if (!document.getElementById('finViewSwitch')) {
            document.getElementById('financeGroupsContainer')?.insertAdjacentHTML('beforebegin', `
                <div id="finViewSwitch" role="tablist" aria-label="Ledger view" class="shrink-0 flex bg-slate-100 rounded-xl p-0.5 text-xs font-semibold">
                    ${VIEWS.map(v => `<button type="button" role="tab" data-view="${v.id}" title="${v.hint}" class="flex-1 px-2 py-1.5 rounded-[10px] transition flex items-center justify-center gap-1.5"><i class="fas ${v.icon}"></i><span>${v.label}</span></button>`).join('')}
                </div>
            `);
            document.getElementById('finViewSwitch').addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-view]');
                if (btn) this.setLedgerView(btn.dataset.view);
            });
        }
        this.paintViewSwitch();
    },

    paintViewSwitch() {
        document.querySelectorAll('#finViewSwitch button').forEach(btn => {
            const on = btn.dataset.view === this.ledgerView;
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            btn.className = `flex-1 px-2 py-1.5 rounded-[10px] transition flex items-center justify-center gap-1.5 ${on ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`;
        });
    },

    setLedgerView(view) {
        if (!VIEWS.some(v => v.id === view) || view === this.ledgerView) return;
        this.ledgerView = view;
        try { localStorage.setItem(STORE_KEY, view); } catch (e) { /* ignore */ }
        this.paintViewSwitch();
        this.applyFilter();
    },

    dayLabel(iso) {
        const [y, m, d] = String(iso).split('-').map(Number);
        if (!y || !m || !d) return String(iso || 'No date');
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    },

    // Newest day first; each day shows its records and an income / expense / net subtotal.
    buildDailyHtml(records, projects) {
        if (!records.length) return '';
        const projName = new Map((projects || []).map(p => [p.Project_ID, p.Name]));

        const days = new Map();
        records.forEach(r => {
            const key = r.date || '';
            if (!days.has(key)) days.set(key, { date: key, rows: [], income: 0, expense: 0 });
            const day = days.get(key);
            day.rows.push(r);
            if (r.type === 'Income') day.income += r.amount; else day.expense += r.amount;
        });

        const money = (n) => `${n < 0 ? '-' : ''}₱${this.formatMoney(Math.abs(n))}`;

        return Array.from(days.values())
            .sort((a, b) => String(b.date).localeCompare(String(a.date)))
            .map(day => {
                const net = day.income - day.expense;
                const rows = day.rows.map(r => {
                    const parts = [
                        r.projectId ? projName.get(r.projectId) : '',
                        r.group, r.subGroup1, r.subGroup2, r.subGroup3, r.subGroup4, r.subGroup5
                    ].filter(p => p && String(p).trim() && p !== 'Unknown');
                    return this.buildRecordRow(r, { showDate: false, pathText: esc(parts.join(' › ')) });
                }).join('');

                return `
                <details open class="fin-day bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden" data-day="${esc(day.date)}">
                    <summary class="cursor-pointer select-none px-3 py-2.5 flex items-center justify-between gap-2 bg-slate-50 border-b border-slate-100">
                        <span class="font-bold text-sm text-slate-700">${esc(this.dayLabel(day.date))}</span>
                        <span class="text-[11px] font-semibold flex items-center gap-2 whitespace-nowrap">
                            <span class="text-green-600" title="Income">+₱${this.formatMoney(day.income)}</span>
                            <span class="text-red-600" title="Expense">-₱${this.formatMoney(day.expense)}</span>
                            <span class="fin-day-net px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700" title="Day subtotal (net)">${money(net)}</span>
                        </span>
                    </summary>
                    <table class="w-full text-left"><tbody>${rows}</tbody></table>
                </details>`;
            }).join('');
    }
};
