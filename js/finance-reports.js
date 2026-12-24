import { esc } from './format.js';
const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function loadJsPDF() {
    if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = JSPDF_URL;
        s.onload = () => window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('PDF library failed to load.'));
        s.onerror = () => reject(new Error('Could not load the PDF library. Check your connection.'));
        document.head.appendChild(s);
    });
}

// Monthly summary and year-over-year comparison over the whole ledger (not the date filter),
// with a PDF download built from the same numbers.
export const FinanceReports = {
    reportMode: 'month',   // 'month' | 'year'
    reportMonth: null,     // 'YYYY-MM'
    reportYear: null,      // number

    reportRows() {
        return this.filterInsightRows(this.normalizeLedger(this.rawData.transactions, this.rawData.teachingHours, this.rawData.projects || [], this.includeNC()));
    },

    shiftKey(key, delta) {
        const [y, m] = key.split('-').map(Number);
        const d = new Date(Date.UTC(y, m - 1 + delta, 1));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    },

    sumRows(rows) {
        const income = rows.filter(r => r.type === 'Income').reduce((a, r) => a + r.amount, 0);
        const expense = rows.filter(r => r.type === 'Expense').reduce((a, r) => a + r.amount, 0);
        return { income, expense, net: income - expense };
    },

    // Percent change cur vs prev, or null when there is nothing to compare with
    pctChange(cur, prev) {
        return prev > 0 ? ((cur - prev) / prev) * 100 : null;
    },

    // "▲ 12% vs Nov" — direction arrow + words, never colour alone. For spending, down is good.
    deltaHtml(cur, prev, vs, upIsBad = true) {
        const p = this.pctChange(cur, prev);
        if (p === null) return `<span class="text-slate-400">no ${esc(vs)} to compare</span>`;
        if (Math.abs(p) < 0.5) return `<span class="text-slate-500">= same as ${esc(vs)}</span>`;
        const up = p > 0, bad = up === upIsBad;
        return `<span class="${bad ? 'text-red-600' : 'text-green-600'} font-semibold">${up ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}% vs ${esc(vs)}</span>`;
    },

    // Cost structure from the tags: how much of spending is fixed / regular versus occasional / one-time,
    // need vs want, and how much income is regular. Untagged rows are listed so the gap stays visible.
    buildStructure(list) {
        const sum = (rows, key, names) => {
            const m = Object.fromEntries(names.map(n => [n, 0])); m.Untagged = 0;
            rows.forEach(x => { const k = names.includes(x[key]) ? x[key] : 'Untagged'; m[k] += x.amount; });
            return m;
        };
        const exp = list.filter(x => x.type === 'Expense'), inc = list.filter(x => x.type === 'Income');
        const reg = sum(exp, 'regularity', ['Fixed', 'Regular', 'Occasional', 'One-time']);
        const nec = sum(exp, 'necessity', ['Need', 'Want', 'Savings']);
        const ireg = sum(inc, 'regularity', ['Fixed', 'Regular', 'Occasional', 'One-time']);
        const expTotal = exp.reduce((a, x) => a + x.amount, 0), incTotal = inc.reduce((a, x) => a + x.amount, 0);
        return {
            reg, nec, ireg, expTotal, incTotal,
            recurringCost: reg.Fixed + reg.Regular, irregularCost: reg.Occasional + reg['One-time'],
            recurringIncome: ireg.Fixed + ireg.Regular, irregularIncome: ireg.Occasional + ireg['One-time'],
            hasTags: exp.concat(inc).some(x => x.regularity || x.necessity)
        };
    },

    structureHtml(st, extra = '') {
        const m = (n) => `₱${this.formatMoney(n)}`;
        const cleanup = this.untaggedCount ? this.untaggedCount() : 0;
        const cleanBtn = cleanup ? `<button type="button" onclick="FinanceManager.openTagUp()" class="mt-3 w-full py-2.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-700 text-xs font-bold"><i class="fas fa-tags mr-1.5"></i>Tag ${cleanup} untagged record${cleanup === 1 ? '' : 's'}</button>` : '';
        if (!st.hasTags) return `<h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-5 mb-2">Cost structure</h4><p class="text-xs text-slate-400">Tag records as Fixed, Regular, Need or Want to see how much of your spending is truly recurring.</p>${cleanBtn}`;
        const pct = (n, t) => t ? `${(n / t * 100).toFixed(0)}%` : '0%';
        const bars = (title, obj, total, kind) => {
            const items = Object.entries(obj).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
            if (!items.length) return '';
            const max = items[0][1];
            return `<p class="text-[11px] font-semibold text-slate-500 mt-3 mb-1">${title}</p>` + items.map(([k, v]) => `
                <div class="viz-row" data-drill="${kind}" data-val="${esc(k)}" role="button" tabindex="0" style="cursor:pointer"><div class="viz-row-head"><span class="viz-label">${k}</span><span class="viz-value">${m(v)} · ${pct(v, total)}</span></div><div class="viz-bar" style="width:${Math.max(v / max * 100, 0.5)}%"></div></div>`).join('');
        };
        return `
            <h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-5 mb-2">Cost structure</h4>
            ${extra}
            <div class="grid grid-cols-2 gap-2.5">
                ${this.kpi('Recurring cost', m(st.recurringCost), `<span class="text-slate-500">Fixed + regular · ${pct(st.recurringCost, st.expTotal)} of spending</span>`, 'rc')}
                ${this.kpi('Not recurring', m(st.expTotal - st.recurringCost), `<span class="text-slate-500">Occasional, one-time, untagged</span>`, 'nrc')}
                ${this.kpi('Regular income', m(st.recurringIncome), `<span class="text-slate-500">${pct(st.recurringIncome, st.incTotal)} of income</span>`, 'ri')}
                ${this.kpi('Irregular income', m(st.incTotal - st.recurringIncome), `<span class="text-slate-500">Occasional, one-time, untagged</span>`, 'nri')}
            </div>
            ${bars('Spending by regularity', st.reg, st.expTotal, 'spreg')}${bars('Spending by need / want', st.nec, st.expTotal, 'spnec')}${bars('Income by regularity', st.ireg, st.incTotal, 'increg')}${cleanBtn}`;
    },

    structureSections(st) {
        const m = (n) => this.pdfMoney(n), pct = (n, t) => t ? `${(n / t * 100).toFixed(0)}%` : '0%';
        const rows = (o, t) => Object.entries(o).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, m(v), pct(v, t)]);
        if (!st.hasTags) return [];
        return [
            { heading: 'Spending by regularity', columns: ['Kind', 'Amount', 'Share'], widths: [0.5, 0.3, 0.2], rows: rows(st.reg, st.expTotal) },
            { heading: 'Spending by need / want', columns: ['Kind', 'Amount', 'Share'], widths: [0.5, 0.3, 0.2], rows: rows(st.nec, st.expTotal) },
            { heading: 'Income by regularity', columns: ['Kind', 'Amount', 'Share'], widths: [0.5, 0.3, 0.2], rows: rows(st.ireg, st.incTotal) }
        ].filter(x => x.rows.length);
    },

    // Average monthly Fixed + Regular spending over the last 3 months that have any, and how many
    // months of that your cash would cover (cash = all-time net income + loan / credit movements).
    buildBaseline(key) {
        const rows = this.reportRows();
        const vals = [0, -1, -2].map(d => {
            const k = this.shiftKey(key, d);
            return rows.filter(r => r.type === 'Expense' && r.date && r.date.slice(0, 7) === k && (r.regularity === 'Fixed' || r.regularity === 'Regular')).reduce((a, r) => a + r.amount, 0);
        }).filter(v => v > 0);
        if (!vals.length) return null;
        const avg = vals.reduce((a, v) => a + v, 0) / vals.length;
        const net = rows.reduce((a, r) => a + (r.type === 'Income' ? r.amount : -r.amount), 0);
        const cash = net + (this.cashDelta ? this.cashDelta(() => true) : 0);
        return { avg, months: vals.length, cash, runway: cash > 0 ? cash / avg : null };
    },

    baselineHtml(b) {
        if (!b) return '';
        const m = (n) => `₱${this.formatMoney(n)}`;
        const run = b.runway === null ? '<span class="text-red-600 font-semibold">▼ cash is not above zero</span>' : `<span class="text-slate-500">${m(Math.abs(b.cash))} cash on hand</span>`;
        return `<div class="grid grid-cols-2 gap-2.5 mb-2.5">
            ${this.kpi('Monthly baseline', m(b.avg), `<span class="text-slate-500">Fixed + regular · avg of ${b.months} month${b.months === 1 ? '' : 's'}</span>`)}
            ${this.kpi('Cash covers', b.runway === null ? '—' : `${b.runway.toFixed(1)} mo`, run)}
        </div>`;
    },

    // Biggest movements by group against last month, said in words
    buildChanges(g, gp, hasPrev) {
        if (!hasPrev) return [];
        const m = (n) => `₱${this.formatMoney(n)}`;
        const rows = [...new Set([...Object.keys(g), ...Object.keys(gp)])].map(name => {
            const cur = g[name] || 0, prev = gp[name] || 0, delta = cur - prev;
            let text;
            if (!prev) text = `new this month`;
            else if (!cur) text = `none this month (was ${m(prev)})`;
            else text = `${delta > 0 ? 'up' : 'down'} ${m(Math.abs(delta))} (${delta > 0 ? '+' : '-'}${Math.abs(delta / prev * 100).toFixed(0)}%)`;
            return { name, cur, prev, delta, text, up: delta > 0 };
        }).filter(r => Math.abs(r.delta) >= 1);
        const ups = rows.filter(r => r.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, 3);
        const downs = rows.filter(r => r.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, 3);
        return [...ups, ...downs];
    },

    changesHtml(list, prevLabel) {
        if (!list.length) return '';
        return `<h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-5 mb-1">What changed vs ${esc(prevLabel)}</h4><ul class="divide-y divide-slate-100">${list.map(c => `<li class="flex items-center gap-2 py-2 text-sm"><span class="shrink-0 w-4 ${c.up ? 'text-red-600' : 'text-green-600'} font-bold">${c.up ? '▲' : '▼'}</span><span class="flex-1 min-w-0 truncate font-semibold text-slate-700">${esc(c.name)}</span><span class="shrink-0 text-xs ${c.up ? 'text-red-600' : 'text-green-600'} font-semibold">${esc(c.text)}</span></li>`).join('')}</ul>`;
    },

    // ---- data models (also what the PDF prints) ---------------------------------------
    buildMonthReport(key) {
        const rows = this.reportRows();
        const inMonth = (k) => rows.filter(r => r.date && r.date.slice(0, 7) === k);
        const cur = inMonth(key), prevKey = this.shiftKey(key, -1), prev = inMonth(prevKey);
        const t = this.sumRows(cur), tp = this.sumRows(prev);

        const byGroup = (list) => {
            const m = {};
            list.filter(r => r.type === 'Expense').forEach(r => { m[r.group] = (m[r.group] || 0) + r.amount; });
            return m;
        };
        const g = byGroup(cur), gp = byGroup(prev);
        const categories = Object.entries(g).sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount, prev: gp[name] || 0, share: t.expense ? amount / t.expense * 100 : 0 }));

        const [y, m] = key.split('-').map(Number);
        const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const today = this.manilaToday();
        const elapsed = key === today.slice(0, 7) ? Number(today.slice(8, 10)) : daysInMonth;
        const biggest = cur.filter(r => r.type === 'Expense').sort((a, b) => b.amount - a.amount).slice(0, 5);

        return {
            key, prevKey, label: this.monthLabel(key, true), prevLabel: this.monthLabel(prevKey),
            rows: cur, totals: t, prevTotals: tp, categories, biggest, structure: this.buildStructure(cur),
            baseline: this.buildBaseline(key), changes: this.buildChanges(g, gp, tp.expense > 0),
            savingsRate: t.income > 0 ? (t.net / t.income) * 100 : null,
            dailyAvg: elapsed ? t.expense / elapsed : 0, hasData: cur.length > 0, count: cur.length
        };
    },

    buildYearReport(year) {
        const rows = this.reportRows();
        const yr = (y) => rows.filter(r => r.date && r.date.startsWith(String(y)));
        const cur = yr(year), prev = yr(year - 1);
        const months = MONTHS.map((name, i) => {
            const k = `${year}-${String(i + 1).padStart(2, '0')}`, kp = `${year - 1}-${String(i + 1).padStart(2, '0')}`;
            const c = this.sumRows(cur.filter(r => r.date.slice(0, 7) === k));
            const p = this.sumRows(prev.filter(r => r.date.slice(0, 7) === kp));
            return { name, ...c, prevExpense: p.expense };
        });
        return { year, rows: cur, months, structure: this.buildStructure(cur), totals: this.sumRows(cur), prevTotals: this.sumRows(prev), hasData: cur.length > 0, hasPrev: prev.length > 0 };
    },

    // ---- view -------------------------------------------------------------------------
    // A monthly-summary notification opens the app at /?report=YYYY-MM#/finance: show that month's report, then tidy the address
    openReportFromUrl() {
        let m = null;
        try { m = new URLSearchParams(window.location.search).get('report'); } catch (e) { /* ignore */ }
        if (!m) return false;
        try {
            const u = new URL(window.location.href);
            u.searchParams.delete('report');
            history.replaceState(null, '', u.pathname + u.search + u.hash);
        } catch (e) { /* ignore */ }
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return false;
        this.reportMode = 'month';
        this.reportMonth = m;
        this.insightsTab = 'reports';
        this.openCharts();
        return true;
    },

    renderReports(body) {
        const today = this.manilaToday();
        if (!this.reportMonth) this.reportMonth = this.insightsMonth();
        if (!this.reportYear) this.reportYear = Number(today.slice(0, 4));
        const isMonth = this.reportMode === 'month';

        const model = isMonth ? this.buildMonthReport(this.reportMonth) : this.buildYearReport(this.reportYear);
        this._lastReport = model;
        this._drillRows = model.rows;
        const label = isMonth ? model.label : String(model.year);

        const seg = (v, l) => `<button type="button" data-rmode="${v}" class="flex-1 px-3 py-1.5 rounded-[10px] transition ${this.reportMode === v ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}">${l}</button>`;
        const head = `
            <div class="flex items-center justify-between gap-2 mb-3">
                <div class="flex bg-slate-100 rounded-xl p-0.5 text-xs font-semibold w-44">${seg('month', 'Month')}${seg('year', 'Year')}</div>
                <button type="button" id="finReportPdf" class="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5"><i class="fas fa-file-pdf"></i>PDF</button>
            </div>
            <div class="flex items-center justify-between mb-4">
                <button type="button" data-rshift="-1" class="w-9 h-9 rounded-lg bg-slate-100 text-slate-600" aria-label="Previous"><i class="fas fa-chevron-left"></i></button>
                <p class="font-bold text-slate-800">${esc(label)}</p>
                <button type="button" data-rshift="1" class="w-9 h-9 rounded-lg bg-slate-100 text-slate-600" aria-label="Next"><i class="fas fa-chevron-right"></i></button>
            </div>`;

        body.innerHTML = head + (isMonth ? this.monthReportHtml(model) : this.yearReportHtml(model));

        body.querySelectorAll('[data-rmode]').forEach(b => b.addEventListener('click', () => { this.reportMode = b.dataset.rmode; this.renderReports(body); }));
        body.querySelectorAll('[data-rshift]').forEach(b => b.addEventListener('click', () => {
            const d = Number(b.dataset.rshift);
            if (this.reportMode === 'month') this.reportMonth = this.shiftKey(this.reportMonth, d); else this.reportYear += d;
            this.renderReports(body);
        }));
        body.querySelector('#finReportPdf')?.addEventListener('click', (e) => this.downloadReportPdf(e.currentTarget));
    },

    kpi(label, value, sub = '', drill = '') {
        const d = drill ? ` data-drill="${drill}" role="button" tabindex="0"` : '';
        return `<div${d} class="rounded-2xl border border-slate-100 bg-white p-3${drill ? ' cursor-pointer active:bg-slate-50' : ''}"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">${label}</p><p class="text-lg font-bold text-slate-800 mt-0.5">${value}</p>${sub ? `<p class="text-[11px] mt-0.5">${sub}</p>` : ''}</div>`;
    },

    monthReportHtml(r) {
        if (!r.hasData) {
            return `<div class="text-center py-12 text-slate-400"><i class="fas fa-file-lines text-3xl mb-3 text-slate-300"></i><p class="font-semibold text-slate-500">No records in ${esc(r.label)}</p><p class="text-xs mt-1">Use the arrows to pick another month.</p></div>`;
        }
        const m = (n) => `₱${this.formatMoney(n)}`;
        const net = r.totals.net;
        const maxCat = r.categories.length ? r.categories[0].amount : 1;
        const cats = r.categories.slice(0, 8).map(c => `
            <div class="viz-row" data-drill="group" data-val="${esc(c.name)}" role="button" tabindex="0" style="cursor:pointer">
                <div class="viz-row-head"><span class="viz-label">${esc(c.name)}</span><span class="viz-value">${m(c.amount)} · ${c.share.toFixed(0)}%</span></div>
                <div class="viz-bar" style="width:${Math.max(c.amount / maxCat * 100, 0.5)}%"></div>
                <p class="text-[11px] mt-0.5">${this.deltaHtml(c.amount, c.prev, r.prevLabel)}</p>
            </div>`).join('');
        const big = r.biggest.map(b => `<li class="flex items-center gap-3 py-2"><span class="w-12 shrink-0 text-[11px] text-slate-400">${esc(b.date.slice(5))}</span><span class="flex-1 min-w-0 truncate text-sm font-semibold text-slate-700">${esc(b.description || b.group)}<span class="block text-[11px] font-normal text-slate-400">${esc(b.group)}</span></span><span class="text-sm font-bold text-red-600">-${m(b.amount)}</span></li>`).join('');
        return `
            <div class="grid grid-cols-2 gap-2.5">
                ${this.kpi('Income', m(r.totals.income), this.deltaHtml(r.totals.income, r.prevTotals.income, r.prevLabel, false))}
                ${this.kpi('Expenses', m(r.totals.expense), this.deltaHtml(r.totals.expense, r.prevTotals.expense, r.prevLabel, true))}
                ${this.kpi('Net', `<span class="${net < 0 ? 'text-red-600' : 'text-green-600'}">${net < 0 ? '-' : ''}${m(Math.abs(net))}</span>`, net < 0 ? '<span class="text-red-600 font-semibold">▼ spent more than earned</span>' : '<span class="text-green-600 font-semibold">▲ saved this month</span>')}
                ${this.kpi('Savings rate', r.savingsRate === null ? '—' : `${r.savingsRate.toFixed(0)}%`, `<span class="text-slate-500">${m(r.dailyAvg)} / day spent</span>`)}
            </div>
            ${cats ? `<h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-5 mb-2">Spending by group</h4><div>${cats}</div>` : ''}
            ${this.changesHtml(r.changes, r.prevLabel)}
            ${this.structureHtml(r.structure, this.baselineHtml(r.baseline))}
            ${big ? `<h4 class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-5 mb-1">Largest expenses</h4><ul class="divide-y divide-slate-100">${big}</ul>` : ''}`;
    },

    yearReportHtml(r) {
        if (!r.hasData) {
            return `<div class="text-center py-12 text-slate-400"><i class="fas fa-file-lines text-3xl mb-3 text-slate-300"></i><p class="font-semibold text-slate-500">No records in ${r.year}</p><p class="text-xs mt-1">Use the arrows to pick another year.</p></div>`;
        }
        const m = (n) => this.formatMoney(n);
        const vs = String(r.year - 1);
        const rowsHtml = r.months.map(mo => {
            const p = this.pctChange(mo.expense, mo.prevExpense);
            const d = p === null ? '<span class="text-slate-300">—</span>' : Math.abs(p) < 0.5 ? '<span class="text-slate-400">=</span>' : `<span class="${p > 0 ? 'text-red-600' : 'text-green-600'} font-semibold">${p > 0 ? '▲' : '▼'}${Math.abs(p).toFixed(0)}%</span>`;
            return `<tr class="border-b border-slate-50"><td class="py-1.5 font-semibold text-slate-600">${mo.name}</td><td class="text-right text-green-700">${mo.income ? m(mo.income) : '—'}</td><td class="text-right text-red-700">${mo.expense ? m(mo.expense) : '—'}</td><td class="text-right ${mo.net < 0 ? 'text-red-600' : 'text-slate-700'}">${mo.income || mo.expense ? m(mo.net) : '—'}</td><td class="text-right pl-2 whitespace-nowrap">${d}</td></tr>`;
        }).join('');
        const t = r.totals;
        return `
            <div class="grid grid-cols-3 gap-2 mb-4">
                ${this.kpi('Income', `₱${this.compactMoney(t.income)}`, this.deltaHtml(t.income, r.prevTotals.income, vs, false))}
                ${this.kpi('Expenses', `₱${this.compactMoney(t.expense)}`, this.deltaHtml(t.expense, r.prevTotals.expense, vs, true))}
                ${this.kpi('Net', `₱${this.compactMoney(t.net)}`, this.deltaHtml(t.net, r.prevTotals.net, vs, false))}
            </div>
            <div class="overflow-x-auto"><table class="w-full text-xs">
                <thead><tr class="text-[10px] uppercase tracking-wider text-slate-400 text-right"><th class="text-left py-1.5">Month</th><th>Income</th><th>Expense</th><th>Net</th><th class="pl-2">vs ${vs}</th></tr></thead>
                <tbody>${rowsHtml}</tbody>
                <tfoot><tr class="font-bold border-t border-slate-200"><td class="py-2">Total</td><td class="text-right text-green-700">${m(t.income)}</td><td class="text-right text-red-700">${m(t.expense)}</td><td class="text-right ${t.net < 0 ? 'text-red-600' : ''}">${m(t.net)}</td><td></td></tr></tfoot>
            </table></div>
            ${this.structureHtml(r.structure)}
            ${r.hasPrev ? '' : `<p class="text-[11px] text-slate-400 mt-3">No ${vs} records yet, so there is nothing to compare with.</p>`}`;
    },

    // ---- PDF ---------------------------------------------------------------------------
    async downloadReportPdf(btn) {
        const model = this._lastReport;
        if (!model?.hasData) { window.Toast.show('There is nothing to export for this period.', { kind: 'info' }); return; }
        const orig = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
        try {
            const JsPDF = await loadJsPDF();
            const spec = this.reportMode === 'month' ? this.monthPdfSpec(model) : this.yearPdfSpec(model);
            this.drawPdf(new JsPDF({ unit: 'pt', format: 'a4' }), spec).save(spec.file);
        } catch (err) {
            window.Toast.show(err.message || 'Could not create the PDF.', { kind: 'error' });
        } finally {
            btn.disabled = false;
            btn.innerHTML = orig;
        }
    },

    pdfMoney(n) {
        return `${n < 0 ? '-' : ''}PHP ${this.formatMoney(Math.abs(n))}`;
    },

    monthPdfSpec(r) {
        const pct = (c, p) => { const v = this.pctChange(c, p); return v === null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`; };
        return {
            file: `report-${r.key}.pdf`, title: `Monthly report - ${r.label}`, subtitle: `Compared with ${r.prevLabel}`,
            kpis: [['Income', this.pdfMoney(r.totals.income)], ['Expenses', this.pdfMoney(r.totals.expense)], ['Net', this.pdfMoney(r.totals.net)], ['Savings rate', r.savingsRate === null ? '-' : `${r.savingsRate.toFixed(0)}%`]],
            sections: [
                { heading: 'Spending by group', columns: ['Group', 'Amount', 'Share', `vs ${r.prevLabel}`], widths: [0.4, 0.25, 0.15, 0.2], rows: r.categories.map(c => [c.name, this.pdfMoney(c.amount), `${c.share.toFixed(0)}%`, pct(c.amount, c.prev)]) },
                { heading: 'Largest expenses', columns: ['Date', 'Description', 'Amount'], widths: [0.2, 0.55, 0.25], rows: r.biggest.map(b => [b.date, `${b.description || b.group}`, this.pdfMoney(b.amount)]) },
                ...(r.changes.length ? [{ heading: `What changed vs ${r.prevLabel}`, columns: ['Group', 'Change', 'This month'], widths: [0.4, 0.35, 0.25], rows: r.changes.map(c => [c.name, c.text.replace(/₱/g, 'PHP '), this.pdfMoney(c.cur)]) }] : []),
                ...(r.baseline ? [{ heading: 'Monthly baseline', columns: ['Measure', 'Value'], widths: [0.6, 0.4], rows: [['Fixed + regular, monthly average', this.pdfMoney(r.baseline.avg)], ['Months of baseline covered by cash', r.baseline.runway === null ? '-' : r.baseline.runway.toFixed(1)]] }] : []),
                ...this.structureSections(r.structure)
            ]
        };
    },

    yearPdfSpec(r) {
        const vs = r.year - 1;
        const pct = (c, p) => { const v = this.pctChange(c, p); return v === null ? '-' : `${v > 0 ? '+' : ''}${v.toFixed(0)}%`; };
        return {
            file: `report-${r.year}.pdf`, title: `Yearly report - ${r.year}`, subtitle: `Compared with ${vs}`,
            kpis: [['Income', this.pdfMoney(r.totals.income)], ['Expenses', this.pdfMoney(r.totals.expense)], ['Net', this.pdfMoney(r.totals.net)], [`Expenses vs ${vs}`, pct(r.totals.expense, r.prevTotals.expense)]],
            sections: [{
                heading: 'Month by month', columns: ['Month', 'Income', 'Expense', 'Net', `Exp. vs ${vs}`], widths: [0.15, 0.24, 0.24, 0.24, 0.13],
                rows: [...r.months.map(m => [m.name, this.pdfMoney(m.income), this.pdfMoney(m.expense), this.pdfMoney(m.net), pct(m.expense, m.prevExpense)]),
                    ['Total', this.pdfMoney(r.totals.income), this.pdfMoney(r.totals.expense), this.pdfMoney(r.totals.net), pct(r.totals.expense, r.prevTotals.expense)]]
            }, ...this.structureSections(r.structure)]
        };
    },

    // Plain, dependable layout: title, KPI line, then tables with a repeating header
    drawPdf(doc, spec) {
        const M = 40, W = 595 - M * 2, PAGE_BOTTOM = 800;
        let y = 52;
        doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(15, 23, 42);
        doc.text(spec.title, M, y); y += 18;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(100, 116, 139);
        doc.text(`${spec.subtitle}  |  Generated ${this.manilaToday()}`, M, y); y += 22;

        const bw = W / spec.kpis.length;
        spec.kpis.forEach(([label, value], i) => {
            const x = M + i * bw;
            doc.setDrawColor(226, 232, 240); doc.roundedRect(x, y, bw - 8, 44, 6, 6);
            doc.setFontSize(8); doc.setTextColor(100, 116, 139); doc.text(label.toUpperCase(), x + 8, y + 15);
            doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(15, 23, 42); doc.text(String(value), x + 8, y + 33);
            doc.setFont('helvetica', 'normal');
        });
        y += 66;

        spec.sections.forEach(sec => {
            if (!sec.rows.length) return;
            const drawHead = () => {
                doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(71, 85, 105);
                doc.setFillColor(241, 245, 249); doc.rect(M, y - 11, W, 16, 'F');
                let x = M;
                sec.columns.forEach((c, i) => { const w = sec.widths[i] * W; i === 0 || sec.columns[0] === 'Date' && i === 1 ? doc.text(c, x + 4, y) : doc.text(c, x + w - 4, y, { align: 'right' }); x += w; });
                y += 16; doc.setFont('helvetica', 'normal');
            };
            if (y > PAGE_BOTTOM - 60) { doc.addPage(); y = 52; }
            doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(15, 23, 42); doc.text(sec.heading, M, y); y += 18;
            drawHead();
            sec.rows.forEach(row => {
                if (y > PAGE_BOTTOM) { doc.addPage(); y = 52; drawHead(); }
                doc.setFontSize(9); doc.setTextColor(30, 41, 59);
                let x = M;
                row.forEach((cell, i) => {
                    const w = sec.widths[i] * W;
                    const left = i === 0 || (sec.columns[0] === 'Date' && i === 1);
                    const txt = doc.splitTextToSize(String(cell), w - 8)[0];
                    left ? doc.text(txt, x + 4, y) : doc.text(txt, x + w - 4, y, { align: 'right' });
                    x += w;
                });
                doc.setDrawColor(241, 245, 249); doc.line(M, y + 5, M + W, y + 5);
                y += 16;
            });
            y += 14;
        });
        return doc;
    }
};
