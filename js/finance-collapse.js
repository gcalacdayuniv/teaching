const KEY = 'finCollapse';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Keeps the Finance screen calm: the date range and the search each sit behind a
// tap and remember whether they were left open.
export const FinanceCollapse = {
    _collapse: null,

    _pref(name) {
        try { return !!JSON.parse(localStorage.getItem(KEY) || '{}')[name]; } catch (e) { return false; }
    },

    _savePref(name, open) {
        try {
            const o = JSON.parse(localStorage.getItem(KEY) || '{}');
            o[name] = open;
            localStorage.setItem(KEY, JSON.stringify(o));
        } catch (e) { /* storage unavailable */ }
    },

    initCollapse() {
        if (this._collapse) return;
        this._collapse = true;

        const wire = (toggleId, bodyId, name, chevronId, display) => {
            const t = document.getElementById(toggleId), b = document.getElementById(bodyId);
            if (!t || !b) return () => {};
            const set = (open, save = true) => {
                b.style.display = open ? display : 'none';
                b.classList.remove('hidden');
                t.setAttribute('aria-expanded', String(open));
                const c = document.getElementById(chevronId);
                if (c) c.style.transform = open ? 'rotate(180deg)' : '';
                if (save) this._savePref(name, open);
            };
            t.addEventListener('click', () => set(b.style.display === 'none'));
            set(this._pref(name), false);
            (this._setters = this._setters || {})[name] = set;
            return set;
        };
        wire('finDateChip', 'finDateRow', 'dates', 'finDateChevron', 'flex');

        // Search: an icon at the far right of the view row (after the group-order button) reveals the search box
        const levelBtn = document.getElementById('finLevelBtn');
        const wrap = document.getElementById('finSearchWrap');
        if (levelBtn && wrap && !document.getElementById('finSearchToggle')) {
            levelBtn.insertAdjacentHTML('afterend', `<button type="button" id="finSearchToggle" title="Search and filters" aria-label="Search and filters" aria-expanded="false" class="relative w-8 h-8 bg-white border border-slate-200 text-slate-500 hover:text-slate-800 rounded-lg shadow-sm flex items-center justify-center shrink-0"><i class="fas fa-magnifying-glass"></i><span id="finSearchDot" class="hidden absolute -top-1 -right-1 w-3 h-3 rounded-full bg-blue-600 ring-2 ring-white"></span></button>`);
            this._setSearchOpen = (open) => {
                wrap.style.display = open ? '' : 'none';
                document.getElementById('finSearchToggle').setAttribute('aria-expanded', String(open));
                if (open) document.getElementById('finSearchInput')?.focus();
            };
            document.getElementById('finSearchToggle').addEventListener('click', () => this._setSearchOpen(wrap.style.display === 'none'));
            wrap.style.display = 'none';
        }
        this.syncCollapse();
    },

    // Re-apply remembered open/closed sections (after preferences arrive from the account)
    applyCollapsePrefs() {
        this._setters?.dates?.(this._pref('dates'), false);
    },

    // Called after every filter change: date chip text and the "filters are on" dot
    syncCollapse() {
        this.saveDateRange?.();
        const chip = document.getElementById('finDateChipText');
        if (chip) chip.textContent = this.dateRangeLabel(document.getElementById('finFilterFrom')?.value, document.getElementById('finFilterTo')?.value);

        const dot = document.getElementById('finSearchDot');
        const active = typeof this.filtersActive === 'function' && this.filtersActive();
        if (dot) dot.classList.toggle('hidden', !active);
        // Never hide a search that is narrowing the list
        const wrap = document.getElementById('finSearchWrap');
        if (active && wrap && wrap.style.display === 'none' && this._setSearchOpen) this._setSearchOpen(true);
    },

    dateRangeLabel(from, to) {
        if (!from && !to) return 'All dates';
        const parse = (v) => { const [y, m, d] = v.split('-').map(Number); return { y, m, d }; };
        const f = from ? parse(from) : null, t = to ? parse(to) : null;
        if (f && t && f.y === t.y && f.m === t.m && f.d === 1 && t.d === new Date(Date.UTC(t.y, t.m, 0)).getUTCDate()) return `${MONTHS[f.m - 1]} ${f.y}`;
        const fmt = (x) => `${MONTHS[x.m - 1]} ${x.d}, ${x.y}`;
        if (f && t) return `${fmt(f)} – ${fmt(t)}`;
        return f ? `From ${fmt(f)}` : `Until ${fmt(t)}`;
    }
};
