// js/finance-project.js - the per-project options dialog on a project card:
// separate income / expense, group by date, counted in the net balance, plus Export and Import for just that project.
export const FinanceProject = {
    openProjectOptions(id) {
        const p = (this.rawData.projects || []).find(x => x.Project_ID === id);
        if (!p) return;
        this._optProject = id;
        let m = document.getElementById('projectOptionsModal');
        if (!m) {
            document.body.insertAdjacentHTML('beforeend', `
            <div id="projectOptionsModal" class="hidden fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[115] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="projOptTitle">
                <div class="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden">
                    <div class="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                        <h2 id="projOptTitle" class="font-bold text-slate-800 text-base truncate pr-2"></h2>
                        <button type="button" id="projOptClose" aria-label="Close" class="text-slate-400 hover:text-slate-700"><i class="fas fa-times text-lg"></i></button>
                    </div>
                    <div class="p-4 space-y-3">
                        <label class="flex items-start gap-3 cursor-pointer"><input type="checkbox" id="projOptSplit" class="mt-1 w-5 h-5 accent-indigo-600 tap-s"><span><span class="block text-sm font-bold text-slate-800">Separate income and expense</span><span class="block text-xs text-slate-500">Show them as two branches instead of mixed together.</span></span></label>
                        <label class="flex items-start gap-3 cursor-pointer"><input type="checkbox" id="projOptDate" class="mt-1 w-5 h-5 accent-indigo-600 tap-s"><span><span class="block text-sm font-bold text-slate-800">Group by date</span><span class="block text-xs text-slate-500">One branch per day, newest first, instead of per group.</span></span></label>
                        <label class="flex items-start gap-3 cursor-pointer"><input type="checkbox" id="projOptCounted" class="mt-1 w-5 h-5 accent-indigo-600 tap-s"><span><span class="block text-sm font-bold text-slate-800">Count in the net balance</span><span class="block text-xs text-slate-500">Turn off to leave this whole project out of your totals.</span></span></label>
                    </div>
                    <div class="px-4 pb-4 pt-1 flex gap-2 border-t border-slate-100 pt-3">
                        <button type="button" id="projOptExport" class="flex-1 h-10 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700"><i class="fas fa-file-export mr-1.5 text-sky-600"></i>Export</button>
                        <button type="button" id="projOptImport" class="flex-1 h-10 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700"><i class="fas fa-file-import mr-1.5 text-emerald-600"></i>Import</button>
                    </div>
                </div>
            </div>`);
            m = document.getElementById('projectOptionsModal');
            m.addEventListener('click', (e) => { if (e.target === m) this.closeProjectOptions(); });
            document.getElementById('projOptClose').addEventListener('click', () => this.closeProjectOptions());
            document.getElementById('projOptSplit').addEventListener('change', () => { this.toggleProjectSplit(this._optProject, true); });
            document.getElementById('projOptDate').addEventListener('change', () => { this.toggleProjectByDate(this._optProject, true); });
            document.getElementById('projOptCounted').addEventListener('change', async () => { await this.toggleProjectExcluded(this._optProject, true); this.syncProjectOptions(); });
            document.getElementById('projOptExport').addEventListener('click', () => this.exportProject(this._optProject));
            document.getElementById('projOptImport').addEventListener('click', () => { const pid = this._optProject; this.closeProjectOptions(); this.openImportModal(pid); });
            document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !m.classList.contains('hidden')) this.closeProjectOptions(); });
        }
        document.getElementById('projOptTitle').textContent = p.Name;
        this.syncProjectOptions();
        m.classList.remove('hidden');
        document.getElementById('projOptClose').focus({ preventScroll: true });
    },

    syncProjectOptions() {
        const id = this._optProject;
        const p = (this.rawData.projects || []).find(x => x.Project_ID === id);
        if (!p) return;
        document.getElementById('projOptSplit').checked = this.isProjectSplit(id);
        document.getElementById('projOptDate').checked = this.isProjectByDate(id);
        document.getElementById('projOptCounted').checked = Number(p.Exclude_From_Total) !== 1;
    },

    closeProjectOptions() {
        document.getElementById('projectOptionsModal')?.classList.add('hidden');
    }
};
