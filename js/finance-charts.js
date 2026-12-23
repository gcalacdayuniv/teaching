import { DIMS, dimValue, dimLabel } from './finance-insight-filters.js';
import { esc } from './format.js';

const MONTHS_SHOWN = 6;
const MAX_SPENDING_ROWS = 7;

export const FinanceCharts = {
    insightsTab: 'spending',
    trendTableView: false,

    initInsights() {
        if (document.getElementById('financeChartsModal')) return;

        // Charts open from the Net Balance card at the top of the Finance screen

        document.body.insertAdjacentHTML('beforeend', `
            <div id="financeChartsModal" class="hidden fixed inset-0 z-[120] bg-white flex flex-col viz-root" style="background:#fff" role="dialog" aria-modal="true" aria-label="Charts">
                <div class="shrink-0 flex flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 sm:px-6 py-3 border-b border-slate-100" style="padding-top:max(0.75rem, env(safe-area-inset-top))">
                    <h2 class="font-bold text-slate-800 text-base sm:text-lg flex items-center gap-2"><i class="fas fa-chart-column text-violet-500"></i> Charts &amp; reports</h2>
                    <button type="button" id="finChartsInclNc" style="display:none" aria-pressed="false" onclick="FinanceManager.toggleIncludeNC()" class="ml-auto" title="Add records marked 'Don't count' back into the charts and reports"></button>
                    <button type="button" id="finChartsCloseBtn" class="text-slate-400 hover:text-slate-700 w-9 h-9 flex items-center justify-center" aria-label="Close charts"><i class="fas fa-times text-lg"></i></button>
                    <div id="finInsightsTabs" role="tablist" class="order-3 w-full flex bg-slate-100 rounded-xl p-0.5 text-xs font-semibold">
                        <button type="button" role="tab" data-tab="spending" class="flex-1 px-2 py-1.5 rounded-[10px] transition">Spending</button>
                        <button type="button" role="tab" data-tab="trend" class="flex-1 px-2 py-1.5 rounded-[10px] transition">Trend</button>
                        <button type="button" role="tab" data-tab="budgets" class="flex-1 px-2 py-1.5 rounded-[10px] transition">Budgets</button>
                        <button type="button" role="tab" data-tab="goals" class="flex-1 px-2 py-1.5 rounded-[10px] transition">Goals</button>
                        <button type="button" role="tab" data-tab="reports" class="flex-1 px-2 py-1.5 rounded-[10px] transition">Reports</button>
                    </div>
                    <div id="finInsightsTools" class="order-4 w-full"></div>
                </div>
                <div class="flex-1 overflow-y-auto custom-scrollbar px-3 sm:px-6 py-4" style="padding-bottom:max(1rem, env(safe-area-inset-bottom))">
                    <div id="finInsightsBody" class="max-w-3xl mx-auto"></div>
                </div>
            </div>
        `);

        if (!document.getElementById('finVizTip')) {
            document.body.insertAdjacentHTML('beforeend', '<div id="finVizTip" class="hidden" role="tooltip"></div>');
            document.addEventListener('click', (e) => {
                if (!e.target.closest('[data-tip]')) document.getElementById('finVizTip')?.classList.add('hidden');
            });
        }

        this.bindInsightTools();
        document.getElementById('finChartsCloseBtn').addEventListener('click', () => this.closeCharts());
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.chartsOpen()) this.closeCharts();
        });
        // Tap a bar or card to list the records behind it (finance-drill.js)
        const modal = document.getElementById('financeChartsModal');
        modal.addEventListener('click', (e) => { const d = e.target.closest('[data-drill]'); if (d) this.openDrill(d.dataset.drill, d.dataset.val); });
        modal.addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') return; const d = e.target.closest?.('[data-drill]'); if (d) { e.preventDefault(); this.openDrill(d.dataset.drill, d.dataset.val); } });
        document.getElementById('finInsightsTabs').addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-tab]');
            if (btn) this.setInsightsTab(btn.dataset.tab);
        });
    },

    chartsOpen() {
        const m = document.getElementById('financeChartsModal');
        return !!m && !m.classList.contains('hidden');
    },

    openCharts() {
        document.getElementById('financeChartsModal')?.classList.remove('hidden');
        document.body.classList.add('overflow-hidden');
        this.renderInsights();
    },

    closeCharts() {
        document.getElementById('financeChartsModal')?.classList.add('hidden');
        document.getElementById('finVizTip')?.classList.add('hidden');
        document.body.classList.remove('overflow-hidden');
    },

    setInsightsTab(tab) {
        this.insightsTab = tab;
        this.renderInsights();
    },

    // ---- helpers ---------------------------------------------------------
    insightsMonth() {
        // The month the user is looking at: the "from" filter, otherwise the current month (Manila)
        const from = document.getElementById('finFilterFrom')?.value;
        return (from || this.manilaToday()).slice(0, 7);
    },

    monthLabel(key, withYear = false) {
        const [y, m] = key.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'short', year: withYear ? 'numeric' : undefined, timeZone: 'UTC' });
    },

    rangeLabel() {
        const from = document.getElementById('finFilterFrom')?.value;
        const to = document.getElementById('finFilterTo')?.value;
        if (!from && !to) return 'All time';
        return `${from || '…'} to ${to || '…'}`;
    },

    // ---- tooltips (hover, keyboard focus and tap) -------------------------
    bindTips(root) {
        const tip = document.getElementById('finVizTip');
        if (!tip) return;

        const place = (x, y) => {
            const pad = 8;
            const w = tip.offsetWidth, h = tip.offsetHeight;
            let left = x + 12, top = y - h - 12;
            if (left + w > window.innerWidth - pad) left = window.innerWidth - w - pad;
            if (left < pad) left = pad;
            if (top < pad) top = y + 16;
            tip.style.left = `${left}px`;
            tip.style.top = `${top}px`;
        };
        const show = (el, x, y) => {
            tip.textContent = el.dataset.tip;
            tip.classList.remove('hidden');
            place(x, y);
        };

        root.querySelectorAll('[data-tip]').forEach(el => {
            el.addEventListener('pointerenter', (e) => show(el, e.clientX, e.clientY));
            el.addEventListener('pointermove', (e) => place(e.clientX, e.clientY));
            el.addEventListener('pointerleave', () => tip.classList.add('hidden'));
            el.addEventListener('click', (e) => show(el, e.clientX, e.clientY));
            el.addEventListener('focus', () => {
                const r = el.getBoundingClientRect();
                show(el, r.left + r.width / 2, r.top);
            });
            el.addEventListener('blur', () => tip.classList.add('hidden'));
        });
    },

    // ---- main render -------------------------------------------------------
    renderInsights() {
        // Charts live in the full-screen modal and are only drawn while it is open
        if (!this.chartsOpen()) return;
        const body = document.getElementById('finInsightsBody');
        if (!body) return;

        document.querySelectorAll('#finInsightsTabs button').forEach(btn => {
            const on = btn.dataset.tab === this.insightsTab;
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            btn.className = `flex-1 px-2 py-1.5 rounded-[10px] transition ${on ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`;
        });

        this.syncIncludeNcUi(this._hasNC);
        const projects = this.rawData.projects || [];
        this.insightsAllRows = this.normalizeLedger(this.rawData.transactions, this.rawData.teachingHours, projects, this.includeNC());
        const f = this.filtered || { transactions: [], teachingHours: [] };
        // The picked filters (regularity, necessity, project...) narrow Spending, Trend and Reports; Budgets always use everything
        const rangeRows = this.filterInsightRows(this.normalizeLedger(f.transactions, f.teachingHours, projects, this.includeNC()));
        this.insightsFilteredAll = this.filterInsightRows(this.insightsAllRows);
        this.renderInsightTools();

        if (this.insightsTab === 'trend') this.renderTrend(body);
        else if (this.insightsTab === 'budgets') this.renderBudgets(body);
        else if (this.insightsTab === 'goals') this.renderGoals(body);
        else if (this.insightsTab === 'reports') this.renderReports(body);
        else this.renderSpending(body, rangeRows);

        this.bindTips(body);
    },

    // ---- spending by group: ranked horizontal bars --------------------------
    renderSpending(body, rows) {
        this._drillRows = rows;
        const dim = this.insightsGroupBy || 'group';
        const totals = {};
        let total = 0;
        rows.filter(r => r.type === 'Expense').forEach(r => {
            const k = dimValue(r, dim);
            totals[k] = (totals[k] || 0) + r.amount;
            total += r.amount;
        });

        const byMonth = dim === 'month';
        let entries = Object.entries(totals).sort(byMonth ? (a, b) => a[0].localeCompare(b[0]) : (a, b) => b[1] - a[1]);
        if (!entries.length) {
            body.innerHTML = `<p class="text-center text-slate-400 text-sm italic py-6">${this.insightFilterCount() ? 'Everything is left out by the current filters.' : 'No expenses in this date range.'}</p>`;
            return;
        }

        if (!byMonth && entries.length > MAX_SPENDING_ROWS + 1) {
            const rest = entries.slice(MAX_SPENDING_ROWS);
            entries = entries.slice(0, MAX_SPENDING_ROWS);
            entries.push([`Other (${rest.length})`, rest.reduce((s, e) => s + e[1], 0)]);
        }

        const max = Math.max(...entries.map(e => e[1]));
        const kind = dim === 'group' ? 'group' : 'dim';
        const rowsHtml = entries.map(([name, amt]) => {
            const pct = total ? (amt / total) * 100 : 0;
            const label = byMonth ? this.monthLabel(name, true) : name;
            const tip = `${label}\n₱${this.formatMoney(amt)} · ${pct.toFixed(1)}% of spending`;
            const val = kind === 'dim' ? `${dim}|${name}` : name;
            return `
            <div class="viz-row" tabindex="0" ${/^Other \(\d+\)$/.test(name) ? '' : `data-drill="${kind}" data-val="${esc(val)}" role="button" style="cursor:pointer"`} data-tip="${esc(tip)}" aria-label="${esc(tip.replace('\n', ', '))}">
                <div class="viz-row-head"><span class="viz-label">${esc(label)}</span><span class="viz-value">₱${this.formatMoney(amt)} · ${pct.toFixed(0)}%</span></div>
                <div class="viz-bar" style="width:${Math.max((amt / max) * 100, 0.5)}%"></div>
            </div>`;
        }).join('');

        body.innerHTML = `
            <div class="flex items-baseline justify-between gap-3 mb-2">
                <p class="text-xs viz-muted">Spending by ${esc(dimLabel(dim).toLowerCase())} · ${esc(this.rangeLabel())}${this.insightFilterCount() ? ` · ${this.insightFilterCount()} left out` : ''}</p>
                <p class="text-sm font-bold whitespace-nowrap">₱${this.formatMoney(total)}</p>
            </div>
            <div>${rowsHtml}</div>`;
    },

    // ---- income vs expense: grouped columns by month ------------------------
    trendMonths() {
        const toValue = document.getElementById('finFilterTo')?.value;
        const [ey, em] = (toValue || this.manilaToday()).slice(0, 7).split('-').map(Number);
        const months = [];
        for (let i = MONTHS_SHOWN - 1; i >= 0; i--) {
            const d = new Date(Date.UTC(ey, em - 1 - i, 1));
            months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
        }
        return months;
    },

    niceMax(v) {
        const exp = Math.pow(10, Math.floor(Math.log10(v)));
        const f = v / exp;
        const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
        return nice * exp;
    },

    renderTrend(body) {
        const months = this.trendMonths();
        const data = months.map(key => ({ key, income: 0, expense: 0 }));
        const index = Object.fromEntries(data.map((d, i) => [d.key, i]));

        (this.insightsFilteredAll || this.insightsAllRows).forEach(r => {
            const i = index[String(r.date).slice(0, 7)];
            if (i === undefined) return;
            if (r.type === 'Income') data[i].income += r.amount;
            else data[i].expense += r.amount;
        });

        const dataMax = Math.max(...data.map(d => Math.max(d.income, d.expense)), 0);
        // Round the axis top to a clean value (1, 2, 2.5, 5 x 10^n) so tick labels read naturally
        const max = dataMax > 0 ? this.niceMax(dataMax) : 0;
        if (max === 0) {
            body.innerHTML = '<p class="text-center text-slate-400 text-sm italic py-6">No income or expenses in the last 6 months.</p>';
            return;
        }

        const legend = `
            <div class="flex items-center gap-4 text-xs viz-muted">
                <span><i class="viz-swatch" style="background:var(--series-1)"></i>Income</span>
                <span><i class="viz-swatch" style="background:var(--series-2)"></i>Expense</span>
            </div>`;

        const toggle = `<button type="button" id="finTrendTableBtn" class="text-xs font-semibold text-blue-600 hover:text-blue-800">${this.trendTableView ? 'Show chart' : 'Show table'}</button>`;

        let content;
        if (this.trendTableView) {
            content = `
            <div class="overflow-x-auto mt-3">
                <table class="w-full text-xs text-left">
                    <thead class="viz-muted"><tr><th class="py-1.5 pr-2 font-semibold">Month</th><th class="py-1.5 px-2 font-semibold text-right">Income</th><th class="py-1.5 px-2 font-semibold text-right">Expense</th><th class="py-1.5 pl-2 font-semibold text-right">Net</th></tr></thead>
                    <tbody>${data.map(d => `
                        <tr class="border-t border-slate-100">
                            <td class="py-1.5 pr-2">${esc(this.monthLabel(d.key, true))}</td>
                            <td class="py-1.5 px-2 text-right">₱${this.formatMoney(d.income)}</td>
                            <td class="py-1.5 px-2 text-right">₱${this.formatMoney(d.expense)}</td>
                            <td class="py-1.5 pl-2 text-right font-semibold">${d.income - d.expense < 0 ? '-' : ''}₱${this.formatMoney(Math.abs(d.income - d.expense))}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>`;
        } else {
            const grid = [1, 0.5].map(f => `<div class="viz-grid-line" style="bottom:${f * 100}%"><span>${this.compactMoney(max * f)}</span></div>`).join('');
            const cols = data.map(d => {
                const net = d.income - d.expense;
                const tip = `${this.monthLabel(d.key, true)}\nIncome ₱${this.formatMoney(d.income)}\nExpense ₱${this.formatMoney(d.expense)}\nNet ${net < 0 ? '-' : ''}₱${this.formatMoney(Math.abs(net))}`;
                const h = (v) => v > 0 ? `${Math.max((v / max) * 100, 1.5)}%` : '0';
                return `<div class="viz-col" tabindex="0" data-tip="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ', '))}"><i class="inc" style="height:${h(d.income)}"></i><i class="exp" style="height:${h(d.expense)}"></i></div>`;
            }).join('');
            content = `
            <div class="viz-plot mt-4">${grid}<div class="viz-base-line"></div><div class="viz-cols">${cols}</div></div>
            <div class="viz-xlabels">${data.map(d => `<span>${esc(this.monthLabel(d.key))}</span>`).join('')}</div>`;
        }

        body.innerHTML = `
            <div class="flex items-center justify-between gap-2">
                <div class="min-w-0"><p class="text-xs viz-muted mb-1">Income vs expense · last ${MONTHS_SHOWN} months</p>${legend}</div>
                ${toggle}
            </div>
            ${content}`;

        document.getElementById('finTrendTableBtn')?.addEventListener('click', () => {
            this.trendTableView = !this.trendTableView;
            this.renderInsights();
        });
    }
};
