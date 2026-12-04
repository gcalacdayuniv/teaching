import { API, CONFIG } from './globals.js';

const WINDOW_DAYS = 7;
const OPEN_KEY = 'finUpcomingOpen';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

    initUpcoming() {
        if (document.getElementById('finUpcoming')) return;
        document.getElementById('financeGroupsContainer')?.insertAdjacentHTML('beforebegin', `
            <section id="finUpcoming" class="hidden shrink-0 bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <button type="button" id="finUpcomingHead" class="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left" aria-expanded="true">
                    <span class="flex items-center gap-2 min-w-0"><i class="fas fa-calendar-check text-amber-500"></i><span class="font-bold text-sm text-slate-800">Upcoming</span><span id="finUpcomingSub" class="text-[11px] text-slate-400 truncate"></span></span>
                    <i id="finUpcomingChevron" class="fas fa-chevron-down text-[10px] text-slate-400 transition-transform"></i>
                </button>
                <div id="finUpcomingBody" class="px-3 pb-3"></div>
            </section>`);
        document.getElementById('finUpcomingBody').addEventListener('click', (e) => {
            const b = e.target.closest('button[data-post-now]');
            if (b) return this.postRecurringNow(b.dataset.postNow, b);
            const k = e.target.closest('button[data-skip]');
            if (k) this.skipRecurring(k.dataset.skip, k);
        });
        document.getElementById('finUpcomingHead').addEventListener('click', () => this.setUpcomingOpen(document.getElementById('finUpcomingBody').classList.contains('hidden')));
        this.setUpcomingOpen(this.upcomingOpenPref(), false);
    },

    upcomingOpenPref() {
        try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch (e) { return true; }
    },

    setUpcomingOpen(open, save = true) {
        document.getElementById('finUpcomingBody')?.classList.toggle('hidden', !open);
        document.getElementById('finUpcomingHead')?.setAttribute('aria-expanded', String(open));
        const c = document.getElementById('finUpcomingChevron');
        if (c) c.style.transform = open ? '' : 'rotate(-90deg)';
        if (save) { try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch (e) { /* ignore */ } }
    },

    // Pay a bill early: books the next occurrence today and moves the rule on to the following date
    async postRecurringNow(id, btn) {
        if (btn) { btn.disabled = true; btn.textContent = 'Posting…'; }
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'post_recurring_now', id });
            if (res.status !== 'success') throw new Error(res.message || 'Could not post it.');
            await this.refreshLedger();
            this.showToast('Posted. The rule moves to its next date.', null);
        } catch (err) {
            if (btn) { btn.disabled = false; btn.textContent = 'Post now'; }
            alert(err.message || 'Could not post it.');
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
            alert(err.message || 'Could not skip it.');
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
    },

    // Occurrences in the next WINDOW_DAYS days (today included) for every active rule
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
                // The pending occurrence stays listed after its date passes until it is posted or skipped
                if (date >= today || k === first) out.push({ date, rule: r, pending: k === first });
            }
        }
        return out.sort((a, b) => a.date.localeCompare(b.date));
    },

    dueLabel(date, today) {
        if (date < today) return 'Due ' + new Date(Date.UTC(...date.split('-').map((v, i) => i === 1 ? v - 1 : +v))).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        if (date === today) return 'Today';
        if (date === addDays(today, 1)) return 'Tomorrow';
        const [y, m, d] = date.split('-').map(Number);
        return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    },

    renderUpcoming() {
        const card = document.getElementById('finUpcoming');
        const body = document.getElementById('finUpcomingBody');
        if (!card || !body || !this.upcomingRules) return;
        card.classList.toggle('hidden', this.upcomingRules.length === 0);
        if (!this.upcomingRules.length) return;

        const today = this.manilaToday();
        const items = this.computeUpcoming(this.upcomingRules, today);
        const out = items.filter(i => i.rule.Type !== 'Income').reduce((a, i) => a + Number(i.rule.Amount), 0);
        const overdue = items.filter(i => i.date <= today && i.pending).length;
        if (overdue) this.setUpcomingOpen(true, false);
        document.getElementById('finUpcomingSub').textContent = overdue ? `${overdue} to confirm` : items.length ? `next ${WINDOW_DAYS} days · ${items.length} due · -₱${this.formatMoney(out)}` : `next ${WINDOW_DAYS} days`;

        if (!items.length) {
            body.innerHTML = `<p class="text-xs text-slate-400 py-1"><i class="fas fa-circle-check text-green-500 mr-1"></i>Nothing due in the next ${WINDOW_DAYS} days.</p>`;
            return;
        }
        body.innerHTML = `<ul class="divide-y divide-slate-100">${items.map(({ date, rule: r, pending }) => {
            const income = r.Type === 'Income';
            const path = [r.Main_Group, r.Sub_Group_1, r.Sub_Group_2].filter(Boolean).join(' › ');
            return `<li class="flex items-center gap-3 py-2">
                <span class="w-20 shrink-0 text-[11px] font-bold ${date === today ? 'text-amber-600' : 'text-slate-500'}">${esc(this.dueLabel(date, today))}</span>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(r.Description || path)}</span><span class="block text-[11px] text-slate-400 truncate">${esc(path)}</span></span>
                <span class="shrink-0 text-sm font-bold ${income ? 'text-green-600' : 'text-red-600'}">${income ? '+' : '-'}₱${this.formatMoney(Number(r.Amount))}</span>
                ${pending ? `<span class="shrink-0 flex gap-1">
                    <button type="button" data-post-now="${esc(r.Recurring_ID)}" class="text-[11px] font-bold px-2 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-700" title="Record it${date > today ? ' today instead of waiting' : ''}">${date > today ? 'Post now' : 'Post'}</button>
                    <button type="button" data-skip="${esc(r.Recurring_ID)}" class="text-[11px] font-bold px-2 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200" title="Skip this one, nothing is recorded">Skip</button>
                </span>` : ''}
            </li>`;
        }).join('')}</ul>`;
    }
};
