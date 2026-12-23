import { API, CONFIG } from './globals.js';
import { esc } from './format.js';

const WINDOW_DAYS = 7;
const OPEN_KEY = 'finUpcomingOpen';

// Same date maths as the Worker, so what is shown here is what will actually be booked
function recurringDate(start, frequency, n) {
    const [y, m, d] = start.split('-').map(Number);
    if (frequency === 'weekly' || frequency === 'biweekly') {
        const step = frequency === 'weekly' ? 7 : 14;
        return new Date(Date.UTC(y, m - 1, d + n * step)).toISOString().slice(0, 10);
    }
    const monthsStep = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
    const total = (m - 1) + n * monthsStep;
    const targetYear = y + Math.floor(total / 12);
    const targetMonth = total % 12;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
    return new Date(Date.UTC(targetYear, targetMonth, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

const addDays = (iso, n) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export const FinanceUpcoming = {
    upcomingRules: null,

    // The bell in the header holds recurring entries that wait for a decision (Post / Skip)
    // plus what is coming in the next WINDOW_DAYS days.
    initUpcoming() {
        if (document.getElementById('finBellPanel')) return;
        document.body.insertAdjacentHTML('beforeend', `
            <div id="finBellPanel" role="dialog" aria-label="Notifications" class="hidden fixed z-[60] right-2 left-2 sm:left-auto sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden flex-col">
                <div class="flex items-center justify-between px-4 py-3 border-b border-slate-100 shrink-0">
                    <h3 class="font-bold text-slate-800 text-sm flex items-center gap-2"><i class="fas fa-bell text-amber-500"></i>Notifications</h3>
                    <button type="button" id="finBellClose" class="text-slate-400 hover:text-slate-700 w-7 h-7" aria-label="Close"><i class="fas fa-times"></i></button>
                </div>
                <div id="finBellBody" class="overflow-y-auto px-4 py-2 custom-scrollbar"></div>
            </div>`);
        const panel = document.getElementById('finBellPanel');
        document.getElementById('finBellBtn')?.addEventListener('click', (e) => { e.stopPropagation(); this.toggleBell(); });
        document.getElementById('finBellClose').addEventListener('click', () => this.toggleBell(false));
        document.addEventListener('click', (e) => { if (!panel.classList.contains('hidden') && !e.target.closest('#finBellPanel, #finBellBtn')) this.toggleBell(false); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.toggleBell(false); });
        panel.addEventListener('click', (e) => {
            const sa = e.target.closest('[data-split-accept],[data-split-decline]');
            if (sa) { window.CircleManager?.respondSplit(sa.dataset.splitAccept || sa.dataset.splitDecline, 'splitAccept' in sa.dataset); return; }
            const ca = e.target.closest('[data-circle-accept],[data-circle-decline]');
            if (ca) { window.CircleManager?.respond(Number(ca.dataset.circleAccept || ca.dataset.circleDecline), 'circleAccept' in ca.dataset); return; }
            const lc = e.target.closest('[data-lotto-claim]');
            if (lc) { window.LottoManager?.claimBet(lc.dataset.lottoClaim, true); return; }
            if (e.target.closest('[data-open-lotto]')) { this.toggleBell(false); location.hash = '#/lotto'; return; }
            if (e.target.closest('[data-open-balance]')) { this.toggleBell(false); return this.openBalance(); }
            const p = e.target.closest('button[data-post-now]');
            if (p) return this.postRecurringNow(p.dataset.postNow, p);
            const k = e.target.closest('button[data-skip]');
            if (k) this.skipRecurring(k.dataset.skip, k);
        });
        this.renderUpcoming();
        this.loadUpcoming();
    },

    toggleBell(force) {
        const panel = document.getElementById('finBellPanel');
        const btn = document.getElementById('finBellBtn');
        if (!panel) return;
        const open = typeof force === 'boolean' ? force : panel.classList.contains('hidden');
        if (open) {
            const hb = document.querySelector('.app-header')?.getBoundingClientRect().bottom || 56;
            panel.style.top = (hb + 6) + 'px';
            panel.style.maxHeight = `calc(100vh - ${hb + 6}px - 76px)`;
            this.renderUpcoming();
        }
        panel.classList.toggle('hidden', !open);
        panel.classList.toggle('flex', open);
        btn?.setAttribute('aria-expanded', String(open));
    },

    // Pay a bill early or on time: books the next occurrence and moves the rule to its next date
    async postRecurringNow(id, btn) {
        if (btn) { btn.disabled = true; btn.textContent = 'Posting…'; }
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'post_recurring_now', id });
            if (res.status !== 'success') throw new Error(res.message || 'Could not post it.');
            await this.refreshLedger();
            this.showToast('Posted. The rule moves to its next date.', null);
        } catch (err) {
            if (btn) { btn.disabled = false; btn.textContent = 'Post'; }
            window.Toast.show(err.message || 'Could not post it.', { kind: 'error' });
        }
    },

    async skipRecurring(id, btn) {
        if (btn) { btn.disabled = true; btn.textContent = '…'; }
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'skip_recurring', id });
            if (res.status !== 'success') throw new Error(res.message || 'Could not skip it.');
            await this.loadUpcoming();
            this.showToast('Skipped. Nothing was recorded.', null);
        } catch (err) {
            if (btn) { btn.disabled = false; btn.textContent = 'Skip'; }
            window.Toast.show(err.message || 'Could not skip it.', { kind: 'error' });
        }
    },

    async loadUpcoming() {
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_recurring' });
            if (res.status !== 'success') return;
            this.upcomingRules = res.rules || [];
            this.recurringRules = this.upcomingRules;
        } catch (e) { return; }
        this.renderUpcoming();
        window.LottoManager?.refreshQuiet?.();
        window.CircleManager?.refreshQuiet?.();
    },

    // Occurrences up to WINDOW_DAYS ahead for every active rule. The pending one (the rule's next
    // occurrence) stays listed after its date passes, until it is posted or skipped.
    computeUpcoming(rules, today) {
        const horizon = addDays(today, WINDOW_DAYS);
        const out = [];
        for (const r of rules) {
            if (!r.Is_Active) continue;
            const first = Number(r.Occurrence_Count) || 0;
            for (let k = first; k < first + 400; k++) {
                const date = recurringDate(r.Start_Date, r.Frequency, k);
                if (r.End_Date && date > r.End_Date) break;
                if (date > horizon) break;
                if (date >= today || k === first) out.push({ date, rule: r, pending: k === first });
            }
        }
        return out.sort((a, b) => a.date.localeCompare(b.date));
    },

    dueLabel(date, today) {
        const [y, m, d] = date.split('-').map(Number);
        const short = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        if (date < today) return 'Due ' + short;
        if (date === today) return 'Today';
        if (date === addDays(today, 1)) return 'Tomorrow';
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    },

    upcomingRow({ date, rule: r, pending }, today) {
        const income = r.Type === 'Income';
        const path = [r.Main_Group, r.Sub_Group_1, r.Sub_Group_2].filter(Boolean).join(' › ');
        return `<li class="py-2.5">
            <div class="flex items-center gap-3">
                <span class="w-[72px] shrink-0 text-[11px] font-bold ${date <= today ? 'text-amber-600' : 'text-slate-500'}">${esc(this.dueLabel(date, today))}</span>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(r.Description || path)}</span><span class="block text-[11px] text-slate-400 truncate">${esc(path)}</span></span>
                <span class="shrink-0 text-sm font-bold ${income ? 'text-green-600' : 'text-red-600'}">${income ? '+' : '-'}₱${this.formatMoney(Number(r.Amount))}</span>
            </div>
            ${pending ? `<div class="flex justify-end gap-2 mt-2">
                <button type="button" data-skip="${esc(r.Recurring_ID)}" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200" title="Skip this one, nothing is recorded">Skip</button>
                <button type="button" data-post-now="${esc(r.Recurring_ID)}" class="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700" title="Record it${date > today ? ' today instead of waiting' : ''}">${date > today ? 'Post now' : 'Post'}</button>
            </div>` : ''}
        </li>`;
    },

    renderUpcoming() {
        const today = this.manilaToday();
        const items = this.upcomingRules ? this.computeUpcoming(this.upcomingRules, today) : [];
        const due = items.filter(i => i.date <= today && i.pending);
        const soon = items.filter(i => !(i.date <= today && i.pending));
        const bal = this.balanceAlerts ? this.balanceAlerts(today) : [];
        const balOverdue = bal.filter(i => this.dueOf(i) < today).length;

        const badge = document.getElementById('finBellBadge');
        if (badge) {
            const lw = window.LottoManager?.winCount?.() || 0;
            const n = due.length + balOverdue + lw + (window.CircleManager?.count?.() || 0);
            badge.textContent = n > 9 ? '9+' : n;
            badge.classList.toggle('hidden', !n);
            badge.classList.toggle('flex', !!n);
        }

        const body = document.getElementById('finBellBody');
        if (!body) return;
        const lottoHtml = (window.CircleManager?.bellHtml?.() || '') + (window.LottoManager?.bellHtml?.() || '');
        if (!items.length && !bal.length && !lottoHtml) {
            body.innerHTML = `<p class="text-sm text-slate-400 py-6 text-center"><i class="fas fa-circle-check text-green-500 mr-1.5"></i>You're all caught up.</p>`;
            return;
        }
        const section = (title, list) => list.length
            ? `<p class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-2">${title}</p><ul class="divide-y divide-slate-100">${list.map(i => this.upcomingRow(i, today)).join('')}</ul>` : '';
        const balRows = bal.map(i => {
            const left = this.remainingOf(i), dd = this.dueOf(i), over = dd < today, loan = i.Kind === 'Loan', plan = this.planOf(i);
            const when = over ? `Overdue ${Math.round((new Date(today) - new Date(dd)) / 86400000)}d` : dd === today ? 'Due today' : `Due ${this.dueLabel(dd, today)}`;
            return `<li class="py-2.5"><button type="button" data-open-balance class="w-full flex items-center gap-3 text-left">
                <span class="w-[72px] shrink-0 text-[11px] font-bold ${over ? 'text-red-600' : 'text-amber-600'}">${over ? '<i class="fas fa-triangle-exclamation mr-0.5"></i>' : ''}${esc(when)}</span>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(i.Party)}</span><span class="block text-[11px] text-slate-400">${loan ? 'You owe' : 'Owes you'}${plan && plan.next ? ` · installment ${plan.next}/${plan.n}` : ''}</span></span>
                <span class="shrink-0 text-sm font-bold ${loan ? 'text-rose-600' : 'text-emerald-600'}">₱${this.formatMoney(plan && plan.next ? plan.amount : left)}</span></button></li>`;
        }).join('');
        body.innerHTML = lottoHtml + section(`To confirm · ${due.length}`, due)
            + (bal.length ? `<p class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-2">Loans &amp; credit · ${bal.length}</p><ul class="divide-y divide-slate-100">${balRows}</ul>` : '')
            + section(`Coming up · next ${WINDOW_DAYS} days`, soon);
    }
};
