// "What if everything counted": a view switch that adds the records marked "Don't count in net balance"
// (and records of excluded projects) back into the totals, the ledger, the charts and the reports.
// It changes the view only. Nothing is edited, and the flag is remembered on this device.
const KEY = 'mf_include_not_counted';

export const FinanceNotCounted = {
    includeNC() {
        if (this._inclNC === undefined) {
            try { this._inclNC = localStorage.getItem(KEY) === '1'; } catch (e) { this._inclNC = false; }
        }
        return !!this._inclNC;
    },

    toggleIncludeNC() {
        this._inclNC = !this.includeNC();
        try { this._inclNC ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
        this.applyFilter();
        if (document.getElementById('financeChartsModal') && !document.getElementById('financeChartsModal').classList.contains('hidden')) this.renderInsights();
    },

    // Header switch (finInclNcBtn, beside the bell) shows only on the Finances tab and only when something is not counted.
    // The pill in the Charts & reports header (finChartsInclNc) follows the same state.
    syncIncludeNcUi(hasNotCounted = this._hasNC) {
        this._hasNC = hasNotCounted;
        const on = this.includeNC();
        const onFinance = window.location.hash === '#/finance';
        const head = document.getElementById('finInclNcBtn');
        if (head) {
            head.style.display = onFinance ? '' : 'none';
            head.setAttribute('aria-pressed', on ? 'true' : 'false');
            head.setAttribute('aria-label', on ? 'Not-counted records are included. Tap to hide them.' : (hasNotCounted ? 'Not-counted records are hidden. Tap to include them.' : 'Include not-counted records (none right now).'));
            head.style.opacity = (hasNotCounted || on) ? '' : '0.5';
            head.className = 'w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition ' + (on ? 'bg-amber-100 text-amber-700 ring-1 ring-amber-300' : 'text-slate-500 hover:bg-slate-100');
            head.innerHTML = `<i class="fas ${on ? 'fa-eye' : 'fa-eye-slash'} text-base"></i>`;
        }
        const pill = document.getElementById('finChartsInclNc');
        if (pill) {
            pill.style.display = (hasNotCounted || on) ? '' : 'none';
            pill.setAttribute('aria-pressed', on ? 'true' : 'false');
            pill.className = 'ml-auto shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold leading-none border transition ' + (on ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-white text-slate-500 border-slate-200');
            pill.innerHTML = `<i class="fas ${on ? 'fa-eye' : 'fa-eye-slash'}"></i>${on ? 'Incl. not counted' : 'Not counted hidden'}`;
        }
        const label = document.getElementById('finNetLabel');
        if (label) label.textContent = on ? 'Net Income (all)' : 'Net Income';
    }
};
