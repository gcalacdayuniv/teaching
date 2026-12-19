import { CONFIG, API } from './globals.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const WARN_AT = 0.8;

export const FinanceBudgets = {
    budgets: [],
    budgetsLoaded: false,
    budgetsLoading: false,
    budgetsError: '',
    budgetsFormError: '',

    async loadBudgets() {
        if (this.budgetsLoading) return;
        this.budgetsLoading = true;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_budgets' });
            if (res.status !== 'success') throw new Error(res.message || 'Failed to load budgets.');
            this.budgets = res.budgets || [];
            this.budgetsError = '';
        } catch (err) {
            this.budgets = [];
            this.budgetsError = err.message || 'Failed to load budgets.';
        } finally {
            this.budgetsLoaded = true;
            this.budgetsLoading = false;
        }
        this.renderInsights();
    },

    // Spend per Main Group (case-insensitive) for the month being viewed
    monthlySpend(month) {
        const spend = {};
        (this.insightsAllRows || []).forEach(r => {
            if (r.type !== 'Expense' || String(r.date).slice(0, 7) !== month) return;
            const key = r.group.toLowerCase();
            spend[key] = (spend[key] || 0) + r.amount;
        });
        return spend;
    },

    renderBudgets(body) {
        if (!this.budgetsLoaded) {
            body.innerHTML = '<p class="text-xs text-slate-400 text-center py-6"><i class="fas fa-spinner fa-spin mr-1"></i> Loading budgets...</p>';
            this.loadBudgets();
            return;
        }

        const month = this.insightsMonth();
        const spend = this.monthlySpend(month);

        const rows = this.budgets.map(b => {
            const limit = Number(b.Monthly_Limit);
            const spent = spend[String(b.Main_Group).toLowerCase()] || 0;
            const ratio = limit > 0 ? spent / limit : 0;
            const left = limit - spent;

            let state = '', status;
            if (ratio >= 1) {
                state = 'crit';
                status = `<span class="text-[11px] font-semibold" style="color:var(--viz-critical-text)"><i class="fas fa-circle-exclamation mr-1"></i>Over by ₱${this.formatMoney(Math.abs(left))}</span>`;
            } else if (ratio >= WARN_AT) {
                state = 'warn';
                status = `<span class="text-[11px] font-semibold" style="color:var(--viz-warning-text)"><i class="fas fa-triangle-exclamation mr-1"></i>Near limit · ₱${this.formatMoney(left)} left</span>`;
            } else {
                status = `<span class="text-[11px] viz-muted">₱${this.formatMoney(left)} left</span>`;
            }

            return { b, html: `
            <div class="viz-row" data-budget-row>
                <div class="viz-row-head">
                    <span class="viz-label">${esc(b.Main_Group)}</span>
                    <span class="viz-value">₱${this.formatMoney(spent)} / ₱${this.formatMoney(limit)}</span>
                </div>
                <div class="viz-meter" role="meter" aria-label="${esc(b.Main_Group)} budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(Math.round(ratio * 100), 999)}">
                    <div class="${state}" style="width:${Math.min(ratio * 100, 100)}%"></div>
                </div>
                <div class="flex items-center justify-between mt-1">
                    ${status}
                    <button type="button" data-del-budget="${esc(b.Budget_ID)}" class="text-[11px] text-slate-400 hover:text-red-500 px-1" aria-label="Remove ${esc(b.Main_Group)} budget"><i class="fas fa-trash-can"></i></button>
                </div>
            </div>` };
        });

        const error = this.budgetsError
            ? `<div class="text-xs font-semibold rounded-xl px-3 py-2 bg-red-50 text-red-600 border border-red-100 mb-3">${esc(this.budgetsError)}</div>` : '';
        const formError = this.budgetsFormError
            ? `<p class="text-xs font-semibold text-red-600 mt-2">${esc(this.budgetsFormError)}</p>` : '';

        body.innerHTML = `
            ${error}
            <p class="text-xs viz-muted mb-2">Budgets for ${esc(this.monthLabel(month, true))} · limits reset every month</p>
            <div>${rows.length ? rows.map(r => r.html).join('') : '<p class="text-center text-slate-400 text-sm italic py-4">No budgets yet. Add one below.</p>'}</div>
            <form id="finBudgetForm" class="mt-3 pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
                <input type="text" id="finBudgetGroup" list="dl_MainGroup" required placeholder="Main group (e.g. Food)" class="flex-1 min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500">
                <input type="text" data-num="calc" id="finBudgetLimit" data-min="0.01" required placeholder="Monthly limit" class="sm:w-36 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500">
                <button type="submit" id="finBudgetSaveBtn" class="px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 transition">Set Budget</button>
            </form>
            ${formError}`;

        document.getElementById('finBudgetForm')?.addEventListener('submit', (e) => this.submitBudget(e));
        body.querySelectorAll('[data-del-budget]').forEach(btn => {
            btn.addEventListener('click', () => this.deleteBudget(btn.dataset.delBudget));
        });
    },

    async submitBudget(e) {
        e.preventDefault();
        this.budgetsFormError = '';

        const group = document.getElementById('finBudgetGroup').value.trim();
        const limit = parseFloat(document.getElementById('finBudgetLimit').value);
        const btn = document.getElementById('finBudgetSaveBtn');
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_budget', group, limit });
            if (res.status !== 'success') throw new Error(res.message || 'Save failed.');
            this.budgetsLoaded = false;
            this.renderInsights();
        } catch (err) {
            this.budgetsFormError = err.message || 'Save failed. Please check your connection.';
            this.renderInsights();
        }
    },

    async deleteBudget(id) {
        if (!confirm('Remove this budget?')) return;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_budget', id });
            if (res.status !== 'success') throw new Error(res.message || 'Delete failed.');
            this.budgetsLoaded = false;
            this.renderInsights();
        } catch (err) {
            this.budgetsFormError = err.message || 'Delete failed.';
            this.renderInsights();
        }
    }
};
