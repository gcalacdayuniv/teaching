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

    // Shows the switch only when something is actually not counted; styles it as on/off.
    syncIncludeNcUi(hasNotCounted) {
        this._hasNC = hasNotCounted;
        const on = this.includeNC();
        for (const id of ['finInclNcBtn', 'finChartsInclNc']) {
            const b = document.getElementById(id);
            if (!b) continue;
            b.style.display = (hasNotCounted || on) ? '' : 'none';
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
            const dark = id === 'finInclNcBtn';
            b.className = 'shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold leading-none border transition ' + (dark
                ? (on ? 'bg-amber-300 text-slate-900 border-amber-300' : 'bg-white/10 text-slate-200 border-white/25')
                : (on ? 'bg-amber-100 text-amber-800 border-amber-300' : 'bg-white text-slate-500 border-slate-200'));
            b.innerHTML = `<i class="fas ${on ? 'fa-eye' : 'fa-eye-slash'}"></i>${on ? 'Incl. not counted' : 'Not counted hidden'}`;
        }
        const label = document.getElementById('finNetLabel');
        if (label) label.textContent = on ? 'Net Income (all)' : 'Net Income';
    }
};
