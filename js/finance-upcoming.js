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
            if (b) this.postRecurringNow(b.dataset.postNow, b);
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
            this.showToast('Posted today. The next one moves to the following date.', null);
        } catch (err) {
            if (btn) { btn.disabled = false; btn.textContent = 'Post now'; }
            alert(err.message || 'Could not post it.');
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
                if (date >= today) out.push({ date, rule: r });
            }
        }
        return out.sort((a, b) => a.date.localeCompare(b.date));
    },

    dueLabel(date, today) {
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
        document.getElementById('finUpcomingSub').textContent = items.length ? `next ${WINDOW_DAYS} days · ${items.length} due · -₱${this.formatMoney(out)}` : `next ${WINDOW_DAYS} days`;

        if (!items.length) {
            body.innerHTML = `<p class="text-xs text-slate-400 py-1"><i class="fas fa-circle-check text-green-500 mr-1"></i>Nothing due in the next ${WINDOW_DAYS} days.</p>`;
            return;
        }
        body.innerHTML = `<ul class="divide-y divide-slate-100">${items.map(({ date, rule: r }) => {
            const income = r.Type === 'Income';
            const path = [r.Main_Group, r.Sub_Group_1, r.Sub_Group_2].filter(Boolean).join(' › ');
            return `<li class="flex items-center gap-3 py-2">
                <span class="w-20 shrink-0 text-[11px] font-bold ${date === today ? 'text-amber-600' : 'text-slate-500'}">${esc(this.dueLabel(date, today))}</span>
                <span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(r.Description || path)}</span><span class="block text-[11px] text-slate-400 truncate">${esc(path)}</span></span>
                <span class="shrink-0 text-sm font-bold ${income ? 'text-green-600' : 'text-red-600'}">${income ? '+' : '-'}₱${this.formatMoney(Number(r.Amount))}</span>
                ${date > today && date === r.Next_Due ? `<button type="button" data-post-now="${esc(r.Recurring_ID)}" class="shrink-0 text-[11px] font-bold px-2 py-1 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100" title="Record it today instead of waiting">Post now</button>` : ''}
            </li>`;
        }).join('')}</ul>`;
    }
};
