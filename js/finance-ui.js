import { CONFIG, API } from './globals.js';

export const FinanceUI = {
    getGMT8Date(dateStr) {
        if (!dateStr) return '';
        try {
            const d = new Date(dateStr);
            return new Intl.DateTimeFormat('en-CA', {
                timeZone: 'Asia/Manila',
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            }).format(d);
        } catch (e) {
            return dateStr;
        }
    },

    injectComponent() {
        const mainView = document.getElementById('main-view');

        const financeHtml = `
        <div id="financePanel" class="app-view hidden flex-col w-full max-w-4xl mx-auto space-y-2 pb-2">

            <div id="finSummary" role="button" tabindex="0" aria-label="Open charts and reports" onclick="FinanceManager.openCharts()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" class="shrink-0 cursor-pointer active:scale-[0.99] transition rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-blue-900 text-white px-4 py-3 shadow-md relative overflow-hidden flex items-center justify-between gap-3">
                <div class="absolute -right-10 -top-10 w-44 h-44 rounded-full bg-blue-500/20 blur-2xl pointer-events-none"></div>
                <div class="relative min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        <p class="text-xs font-medium text-slate-300 uppercase tracking-wider"><span id="finNetLabel">Net Income</span> <i class="fas fa-chart-column ml-1 text-[10px] opacity-70"></i></p>
                    </div>
                    <p class="text-2xl sm:text-3xl font-extrabold mt-0.5 tracking-tight truncate" id="finNetBalance">₱0.00</p>
                    <button type="button" id="finCashLine" class="mt-0.5 -ml-1 px-1 py-0.5 text-[11px] text-slate-300 hover:text-white flex items-center" aria-label="Open balance sheet"></button>
                </div>
                <div class="relative shrink-0 text-right space-y-1">
                    <p class="text-[10px] font-semibold text-emerald-300 uppercase tracking-wider leading-none"><i class="fas fa-arrow-down mr-1"></i>Income</p>
                    <p class="text-xs font-bold leading-none" id="finTotalIncome">₱0.00</p>
                    <p class="text-[10px] font-semibold text-rose-300 uppercase tracking-wider leading-none pt-1"><i class="fas fa-arrow-up mr-1"></i>Expense</p>
                    <p class="text-xs font-bold leading-none" id="finTotalExpense">₱0.00</p>
                </div>
            </div>

            <div class="shrink-0 bg-white rounded-2xl shadow-sm border border-gray-100 p-2">
                <div class="flex items-center gap-1.5">
                    <button id="finPrevMonthBtn" class="w-8 h-8 text-gray-500 hover:text-blue-600 transition outline-none bg-gray-100 hover:bg-blue-50 rounded-xl border border-gray-200 shrink-0" title="Previous Month" aria-label="Previous month">
                        <i class="fas fa-chevron-left"></i>
                    </button>
                    <button type="button" id="finDateChip" aria-expanded="false" class="flex-1 min-w-0 h-8 px-3 rounded-xl bg-gray-50 border border-gray-200 text-sm font-bold text-slate-700 flex items-center justify-center gap-2" title="Change date range">
                        <i class="fas fa-calendar-days text-blue-500 text-xs"></i><span id="finDateChipText" class="truncate">This month</span><i id="finDateChevron" class="fas fa-chevron-down text-[10px] text-slate-400 transition-transform"></i>
                    </button>
                    <button id="finNextMonthBtn" class="w-8 h-8 text-gray-500 hover:text-blue-600 transition outline-none bg-gray-100 hover:bg-blue-50 rounded-xl border border-gray-200 shrink-0" title="Next Month" aria-label="Next month">
                        <i class="fas fa-chevron-right"></i>
                    </button>
                    <div id="finToolbar" class="flex gap-1.5 items-center shrink-0 pl-1"></div>
                </div>

                <div id="finDateRow" class="hidden items-center gap-1 sm:gap-2 w-full pt-2">
                    <input type="date" id="finFilterFrom" class="border p-1.5 rounded text-xs outline-none flex-1 bg-gray-50 text-gray-700 min-w-0" onchange="FinanceManager.applyFilter()">
                    <span class="text-[10px] sm:text-xs font-bold text-gray-400 text-center">to</span>
                    <input type="date" id="finFilterTo" class="border p-1.5 rounded text-xs outline-none flex-1 bg-gray-50 text-gray-700 min-w-0" onchange="FinanceManager.applyFilter()">
                    <button onclick="FinanceManager.clearFilter()" class="text-gray-400 hover:text-red-500 px-2 py-1.5 transition outline-none" title="Show all dates" aria-label="Show all dates">
                        <i class="fas fa-times"></i>
                    </button>
                </div>
            </div>

            <div id="financeGroupsContainer" class="space-y-3 pb-1 pr-1">
            </div>

            <div class="flex justify-center pt-1 pb-2" data-log-actions>
                <button type="button" onclick="FinanceManager.openRecordForm()" class="px-4 py-2 rounded-full text-sm font-bold bg-blue-600 text-white shadow-sm active:scale-95 transition"><i class="fas fa-plus mr-1.5"></i>Log transaction</button>
            </div>
        </div>

        <div id="financeRecordModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
            <div class="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
                <div class="bg-white border-b border-slate-100 p-3 flex justify-between items-center shrink-0">
                    <h2 class="text-slate-800 font-bold text-base flex items-center ml-2">
                        <i class="fas fa-wallet mr-2 text-blue-600"></i><span id="recordModalTitleText">Log Transaction</span>
                        <span id="recordModalBadge" class="text-[9px] text-white bg-blue-600 px-1.5 py-0.5 rounded ml-2 hidden font-semibold border border-blue-400 truncate max-w-[120px]"></span>
                    </h2>
                    <button type="button" onclick="FinanceManager.closeRecordForm()" class="text-slate-400 hover:text-slate-700 shrink-0 mr-1"><i class="fas fa-times text-lg"></i></button>
                </div>
                <div class="p-3 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50">
                    <form id="financeRecordForm" class="space-y-2.5" data-fk>
                        <div id="financeEntriesContainer" class="space-y-2"></div>
                        <button type="button" id="financeAddAnotherBtn" onclick="FinanceManager.addRecordEntry()" class="w-full py-1.5 border-2 border-dashed border-blue-300 text-blue-500 bg-blue-50/50 rounded-xl hover:border-blue-500 hover:text-blue-600 transition text-sm font-medium">
                            <i class="fas fa-plus mr-1"></i> Add Another Item
                        </button>
                        <div class="sticky bottom-0 -mx-3 -mb-3 px-3 py-2.5 bg-white/95 backdrop-blur border-t border-slate-100 flex gap-3">
                            <button type="button" id="financeDeleteBtn" class="hidden px-4 py-2 bg-red-100 text-red-600 rounded-xl font-semibold hover:bg-red-200 transition shadow-sm" title="Delete Transaction"><i class="fas fa-trash"></i></button>
                            <button type="button" data-fk-skip onclick="FinanceManager.closeRecordForm()" class="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-xl font-semibold hover:bg-gray-300 transition shadow-sm">Cancel</button>
                            <button type="submit" id="financeSubmitBtn" class="flex-[2] px-4 py-2 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 transition shadow-sm whitespace-nowrap">Save Records</button>
                        </div>
                    </form>
                </div>
            </div>
        </div>

        <div id="newProjectModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
            <div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden flex flex-col">
                <div class="bg-white border-b border-slate-100 p-4 flex justify-between items-center">
                    <h2 class="text-slate-800 font-bold text-lg"><i class="fas fa-folder-plus mr-2 text-indigo-600"></i>New Project Tracker</h2>
                    <button type="button" onclick="document.getElementById('newProjectModal').classList.add('hidden')" class="text-slate-400 hover:text-slate-700 shrink-0"><i class="fas fa-times text-xl"></i></button>
                </div>
                <form id="newProjectForm" class="p-5 space-y-4">
                    <div>
                        <label class="block text-sm font-semibold text-gray-700 mb-1">Project/Event Name</label>
                        <input type="text" id="newProjName" class="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-blue-500 outline-none" placeholder="e.g. Siargao Trip, Home Renovation" required>
                    </div>
                    <div class="pt-2 flex gap-3">
                        <button type="button" onclick="document.getElementById('newProjectModal').classList.add('hidden')" class="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition">Cancel</button>
                        <button type="submit" class="flex-1 px-4 py-2 bg-blue-600 text-white rounded-xl font-semibold hover:bg-blue-700 transition">Create</button>
                    </div>
                </form>
            </div>
        </div>

        <div id="imageViewerModal" class="hidden fixed inset-0 bg-black/90 backdrop-blur-md z-[120] flex items-center justify-center p-4" onclick="this.classList.add('hidden')">
            <button type="button" class="absolute top-4 right-4 text-white hover:text-red-400 text-3xl"><i class="fas fa-times"></i></button>
            <img id="viewerImage" src="" class="max-w-full max-h-full object-contain rounded shadow-2xl">
        </div>

        <datalist id="dl_Projects"></datalist>
        <datalist id="dl_MainGroup"></datalist>
        <datalist id="dl_SubGroup1"></datalist>
        <datalist id="dl_SubGroup2"></datalist>
        <datalist id="dl_SubGroup3"></datalist>
        <datalist id="dl_SubGroup4"></datalist>
        <datalist id="dl_SubGroup5"></datalist>
        `;

        document.querySelectorAll('#financeRecordModal').forEach(n => n.remove());
        mainView.insertAdjacentHTML('beforeend', financeHtml);
        // iPhone Safari makes #main-view its own layer (-webkit-overflow-scrolling), so a window inside it can never rise
        // above the Charts and list windows that sit on the page itself. Keep the edit form on the page too.
        const rm = document.getElementById('financeRecordModal');
        if (rm) document.body.appendChild(rm);
    },

    renderCards(transactions, teachingHours, projects) {
        let hasNotCounted = false;
        let globalIncome = 0;
        let globalExpense = 0;
        const root = {};
        const allRecords = [];
        const lists = { Projects: new Set(), MainGroup: new Set(), SubGroup1: new Set(), SubGroup2: new Set(), SubGroup3: new Set(), SubGroup4: new Set(), SubGroup5: new Set() };

        projects.forEach(p => {
            lists.Projects.add(p.Name);
            root[`proj_${p.Project_ID}`] = {
                key: `proj_${p.Project_ID}`, title: p.Name, type: 'project', id: p.Project_ID, fullId: `proj_${p.Project_ID}`,
                income: 0, expense: 0, exIncome: 0, exExpense: 0, latestDate: null, records: [], children: {}
            };
        });

        const aggregatedEarnings = {};
        teachingHours.forEach(th => {
            const date = this.getGMT8Date(th.Date_Paid || th.Date);
            const uni = th.University || 'Unknown';
            const col = th.College || th.Department || 'Unknown';
            const subj = th.Subject_Code || th.Subject || 'Unknown';

            const key = `${date}_${uni}_${col}_${subj}`;

            if (!aggregatedEarnings[key]) {
                aggregatedEarnings[key] = {
                    date: date,
                    uni: uni,
                    col: col,
                    subj: subj,
                    amount: 0
                };
            }
            aggregatedEarnings[key].amount += parseFloat(th.Total_Earnings || 0);
        });

        Object.values(aggregatedEarnings).forEach(ag => {
            const record = {
                date: ag.date, type: 'Income', group: 'Teaching', regularity: 'Regular',
                subGroup1: ag.uni, subGroup2: ag.col, subGroup3: ag.subj, subGroup4: '', subGroup5: '',
                desc: `${ag.uni} - ${ag.subj}`, amount: ag.amount, projectId: null, attachment: null
            };
            lists.MainGroup.add('Teaching');
            if (ag.uni !== 'Unknown') lists.SubGroup1.add(ag.uni);
            if (ag.col !== 'Unknown') lists.SubGroup2.add(ag.col);
            if (ag.subj !== 'Unknown') lists.SubGroup3.add(ag.subj);
            allRecords.push(record);
            this.insertIntoTree(root, record, projects);
            globalIncome += record.amount;
        });

        transactions.forEach(t => {
            const amt = parseFloat(t.Amount);
            const formattedDate = this.getGMT8Date(t.Date);
            const record = {
                rawId: t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id || null,
                date: formattedDate, type: t.Type, group: t.Main_Group,
                subGroup1: t.Sub_Group_1, subGroup2: t.Sub_Group_2, subGroup3: t.Sub_Group_3, subGroup4: t.Sub_Group_4, subGroup5: t.Sub_Group_5,
                desc: t.Description, amount: amt, projectId: t.Project_ID, attachment: t.Attachment,
                isExternal: !!t.isExternal, pending: !!t._pending,
                regularity: t.Regularity || '', necessity: t.Necessity || '',
                excluded: this.isExcludedTx(t, projects)
            };

            if (t.Main_Group) lists.MainGroup.add(t.Main_Group);
            if (t.Sub_Group_1) lists.SubGroup1.add(t.Sub_Group_1);
            if (t.Sub_Group_2) lists.SubGroup2.add(t.Sub_Group_2);
            if (t.Sub_Group_3) lists.SubGroup3.add(t.Sub_Group_3);
            if (t.Sub_Group_4) lists.SubGroup4.add(t.Sub_Group_4);
            if (t.Sub_Group_5) lists.SubGroup5.add(t.Sub_Group_5);

            if (record.excluded) hasNotCounted = true;
            if (!record.excluded || this.includeNC()) {
                if (t.Type === 'Income') globalIncome += amt;
                else globalExpense += amt;
            }

            allRecords.push(record);
            this.insertIntoTree(root, record, projects);
        });

        document.getElementById('finTotalIncome').innerText = `₱${this.formatMoney(globalIncome)}`;
        document.getElementById('finTotalExpense').innerText = `₱${this.formatMoney(globalExpense)}`;
        this._lastNet = globalIncome - globalExpense;
        this.syncIncludeNcUi(hasNotCounted);
        document.getElementById('finNetBalance').innerText = `₱${this.formatMoney(globalIncome - globalExpense)}`;

        Object.keys(lists).forEach(k => {
            const dl = document.getElementById(`dl_${k}`);
            if (dl) dl.innerHTML = Array.from(lists[k]).map(v => `<option value="${v}">`).join('');
        });

        let rootNodes = Object.values(root).filter(node => {
            if (node.type === 'project' && node.income === 0 && node.expense === 0 && !node.exIncome && !node.exExpense) {
                return false;
            }
            return true;
        });

        rootNodes.sort((a, b) => {
            if (a.type !== 'project' && b.type === 'project') return -1;
            if (a.type === 'project' && b.type !== 'project') return 1;

            if (a.type === 'project' && b.type === 'project') {
                const dateA = a.latestDate ? new Date(a.latestDate).getTime() : 0;
                const dateB = b.latestDate ? new Date(b.latestDate).getTime() : 0;
                if (dateB !== dateA) return dateB - dateA;
                return a.title.localeCompare(b.title);
            }

            if (a.title === 'Income' && b.title !== 'Income') return -1;
            if (b.title === 'Income' && a.title !== 'Income') return 1;

            return a.title.localeCompare(b.title);
        });

        let html = '';
        if (this.ledgerView === 'daily') {
            html = this.buildDailyHtml(allRecords, projects);
        } else {
            rootNodes.forEach(node => {
                html += this.buildNodeHtml(node, 0);
            });
        }

        // Re-rendering (after a save, an edit, a filter change...) must not fold the cards the person had open or jump the scroll
        const box = document.getElementById('financeGroupsContainer');
        const openBodies = [...box.querySelectorAll('[id^="body-"]:not(.hidden)')].map(e => e.id);
        const openDays = [...box.querySelectorAll('details.fin-day[open]')].map(e => e.dataset.day);
        let scroller = box.parentElement;
        while (scroller && scroller !== document.body && scroller.scrollHeight <= scroller.clientHeight + 1) scroller = scroller.parentElement;
        const scrollTop = scroller ? scroller.scrollTop : 0, winY = window.scrollY;

        box.innerHTML = html || this.buildEmptyState();

        openBodies.forEach(id => {
            const body = document.getElementById(id);
            if (!body) return;
            body.classList.remove('hidden'); body.classList.add('flex');
            const icon = document.getElementById(id.replace(/^body-/, 'icon-'));
            if (icon) icon.style.transform = 'rotate(180deg)';
        });
        box.querySelectorAll('details.fin-day').forEach(d => { if (openDays.includes(d.dataset.day)) d.open = true; });
        if (scroller && scroller !== document.body) scroller.scrollTop = scrollTop;
        if (winY) window.scrollTo(0, winY);
    },

    // Shimmering placeholder cards while the first load is in flight
    renderSkeleton() {
        const card = `<div class="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center gap-3 animate-pulse" aria-hidden="true">
            <div class="w-10 h-10 rounded-full bg-slate-200"></div>
            <div class="flex-1 space-y-2"><div class="h-3.5 w-2/5 rounded bg-slate-200"></div><div class="h-2.5 w-1/4 rounded bg-slate-100"></div></div>
            <div class="h-4 w-20 rounded bg-slate-200"></div></div>`;
        const c = document.getElementById('financeGroupsContainer');
        if (c) c.innerHTML = `<div role="status" aria-label="Loading records" class="space-y-3">${card.repeat(4)}</div>`;
    },

    renderLoadError() {
        const c = document.getElementById('financeGroupsContainer');
        if (c) c.innerHTML = `<div class="text-center py-12 px-4">
            <div class="w-14 h-14 mx-auto mb-3 rounded-full bg-red-50 text-red-500 flex items-center justify-center text-xl"><i class="fas fa-triangle-exclamation"></i></div>
            <p class="font-bold text-slate-700">Couldn't load your ledger</p>
            <p class="text-sm text-slate-400 mt-1">Check your connection and try again.</p>
            <button type="button" onclick="FinanceManager.renderSkeleton(); FinanceManager.refreshLedger()" class="mt-4 px-5 py-2 rounded-full bg-blue-600 text-white text-sm font-bold"><i class="fas fa-rotate-right mr-1.5"></i>Retry</button></div>`;
    },

    // Friendly empty state: a brand-new ledger vs. a date range with nothing in it
    buildEmptyState() {
        const total = (this.rawData.transactions || []).length + (this.rawData.teachingHours || []).length;
        if (total > 0 && this.filtersActive?.()) {
            return `<div data-empty class="text-center py-12 px-4">
                <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center text-2xl"><i class="fas fa-magnifying-glass"></i></div>
                <p class="font-bold text-slate-700">No matches</p>
                <p class="text-sm text-slate-400 mt-1">Nothing fits this search in the selected dates.</p>
                <div class="mt-5 flex flex-wrap justify-center gap-2">
                    <button type="button" onclick="FinanceManager.clearSearchFilters()" class="px-4 py-2 rounded-full text-sm font-bold bg-blue-600 text-white shadow-sm"><i class="fas fa-xmark mr-1.5"></i>Clear search &amp; filters</button>
                    <button type="button" onclick="FinanceManager.clearFilter()" class="px-4 py-2 rounded-full text-sm font-bold bg-white border border-slate-200 text-slate-700"><i class="fas fa-calendar-xmark mr-1.5"></i>Show all dates</button>
                </div></div>`;
        }
        const btn = (cls, onclick, icon, label) => `<button type="button" onclick="${onclick}" class="px-4 py-2 rounded-full text-sm font-bold ${cls}"><i class="fas ${icon} mr-1.5"></i>${label}</button>`;
        if (total === 0) {
            return `<div data-empty class="text-center py-12 px-4">
                <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-blue-50 text-blue-500 flex items-center justify-center text-2xl"><i class="fas fa-wallet"></i></div>
                <p class="font-bold text-slate-700 text-lg">Start your ledger</p>
                <p class="text-sm text-slate-400 mt-1">Log your first income or expense, or bring in a spreadsheet.</p>
                <div class="mt-5 flex flex-wrap justify-center gap-2">
                    ${btn('bg-blue-600 text-white shadow-sm', 'FinanceManager.openRecordForm()', 'fa-plus', 'Log transaction')}
                    ${btn('bg-white border border-slate-200 text-slate-700', "document.getElementById('finMoreBtn')?.click()", 'fa-file-import', 'Import file')}
                </div></div>`;
        }
        return `<div data-empty class="text-center py-12 px-4">
            <div class="w-16 h-16 mx-auto mb-4 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center text-2xl"><i class="fas fa-magnifying-glass"></i></div>
            <p class="font-bold text-slate-700">Nothing in this date range</p>
            <p class="text-sm text-slate-400 mt-1">Pick other dates, or add a record for this period.</p>
            <div class="mt-5 flex flex-wrap justify-center gap-2">
                ${btn('bg-white border border-slate-200 text-slate-700', 'FinanceManager.clearFilter()', 'fa-calendar-xmark', 'Show all dates')}
                ${btn('bg-blue-600 text-white shadow-sm', 'FinanceManager.openRecordForm()', 'fa-plus', 'Log transaction')}
            </div></div>`;
    },

    insertIntoTree(root, record, projects) {
        let path = [];

        if (record.projectId) {
            const p = projects.find(x => x.Project_ID === record.projectId);
            path.push({ key: `proj_${record.projectId}`, title: p ? p.Name : 'Unknown Project', type: 'project', id: record.projectId });
            // Projects can keep income and expense in separate branches (their own switch on the card)
            if (this.isProjectSplit(record.projectId)) path.push({ key: `ie_${record.type}`, title: record.type, type: 'type', id: record.type });
        } else {
            path.push({ key: `type_${record.type}`, title: record.type, type: 'type', id: record.type });
        }

        // The levels (main group, sub groups 1-5) are ordered by the user's group-order setting;
        // the Income / Expense / Project root always stays on top.
        const groupItems = [];
        const byDate = record.projectId && this.isProjectByDate(record.projectId);
        if (byDate) {
            // This project is grouped per day instead of per group (the group names show on each row)
            const day = /^\d{4}-\d{2}-\d{2}$/.test(String(record.date || '')) ? record.date : this.getGMT8Date(record.date);
            path.push({ key: `day_${day}`, title: new Date(day + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }), type: 'day', id: day });
        } else if (record.group) {
            groupItems.push({ level: 'main', key: `group_${record.group.replace(/\s+/g, '_')}`, title: record.group, type: 'group', id: record.group });
        }
        const subs = [record.subGroup1, record.subGroup2, record.subGroup3, record.subGroup4, record.subGroup5];
        for (let [i, sub] of subs.entries()) {
            if (!byDate && sub && sub.trim() !== '' && sub !== 'Unknown') {
                groupItems.push({ level: `s${i + 1}`, key: `sub_${sub.replace(/\s+/g, '_')}`, title: sub, type: 'sub' });
            }
        }
        {
            const rank = (g) => this.levelOrder.indexOf(g.level);
            groupItems.sort((a, b) => rank(a) - rank(b));
        }
        path.push(...groupItems);

        let currentLevel = root;
        path.forEach((pItem, index) => {
            if (!currentLevel[pItem.key]) {
                currentLevel[pItem.key] = {
                    key: pItem.key,
                    title: pItem.title,
                    type: pItem.type,
                    id: pItem.id || pItem.title,
                    fullId: path.slice(0, index+1).map(x => x.key).join('-').replace(/[^a-zA-Z0-9_-]/g, ''),
                    income: 0,
                    expense: 0,
                    exIncome: 0,
                    exExpense: 0,
                    latestDate: null,
                    records: [],
                    children: {}
                };
            }

            const node = currentLevel[pItem.key];
            if (!record.excluded || this.includeNC()) {
                if (record.type === 'Income') node.income += record.amount;
                else node.expense += record.amount;
            } else if (record.type === 'Income') node.exIncome += record.amount;
            else node.exExpense += record.amount;

            if (record.date) {
                if (!node.latestDate || new Date(record.date) > new Date(node.latestDate)) {
                    node.latestDate = record.date;
                }
            }

            if (index === path.length - 1) {
                node.records.push(record);
            }

            currentLevel = node.children;
        });
    },

    buildNodeHtml(node, level) {
        let html = '';
        const net = node.income - node.expense;
        const netColor = net >= 0 ? 'text-green-600' : 'text-red-600';

        let recordsHtml = '';
        if (node.records.length > 0) {
            node.records.sort((a, b) => new Date(a.date) - new Date(b.date));

            const dayNode = node.type === 'day';
            let rowsHtml = node.records.map(r => this.buildRecordRow(r, dayNode ? { showDate: false, pathText: [r.group, r.subGroup1, r.subGroup2, r.subGroup3, r.subGroup4, r.subGroup5].filter(x => x && x !== 'Unknown').join(' › ').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) } : {})).join('');

            recordsHtml = `
            <div class="overflow-x-auto ${level > 0 ? '' : 'px-1'}">
                <table class="w-full text-left text-gray-600">
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>`;
        }

        let childrenHtml = '';
        const kids = Object.keys(node.children).sort();
        if (kids.length && kids.every(k => k.startsWith('day_'))) kids.reverse(); // newest day first
        kids.forEach(childKey => {
            childrenHtml += this.buildNodeHtml(node.children[childKey], level + 1);
        });

        if (level === 0) {
            const icon = node.type === 'project' ? '<i class="fas fa-folder-open"></i>' : '<i class="fas fa-layer-group"></i>';
            const badge = node.type === 'project' ? `<span class="bg-indigo-100 text-indigo-800 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ml-2 border border-indigo-200">Project</span>` : '';

            html += `
            <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden mb-3">
                <div class="p-4 bg-gray-50/80 hover:bg-gray-100 transition flex justify-between items-center cursor-pointer select-none" onclick="FinanceManager.toggleElement('${node.fullId}')">
                    <div class="flex items-center gap-3">
                        <div class="w-10 h-10 rounded-full ${node.type === 'project' ? 'bg-indigo-100 text-indigo-600' : 'bg-blue-100 text-blue-600'} flex items-center justify-center shrink-0 shadow-sm border border-white">
                            ${icon}
                        </div>
                        <div>
                            <h3 class="font-bold text-gray-800 leading-tight">${node.title} ${badge}</h3>
                        </div>
                    </div>
                    <div class="text-right flex items-center gap-3 sm:gap-4">
                        <div class="text-right mr-1">
                            <p class="text-[9px] text-gray-400 uppercase font-bold hidden sm:block">Net Position</p>
                            <p class="text-sm font-bold ${netColor}">₱${this.formatMoney(net)}</p>
                        </div>
                        <i class="fas fa-chevron-down text-gray-400 transition-transform duration-300" id="icon-${node.fullId}"></i>
                    </div>
                </div>

                <div class="hidden flex-col bg-white" id="body-${node.fullId}">
                    <div class="p-3 bg-gray-50 flex flex-wrap justify-between items-center gap-2 border-t border-b border-gray-200 shadow-inner">
                        <div class="flex gap-4">
                            <div><span class="text-[9px] text-gray-500 uppercase font-bold block">Income</span><span class="text-sm font-bold text-green-600">₱${this.formatMoney(node.income)}</span></div>
                            <div><span class="text-[9px] text-gray-500 uppercase font-bold block">Expense</span><span class="text-sm font-bold text-red-600">₱${this.formatMoney(node.expense)}</span></div>
                            ${(node.exIncome || node.exExpense) ? `<div><span class="text-[9px] text-gray-400 uppercase font-bold block">Not counted</span><span class="text-sm font-bold text-slate-400">₱${this.formatMoney(node.exIncome + node.exExpense)}</span></div>` : ''}
                        </div>
                        ${node.type === 'project' ? this.buildProjectToggle(node) : ''}
                        <button type="button" onclick="FinanceManager.openRecordForm('${node.type === 'project' ? node.id : ''}', '${node.type === 'project' ? node.title.replace(/'/g, "\\'") : ''}', '${node.type === 'group' ? node.id.replace(/'/g, "\\'") : ''}')" class="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded text-xs font-bold transition flex items-center gap-1.5 shadow-sm">
                            <i class="fas fa-plus"></i> <span class="hidden sm:inline">Add</span>
                        </button>
                    </div>
                    ${recordsHtml}
                    ${childrenHtml}
                </div>
            </div>`;
        } else {
            const paddingBase = 1;
            const paddingIndent = level * 0.75;
            const paddingLeft = paddingBase + paddingIndent;

            html += `
            <div class="border-t border-gray-100 bg-white">
                <div class="p-2 bg-gray-50/40 hover:bg-gray-100 transition flex justify-between items-center cursor-pointer select-none" style="padding-left: ${paddingLeft}rem;" onclick="FinanceManager.toggleElement('${node.fullId}')">
                    <div class="flex items-center gap-2">
                        <i class="fas fa-level-up-alt rotate-90 text-gray-300 text-[10px]"></i>
                        <h4 class="font-bold text-gray-700 text-xs">${node.title}</h4>
                    </div>
                    <div class="flex items-center gap-3 pr-2">
                        <span class="text-[11px] font-bold ${netColor}">₱${this.formatMoney(net)}</span>
                        <i class="fas fa-chevron-down text-gray-300 text-[10px] transition-transform duration-300" id="icon-${node.fullId}"></i>
                    </div>
                </div>
                <div class="hidden flex-col bg-white overflow-hidden border-t border-gray-50 shadow-inner" id="body-${node.fullId}">
                    ${recordsHtml}
                    ${childrenHtml}
                </div>
            </div>`;
        }
        return html;
    },

    // One transaction row. opts.showDate: leading date column (the daily view drops it, the day
    // header already says it). opts.pathText: group path shown under the description.
    buildRecordRow(r, opts = {}) {
        const showDate = opts.showDate !== false;
        const isIncome = r.type === 'Income';
        const sign = isIncome ? '+' : '-';
        const colorClass = isIncome ? 'text-green-600' : 'text-red-600';

        const attachBtn = r.attachment ? `<button type="button" onclick="event.stopPropagation(); FinanceManager.viewImage(this.dataset.img)" data-img="${r.attachment}" class="text-[9px] bg-indigo-50 text-indigo-600 hover:bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1 mt-1 transition cursor-pointer relative z-10"><i class="fas fa-image"></i> Image</button>` : '';

        const tagHtml = this.buildTagChips(r);
        const pathHtml = opts.pathText ? `<span class="block text-[10px] text-gray-400 leading-tight mt-0.5">${opts.pathText}</span>` : '';

        // One tidy "more" button per row; Edit / Duplicate / Make recurring live in its menu.
        // Imported (external) rows belong to another database, so they cannot be duplicated or made recurring.
        const actionMenu = r.rawId ? `
                <td class="px-1 py-2 align-top pt-2.5 w-10 text-center relative z-10 whitespace-nowrap">
                    <button type="button" onclick="event.stopPropagation(); FinanceManager.openRowMenu(this, '${r.rawId}', ${r.isExternal ? 'true' : 'false'})" class="text-slate-400 hover:text-slate-700 w-7 h-7 rounded-lg transition-colors focus:outline-none" title="Actions" aria-haspopup="menu">
                        <i class="fas fa-ellipsis-vertical"></i>
                    </button>
                </td>` : `<td class="w-6"></td>`;

        const rowEvents = r.rawId ? `
                    onclick="FinanceManager.editRecord('${r.rawId}')"
                    oncontextmenu="event.preventDefault(); FinanceManager.editRecord('${r.rawId}');"
                    ontouchstart="this.pressTimer = window.setTimeout(() => { FinanceManager.editRecord('${r.rawId}'); }, 600);"
                    ontouchend="clearTimeout(this.pressTimer);"
                    ontouchmove="clearTimeout(this.pressTimer);"
                ` : '';

        return `
                <tr class="border-b border-gray-50 hover:bg-blue-50/50 transition relative select-none ${r.excluded ? 'opacity-60' : ''} ${r.rawId ? 'cursor-pointer' : ''}" ${r.rawId ? `data-rid="${r.rawId}" data-ext="${r.isExternal ? 1 : 0}"` : ''} ${rowEvents}>
                    ${showDate ? `<td class="px-3 py-2 whitespace-nowrap text-[11px] text-gray-500 align-top pt-3 w-20">${r.date}</td>` : ''}
                    <td class="px-3 py-2 align-top pt-2.5">
                        <span class="font-semibold text-gray-700 block text-sm leading-tight">${r.desc}${r.pending ? ' <i class="fas fa-clock text-amber-500 text-[10px]" title="Waiting to sync"></i>' : ''}</span>
                        ${pathHtml}
                        ${tagHtml}
                        <div>${attachBtn}</div>
                    </td>
                    <td class="px-3 py-2 text-right font-bold ${colorClass} whitespace-nowrap align-top pt-3 w-24">
                        <span class="${r.excluded && !this.includeNC() ? 'line-through decoration-slate-400' : ''}">${sign}₱${this.formatMoney(r.amount)}</span>
                    </td>
                    ${actionMenu}
                </tr>`;
    },

    // Which projects show Income and Expense as separate branches: { projectId: true }, synced with the other Finance settings
    projectSplitMap() {
        try { return JSON.parse(localStorage.getItem('finProjSplit') || '{}') || {}; } catch (e) { return {}; }
    },
    isProjectSplit(id) { return !!this.projectSplitMap()[id]; },
    toggleProjectSplit(id) {
        const m = this.projectSplitMap();
        if (m[id]) delete m[id]; else m[id] = true;
        try { localStorage.setItem('finProjSplit', JSON.stringify(m)); } catch (e) { /* private mode */ }
        this.applyFilter();
        this.showToast?.(m[id] ? 'Income and expense are now separate in this project' : 'Income and expense are grouped together again');
    },

    isProjectByDate(id) { try { return !!(JSON.parse(localStorage.getItem('finProjDate') || '{}') || {})[id]; } catch (e) { return false; } },
    toggleProjectByDate(id) {
        let m = {}; try { m = JSON.parse(localStorage.getItem('finProjDate') || '{}') || {}; } catch (e) { m = {}; }
        if (m[id]) delete m[id]; else m[id] = true;
        try { localStorage.setItem('finProjDate', JSON.stringify(m)); } catch (e) { /* private mode */ }
        this.applyFilter();
        this.showToast?.(m[id] ? 'This project is now grouped per date' : 'This project is grouped by group again');
    },

    buildProjectToggle(node) {
        const p = (this.rawData.projects || []).find(x => x.Project_ID === node.id);
        const off = p && Number(p.Exclude_From_Total) === 1;
        const sp = this.isProjectSplit(node.id);
        const splitBtn = `<button type="button" onclick="event.stopPropagation(); FinanceManager.toggleProjectSplit('${node.id}')" aria-pressed="${sp ? 'true' : 'false'}" class="px-2.5 py-1.5 rounded text-xs font-bold border transition flex items-center gap-1.5 ${sp ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-600'}" title="Show income and expense as separate groupings in this project"><i class="fas fa-code-branch"></i><span>${sp ? 'Separated' : 'Together'}</span></button>`;
        const bd = this.isProjectByDate(node.id);
        const dateBtn = `<button type="button" onclick="event.stopPropagation(); FinanceManager.toggleProjectByDate('${node.id}')" aria-pressed="${bd ? 'true' : 'false'}" class="px-2.5 py-1.5 rounded text-xs font-bold border transition flex items-center gap-1.5 ${bd ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-slate-200 text-slate-600'}" title="Group this project's records per day instead of per group"><i class="fas fa-calendar-day"></i><span>${bd ? 'By date' : 'By group'}</span></button>`;
        return `<div class="flex flex-wrap gap-1.5">${splitBtn}${dateBtn}<button type="button" onclick="event.stopPropagation(); FinanceManager.toggleProjectExcluded('${node.id}')" aria-pressed="${off ? 'true' : 'false'}" class="px-2.5 py-1.5 rounded text-xs font-bold border transition flex items-center gap-1.5 ${off ? 'bg-slate-700 border-slate-700 text-white' : 'bg-white border-slate-200 text-slate-600'}" title="Leave this whole project out of the net balance"><i class="fas fa-ban"></i><span>${off ? 'Not counted' : 'Counted'}</span></button></div>`;
    },

    async toggleProjectExcluded(id) {
        const p = (this.rawData.projects || []).find(x => x.Project_ID === id);
        if (!p) return;
        const next = Number(p.Exclude_From_Total) === 1 ? 0 : 1;
        p.Exclude_From_Total = next;
        this.applyFilter();
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'set_project_excluded', projectId: id, excluded: !!next });
            if (res.status !== 'success') throw new Error(res.message || 'failed');
            this.showToast?.(next ? 'Project left out of the net balance' : 'Project counted again');
        } catch (e) {
            p.Exclude_From_Total = next ? 0 : 1;
            this.applyFilter();
            this.showToast?.('Could not update the project');
        }
    },

    // Small tag chips under a record: regularity, necessity and "Not counted".
    buildTagChips(r) {
        const chip = (txt, cls) => `<span class="inline-block text-[9px] font-bold leading-none px-1.5 py-1 rounded ${cls} mr-1 mt-1">${txt}</span>`;
        const reg = { Fixed: 'bg-violet-100 text-violet-700', Regular: 'bg-sky-100 text-sky-700', Occasional: 'bg-amber-100 text-amber-700', 'One-time': 'bg-slate-100 text-slate-600' };
        const nec = { Need: 'bg-emerald-100 text-emerald-700', Want: 'bg-pink-100 text-pink-700', Savings: 'bg-teal-100 text-teal-700' };
        let h = '';
        if (r.regularity) h += chip(r.regularity, reg[r.regularity] || 'bg-slate-100 text-slate-600');
        if (r.necessity) h += chip(r.necessity, nec[r.necessity] || 'bg-slate-100 text-slate-600');
        if (r.excluded) h += chip(`<i class="fas fa-ban mr-0.5"></i>${this.includeNC() ? 'Normally not counted' : 'Not counted'}`, 'bg-slate-200 text-slate-600');
        return h ? `<div>${h}</div>` : '';
    },

    toggleElement(key) {
        const body = document.getElementById(`body-${key}`);
        const icon = document.getElementById(`icon-${key}`);
        if (body.classList.contains('hidden')) {
            body.classList.remove('hidden');
            body.classList.add('flex');
            icon.style.transform = 'rotate(180deg)';
        } else {
            body.classList.add('hidden');
            body.classList.remove('flex');
            icon.style.transform = 'rotate(0deg)';
        }
    },

    viewImage(base64Str) {
        const modal = document.getElementById('imageViewerModal');
        const img = document.getElementById('viewerImage');
        img.src = base64Str;
        modal.classList.remove('hidden');
    }
};
