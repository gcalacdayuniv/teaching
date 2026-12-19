import { CONFIG, API } from './globals.js';
import { OfflineSync } from './offline.js';

export const FinanceForm = {
    openNewProjectModal() {
        document.getElementById('newProjName').value = '';
        document.getElementById('newProjectModal').classList.remove('hidden');
    },

    async submitNewProject(e) {
        e.preventDefault();
        const name = document.getElementById('newProjName').value;
        if (!name) return;

        try {
            const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'create_project', name: name });
            if (data.status === 'success') {
                document.getElementById('newProjectModal').classList.add('hidden');
                this.refreshLedger();
            } else {
                window.Toast.show("Error: " + data.message, { kind: 'error' });
            }
        } catch (error) {
            window.Toast.show("Network error creating project.", { kind: 'error' });
        }
    },

    openRecordForm(projectId = null, projectName = null, prefillGroup = null) {
        this.recordEntries = [];
        this.currentProjectId = projectId || null;
        this.currentProjectName = projectName || null;
        this.currentPrefillGroup = prefillGroup || null;
        
        document.getElementById('recordModalTitleText').innerText = 'Log Transaction';
        document.getElementById('financeSubmitBtn').innerText = 'Save Records';
        document.getElementById('financeAddAnotherBtn').classList.remove('hidden');
        
        const delBtn = document.getElementById('financeDeleteBtn');
        if (delBtn) delBtn.classList.add('hidden');

        const badge = document.getElementById('recordModalBadge');
        if (projectName) {
            badge.innerHTML = `<i class="fas ${projectId ? 'fa-folder-open' : 'fa-layer-group'} mr-1"></i> ${projectName}`;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }

        document.getElementById('financeEntriesContainer').innerHTML = '';
        this.addRecordEntry();
        document.getElementById('financeRecordModal').classList.remove('hidden');
    },

    closeRecordForm() {
        this.currentProjectId = null;
        this.currentProjectName = null;
        this.currentPrefillGroup = null;
        const rm = document.getElementById('financeRecordModal');
        rm.classList.add('hidden');
        rm.style.zIndex = ''; // back to its normal layer after being raised over the Charts list
    },

    editRecord(id) {
        const tx = this.rawData.transactions.find(t => (t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id) == id);
        if (!tx) return;
        
        this.recordEntries = [];
        this.currentProjectId = tx.Project_ID;
        const p = this.rawData.projects.find(x => x.Project_ID == tx.Project_ID);
        this.currentProjectName = p ? p.Name : '';
        this.currentPrefillGroup = tx.Main_Group;
        
        document.getElementById('recordModalTitleText').innerText = 'Edit Transaction Details';
        document.getElementById('financeSubmitBtn').innerText = 'Update Record';
        document.getElementById('financeAddAnotherBtn').classList.add('hidden');

        const delBtn = document.getElementById('financeDeleteBtn');
        if (delBtn) {
            delBtn.classList.remove('hidden');
            delBtn.onclick = () => this.deleteRecord(id);
        }

        const badge = document.getElementById('recordModalBadge');
        badge.innerHTML = `<i class="fas fa-edit mr-1"></i> Edit Record`;
        badge.classList.remove('hidden');

        document.getElementById('financeEntriesContainer').innerHTML = '';
        this.addRecordEntry();
        
        const idx = 0;
        document.getElementById(`finId_${idx}`).value = tx.ID || tx.id || tx.Entry_ID || tx.Transaction_ID || tx.Record_ID || tx.transaction_id;
        document.getElementById(`finDate_${idx}`).value = tx.Date || '';
        document.getElementById(`finType_${idx}`).value = tx.Type || 'Expense';
        document.getElementById(`finAmt_${idx}`).value = tx.Amount || '';
        document.getElementById(`finDesc_${idx}`).value = tx.Description || '';
        document.getElementById(`finGroup_${idx}`).value = tx.Main_Group || '';
        document.getElementById(`finProject_${idx}`).value = this.currentProjectName;
        document.getElementById(`finReg_${idx}`).value = tx.Regularity || '';
        document.getElementById(`finNec_${idx}`).value = tx.Necessity || '';
        document.getElementById(`finExcl_${idx}`).checked = Number(tx.Exclude_From_Total) === 1;
        document.getElementById(`finOweWrap_${idx}`)?.classList.add('hidden'); // linking an existing expense is done from the Balance sheet
        
        if (tx.Sub_Group_1) { document.getElementById(`finSubGroup1_${idx}`).value = tx.Sub_Group_1; }
        if (tx.Sub_Group_2) { this.showNextSubgroup(idx, 2); document.getElementById(`finSubGroup2_${idx}`).value = tx.Sub_Group_2; }
        if (tx.Sub_Group_3) { this.showNextSubgroup(idx, 3); document.getElementById(`finSubGroup3_${idx}`).value = tx.Sub_Group_3; }
        if (tx.Sub_Group_4) { this.showNextSubgroup(idx, 4); document.getElementById(`finSubGroup4_${idx}`).value = tx.Sub_Group_4; }
        if (tx.Sub_Group_5) { this.showNextSubgroup(idx, 5); document.getElementById(`finSubGroup5_${idx}`).value = tx.Sub_Group_5; }

        // Load existing image if available
        if (tx.Attachment) {
            document.getElementById(`finExistingFile_${idx}`).value = tx.Attachment;
            const fileBadge = document.getElementById(`finFileBadge_${idx}`);
            fileBadge.classList.remove('hidden');
            // Use blue badge to indicate an existing attached image rather than a newly uploaded one
            fileBadge.className = 'absolute -top-0.5 -right-0.5 w-2 h-2 bg-blue-500 border border-white rounded-full';
        }

        document.getElementById('financeRecordModal').classList.remove('hidden');
    },

    // Opens Log Transaction pre-filled from an existing record, dated today, saved as a NEW record
    duplicateRecord(id) {
        const tx = this.findRawRecord(id);
        if (!tx) return;
        this.openRecordFromTemplate(this.templateFromRecord(tx), 'Duplicate Transaction');
    },

    async deleteRecord(id) {
        // No confirm dialog: deleting is reversible through the Undo toast
        const tx = this.findRawRecord(id);
        const btn = document.getElementById('financeDeleteBtn');
        const origHtml = btn?.innerHTML;
        if (btn) { btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>'; btn.disabled = true; }

        try {
            const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_finance_record', recordId: id });
            if (data.status === 'success') {
                this.closeRecordForm();
                if (tx) {
                    const payload = this.recordToPayload(tx);
                    let currentId = id;
                    this.pushHistory({
                        label: `delete "${(tx.Description || tx.Main_Group || 'record').slice(0, 24)}"`,
                        undo: async () => { currentId = (await this.saveRecordsApi([payload]))[0]; },
                        redo: async () => { await this.deleteRecordApi(currentId); }
                    }, 'Transaction deleted');
                }
                this.refreshLedger();
            } else {
                window.Toast.show("Error deleting record: " + data.message, { kind: 'error' });
            }
        } catch (err) {
            window.Toast.show("Network error while deleting record.", { kind: 'error' });
        } finally {
            if (btn) { btn.innerHTML = origHtml; btn.disabled = false; }
        }
    },

    // Shows sub-group row `level` (and any rows above it) and refreshes the add link
    showNextSubgroup(idx, level) {
        for (let n = 1; n <= level; n++) {
            const row = document.getElementById(`sg-row-${n}-${idx}`);
            if (row) row.style.display = 'flex';
        }
        this.refreshSubgroupUi(idx);
    },

    // The x at the end of a row clears it and every row below it (deeper levels depend on it)
    hideSubgroup(idx, level) {
        for (let n = level; n <= 5; n++) {
            const row = document.getElementById(`sg-row-${n}-${idx}`);
            if (row) row.style.display = 'none';
            const input = document.getElementById(`finSubGroup${n}_${idx}`);
            if (input) input.value = '';
        }
        this.refreshSubgroupUi(idx);
        document.getElementById(`finSubGroup${Math.max(1, level - 1)}_${idx}`)?.dispatchEvent(new Event('input', { bubbles: true }));
    },

    // Container visibility and the "add" link: "Sub-group" first, then "Another sub-group", gone after five
    refreshSubgroupUi(idx) {
        const shown = [1, 2, 3, 4, 5].filter(n => document.getElementById(`sg-row-${n}-${idx}`)?.style.display === 'flex').length;
        const c = document.getElementById(`subgroups-container-${idx}`);
        if (c) c.style.display = shown ? 'flex' : 'none';
        const t = document.getElementById(`finSubToggle_${idx}`);
        if (t) {
            t.style.display = shown >= 5 ? 'none' : 'flex';
            t.querySelector('span').textContent = shown ? 'Another' : 'Sub-group';
        }
    },

    updateSubgroupDatalist(idx, level) {
        if (!this.rawData) return;
        
        const group = document.getElementById(`finGroup_${idx}`)?.value;
        const s1 = document.getElementById(`finSubGroup1_${idx}`)?.value;
        const s2 = document.getElementById(`finSubGroup2_${idx}`)?.value;
        const s3 = document.getElementById(`finSubGroup3_${idx}`)?.value;
        const s4 = document.getElementById(`finSubGroup4_${idx}`)?.value;

        const validValues = new Set();
        
        if (group === 'Teaching' && this.rawData.teachingHours) {
            this.rawData.teachingHours.forEach(th => {
                if (level === 1 && th.University) validValues.add(th.University);
                if (level === 2 && s1 && th.University === s1 && (th.College || th.Department)) validValues.add(th.College || th.Department);
                if (level === 3 && s1 && th.University === s1 && s2 && (th.College || th.Department) === s2 && th.Subject) validValues.add(th.Subject);
            });
        }

        if (this.rawData.transactions) {
            this.rawData.transactions.forEach(t => {
                if (group && t.Main_Group !== group) return;
                if (level > 1 && s1 && t.Sub_Group_1 !== s1) return;
                if (level > 2 && s2 && t.Sub_Group_2 !== s2) return;
                if (level > 3 && s3 && t.Sub_Group_3 !== s3) return;
                if (level > 4 && s4 && t.Sub_Group_4 !== s4) return;
                
                let val = t[`Sub_Group_${level}`];
                if (val) validValues.add(val);
            });
        }

        const dl = document.getElementById(`dl_SubGroup${level}`);
        if (dl) {
            dl.innerHTML = Array.from(validValues).map(v => `<option value="${v}">`).join('');
        }
    },

    calculateAmount(input) {
        if (!input || !input.value) return;
        try {
            // Remove anything that isn't a digit, dot, or basic math operator
            const sanitized = input.value.replace(/[^0-9.\+\-\*\/\(\)]/g, '');
            if (sanitized) {
                // Safely evaluate the math string
                const result = new Function('return (' + sanitized + ')')();
                if (!isNaN(result) && isFinite(result)) {
                    input.value = Number(result).toFixed(2);
                }
            }
        } catch (e) {
            // If the math expression is invalid (e.g. "100+"), ignore and leave it as is for user to fix
        }
    },

    addRecordEntry() {
        const idx = this.recordEntries.length;
        this.recordEntries.push({ idx });

        const container = document.getElementById('financeEntriesContainer');
        const div = document.createElement('div');
        div.id = `fin-entry-${idx}`;
        div.className = 'fin-entry bg-white border border-gray-200 rounded-xl p-2.5 relative shadow-sm transition-all duration-300';

        const today = this.localDateStr();
        const groupValue = this.currentPrefillGroup ? `value="${this.currentPrefillGroup}"` : '';
        const projectValue = this.currentProjectName ? `value="${this.currentProjectName}"` : '';
        const inp = 'w-full px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-400';

        div.innerHTML = `
            ${idx > 0 ? `<button type="button" onclick="this.parentElement.remove()" class="absolute -top-2 -right-2 bg-red-100 text-red-600 hover:bg-red-600 hover:text-white rounded-full w-5 h-5 flex items-center justify-center transition shadow-sm border border-white z-10"><i class="fas fa-times text-[10px]"></i></button>` : ''}

            <div class="mb-1.5">
                <input type="text" id="finProject_${idx}" list="dl_Projects" class="${inp}" data-fl="Project (new or existing)" ${projectValue}>
            </div>

            <div class="fin-seg grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg mb-1.5" role="group" aria-label="Transaction type">
                <button type="button" data-type="Expense" class="fin-seg-btn py-1.5 rounded-md text-[13px] font-bold flex items-center justify-center gap-1.5 transition"><i class="fas fa-arrow-up text-[10px]"></i>Expense</button>
                <button type="button" data-type="Income" class="fin-seg-btn py-1.5 rounded-md text-[13px] font-bold flex items-center justify-center gap-1.5 transition"><i class="fas fa-arrow-down text-[10px]"></i>Income</button>
            </div>
            <select id="finType_${idx}" class="hidden" required tabindex="-1" aria-hidden="true">
                <option value="Expense">Expense</option>
                <option value="Income">Income</option>
            </select>

            <div class="flex items-center gap-1.5 mb-1.5" data-fk-field>
                <div class="relative flex-1">
                    <span class="fin-cur absolute left-3 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400 pointer-events-none">₱</span>
                    <input type="text" inputmode="decimal" data-num="calc" data-min="0.01" data-fl="Amount" data-fl-x="28px" data-msg="Enter the amount." autocomplete="off" id="finAmt_${idx}" onblur="FinanceManager.calculateAmount(this)" class="fin-amt w-full pl-7 pr-24 py-1.5 bg-white border border-gray-200 rounded-lg text-xl font-extrabold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-400" required>
                    <span id="finAmtHint_${idx}" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-slate-400 pointer-events-none" aria-live="polite"></span>
                </div>
                <label for="finScan_${idx}" title="Scan a receipt" aria-label="Scan a receipt" class="cursor-pointer text-slate-400 hover:text-blue-500 transition w-10 h-10 rounded-lg bg-white border border-gray-200 flex items-center justify-center shrink-0"><i class="fas fa-receipt"></i></label>
                <input type="file" id="finScan_${idx}" accept="image/*" class="hidden">
                <label for="finFile_${idx}" title="Add/Update Image" class="cursor-pointer text-slate-400 hover:text-blue-500 transition relative w-10 h-10 rounded-lg bg-white border border-gray-200 flex items-center justify-center shrink-0">
                    <i class="fas fa-image"></i>
                    <span id="finFileBadge_${idx}" class="hidden absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border border-white rounded-full"></span>
                </label>
                <input type="file" id="finFile_${idx}" accept="image/*" class="hidden" onchange="document.getElementById('finFileBadge_${idx}').classList.remove('hidden'); document.getElementById('finFileBadge_${idx}').className='absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border border-white rounded-full';">
                <input type="hidden" id="finExistingFile_${idx}">
            </div>

            <p id="finScanMsg_${idx}" class="hidden text-[11px] mb-1.5" aria-live="polite"></p>

            <div class="fin-dates flex items-center gap-1.5 mb-1.5" data-fk-field>
                <button type="button" data-day="0" class="fin-chip px-2.5 py-1 rounded-full text-xs font-bold border transition">Today</button>
                <button type="button" data-day="-1" class="fin-chip px-2.5 py-1 rounded-full text-xs font-bold border transition">Yesterday</button>
                <input type="date" id="finDate_${idx}" class="fin-date flex-1 min-w-0 px-2 py-1 bg-white border border-gray-200 rounded-full text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500/40" value="${today}" required aria-label="Date">
            </div>


            <div class="flex items-center gap-1.5" data-fk-field>
                <input type="text" id="finGroup_${idx}" list="dl_MainGroup" class="${inp} flex-1 min-w-0" data-fl="Main group" data-msg="Enter a main group, like Food or Transport." ${groupValue} required>
                <button type="button" id="finSubToggle_${idx}" class="shrink-0 text-xs font-bold text-blue-600 flex items-center gap-1 px-2.5 py-2 rounded-lg border border-blue-200 bg-blue-50/60 whitespace-nowrap"><i class="fas fa-plus text-[10px]"></i><span>Sub-group</span></button>
            </div>

            <div id="subgroups-container-${idx}" style="display:none" class="flex flex-col gap-1 mt-1.5">
                <div class="items-center gap-1.5" style="display:none" id="sg-row-1-${idx}">
                    <i class="fas fa-turn-up rotate-90 text-gray-300 text-[10px] ml-1 shrink-0"></i>
                    <input type="text" id="finSubGroup1_${idx}" list="dl_SubGroup1" onfocus="FinanceManager.updateSubgroupDatalist(${idx}, 1)" class="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40" data-fl="Sub-group 1">
                    <button type="button" onclick="FinanceManager.hideSubgroup(${idx}, 1)" class="text-slate-300 hover:text-red-500 w-7 h-7 flex items-center justify-center shrink-0" aria-label="Remove sub-group 1"><i class="fas fa-times text-xs"></i></button>
                </div>
                <div class="items-center gap-1.5" style="display:none" id="sg-row-2-${idx}">
                    <i class="fas fa-turn-up rotate-90 text-gray-300 text-[10px] ml-1 shrink-0"></i>
                    <input type="text" id="finSubGroup2_${idx}" list="dl_SubGroup2" onfocus="FinanceManager.updateSubgroupDatalist(${idx}, 2)" class="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40" data-fl="Sub-group 2">
                    <button type="button" onclick="FinanceManager.hideSubgroup(${idx}, 2)" class="text-slate-300 hover:text-red-500 w-7 h-7 flex items-center justify-center shrink-0" aria-label="Remove sub-group 2"><i class="fas fa-times text-xs"></i></button>
                </div>
                <div class="items-center gap-1.5" style="display:none" id="sg-row-3-${idx}">
                    <i class="fas fa-turn-up rotate-90 text-gray-300 text-[10px] ml-1 shrink-0"></i>
                    <input type="text" id="finSubGroup3_${idx}" list="dl_SubGroup3" onfocus="FinanceManager.updateSubgroupDatalist(${idx}, 3)" class="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40" data-fl="Sub-group 3">
                    <button type="button" onclick="FinanceManager.hideSubgroup(${idx}, 3)" class="text-slate-300 hover:text-red-500 w-7 h-7 flex items-center justify-center shrink-0" aria-label="Remove sub-group 3"><i class="fas fa-times text-xs"></i></button>
                </div>
                <div class="items-center gap-1.5" style="display:none" id="sg-row-4-${idx}">
                    <i class="fas fa-turn-up rotate-90 text-gray-300 text-[10px] ml-1 shrink-0"></i>
                    <input type="text" id="finSubGroup4_${idx}" list="dl_SubGroup4" onfocus="FinanceManager.updateSubgroupDatalist(${idx}, 4)" class="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40" data-fl="Sub-group 4">
                    <button type="button" onclick="FinanceManager.hideSubgroup(${idx}, 4)" class="text-slate-300 hover:text-red-500 w-7 h-7 flex items-center justify-center shrink-0" aria-label="Remove sub-group 4"><i class="fas fa-times text-xs"></i></button>
                </div>
                <div class="items-center gap-1.5" style="display:none" id="sg-row-5-${idx}">
                    <i class="fas fa-turn-up rotate-90 text-gray-300 text-[10px] ml-1 shrink-0"></i>
                    <input type="text" id="finSubGroup5_${idx}" list="dl_SubGroup5" onfocus="FinanceManager.updateSubgroupDatalist(${idx}, 5)" class="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-gray-200 rounded-lg text-[13px] outline-none focus:ring-2 focus:ring-blue-500/40" data-fl="Sub-group 5">
                    <button type="button" onclick="FinanceManager.hideSubgroup(${idx}, 5)" class="text-slate-300 hover:text-red-500 w-7 h-7 flex items-center justify-center shrink-0" aria-label="Remove sub-group 5"><i class="fas fa-times text-xs"></i></button>
                </div>
            </div>
            <details id="finAdv_${idx}" class="fin-adv mt-1.5 rounded-lg border border-gray-200 bg-slate-50/60">
            <summary class="cursor-pointer select-none list-none px-2.5 py-1.5 text-xs font-bold text-slate-500 flex items-center justify-between"><span><i class="fas fa-sliders mr-1.5 text-[10px]"></i>Advance setting</span><i class="fas fa-chevron-down text-[10px] fin-adv-chev transition-transform"></i></summary>
            <div class="fin-tags p-2 pt-1" id="finTags_${idx}">
                <div class="flex items-center gap-1.5">
                    <select id="finRegSel_${idx}" class="fin-sel flex-1 is-empty" aria-label="How regular is it" title="Fixed: same amount every period. Regular: recurs, amount varies. Occasional: irregular but expected. One-time: won't happen again.">
                        <option value="">Regular?</option>
                        <option value="Fixed">Fixed · same every period</option>
                        <option value="Regular">Regular · amount varies</option>
                        <option value="Occasional">Occasional</option>
                        <option value="One-time">One-time</option>
                    </select>
                    <select id="finNecSel_${idx}" class="fin-sel flex-1 is-empty" aria-label="Need, want or savings">
                        <option value="">Type</option>
                        <option value="Need">Need</option>
                        <option value="Want">Want</option>
                        <option value="Savings">Savings</option>
                    </select>
                    <label class="shrink-0 flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 cursor-pointer select-none whitespace-nowrap" title="Don't count in net balance">
                        <input type="checkbox" id="finExcl_${idx}" class="w-4 h-4 accent-slate-600"> Don't count
                    </label>
                </div>
                <div class="flex items-center gap-2 mt-1.5" id="finOweWrap_${idx}">
                    <label class="shrink-0 flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 cursor-pointer select-none whitespace-nowrap" title="Adds this to Balance sheet as a loan you owe">
                        <input type="checkbox" id="finOwe_${idx}" class="w-4 h-4 accent-rose-600"> I owe this
                    </label>
                    <input id="finOweParty_${idx}" class="hidden fin-sel flex-1" maxlength="120" autocomplete="off" placeholder="Who do you owe?" aria-label="Who you owe">
                    <input id="finOweDue_${idx}" type="date" class="hidden fin-sel w-[8.5rem] shrink-0" aria-label="Due date (optional)" title="Due date (optional)">
                </div>
                ${window.CircleManager?.splitHtml(idx) || ''}
                <input type="hidden" id="finReg_${idx}"><input type="hidden" id="finNec_${idx}">
            </div>
            </details>
            <div class="mt-1.5">
                <input type="text" id="finDesc_${idx}" list="dl_Desc_${idx}" autocomplete="off" class="${inp}" data-fl="Description" data-msg="Describe what this was for." required>
                <datalist id="dl_Desc_${idx}"></datalist>
            </div>
            <input type="hidden" id="finId_${idx}">
        `;
        container.appendChild(div);
        this.decorateEntry(div, idx);
        this.enhanceEntry(div, idx);
        this.wireOwe(div, idx);
        window.CircleManager?.wireSplit(div, idx);
    },

    // "I owe this": only for a new Expense; shows lender + due date and files a linked loan on save.
    wireOwe(div, idx) {
        const sync = () => {
            const wrap = div.querySelector(`#finOweWrap_${idx}`), chk = div.querySelector(`#finOwe_${idx}`);
            if (!wrap || !chk) return;
            const isExp = (div.querySelector(`#finType_${idx}`)?.value || 'Expense') === 'Expense';
            const editing = !!div.querySelector(`#finId_${idx}`)?.value;
            wrap.classList.toggle('hidden', !isExp || editing);
            if (!isExp) chk.checked = false;
            div.querySelector(`#finOweParty_${idx}`)?.classList.toggle('hidden', !chk.checked);
            div.querySelector(`#finOweDue_${idx}`)?.classList.toggle('hidden', !chk.checked);
        };
        div.addEventListener('change', sync);
        div.addEventListener('input', (e) => { if (e.target.id === `finType_${idx}`) sync(); });
        sync();
    },

    // Collapsible entry "window": a header (chevron, item number, live summary, remove) over the form body.
    // New entries open and fold the others, so a long batch stays scannable.
    decorateEntry(div, idx) {
        const removeOld = div.querySelector(':scope > button.absolute');
        removeOld?.remove();

        const body = document.createElement('div');
        body.className = 'fin-entry-body mt-1.5';
        while (div.firstChild) body.appendChild(div.firstChild);

        const head = document.createElement('div');
        head.className = 'fin-entry-head flex items-center gap-2 cursor-pointer select-none';
        head.setAttribute('role', 'button');
        head.setAttribute('tabindex', '0');
        head.setAttribute('aria-expanded', 'true');
        head.innerHTML = `
            <i class="fin-entry-chevron fas fa-chevron-down text-[10px] text-slate-400 transition-transform w-3 text-center"></i>
            <span class="text-[11px] font-bold text-slate-700 shrink-0">Item ${idx + 1}</span>
            <span class="fin-entry-summary flex-1 min-w-0 truncate text-[11px] text-slate-500"></span>
            ${idx > 0 ? '<button type="button" class="fin-entry-remove text-slate-300 hover:text-red-500 w-6 h-6 flex items-center justify-center shrink-0" aria-label="Remove item"><i class="fas fa-trash-can text-xs"></i></button>' : ''}`;
        div.appendChild(head);
        div.appendChild(body);

        const summarize = () => {
            const g = (id) => document.getElementById(`${id}_${idx}`)?.value?.trim() || '';
            const type = g('finType'), amt = g('finAmt');
            const path = [g('finGroup'), g('finSubGroup1'), g('finSubGroup2'), g('finSubGroup3'), g('finSubGroup4'), g('finSubGroup5')].filter(Boolean).join(' › ');
            const parts = [amt ? `${type === 'Income' ? '+' : '-'}₱${amt}` : '', path, g('finDesc')].filter(Boolean);
            const el = head.querySelector('.fin-entry-summary');
            el.textContent = parts.join(' · ') || 'New item';
            el.className = `fin-entry-summary flex-1 min-w-0 truncate text-[11px] ${type === 'Income' ? 'text-green-600' : 'text-slate-500'}`;
        };
        div.addEventListener('input', summarize);
        div.addEventListener('change', summarize);
        summarize();

        const toggle = (open) => {
            const isOpen = open ?? body.classList.contains('hidden');
            body.classList.toggle('hidden', !isOpen);
            head.setAttribute('aria-expanded', String(isOpen));
            head.querySelector('.fin-entry-chevron').style.transform = isOpen ? '' : 'rotate(-90deg)';
            summarize();
        };
        div._toggleEntry = toggle;
        head.addEventListener('click', (e) => {
            if (e.target.closest('.fin-entry-remove')) { div.remove(); return; }
            toggle();
        });
        head.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        });

        // Accordion: opening a new item folds the previous ones (only when there is more than one)
        if (idx > 0) {
            document.querySelectorAll('#financeEntriesContainer .fin-entry').forEach(other => {
                if (other !== div) other._toggleEntry?.(false);
            });
        }
    },

    // Opens every collapsed item that holds an invalid field, so the browser can show its message
    expandInvalidEntries() {
        document.querySelectorAll('#financeEntriesContainer .fin-entry').forEach(entry => {
            if (entry.querySelector(':invalid')) entry._toggleEntry?.(true);
        });
    },

    async submitRecords(e) {
        e.preventDefault();
        const btn = document.getElementById('financeSubmitBtn');
        const origText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i> Saving...';
        btn.disabled = true;

        const entryEls = document.querySelectorAll('.fin-entry');
        const records = [];

        for (const entryEl of entryEls) {
            const idxMatch = entryEl.id.match(/fin-entry-(\d+)/);
            if (!idxMatch) continue;
            const idx = idxMatch[1];

            // Force calculate amount if user submits without triggering a blur event on the field
            const amtInput = document.getElementById(`finAmt_${idx}`);
            if (amtInput) this.calculateAmount(amtInput);

            const recordId = document.getElementById(`finId_${idx}`)?.value;
            const date = document.getElementById(`finDate_${idx}`)?.value;
            const type = document.getElementById(`finType_${idx}`)?.value;
            const group = document.getElementById(`finGroup_${idx}`)?.value;
            const subGroup1 = document.getElementById(`finSubGroup1_${idx}`)?.value;
            const subGroup2 = document.getElementById(`finSubGroup2_${idx}`)?.value;
            const subGroup3 = document.getElementById(`finSubGroup3_${idx}`)?.value;
            const subGroup4 = document.getElementById(`finSubGroup4_${idx}`)?.value;
            const subGroup5 = document.getElementById(`finSubGroup5_${idx}`)?.value;
            const desc = document.getElementById(`finDesc_${idx}`)?.value;
            const amt = amtInput?.value;
            const projName = document.getElementById(`finProject_${idx}`)?.value;
            
            const fileInput = document.getElementById(`finFile_${idx}`);
            
            // Default to existing attachment if available
            let attachmentData = document.getElementById(`finExistingFile_${idx}`)?.value || null;

            if (fileInput && fileInput.files.length > 0) {
                try {
                    attachmentData = await this.compressImage(fileInput.files[0]);
                } catch(err) {
                    console.error("Failed to compress image", err);
                }
            }

            if (!date || !type || !desc || !amt || isNaN(amt)) continue;

            let split = null;
            if (!recordId && type === 'Expense') {
                split = window.CircleManager?.collectSplit(idx, amt) || null;
                if (split?.error) { window.FormKit.setError(document.getElementById(`finAmt_${idx}`), split.error); btn.innerHTML = origText; btn.disabled = false; return; }
            }
            if (!recordId && type === 'Expense' && document.getElementById(`finOwe_${idx}`)?.checked && !(document.getElementById(`finOweParty_${idx}`)?.value || '').trim()) {
                const oweEl = document.getElementById(`finOweParty_${idx}`);
                btn.innerHTML = origText; btn.disabled = false;
                window.FormKit.setError(oweEl, 'Enter who you owe for the expense marked "I owe this".'); oweEl?.focus();
                return;
            }

            let finalProjectId = null;
            if (projName) {
                let existingProj = this.rawData.projects.find(p => p.Name.toLowerCase() === projName.trim().toLowerCase());
                if (!existingProj && navigator.onLine !== false) {
                    try {
                        await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'create_project', name: projName.trim() });
                        const projRes = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_projects' });
                        if (projRes.status === 'success') {
                            this.rawData.projects = projRes.projects;
                            existingProj = this.rawData.projects.find(p => p.Name.toLowerCase() === projName.trim().toLowerCase());
                        }
                    } catch (err) {
                        console.error("Error creating project inline:", err);
                    }
                }
                if (existingProj) {
                    finalProjectId = existingProj.Project_ID;
                }
            }

            records.push({ 
                id: recordId || null,
                ...(recordId ? {} : { clientId: OfflineSync.newId() }),
                date, type, group, 
                subGroup1, subGroup2, subGroup3, subGroup4, subGroup5, 
                description: desc, amount: amt,
                projectId: finalProjectId,
                attachment: attachmentData,
                regularity: document.getElementById(`finReg_${idx}`)?.value || null,
                necessity: type === 'Expense' ? (document.getElementById(`finNec_${idx}`)?.value || null) : null,
                excluded: !!document.getElementById(`finExcl_${idx}`)?.checked,
                ...(split ? { split } : {}),
                ...(!recordId && type === 'Expense' && document.getElementById(`finOwe_${idx}`)?.checked
                    ? { owe: { party: (document.getElementById(`finOweParty_${idx}`)?.value || '').trim(), dueDate: document.getElementById(`finOweDue_${idx}`)?.value || null } } : {})
            });
        }

        if (records.length === 0) {
            btn.innerHTML = origText;
            btn.disabled = false;
            return;
        }

        // Remember what each edited record looked like before this save, for undo
        const edits = records.filter(r => r.id).map(r => {
            const before = this.findRawRecord(r.id);
            return before ? { id: r.id, oldP: this.recordToPayload(before), newP: { ...r } } : null;
        }).filter(Boolean);
        const addedPayloads = records.filter(r => !r.id).map(r => ({ ...r, id: null }));

        // No signal: new transactions wait on this device and sync later. Edits need the server.
        const keepOffline = () => {
            if (records.some(r => r.id)) return false;
            if (!OfflineSync.add(records)) { window.Toast.show('Could not store the transaction on this device (storage is full).', { kind: 'error' }); return true; }
            this.closeRecordForm();
            this.showToast?.(`Saved on this device · will sync when you're online`, null);
            this.refreshLedger();
            return true;
        };

        try {
            if (navigator.onLine === false) {
                if (keepOffline()) return;
                window.Toast.show("You're offline. Editing a saved transaction needs a connection.", { kind: 'error' });
                return;
            }
            const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'add_finance_records', records });

            if (data.status === 'success') {
                this.closeRecordForm();
                let addedIds = data.createdIds || [];
                if (addedIds.length === addedPayloads.length) {
                    const n = records.length;
                    const first = records[0];
                    const what = n === 1 ? `${first.id ? 'edit' : 'add'} "${(first.description || '').slice(0, 24)}"` : `${n} records`;
                    this.pushHistory({
                        label: what,
                        undo: async () => {
                            for (const id of addedIds) await this.deleteRecordApi(id);
                            if (edits.length) await this.saveRecordsApi(edits.map(e => ({ ...e.oldP, id: e.id })));
                        },
                        redo: async () => {
                            if (addedPayloads.length) addedIds = await this.saveRecordsApi(addedPayloads);
                            if (edits.length) await this.saveRecordsApi(edits.map(e => e.newP));
                        }
                    }, n === 1 ? (first.id ? 'Transaction updated' : 'Transaction saved') : `${n} records saved`);
                }
                this.refreshLedger();
            } else {
                window.Toast.show("Error saving records: " + data.message, { kind: 'error' });
            }
        } catch (error) {
            // Lost connection mid-save: the client id makes a later retry safe even if the server did receive it
            if (OfflineSync.isNetworkError(error) && keepOffline()) return;
            window.Toast.show("Network error saving records.", { kind: 'error' });
        } finally {
            btn.innerHTML = origText;
            btn.disabled = false;
        }
    }
};
