const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VIEWS = [
    { id: 'grouped', label: 'By group', icon: 'fa-folder-tree' },
    { id: 'daily', label: 'By day', icon: 'fa-calendar-day' }
];

const STORE_KEY = 'finLedgerView';
const ORDER_KEY = 'finLevelOrder2';
const LEVELS = { main: 'Main Group', s1: 'Sub Group 1', s2: 'Sub Group 2', s3: 'Sub Group 3', s4: 'Sub Group 4', s5: 'Sub Group 5' };
const DEFAULT_ORDER = ['main', 's1', 's2', 's3', 's4', 's5'];

export const FinanceViews = {
    ledgerView: 'grouped',
    levelOrder: [...DEFAULT_ORDER],

    initViews() {
        try {
            const saved = localStorage.getItem(STORE_KEY);
            if (VIEWS.some(v => v.id === saved)) this.ledgerView = saved;
            const o = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
            if (Array.isArray(o) && o.length === 6 && Object.keys(LEVELS).every(k => o.includes(k))) this.levelOrder = o;
        } catch (e) { /* storage unavailable: keep defaults */ }

        if (!document.getElementById('finViewSwitch')) {
            document.getElementById('financeGroupsContainer')?.insertAdjacentHTML('beforebegin', `
                <div class="shrink-0 flex items-center gap-2">
                    <div id="finViewSwitch" role="tablist" aria-label="Ledger view" class="flex-1 flex bg-slate-100 rounded-xl p-0.5 text-xs font-semibold">
                        ${VIEWS.map(v => `<button type="button" role="tab" data-view="${v.id}" class="flex-1 px-2 py-1 rounded-[10px] transition flex items-center justify-center gap-1.5"><i class="fas ${v.icon}"></i><span>${v.label}</span></button>`).join('')}
                    </div>
                    <button type="button" id="finLevelBtn" title="Group order settings" aria-label="Group order settings" aria-expanded="false" class="w-8 h-8 bg-white border border-slate-200 text-slate-500 hover:text-slate-800 rounded-lg shadow-sm flex items-center justify-center shrink-0"><i class="fas fa-sliders"></i></button>
                </div>
                <div id="finLevelPanel" class="hidden shrink-0 bg-white rounded-2xl shadow-sm border border-gray-100 p-3"></div>
            `);
            document.getElementById('finViewSwitch').addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-view]');
                if (btn) this.setLedgerView(btn.dataset.view);
            });
            document.getElementById('finLevelBtn').addEventListener('click', () => this.toggleLevelPanel());
            const panel = document.getElementById('finLevelPanel');
            panel.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-move]');
                if (b) this.moveLevel(b.dataset.level, Number(b.dataset.move));
                if (e.target.closest('#finLevelReset')) { this.levelOrder = [...DEFAULT_ORDER]; this.saveLevelOrder(); }
            });
            panel.addEventListener('pointerdown', (e) => this.startLevelDrag(e));
        }
        this.paintViewSwitch();
    },

    // Shared per-row action menu (Edit / Duplicate / Make recurring), anchored to the tapped button
    openRowMenu(btn, id, external) {
        let menu = document.getElementById('finRowMenu');
        if (!menu) {
            document.body.insertAdjacentHTML('beforeend', '<div id="finRowMenu" role="menu" class="hidden fixed z-[95] w-48 bg-white rounded-xl shadow-xl border border-slate-100 py-1"></div>');
            menu = document.getElementById('finRowMenu');
            document.addEventListener('click', () => menu.classList.add('hidden'));
            document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.classList.add('hidden'); });
            window.addEventListener('scroll', () => menu.classList.add('hidden'), true);
        }
        const item = (act, icon, color, label) => `<button type="button" data-act="${act}" class="w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-3 text-sm font-semibold text-slate-700"><i class="fas ${icon} w-4 text-center ${color}"></i>${label}</button>`;
        menu.innerHTML = item('edit', 'fa-pen', 'text-blue-500', 'Edit')
            + (external ? '' : item('duplicate', 'fa-copy', 'text-emerald-600', 'Duplicate') + item('recurring', 'fa-rotate', 'text-amber-500', 'Make recurring'));
        menu.onclick = (e) => {
            const b = e.target.closest('button[data-act]');
            if (!b) return;
            menu.classList.add('hidden');
            if (b.dataset.act === 'edit') this.editRecord(id);
            else if (b.dataset.act === 'duplicate') this.duplicateRecord(id);
            else this.openRecurringFromRecord(id);
        };
        menu.classList.remove('hidden');
        const r = btn.getBoundingClientRect();
        const h = menu.offsetHeight;
        menu.style.left = Math.max(8, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)) + 'px';
        menu.style.top = (r.bottom + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
    },

    toggleLevelPanel(force) {
        const panel = document.getElementById('finLevelPanel');
        const open = force ?? panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !open);
        document.getElementById('finLevelBtn')?.setAttribute('aria-expanded', String(open));
        if (open) this.renderLevelPanel();
    },

    paintViewSwitch() {
        document.querySelectorAll('#finViewSwitch button').forEach(btn => {
            const on = btn.dataset.view === this.ledgerView;
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            btn.className = `flex-1 px-2 py-1 rounded-[10px] transition flex items-center justify-center gap-1.5 ${on ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`;
        });
        // Group order only applies to the grouped view
        const gear = document.getElementById('finLevelBtn');
        if (gear) gear.style.display = this.ledgerView === 'grouped' ? '' : 'none';
        if (this.ledgerView !== 'grouped') this.toggleLevelPanel(false);
    },

    setLedgerView(view) {
        if (!VIEWS.some(v => v.id === view) || view === this.ledgerView) return;
        this.ledgerView = view;
        try { localStorage.setItem(STORE_KEY, view); } catch (e) { /* ignore */ }
        this.paintViewSwitch();
        this.applyFilter();
    },

    // Declutters the Finance header: Charts + a "more" menu + the primary Record button.
    // Project / Recurring / Import / Export move into the menu (existing handlers stay attached).
    initToolbar() {
        if (document.getElementById('finMoreBtn')) return;
        const recordBtn = document.querySelector('#financePanel button[onclick="FinanceManager.openRecordForm()"]');
        const bar = recordBtn?.parentElement;
        if (!bar) return;

        const itemCls = 'w-full text-left px-3 py-2.5 hover:bg-slate-50 flex items-center gap-3 text-sm font-semibold text-slate-700';
        const makeItem = (icon, color, label, extra = '') => `<button type="button" ${extra} class="${itemCls}"><i class="fas ${icon} w-4 text-center ${color}"></i><span>${label}</span></button>`;

        // Retire the old standalone buttons (their modals and listeners are untouched)
        bar.querySelector('button[onclick="FinanceManager.openNewProjectModal()"]')?.remove();
        document.getElementById('finExportBtn')?.parentElement?.remove();

        bar.insertAdjacentHTML('afterbegin', `
            <div class="relative">
                <button id="finMoreBtn" type="button" title="More" aria-haspopup="menu" aria-expanded="false" class="w-8 h-8 bg-white border border-slate-200 hover:border-slate-300 text-slate-600 rounded-lg shadow-sm flex items-center justify-center"><i class="fas fa-ellipsis-vertical"></i></button>
                <div id="finMoreMenu" role="menu" class="hidden absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-100 py-1 z-30">
                    ${makeItem('fa-chart-column', 'text-violet-600', 'Charts &amp; reports', 'data-more="charts"')}
                    <div class="my-1 border-t border-slate-100"></div>
                    ${makeItem('fa-folder-plus', 'text-indigo-500', 'New project', 'data-more="project"')}
                    ${makeItem('fa-rotate', 'text-amber-500', 'Recurring', 'data-more="recurring"')}
                    ${makeItem('fa-file-import', 'text-green-600', 'Import CSV / Excel', 'data-more="import"')}
                    <div class="my-1 border-t border-slate-100"></div>
                    ${makeItem('fa-file-csv', 'text-emerald-600', 'Export CSV', 'data-more="csv"')}
                </div>
            </div>`);

        // Old Recurring / Import buttons: hide, the menu items forward to them
        ['finRecurringBtn', 'finImportBtn'].forEach(id => { const b = document.getElementById(id); if (b) b.style.display = 'none'; });

        // Charts now lives in the ⋮ menu (its button stays in the DOM as the trigger)
        const charts = document.getElementById('finChartsBtn');
        if (charts) { charts.style.display = 'none'; bar.insertAdjacentElement('afterbegin', charts); }

        // Undo / redo: two small icons in the card header, greyed out when there is nothing to do
        const hbtn = 'w-8 h-8 bg-white border border-slate-200 text-slate-600 rounded-lg shadow-sm flex items-center justify-center disabled:opacity-35 text-sm';
        bar.insertAdjacentHTML('afterbegin', `
            <button type="button" id="finUndoBtn" class="${hbtn}" aria-label="Undo" title="Undo" disabled><i class="fas fa-rotate-left"></i></button>
            <button type="button" id="finRedoBtn" class="${hbtn}" aria-label="Redo" title="Redo" disabled><i class="fas fa-rotate-right"></i></button>`);
        document.getElementById('finUndoBtn').addEventListener('click', () => this.undoLast());
        document.getElementById('finRedoBtn').addEventListener('click', () => this.redoLast());
        bar.classList.add('items-center');
        bar.classList.remove('hidden');

        const menu = document.getElementById('finMoreMenu');
        const btn = document.getElementById('finMoreBtn');
        const close = () => { menu.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = menu.classList.toggle('hidden') === false;
            btn.setAttribute('aria-expanded', String(open));
            if (open) this.refreshHistoryMenu?.();
        });
        document.addEventListener('click', close);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
        menu.addEventListener('click', (e) => {
            const it = e.target.closest('button[data-more]');
            if (!it) return;
            close();
            const a = it.dataset.more;
            if (a === 'charts') document.getElementById('finChartsBtn')?.click();
            else if (a === 'project') this.openNewProjectModal();
            else if (a === 'recurring') this.openRecurringModal();
            else if (a === 'import') this.openImportModal();
            else this.exportLedger(a);
        });
    },

    renderLevelPanel() {
        const el = document.getElementById('finLevelPanel');
        if (!el) return;
        el.innerHTML = `
            <div class="flex items-center justify-between mb-2">
                <p class="text-xs font-semibold text-slate-600">Group order <span class="font-normal text-slate-400">· drag <i class="fas fa-grip-vertical text-[10px]"></i> or use arrows</span></p>
                <button type="button" id="finLevelReset" class="text-[11px] text-blue-600 font-semibold">Reset</button>
            </div>
            <ol id="finLevelList" class="space-y-1">${this.levelOrder.map((k, i) => `
                <li data-level="${k}" class="flex items-center justify-between bg-slate-50 rounded-lg pl-1 pr-1 py-1 text-sm">
                    <span class="flex items-center">
                        <span data-grip class="w-8 h-7 flex items-center justify-center text-slate-400 cursor-grab" style="touch-action:none" aria-hidden="true"><i class="fas fa-grip-vertical"></i></span>
                        <span class="text-slate-400 text-xs mr-2 w-3">${i + 1}</span>${LEVELS[k]}
                    </span>
                    <span class="flex gap-1">
                        <button type="button" data-level="${k}" data-move="-1" ${i === 0 ? 'disabled' : ''} class="w-7 h-7 rounded-md text-slate-500 hover:bg-white disabled:opacity-30" aria-label="Move ${LEVELS[k]} up"><i class="fas fa-arrow-up"></i></button>
                        <button type="button" data-level="${k}" data-move="1" ${i === 5 ? 'disabled' : ''} class="w-7 h-7 rounded-md text-slate-500 hover:bg-white disabled:opacity-30" aria-label="Move ${LEVELS[k]} down"><i class="fas fa-arrow-down"></i></button>
                    </span>
                </li>`).join('')}
            </ol>
            <p class="text-[10px] text-slate-400 mt-2">Top = shown first under Income / Expense / Project. Empty levels are skipped.</p>`;
    },

    // Pointer-based drag (works for mouse and touch): grab the grip, the row follows, drop to commit
    startLevelDrag(e) {
        const grip = e.target.closest('[data-grip]');
        const list = document.getElementById('finLevelList');
        if (!grip || !list) return;
        const item = grip.closest('li');
        e.preventDefault();
        grip.setPointerCapture?.(e.pointerId);
        item.classList.add('shadow-md', 'bg-white', 'ring-1', 'ring-blue-300');

        const move = (ev) => {
            const siblings = Array.from(list.children).filter(li => li !== item);
            const before = siblings.find(li => {
                const r = li.getBoundingClientRect();
                return ev.clientY < r.top + r.height / 2;
            });
            if (before) { if (item.nextElementSibling !== before) list.insertBefore(item, before); }
            else if (list.lastElementChild !== item) list.appendChild(item);
        };
        const end = () => {
            grip.removeEventListener('pointermove', move);
            grip.removeEventListener('pointerup', end);
            grip.removeEventListener('pointercancel', end);
            const order = Array.from(list.children).map(li => li.dataset.level);
            if (order.join() !== this.levelOrder.join()) { this.levelOrder = order; this.saveLevelOrder(); }
            else this.renderLevelPanel();
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', end);
    },

    moveLevel(level, dir) {
        const i = this.levelOrder.indexOf(level), j = i + dir;
        if (i < 0 || j < 0 || j > 5) return;
        [this.levelOrder[i], this.levelOrder[j]] = [this.levelOrder[j], this.levelOrder[i]];
        this.saveLevelOrder();
    },

    saveLevelOrder() {
        try { localStorage.setItem(ORDER_KEY, JSON.stringify(this.levelOrder)); } catch (e) { /* ignore */ }
        this.renderLevelPanel();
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
                <details class="fin-day bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden" data-day="${esc(day.date)}">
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
