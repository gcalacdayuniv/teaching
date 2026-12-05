const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Search + type/project filters. They narrow the same list the date range does, so the totals,
// charts and exports always match what the ledger shows.
export const FinanceSearch = {
    searchQuery: '',
    typeFilter: 'all',
    projectFilter: '',
    _searchTimer: null,

    initSearch() {
        if (document.getElementById('finSearchWrap')) return;
        document.getElementById('financeGroupsContainer')?.insertAdjacentHTML('beforebegin', `
            <div id="finSearchWrap" class="shrink-0 space-y-2">
                <div class="flex items-center gap-2">
                    <label class="flex-1 relative block">
                        <i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm pointer-events-none"></i>
                        <input id="finSearchInput" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search description, group, project, amount…" aria-label="Search records" class="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                    </label>
                    <button type="button" id="finFilterBtn" aria-expanded="false" aria-label="Filters" class="relative w-10 h-10 bg-white border border-slate-200 rounded-xl text-slate-500 hover:text-slate-800 shadow-sm flex items-center justify-center shrink-0">
                        <i class="fas fa-filter"></i>
                        <span id="finFilterBadge" class="hidden absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold items-center justify-center"></span>
                    </button>
                </div>
                <div id="finFilterPanel" class="hidden bg-white rounded-2xl shadow-sm border border-gray-100 p-3 space-y-3">
                    <div>
                        <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Type</p>
                        <div id="finTypeSeg" class="flex bg-slate-100 rounded-xl p-0.5 text-xs font-semibold">
                            ${[['all', 'All'], ['Income', 'Income'], ['Expense', 'Expense']].map(([v, l]) => `<button type="button" data-type="${v}" class="flex-1 px-2 py-1.5 rounded-[10px] transition">${l}</button>`).join('')}
                        </div>
                    </div>
                    <label class="block">
                        <span class="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Project</span>
                        <select id="finProjectFilter" class="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></select>
                    </label>
                    <div class="flex justify-end"><button type="button" id="finFilterClear" class="text-sm font-bold text-blue-600">Clear search &amp; filters</button></div>
                </div>
                <p id="finSearchSummary" class="hidden text-[11px] font-semibold text-slate-500 px-1"></p>
            </div>`);

        document.getElementById('finSearchInput').addEventListener('input', (e) => {
            clearTimeout(this._searchTimer);
            this._searchTimer = setTimeout(() => { this.searchQuery = e.target.value; this.applyFilter(); }, 150);
        });
        document.getElementById('finFilterBtn').addEventListener('click', () => {
            const p = document.getElementById('finFilterPanel');
            const open = p.classList.toggle('hidden') === false;
            document.getElementById('finFilterBtn').setAttribute('aria-expanded', String(open));
            if (open) this.fillProjectFilter();
        });
        document.getElementById('finTypeSeg').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-type]');
            if (!b) return;
            this.typeFilter = b.dataset.type;
            this.paintFilters();
            this.applyFilter();
        });
        document.getElementById('finProjectFilter').addEventListener('change', (e) => { this.projectFilter = e.target.value; this.paintFilters(); this.applyFilter(); });
        document.getElementById('finFilterClear').addEventListener('click', () => this.clearSearchFilters());
        this.paintFilters();
    },

    fillProjectFilter() {
        const sel = document.getElementById('finProjectFilter');
        if (!sel) return;
        const projects = this.rawData.projects || [];
        sel.innerHTML = '<option value="">All projects</option><option value="__none">No project</option>' + projects.map(p => `<option value="${esc(p.Project_ID)}">${esc(p.Name)}</option>`).join('');
        sel.value = this.projectFilter;
    },

    paintFilters() {
        document.querySelectorAll('#finTypeSeg button').forEach(b => {
            const on = b.dataset.type === this.typeFilter;
            b.setAttribute('aria-pressed', String(on));
            b.className = `flex-1 px-2 py-1.5 rounded-[10px] transition ${on ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`;
        });
        const n = (this.typeFilter !== 'all' ? 1 : 0) + (this.projectFilter ? 1 : 0);
        const badge = document.getElementById('finFilterBadge');
        if (badge) { badge.textContent = n; badge.classList.toggle('hidden', !n); badge.classList.toggle('flex', !!n); }
    },

    clearSearchFilters() {
        this.searchQuery = ''; this.typeFilter = 'all'; this.projectFilter = '';
        const i = document.getElementById('finSearchInput'); if (i) i.value = '';
        const s = document.getElementById('finProjectFilter'); if (s) s.value = '';
        this.paintFilters();
        this.applyFilter();
    },

    filtersActive() {
        return !!(this.searchQuery.trim() || this.typeFilter !== 'all' || this.projectFilter);
    },

    _haystack(parts) {
        return parts.filter(v => v !== null && v !== undefined && v !== '').join(' ').toLowerCase();
    },

    txPassesFilters(t) {
        if (this.typeFilter !== 'all' && (t.Type === 'Income' ? 'Income' : 'Expense') !== this.typeFilter) return false;
        if (this.projectFilter === '__none') { if (t.Project_ID) return false; }
        else if (this.projectFilter && t.Project_ID !== this.projectFilter) return false;

        const q = this.searchQuery.trim().toLowerCase();
        if (!q) return true;
        const proj = (this.rawData.projects || []).find(p => p.Project_ID === t.Project_ID);
        const amt = Number(t.Amount) || 0;
        const hay = this._haystack([t.Description, t.Main_Group, t.Sub_Group_1, t.Sub_Group_2, t.Sub_Group_3, t.Sub_Group_4, t.Sub_Group_5,
            proj?.Name, t.Type, t.Regularity, t.Necessity, this.isExcludedTx(t, this.rawData.projects) ? 'not counted excluded' : '', this.getGMT8Date(t.Date), amt, amt.toFixed(2), this.formatMoney(amt)]);
        return q.split(/\s+/).every(tok => hay.includes(tok));
    },

    thPassesFilters(th) {
        if (this.typeFilter === 'Expense') return false;
        if (this.projectFilter) return false; // teaching earnings belong to no project
        const q = this.searchQuery.trim().toLowerCase();
        if (!q) return true;
        const amt = Number(th.Total_Earnings) || 0;
        const hay = this._haystack(['teaching income', th.University, th.College, th.Department, th.Subject_Code, th.Subject, this.getGMT8Date(th.Date_Paid || th.Date), amt, amt.toFixed(2), this.formatMoney(amt)]);
        return q.split(/\s+/).every(tok => hay.includes(tok));
    },

    updateSearchSummary() {
        const el = document.getElementById('finSearchSummary');
        if (!el) return;
        const f = this.filtered || { transactions: [], teachingHours: [] };
        const n = f.transactions.length + f.teachingHours.length;
        el.classList.toggle('hidden', !this.filtersActive());
        el.textContent = `${n} match${n === 1 ? '' : 'es'} in this date range`;
    }
};
