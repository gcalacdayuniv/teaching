import { CONFIG, API } from './globals.js';
import { esc } from './format.js';

// Savings goals: a target, an optional due date, and money you add or take out by hand (shown in Insights > Goals).
export const FinanceGoals = {
    goals: [],
    goalsLoaded: false,
    goalsLoading: false,
    goalsError: '',
    goalEditId: '',

    async loadGoals() {
        if (this.goalsLoading) return;
        this.goalsLoading = true;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_goals' });
            if (res.status !== 'success') throw new Error(res.message || 'Failed to load goals.');
            this.goals = res.goals || [];
            this.goalsError = '';
        } catch (err) {
            this.goals = [];
            this.goalsError = err.message || 'Failed to load goals.';
        } finally {
            this.goalsLoaded = true;
            this.goalsLoading = false;
        }
        this.renderInsights();
    },

    // Days from today (Manila) to a YYYY-MM-DD date; negative when past
    goalDaysLeft(due) {
        const today = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
        return Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
    },

    goalNote(g) {
        const left = Math.max(0, Number(g.Target) - Number(g.Saved));
        if (left <= 0) return '<span class="text-[11px] font-semibold" style="color:var(--viz-good-text, #047857)"><i class="fas fa-circle-check mr-1"></i>Goal reached</span>';
        let t = `₱${this.formatMoney(left)} to go`;
        if (g.Due_Date) {
            const d = this.goalDaysLeft(g.Due_Date);
            if (d < 0) return `<span class="text-[11px] font-semibold" style="color:var(--viz-critical-text)"><i class="fas fa-circle-exclamation mr-1"></i>${t} · ${-d} day${d === -1 ? '' : 's'} past due</span>`;
            const months = Math.max(d / 30.4, 1 / 30.4);
            const perMonth = d >= 45 ? ` · ₱${this.formatMoney(left / months)}/month` : d > 0 ? ` · ₱${this.formatMoney(left / d)}/day` : '';
            t += ` · ${d === 0 ? 'due today' : d + ' day' + (d === 1 ? '' : 's') + ' left'}${perMonth}`;
        }
        return `<span class="text-[11px] viz-muted">${t}</span>`;
    },

    renderGoals(body) {
        if (!this.goalsLoaded) {
            body.innerHTML = '<p class="text-xs text-slate-400 text-center py-6"><i class="fas fa-spinner fa-spin mr-1"></i> Loading goals...</p>';
            this.loadGoals();
            return;
        }
        const editing = this.goals.find(g => g.Goal_ID === this.goalEditId);
        const rows = this.goals.map(g => {
            const target = Number(g.Target), saved = Number(g.Saved);
            const ratio = target > 0 ? saved / target : 0;
            return `
            <div class="viz-row" data-goal-row="${esc(g.Goal_ID)}">
                <div class="viz-row-head">
                    <span class="viz-label">${esc(g.Name)}</span>
                    <span class="viz-value">₱${this.formatMoney(saved)} / ₱${this.formatMoney(target)}</span>
                </div>
                <div class="viz-meter" role="meter" aria-label="${esc(g.Name)} saved" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(Math.round(ratio * 100), 100)}">
                    <div style="width:${Math.min(ratio * 100, 100)}%"></div>
                </div>
                <div class="flex items-center justify-between mt-1 gap-2">
                    ${this.goalNote(g)}
                    <span class="shrink-0">
                        <button type="button" data-goal-add="${esc(g.Goal_ID)}" class="tap-s text-[11px] font-bold text-blue-600 px-1.5">+ Add</button>
                        <button type="button" data-goal-out="${esc(g.Goal_ID)}" class="tap-s text-[11px] font-bold text-slate-500 px-1.5">Take out</button>
                        <button type="button" data-goal-edit="${esc(g.Goal_ID)}" class="tap-s text-[11px] text-slate-400 px-1.5" aria-label="Edit ${esc(g.Name)}"><i class="fas fa-pen"></i></button>
                        <button type="button" data-goal-del="${esc(g.Goal_ID)}" class="tap-s text-[11px] text-slate-400 hover:text-red-500 px-1.5" aria-label="Remove ${esc(g.Name)}"><i class="fas fa-trash-can"></i></button>
                    </span>
                </div>
            </div>`;
        }).join('');

        const error = this.goalsError
            ? `<div class="text-xs font-semibold rounded-xl px-3 py-2 bg-red-50 text-red-600 border border-red-100 mb-3">${esc(this.goalsError)}</div>` : '';
        body.innerHTML = `
            ${error}
            <p class="text-xs viz-muted mb-2">Savings goals · you add or take out the money yourself</p>
            <div>${rows || '<p class="text-center text-slate-400 text-sm italic py-4">No goals yet. Add one below.</p>'}</div>
            <form id="finGoalForm" class="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
                <p class="col-span-2 text-[11px] font-bold text-slate-400 uppercase tracking-wider">${editing ? 'Edit goal' : 'New goal'}</p>
                <input type="text" id="finGoalName" required maxlength="80" placeholder="Goal (e.g. Emergency fund)" value="${editing ? esc(editing.Name) : ''}" class="col-span-2 min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none">
                <input type="text" data-num="calc" id="finGoalTarget" data-min="0.01" required placeholder="Target" value="${editing ? Number(editing.Target) : ''}" class="min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none">
                <input type="date" id="finGoalDue" aria-label="Due date (optional)" value="${editing && editing.Due_Date ? esc(editing.Due_Date) : ''}" class="min-w-0 border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none">
                <button type="submit" id="finGoalSaveBtn" class="col-span-2 px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-semibold hover:bg-blue-700 transition">${editing ? 'Save goal' : 'Add goal'}</button>
                ${editing ? '<button type="button" id="finGoalCancel" class="col-span-2 text-xs font-semibold text-slate-500 py-1">Cancel edit</button>' : ''}
            </form>`;

        document.getElementById('finGoalForm')?.addEventListener('submit', (e) => this.submitGoal(e));
        document.getElementById('finGoalCancel')?.addEventListener('click', () => { this.goalEditId = ''; this.renderInsights(); });
        body.querySelectorAll('[data-goal-add]').forEach(b => b.addEventListener('click', () => this.goalMoney(b.dataset.goalAdd, 1)));
        body.querySelectorAll('[data-goal-out]').forEach(b => b.addEventListener('click', () => this.goalMoney(b.dataset.goalOut, -1)));
        body.querySelectorAll('[data-goal-edit]').forEach(b => b.addEventListener('click', () => { this.goalEditId = b.dataset.goalEdit; this.renderInsights(); }));
        body.querySelectorAll('[data-goal-del]').forEach(b => b.addEventListener('click', () => this.deleteGoal(b.dataset.goalDel)));
    },

    async goalCall(payload, failMsg) {
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, payload);
            if (res.status !== 'success') throw new Error(res.message || failMsg);
            this.goalsLoaded = false;
            this.goalsError = '';
        } catch (err) {
            this.goalsError = err.message || failMsg;
        }
        this.renderInsights();
    },

    async submitGoal(e) {
        e.preventDefault();
        const name = document.getElementById('finGoalName').value.trim();
        const target = (window.FormKit?.evalCalc || parseFloat)(document.getElementById('finGoalTarget').value);
        const due = document.getElementById('finGoalDue').value || null;
        const btn = document.getElementById('finGoalSaveBtn');
        btn.disabled = true;
        const id = this.goalEditId;
        this.goalEditId = '';
        await this.goalCall({ action: 'save_goal', id: id || undefined, name, target, due }, 'Save failed.');
    },

    async goalMoney(id, sign) {
        const g = this.goals.find(x => x.Goal_ID === id);
        const raw = window.prompt(`${sign > 0 ? 'Add to' : 'Take out of'} "${g?.Name || 'goal'}" (₱):`);
        if (raw == null) return;
        const amount = window.FormKit?.evalCalc ? window.FormKit.evalCalc(raw) : parseFloat(raw);
        if (!Number.isFinite(amount) || amount <= 0) { this.goalsError = 'Enter an amount above zero.'; return this.renderInsights(); }
        await this.goalCall({ action: 'add_to_goal', id, amount: sign * amount }, 'Could not update the goal.');
    },

    async deleteGoal(id) {
        if (!confirm('Remove this goal? The saved amount is only tracked here, no records change.')) return;
        await this.goalCall({ action: 'delete_goal', id }, 'Delete failed.');
    }
};
