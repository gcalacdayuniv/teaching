const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// What a row can be grouped by, and filtered on, in Charts & reports.
export const DIMS = [
    { key: 'group', label: 'Main group' },
    { key: 'sub1', label: 'Sub-group 1' }, { key: 'sub2', label: 'Sub-group 2' }, { key: 'sub3', label: 'Sub-group 3' },
    { key: 'sub4', label: 'Sub-group 4' }, { key: 'sub5', label: 'Sub-group 5' },
    { key: 'regularity', label: 'Regularity' }, { key: 'necessity', label: 'Necessity' },
    { key: 'project', label: 'Project' }, { key: 'month', label: 'Month' }
];
// Order of the tag values so lists read naturally
const ORDER = { regularity: ['Fixed', 'Regular', 'Occasional', 'One-time', 'Untagged'], necessity: ['Need', 'Want', 'Savings', 'Untagged'], type: ['Income', 'Expense'] };
const FILTER_DIMS = [
    { key: 'type', label: 'Type', tabs: ['trend', 'reports'] },
    { key: 'group', label: 'Main group' }, { key: 'regularity', label: 'Regularity' }, { key: 'necessity', label: 'Necessity' },
    { key: 'project', label: 'Project' }, { key: 'sub1', label: 'Sub-group 1' }, { key: 'sub2', label: 'Sub-group 2' }, { key: 'sub3', label: 'Sub-group 3' }
];

export function dimValue(r, dim) {
    switch (dim) {
        case 'type': return r.type;
        case 'group': return r.group || 'Ungrouped';
        case 'regularity': return r.regularity || 'Untagged';
        case 'necessity': return r.necessity || 'Untagged';
        case 'project': return r.project || 'No project';
        case 'month': return String(r.date || '').slice(0, 7);
        default: { const m = /^sub([1-5])$/.exec(dim); return (m && (r.sub || [])[Number(m[1]) - 1]) || '(none)'; }
    }
}
export const dimLabel = (dim) => (DIMS.find(d => d.key === dim) || FILTER_DIMS.find(d => d.key === dim) || { label: dim }).label;

export const FinanceInsightFilters = {
    insightsGroupBy: 'group',
    insightsFilters: { type: new Set(), group: new Set(), regularity: new Set(), necessity: new Set(), project: new Set(), sub1: new Set(), sub2: new Set(), sub3: new Set() },
    insightsFilterOpen: false,

    insightFilterCount() { return Object.values(this.insightsFilters).reduce((n, s) => n + s.size, 0); },

    // Ticked values are LEFT OUT: a row is hidden if it matches any ticked value in any list
    filterInsightRows(rows) {
        const active = Object.entries(this.insightsFilters).filter(([, s]) => s.size);
        if (!active.length) return rows;
        return rows.filter(r => !active.some(([dim, set]) => set.has(dimValue(r, dim))));
    },

    insightOptions(dim) {
        const seen = new Set(this.insightsFilters[dim] || []);
        (this.insightsAllRows || []).forEach(r => seen.add(dimValue(r, dim)));
        const order = ORDER[dim];
        return [...seen].filter(v => v !== '(none)').sort((a, b) => order ? (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)) : a.localeCompare(b, undefined, { sensitivity: 'base' }));
    },

    bindInsightTools() {
        const box = document.getElementById('finInsightsTools');
        if (!box || box.dataset.bound) return;
        box.dataset.bound = '1';
        box.addEventListener('change', (e) => {
            const t = e.target;
            if (t.matches('[data-ig]')) { this.insightsGroupBy = t.value; this.renderInsights(); }
            else if (t.matches('[data-fdim]')) {
                const set = this.insightsFilters[t.dataset.fdim];
                t.checked ? set.add(t.dataset.fval) : set.delete(t.dataset.fval);
                this.renderInsights();
            }
        });
        // Tapping the figures folds the panel away so it never sits over them
        document.getElementById('finInsightsBody')?.addEventListener('click', () => {
            if (this.insightsFilterOpen) { this.insightsFilterOpen = false; this.renderInsightTools(); }
        });
        box.addEventListener('click', (e) => {
            const b = e.target.closest('[data-fact]');
            if (!b) return;
            if (b.dataset.fact === 'toggle') { this.insightsFilterOpen = !this.insightsFilterOpen; this.renderInsights(); }
            else if (b.dataset.fact === 'done') { this.insightsFilterOpen = false; this.renderInsightTools(); }
            else if (b.dataset.fact === 'clear') { Object.values(this.insightsFilters).forEach(s => s.clear()); this.renderInsights(); }
            else if (b.dataset.fact === 'remove') { this.insightsFilters[b.dataset.fdim]?.delete(b.dataset.fval); this.renderInsights(); }
        });
    },

    renderInsightTools() {
        const box = document.getElementById('finInsightsTools');
        if (!box) return;
        const tab = this.insightsTab;
        if (tab === 'budgets') { box.innerHTML = ''; box.classList.add('hidden'); return; }
        box.classList.remove('hidden');
        const n = this.insightFilterCount();
        const open = this.insightsFilterOpen;
        const prevScroll = box.querySelector('[data-fpanel]')?.scrollTop || 0;

        const groupSel = tab === 'spending' ? `
            <label class="flex items-center gap-1.5 text-xs font-semibold text-slate-500 min-w-0 flex-1">
                <span class="shrink-0">Group by</span>
                <select data-ig aria-label="Group spending by" class="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs font-semibold py-1.5 pl-2 pr-6">
                    ${DIMS.map(d => `<option value="${d.key}" ${d.key === this.insightsGroupBy ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}
                </select>
            </label>` : '';

        const dims = FILTER_DIMS.filter(d => !d.tabs || d.tabs.includes(tab));
        const panel = open ? `
            <div data-fpanel class="mt-2 max-h-[32vh] overflow-y-auto custom-scrollbar rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 pt-0 space-y-3">
                <div class="sticky top-0 z-10 -mx-2.5 px-2.5 py-2 bg-slate-50 flex items-center justify-between gap-2 border-b border-slate-200">
                    <p class="text-[11px] font-semibold text-slate-500">Tick what to <span class="text-rose-600">leave out</span></p>
                    <button type="button" data-fact="done" class="px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold">Done</button>
                </div>
                ${dims.map(d => {
                    const opts = this.insightOptions(d.key);
                    if (!opts.length) return '';
                    const sel = this.insightsFilters[d.key];
                    return `<fieldset><legend class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">${esc(d.label)}${sel.size ? ` · ${sel.size}` : ''}</legend>
                        <div class="flex flex-wrap gap-1.5">${opts.map(v => `
                            <label class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer select-none ${sel.has(v) ? 'bg-rose-50 border-rose-300 text-rose-700 line-through decoration-rose-400' : 'bg-white border-slate-200 text-slate-600'}">
                                <input type="checkbox" class="w-3.5 h-3.5 accent-rose-600" data-fdim="${d.key}" data-fval="${esc(v)}" ${sel.has(v) ? 'checked' : ''}>${esc(v)}
                            </label>`).join('')}</div></fieldset>`;
                }).join('')}
            </div>` : '';

        const chips = n ? `
            <div class="mt-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-1" style="scrollbar-width:none" data-fchips>${Object.entries(this.insightsFilters).flatMap(([dim, set]) => [...set].map(v => `
                <button type="button" data-fact="remove" data-fdim="${dim}" data-fval="${esc(v)}" class="shrink-0 whitespace-nowrap inline-flex items-center gap-1 pl-2.5 pr-2 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold" aria-label="Stop leaving out ${esc(v)}"><i class="fas fa-eye-slash text-[9px]"></i>${esc(v)}<i class="fas fa-times text-[9px]"></i></button>`)).join('')}</div>` : '';

        box.innerHTML = `
            <div class="flex items-center gap-2">
                ${groupSel}
                <button type="button" data-fact="toggle" aria-expanded="${open}" class="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold ${n ? 'bg-rose-50 border-rose-300 text-rose-700' : open ? 'bg-blue-50 border-blue-300 text-blue-700' : 'bg-white border-slate-200 text-slate-600'}"><i class="fas fa-sliders"></i>Leave out${n ? ` <span class="px-1.5 rounded-full bg-rose-600 text-white text-[10px] leading-4">${n}</span>` : ''}</button>
                ${n ? '<button type="button" data-fact="clear" class="shrink-0 text-xs font-bold text-slate-500 px-1">Clear</button>' : ''}
            </div>${chips}${panel}`;
        const p = box.querySelector('[data-fpanel]'); if (p) p.scrollTop = prevScroll;
    }
};
