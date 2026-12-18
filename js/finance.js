import { CONFIG, API, Utils } from './globals.js';
import { OfflineSync } from './offline.js';
import { FinanceUtils } from './finance-utils.js';
import { FinanceUI } from './finance-ui.js';
import { FinanceForm } from './finance-form.js';
import { FinanceImport } from './finance-import.js';
import { FinanceRecurring } from './finance-recurring.js';
import { FinanceBalance } from './finance-balance.js';
import { FinanceTagUp } from './finance-tagup.js';
import { FinanceDrill } from './finance-drill.js';
import { FinanceNotCounted } from './finance-notcounted.js';
import { FinanceExport } from './finance-export.js';
import { FinanceCharts } from './finance-charts.js';
import { FinanceInsightFilters } from './finance-insight-filters.js';
import { FinanceBudgets } from './finance-budgets.js';
import { FinanceViews } from './finance-views.js';
import { FinanceHistory } from './finance-history.js';
import { FinanceTemplates } from './finance-templates.js';
import { FinanceUpcoming } from './finance-upcoming.js';
import { FinanceSearch } from './finance-search.js';
import { FinanceSwipe } from './finance-swipe.js';
import { FinanceReports } from './finance-reports.js';
import { FinanceCollapse } from './finance-collapse.js';
import { FinanceSettings } from './finance-settings.js';
import { FinanceFormUi } from './finance-form-ui.js';

export const FinanceManager = {
    recordEntries: [],
    currentProjectId: null,
    currentProjectName: null,
    currentPrefillGroup: null,
    rawData: {
        transactions: [],
        teachingHours: [],
        projects: []
    },

    ...FinanceUtils,
    ...FinanceUI,
    ...FinanceForm,
    ...FinanceImport,
    ...FinanceRecurring,
    ...FinanceBalance,
    ...FinanceTagUp,
    ...FinanceDrill,
    ...FinanceNotCounted,
    ...FinanceExport,
    ...FinanceCharts,
    ...FinanceInsightFilters,
    ...FinanceBudgets,
    ...FinanceViews,
    ...FinanceHistory,
    ...FinanceTemplates,
    ...FinanceUpcoming,
    ...FinanceSearch,
    ...FinanceSwipe,
    ...FinanceReports,
    ...FinanceCollapse,
    ...FinanceSettings,
    ...FinanceFormUi,

    init() {
        this.initSettings();
        document.getElementById('financeRecordForm')?.addEventListener('submit', this.submitRecords.bind(this));
        document.getElementById('newProjectForm')?.addEventListener('submit', this.submitNewProject.bind(this));
        
        document.getElementById('finPrevMonthBtn')?.addEventListener('click', () => this.shiftMonth(-1));
        document.getElementById('finNextMonthBtn')?.addEventListener('click', () => this.shiftMonth(1));

        this.initImport();
        this.initRecurring();
        this.initExport();
        this.initUpcoming();
        this.initBalance();
        this.initViews();
        this.initSearch();
        this.initSwipe();
        this.initInsights();
        this.initToolbar();
        this.initHistory();
        this.initTemplates();
        this.initCollapse();
        this.initFormUi();
        this.renderSkeleton();
        document.getElementById('financeSubmitBtn')?.addEventListener('click', () => this.expandInvalidEntries(), true);
    },

    shiftMonth(offset) {
        const fromInput = document.getElementById('finFilterFrom');
        const toInput = document.getElementById('finFilterTo');
        
        let baseDate = new Date();
        if (fromInput && fromInput.value) {
            const parsed = new Date(fromInput.value);
            if (!isNaN(parsed.getTime())) {
                baseDate = parsed;
            }
        }

        const newDate = new Date(baseDate.getFullYear(), baseDate.getMonth() + offset, 1);
        const firstDay = new Date(newDate.getFullYear(), newDate.getMonth(), 1);
        const lastDay = new Date(newDate.getFullYear(), newDate.getMonth() + 1, 0);

        if (fromInput) fromInput.value = Utils.formatDateYYYYMMDD(firstDay);
        if (toInput) toInput.value = Utils.formatDateYYYYMMDD(lastDay);
        
        this.applyFilter();
    },

    async refreshLedger() {
        try {
            // Records saved while offline go up first, so the list we fetch already includes them
            await OfflineSync.flush({ refresh: false });

            // ALWAYS FETCH LOCAL DATA FIRST
            let ledgerRes, projRes;
            this._offlineView = false;
            try {
                [ledgerRes, projRes] = await Promise.all([
                    API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_finance_ledger' }),
                    API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_projects' }),
                    this.ensureSettings()
                ]);
            } catch (netErr) {
                const cached = OfflineSync.isNetworkError(netErr) ? OfflineSync.cachedLedger() : null;
                if (!cached) throw netErr;
                // No connection: show the last synced data (read only) plus anything waiting to sync
                ledgerRes = { status: 'success', transactions: cached.transactions, teachingHours: cached.teachingHours };
                projRes = { status: 'success', projects: cached.projects };
                this._offlineView = true;
            }

            if (ledgerRes.status === 'success' && projRes.status === 'success') {
                if (!this._offlineView) OfflineSync.cacheLedger(ledgerRes, projRes.projects);
                this.rawData = {
                    transactions: [...(ledgerRes.transactions || []), ...OfflineSync.asTransactions()],
                    teachingHours: ledgerRes.teachingHours || [],
                    projects: projRes.projects || []
                };

                const fromInput = document.getElementById('finFilterFrom');
                const toInput = document.getElementById('finFilterTo');
                
                // First load: use the range saved on this account, else the current month
                const firstLoad = !this._rangeInit;
                this._rangeInit = true;
                if (firstLoad && this.restoreDateRange()) {
                    // saved range applied
                } else if (firstLoad && !fromInput.value) {
                    const now = new Date();
                    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
                    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                    
                    if (fromInput) fromInput.value = Utils.formatDateYYYYMMDD(firstDay);
                    if (toInput) toInput.value = Utils.formatDateYYYYMMDD(lastDay);
                }

                // Render local data instantly
                this.applyFilter();
                OfflineSync.updateBar();
                if (!this._offlineView) {
                    this.loadUpcoming();

                    // Fire the external fetch in the background
                    this.loadExternalDatabases();
                }
            } else {
                this.renderLoadError();
            }
        } catch (err) {
            console.error("Failed to load finance data:", err);
            this.renderLoadError();
        }
    },

    // One record from a connected database -> one ledger row. Only id/date/type/description/amount matter; everything else is
    // taken when the other database sends it and otherwise falls back to the defaults set for that database.
    // Field names are matched ignoring case, spaces, dashes and underscores ("Main Group", "main-group", "mainGroup" are the same),
    // and the aliases are listed in js/db-connect-prompt.js. Keep the two in step.
    // Project for a name sent on a line: an existing project of that name (any case), else one made on the spot for this ledger
    externalProjectId(name, db) {
        const list = this.rawData.projects || (this.rawData.projects = []);
        const hit = list.find((p) => String(p.Name || '').trim().toLowerCase() === name.toLowerCase());
        if (hit) return hit.Project_ID;
        const id = `${db.ID}:${name.toLowerCase()}`;
        list.push({ Project_ID: id, Name: name, Created_At: new Date().toISOString() });
        return id;
    },
    mapExternalRow(t, db, projectName) {
        const norm = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
        const keys = {};
        for (const k of Object.keys(t || {})) keys[norm(k)] = t[k];
        const raw = (...names) => { for (const n of names) { const v = keys[norm(n)]; if (v != null && String(v).trim() !== '') return v; } return undefined; };
        const txt = (...names) => { const v = raw(...names); return v == null ? '' : String(v).trim(); };

        const typeText = txt('type', 'kind', 'direction', 'transaction_type').toLowerCase();
        const isIncome = ['income', 'in', 'credit', 'revenue', 'earning', 'earnings'].includes(typeText);
        const subs = [];
        const arr = keys[norm('sub_groups')];
        for (const v of [...(Array.isArray(arr) ? arr : []), raw('sub_group_1'), raw('sub_group_2'), raw('sub_group_3'), raw('sub_group_4'), raw('sub_group_5')]) {
            const s = v == null ? '' : String(v).trim();
            if (s) subs.push(s);
        }
        if (!subs.length) { const one = txt('sub_group', 'subgroup', 'sub_category', 'subcategory') || (db.Default_Sub_Group || '').trim(); if (one) subs.push(one); }
        if (!subs.length) subs.push('Imported Data');

        const dReg = this.normRegularity(db.Default_Regularity), dNec = this.normNecessity(db.Default_Necessity), dEx = Number(db.Default_Exclude) === 1;
        let exclude = this.parseFlag(raw('exclude', 'excluded', 'not_counted', 'exclude_from_total'));
        if (exclude === null || exclude === undefined) { const counted = this.parseFlag(raw('counted', 'count_in_total', 'include_in_total')); exclude = counted === null ? null : !counted; }

        const amount = Math.abs(Number(String(raw('amount', 'total', 'value') ?? '').replace(/[^0-9.\-]/g, '')) || 0);
        const notes = txt('notes', 'note', 'remarks');
        const desc = txt('description', 'name', 'title', 'details', 'memo');
        // A project named on the line is a real project in the app and wins over the database's Project Name
        const lineProject = txt('project_name', 'project');
        const main = txt('main_group', 'group', 'category', 'main_category')
            || lineProject || projectName || (db.Default_Main_Group || '').trim() || 'Imported Data';
        return {
            Transaction_ID: raw('id', 'transaction_id', 'ref', 'reference'),
            Date: txt('date', 'transaction_date', 'created_at').slice(0, 10),
            Type: isIncome ? 'Income' : 'Expense',
            // Own main group wins; then the connected project's name; then this database's default; last resort "Imported Data"
            Main_Group: main,
            Sub_Group_1: subs[0] || '', Sub_Group_2: subs[1] || '', Sub_Group_3: subs[2] || '', Sub_Group_4: subs[3] || '', Sub_Group_5: subs[4] || '',
            Description: notes ? (desc ? `${desc} · ${notes}` : notes) : desc,
            Amount: amount,
            Project_ID: lineProject ? this.externalProjectId(lineProject, db) : (projectName ? db.ID : null), // Null integrates it as an ordinary income/expense
            Regularity: this.normRegularity(raw('regularity', 'regular', 'recurrence')) || dReg,
            Necessity: isIncome ? '' : (this.normNecessity(raw('necessity', 'need_want', 'need_or_want')) || dNec),
            Exclude_From_Total: (exclude === null || exclude === undefined ? dEx : exclude) ? 1 : 0,
            isExternal: true
        };
    },

    async loadExternalDatabases() {
        try {
            console.log("STEP 1: Fetching imported database list...");
            
            const user = JSON.parse(localStorage.getItem('teachingPortalUser'));
            
            if (!user || (!user.id && !user.User_ID)) {
                console.warn("STEP 1.5: No User ID found in localStorage, cannot fetch imported databases.");
                return;
            }

            const importedRes = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { 
                action: 'get_imported_dbs',
                userId: user.id || user.User_ID 
            });

            console.log("STEP 2: Response from Local API regarding Imported DBs:", importedRes);

            const isSuccess = importedRes.status === 'success' || importedRes.success === true;
            
            this.externalDbCount = isSuccess && importedRes.databases ? importedRes.databases.length : 0;
            window.ProfileManager?.syncUI?.();

            if (isSuccess && importedRes.databases && importedRes.databases.length > 0) {
                console.log(`STEP 3: Found ${importedRes.databases.length} connected APIs. Beginning external fetch loop...`);
                let externalTransactions = [];

                for (const db of importedRes.databases) {
                    try {
                        const hasProjectName = db.Project_Name && db.Project_Name.trim() !== '';
                        const projectName = hasProjectName ? db.Project_Name.trim() : null;

                        console.log(`STEP 4 [${hasProjectName ? projectName : 'Ordinary Ledger'}]: Pinging URL -> ${db.API_URL}`);
                        
                        // Only inject a mock project if there is an actual project name
                        if (hasProjectName && !this.rawData.projects.find(p => p.Project_ID === db.ID)) {
                            this.rawData.projects.push({
                                Project_ID: db.ID,
                                Name: projectName,
                                Created_At: new Date().toISOString()
                            });
                        }

                        const extRes = await fetch(db.API_URL, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'ProfessionalFinanceDashboard' }) 
                        });
                        
                        const extData = await extRes.json();
                        console.log(`STEP 5 [${hasProjectName ? projectName : 'Ordinary Ledger'}]: Data received ->`, extData);

                        if (extData.success && extData.data && extData.data.transactions) {
                            // Tags sent by the other API win; blank ones take this database's defaults
                            const mapped = extData.data.transactions.map(t => this.mapExternalRow(t, db, projectName));
                            externalTransactions.push(...mapped);
                            console.log(`STEP 6 [${hasProjectName ? projectName : 'Ordinary Ledger'}]: Successfully mapped ${mapped.length} records.`);
                        } else {
                            console.warn(`STEP 6 [${hasProjectName ? projectName : 'Ordinary Ledger'}]: API returned success false, or transactions array was missing.`);
                        }
                    } catch (e) {
                        console.error(`ERROR Pinging DB [${db.ID}]: Failed to fetch or parse.`, e);
                    }
                }

                if (externalTransactions.length > 0) {
                    console.log(`STEP 7: Merging ${externalTransactions.length} external records into the UI...`);
                    this.rawData.transactions = [...(this.rawData.transactions || []), ...externalTransactions];
                    this.applyFilter();
                    console.log("STEP 8: UI successfully refreshed with combined data.");
                } else {
                    console.log("STEP 7: Loop finished, but no valid transactions were gathered from the external APIs.");
                }
            } else {
                console.log("STEP 3: Process stopped. Reason: API returned false OR databases array is empty.", importedRes);
            }
        } catch (error) {
            console.error("CRITICAL ERROR in loadExternalDatabases:", error);
        }
    },

    clearFilter() {
        document.getElementById('finFilterFrom').value = '';
        document.getElementById('finFilterTo').value = '';
        this.applyFilter();
    },

    applyFilter() {
        const fromStr = document.getElementById('finFilterFrom').value;
        const toStr = document.getElementById('finFilterTo').value;
        const fromDate = fromStr ? new Date(fromStr) : null;
        const toDate = toStr ? new Date(toStr) : null;

        const dateFilter = (dateString) => {
            if (!fromDate && !toDate) return true;
            if (!dateString) return false;
            
            let d;
            try {
                const manilaStr = new Intl.DateTimeFormat('en-US', { 
                    timeZone: 'Asia/Manila', 
                    year: 'numeric', 
                    month: 'numeric', 
                    day: 'numeric' 
                }).format(new Date(dateString));
                d = new Date(manilaStr);
            } catch (e) {
                d = new Date(dateString);
            }

            if (isNaN(d.getTime())) return false; 
            d.setHours(0,0,0,0);
            
            if (fromDate && d < fromDate) return false;
            if (toDate && d > toDate) return false;
            return true;
        };

        const currentTx = this.rawData.transactions || [];
        const currentTh = this.rawData.teachingHours || [];

        const filteredTx = currentTx.filter(t => dateFilter(t.Date) && this.txPassesFilters(t));
        const filteredTh = currentTh.filter(th => dateFilter(th.Date_Paid || th.Date) && this.thPassesFilters(th));

        this._dateFilter = dateFilter;
        // Keep the filtered view so insights and exports always match what the ledger shows
        this.filtered = { transactions: filteredTx, teachingHours: filteredTh };

        this.renderCards(filteredTx, filteredTh, this.rawData.projects || []);
        this.updateCashLine();
        this.updateSearchSummary();
        this.syncCollapse();
        this.renderInsights();
        this.refreshDrillIfOpen?.();
    }
};

window.FinanceManager = FinanceManager;
