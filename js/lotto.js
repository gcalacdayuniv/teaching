// js/lotto.js - Philippine Lotto: record bets, fetch official draw results, match bets automatically.
import { CONFIG, API } from './globals.js';

const GAMES = {
    ultra: { name: 'Ultra Lotto 6/58', short: '6/58', max: 58, days: [0, 2, 5] },
    grand: { name: 'Grand Lotto 6/55', short: '6/55', max: 55, days: [1, 3, 6] },
    super: { name: 'Super Lotto 6/49', short: '6/49', max: 49, days: [0, 2, 4] },
    mega: { name: 'Mega Lotto 6/45', short: '6/45', max: 45, days: [1, 3, 5] },
    lotto: { name: 'Lotto 6/42', short: '6/42', max: 42, days: [2, 4, 6] }
};
const ORDER = ['ultra', 'grand', 'super', 'mega', 'lotto'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const wd = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
const addDays = (iso, n) => new Date(new Date(iso + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
const manilaToday = () => new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 10);
const fmtShort = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
// PCSO pays a fixed ₱20 for 3 matching numbers. 4, 5 or 6 matches pay a shared prize that changes every draw, so that one is typed in.
const FIXED_3 = 20;
const nums = (s) => String(s || '').split('-').filter(Boolean).map(Number);

export const LottoManager = {
    gameFilter: 'all', status: 'all', bets: [], results: [], today: manilaToday(), busy: false, editId: null,

    injectComponent() {
        const main = document.getElementById('main-view');
        if (!main || document.getElementById('lottoPanel')) return;
        main.insertAdjacentHTML('beforeend', `
        <div id="lottoPanel" class="app-view hidden flex-col w-full max-w-4xl mx-auto space-y-2 pb-2">
            <div id="lottoRange" class="bg-white border border-slate-200 rounded-2xl px-3 py-1.5 shadow-sm flex items-center gap-1 sm:gap-2 w-full">
                <input type="date" id="lottoFrom" aria-label="From date" class="border p-1.5 rounded text-xs outline-none flex-1 bg-gray-50 text-gray-700 min-w-0">
                <span class="text-[10px] sm:text-xs font-bold text-gray-400 text-center">to</span>
                <input type="date" id="lottoTo" aria-label="To date" class="border p-1.5 rounded text-xs outline-none flex-1 bg-gray-50 text-gray-700 min-w-0">
                <button type="button" id="lottoRangeReset" class="text-gray-400 hover:text-red-500 px-2 py-1.5 transition outline-none" title="Show all dates" aria-label="Show all dates"><i class="fas fa-times"></i></button>
            </div>
            <p id="lottoMsg" class="hidden text-xs rounded-xl px-3 py-2 bg-amber-50 text-amber-800 border border-amber-200"></p>
            <div class="flex items-center gap-2">
                <button type="button" id="lottoViewBtn" class="h-10 px-3 shrink-0 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 shadow-sm flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition" aria-label="Switch between My bets and Draw results"><i class="fas fa-ticket text-red-600"></i><span id="lottoViewText">My bets</span><i class="fas fa-right-left text-[9px] text-slate-300"></i></button>
                <button type="button" id="lottoActBtn" class="flex-1 h-10 bg-red-700 text-white font-bold text-sm rounded-xl active:scale-95 transition"></button>
            </div>
            <div id="lottoList" class="space-y-1.5"></div>
        </div>`);

        document.body.insertAdjacentHTML('beforeend', `
        <div id="lottoBetModal" class="fixed inset-0 z-[120] hidden items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
            <form id="lottoBetForm" class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-3 max-h-[92dvh] overflow-y-auto" novalidate>
                <div class="flex justify-between items-center"><h3 id="lottoBetTitle" class="font-bold text-lg text-slate-800">Add bet</h3><button type="button" data-close class="text-slate-400 text-xl px-2" aria-label="Close">&times;</button></div>
                <div id="lottoScanBox"><label class="flex items-center justify-center gap-2 w-full border-2 border-dashed border-red-200 bg-red-50 text-red-700 font-bold text-sm rounded-xl py-3 cursor-pointer active:scale-[0.98] transition"><i class="fas fa-camera"></i><span id="lottoScanLabel">Scan ticket</span><input id="lottoScanInput" type="file" accept="image/*" capture="environment" class="hidden"></label><p id="lottoScanMsg" class="hidden text-xs mt-1.5"></p></div>
                <label class="block text-xs font-semibold text-slate-500">Game<select name="game" class="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-800 bg-white"></select></label>
                <label class="block text-xs font-semibold text-slate-500">Draw date<input type="date" name="date" class="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-800 bg-white"></label>
                <p id="lottoDrawDays" class="text-[11px] text-slate-400 -mt-2"></p>
                <div><p class="text-xs font-semibold text-slate-500 mb-1">Your numbers (one line = 6 numbers)</p><div id="lottoBetInputs" class="space-y-2"></div>
                    <button type="button" id="lottoAddLine" class="mt-2 text-xs font-semibold text-red-700"><i class="fas fa-plus mr-1"></i>Add another line</button></div>
                <label class="block text-xs font-semibold text-slate-500">Note (optional)<input name="note" maxlength="80" class="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-800"></label>
                <p id="lottoBetErr" class="hidden text-xs text-red-600"></p>
                <div class="flex gap-2"><button type="submit" data-again="0" class="flex-1 bg-red-700 text-white font-bold rounded-xl py-3 text-sm">Save</button><button type="submit" data-again="1" id="lottoSaveAgain" class="flex-1 bg-slate-100 text-slate-700 font-bold rounded-xl py-3 text-sm">Save &amp; add another</button></div>
            </form>
        </div>
        <div id="lottoResultModal" class="fixed inset-0 z-[120] hidden items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
            <form id="lottoResultForm" class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-3 max-h-[92dvh] overflow-y-auto" novalidate>
                <div class="flex justify-between items-center"><h3 class="font-bold text-lg text-slate-800">Enter draw result</h3><button type="button" data-close class="text-slate-400 text-xl px-2" aria-label="Close">&times;</button></div>
                <p class="text-xs text-slate-500">Use this only if fetching fails. An official result replaces it later.</p>
                <p id="lottoResultWho" class="text-sm font-semibold text-slate-800"></p>
                <div id="lottoResultInputs" class="grid grid-cols-6 gap-1.5"></div>
                <label class="block text-xs font-semibold text-slate-500">Jackpot (₱, optional)<input name="jackpot" type="text" data-num="calc" data-min="0" class="mt-1 w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-800"></label>
                <p id="lottoResultErr" class="hidden text-xs text-red-600"></p>
                <button type="submit" class="w-full bg-red-700 text-white font-bold rounded-xl py-3 text-sm">Save result</button>
            </form>
        </div>`);

        const $ = (id) => document.getElementById(id);
        const gameSel = $('lottoBetForm').elements.game;
        gameSel.innerHTML = ORDER.map((k) => `<option value="${k}">${GAMES[k].name}</option>`).join('');
        gameSel.addEventListener('change', () => { const f = $('lottoBetForm'); const cur = f.elements.date.value; if (cur && GAMES[f.elements.game.value].days.includes(wd(cur))) this.drawDaysHint(); else this.fillBetDates(); });
        $('lottoActBtn').onclick = () => (this.tab === 'bets' ? this.openBet() : this.fetchNow());
        $('lottoViewBtn').onclick = () => { this.tab = this.tab === 'bets' ? 'draws' : 'bets'; this.render(); };
        $('lottoScanInput').addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) this.scanTicket(f); });
        $('lottoAddLine').onclick = () => { this.addLine(); const r = document.querySelectorAll('#lottoBetInputs .lotto-line'); r[r.length - 1].querySelector('[data-n]').focus(); };
        $('lottoBetInputs').addEventListener('click', (e) => { const x = e.target.closest('[data-rm]'); if (x) { x.closest('.lotto-line').remove(); this.syncLines(); } });
        $('lottoBetForm').addEventListener('submit', (e) => { e.preventDefault(); this.saveBet(e.submitter?.dataset.again === '1'); });
        $('lottoResultForm').addEventListener('submit', (e) => { e.preventDefault(); this.saveResult(); });
        ['lottoBetModal', 'lottoResultModal'].forEach((id) => {
            const m = $(id);
            m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) this.close(id); });
            m.addEventListener('input', (e) => this.numInput(e));
        });
        $('lottoPanel').addEventListener('click', (e) => this.panelClick(e));
        $('lottoPanel').addEventListener('change', (e) => { if (e.target.id === 'lottoStatus') { this.status = e.target.value; this.render(); } if (e.target.id === 'lottoGame') { this.gameFilter = e.target.value; this.render(); } });
        this.tab = 'bets';
        $('lottoFrom').value = manilaToday().slice(0, 8) + '01'; $('lottoTo').value = '';
        $('lottoRangeReset').onclick = () => { $('lottoFrom').value = ''; $('lottoTo').value = ''; this.render(); this.refresh(); };
        ['lottoFrom', 'lottoTo'].forEach((id) => $(id).addEventListener('change', () => { this.render(); this.refresh(); }));
        this.render();
    },

    // ---- data ----
    async refresh() {
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_lotto', from: document.getElementById('lottoFrom')?.value || undefined });
            if (res?.status === 'success') {
                this.bets = res.bets || []; this.results = res.results || []; this.today = res.today || manilaToday();
                this.render();
                this.autoRecord();
                // After the 9 PM draw, quietly try to pull anything still missing
                if (this.missingDraws().length && !this._autoTried) { this._autoTried = true; this.fetchNow(true); }
            } else this.say(res?.message || 'Could not load Lotto.');
        } catch { this.say('You are offline. Showing what was loaded last.'); }
    },
    async claimBet(id, claimed) {
        try { const r = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'claim_lotto_bet', id, claimed }); if (r?.status !== 'success') { this.say(r?.message || 'Could not update.'); return; } }
        catch { this.say('You are offline.'); return; }
        const b = this.bets.find((x) => x.Bet_ID === id); if (b) b.Claimed_At = claimed ? new Date().toISOString() : null;
        this.render();
    },
    // Loaded in the background at start-up so winning tickets reach the bell before the Lotto tab is opened
    refreshQuiet() {
        if (Date.now() - (this._qt || 0) < 60000) return;
        this._qt = Date.now();
        API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_lotto' }).then((res) => {
            if (res?.status === 'success') { this.bets = res.bets || []; this.results = res.results || []; this.today = res.today || manilaToday(); this.render(); }
        }).catch(() => {});
    },
    bellHtml() {
        const w = this.winAlerts();
        if (!w.length) return '';
        const rows = w.map(({ bet, ev }) => `<li class="py-2.5 flex items-center gap-3"><span class="w-9 h-9 shrink-0 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center"><i class="fas fa-ticket"></i></span><button type="button" data-open-lotto class="flex-1 min-w-0 text-left"><span class="block text-sm font-semibold text-slate-800 truncate">${esc((GAMES[bet.Game] || { name: bet.Game }).name)}</span><span class="block text-[11px] text-slate-500">${fmtShort(bet.Draw_Date)} · ${ev.k === 6 ? 'JACKPOT! ' : ''}${ev.wins} winning set${ev.wins > 1 ? 's' : ''} (${ev.wonSets.map((i) => 'L' + (i + 1) + ': ' + ev.per[i].length).join(', ')})</span></button><button type="button" data-lotto-claim="${esc(bet.Bet_ID)}" class="shrink-0 text-[11px] font-bold text-emerald-700 border border-emerald-200 rounded-lg px-2 py-1">Mark claimed</button></li>`).join('');
        return `<p class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-2">Lotto wins to claim · ${this.winCount()}</p><ul class="divide-y divide-slate-100">${rows}</ul>`;
    },
    resultFor(game, date) { return this.results.find((r) => r.Game === game && r.Draw_Date === date); },
    // Past draws that have a bet but no result yet
    missingDraws() {
        const out = new Map();
        this.bets.forEach((b) => { if (b.Draw_Date <= this.today && !this.resultFor(b.Game, b.Draw_Date)) out.set(b.Game + b.Draw_Date, b); });
        return [...out.values()];
    },
    async fetchNow(quiet) {
        if (this.busy) return;
        this.busy = true;
        const btn = this.tab === 'draws' ? document.getElementById('lottoActBtn') : null;
        if (btn && !quiet) btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1"></i>Fetching…';
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'fetch_lotto_results', ...(quiet ? { days: 5 } : { from: document.getElementById('lottoFrom').value, to: document.getElementById('lottoTo').value }) });
            if (res?.status === 'error' && !quiet) this.say(res.message);
            if (res?.status === 'success') {
                const g = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_lotto', from: document.getElementById('lottoFrom')?.value || undefined });
                if (g?.status === 'success') { this.bets = g.bets; this.results = g.results; this.today = g.today; }
                const still = this.missingDraws().length;
                if (!quiet || res.added || res.updated) this.say((res.added || res.updated) ? `${res.added ? `Got ${res.added} new result${res.added > 1 ? 's' : ''}` : ''}${res.added && res.updated ? ', ' : ''}${res.updated ? `${res.updated} updated with pot or winners` : ''}.` : (res.error ? `Could not get results (${res.error}). You can enter results by hand.` : 'Nothing new. Those draws are already saved, or not posted yet (about 9 PM).'), res.added && !still);
            } else if (!quiet) this.say(res?.message || 'Fetch failed.');
        } catch { if (!quiet) this.say('You are offline.'); }
        this.busy = false;
        this.render();
        this.autoRecord();
    },
    say(text, good) {
        const el = document.getElementById('lottoMsg'); if (!el) return;
        el.textContent = text; el.classList.remove('hidden');
        el.className = `text-xs rounded-xl px-3 py-2 border ${good ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`;
        clearTimeout(this._mt); this._mt = setTimeout(() => el.classList.add('hidden'), 7000);
    },

    // ---- matching ----
    lines(bet) { return String(bet.Numbers || '').split('|').map(nums).filter((l) => l.length); },
    evaluate(bet) {
        const lines = this.lines(bet);
        const r = this.resultFor(bet.Game, bet.Draw_Date);
        if (!r) return { state: bet.Draw_Date > this.today ? 'upcoming' : 'waiting', hits: [], lines, per: lines.map(() => []) };
        const win = new Set(nums(r.Numbers));
        const per = lines.map((l) => l.filter((n) => win.has(n)));
        const k = Math.max(0, ...per.map((h) => h.length));
        const wonSets = per.map((h, i) => (h.length >= 3 ? i : -1)).filter((i) => i >= 0); // each set of 6 is its own chance to win
        return { state: wonSets.length ? 'won' : 'lost', per, lines, k, result: r, wonSets, wins: wonSets.length };
    },
    // What a ticket won: the fixed part (3 matches, ₱20 a set) and how many sets pay a shared prize
    prizeInfo(ev) {
        const fixed = ev.wonSets.filter((i) => ev.per[i].length === 3).length;
        return { fixedSets: fixed, sharedSets: ev.wonSets.length - fixed, fixed: fixed * FIXED_3 };
    },
    // Tickets that only won the fixed prize are booked as Income by themselves (once); the rest wait for the amount
    async autoRecord() {
        if (this._rec) return; this._rec = true;
        try {
            let n = 0, sum = 0;
            for (const b of this.bets) {
                if (b.Prize != null || this._tried?.has(b.Bet_ID)) continue;
                const ev = this.evaluate(b); if (ev.state !== 'won') continue;
                const pi = this.prizeInfo(ev); if (pi.sharedSets) continue;
                (this._tried ||= new Set()).add(b.Bet_ID);
                const r = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'record_lotto_prize', id: b.Bet_ID, amount: pi.fixed }).catch(() => null);
                if (r?.status === 'success') { b.Prize = pi.fixed; n++; sum += pi.fixed; }
            }
            if (n) {
                this.render();
                window.Toast?.show(`Lotto winnings ${peso(sum)} recorded as Income.`, { kind: 'success', key: 'lotto-prize' });
                window.FinanceManager?.refreshLedger?.();
            }
        } finally { this._rec = false; }
    },
    async savePrize(id, amount) {
        const r = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'record_lotto_prize', id, amount }).catch(() => null);
        if (r?.status !== 'success') { window.Toast?.show(r?.message || 'Could not record the prize.', { kind: 'error' }); return false; }
        const b = this.bets.find((x) => x.Bet_ID === id); if (b) b.Prize = r.prize;
        this.prizeFor = null; this.render();
        window.Toast?.show(r.prize > 0 ? `Recorded ${peso(r.prize)} as Income.` : 'Removed from Income.', { kind: 'success', key: 'lotto-prize' });
        window.FinanceManager?.refreshLedger?.();
        return true;
    },
    prizeHtml(b, e) {
        const pi = this.prizeInfo(e), open = this.prizeFor === b.Bet_ID;
        if (open) return `<div class="mt-1.5 flex items-start gap-2"><input data-prize-in data-num="calc" inputmode="decimal" data-fl="Prize received (₱)" data-msg="Enter the prize you received." value="${b.Prize > 0 ? b.Prize : (pi.fixed || '')}" class="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 text-sm outline-none"><button type="button" data-act="prizesave" data-id="${esc(b.Bet_ID)}" class="h-10 px-3 rounded-xl bg-emerald-600 text-white text-xs font-bold">Save</button><button type="button" data-act="prizecancel" data-fk-skip class="h-10 px-2 text-xs font-semibold text-slate-500">Cancel</button></div>`;
        if (b.Prize > 0) return `<p class="text-xs text-slate-600 mt-1.5"><i class="fas fa-check text-emerald-600 mr-1"></i>${peso(b.Prize)} recorded as Income · <button type="button" data-act="prize" data-id="${esc(b.Bet_ID)}" class="font-semibold text-blue-700">Change</button> · <button type="button" data-act="prizeundo" data-id="${esc(b.Bet_ID)}" class="font-semibold text-slate-500">Remove</button></p>`;
        if (pi.sharedSets) return `<p class="text-xs text-amber-700 mt-1.5">${pi.sharedSets} set${pi.sharedSets > 1 ? 's' : ''} won a shared prize${pi.fixed ? ` (plus ${peso(pi.fixed)} fixed)` : ''}. Type the amount you received. <button type="button" data-act="prize" data-id="${esc(b.Bet_ID)}" class="font-bold text-emerald-700">Record prize</button></p>`;
        return `<p class="text-xs text-slate-500 mt-1.5">Not recorded as Income. <button type="button" data-act="prize" data-id="${esc(b.Bet_ID)}" class="font-semibold text-emerald-700">Record ${peso(pi.fixed)}</button></p>`;
    },
    tierLabel(ev) {
        const sets = ev.wonSets.map((i) => `Line ${i + 1} (${ev.per[i].length})`).join(', ');
        let t = `${ev.wins} winning set${ev.wins > 1 ? 's' : ''}: ${sets}.`;
        if (ev.k === 6) {
            const w = ev.result.Winners, j = ev.result.Jackpot;
            t = `JACKPOT! ${j ? (w ? `Share about ${peso(j / w)} (${w} winner${w > 1 ? 's' : ''}). ` : `${peso(j)}, split if more winners. `) : ''}` + t;
        } else t += ev.wonSets.some((i) => ev.per[i].length > 3) ? ' Claim the prize for each set at a PCSO outlet.' : ` Fixed ${peso(FIXED_3)} a set.`;
        return t;
    },
    // ---- render ----
    ball(n, cls) { return `<span class="inline-flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-bold ${cls}">${String(n).padStart(2, '0')}</span>`; },
    render() {
        const list = document.getElementById('lottoList'); if (!list) return;
        const bets = this.tab === 'bets';
        document.getElementById('lottoViewText').textContent = bets ? 'My bets' : 'Draw results';
        const act = document.getElementById('lottoActBtn');
        if (act && !this.busy) act.innerHTML = bets ? '<i class="fas fa-plus mr-1"></i>Add bet' : '<i class="fas fa-rotate mr-1"></i>Fetch results';
        const evs = this.bets.map((b) => [b, this.evaluate(b)]);
        list.innerHTML = this.tab === 'bets' ? this.betsHtml(evs) : this.drawsHtml();
        window.FinanceManager?.renderUpcoming?.();
    },
    // Winning tickets not yet marked claimed (shown in the header bell)
    winAlerts() {
        return this.bets.map((b) => ({ bet: b, ev: this.evaluate(b) })).filter((x) => x.ev.state === 'won' && !x.bet.Claimed_At);
    },
    winCount() { return this.winAlerts().reduce((n, x) => n + x.ev.wins, 0); },
    nextDrawsText() {
        const out = [];
        ORDER.forEach((k) => { let d = this.today; for (let i = 0; i < 8 && !GAMES[k].days.includes(wd(d)); i++) d = addDays(d, 1); out.push([d, GAMES[k].short]); });
        const first = out.sort((a, b) => a[0].localeCompare(b[0]))[0][0];
        return `Next draw ${first === this.today ? 'today 9 PM' : fmtDate(first)}: ${out.filter((o) => o[0] === first).map((o) => o[1]).join(', ')}`;
    },
    inRange(d) {
        const from = document.getElementById('lottoFrom')?.value || '', to = document.getElementById('lottoTo')?.value || '';
        return (!from || d >= from) && (!to || d <= to);
    },
    // one row: status (bets only) and game, as compact menus
    filterBar(kind) {
        const sel = (id, label, opts, cur) => `<select id="${id}" aria-label="${label}" class="flex-1 min-w-0 h-8 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg px-2 bg-white">${opts.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
        const status = kind === 'bets' ? sel('lottoStatus', 'Status', [['all', 'All tickets'], ['won', 'Won'], ['lost', 'Lost'], ['pending', 'For draw']], this.status) : '';
        const games = sel('lottoGame', 'Game', [['all', 'All games'], ...ORDER.map((k) => [k, GAMES[k].name])], this.gameFilter);
        return `<div class="flex gap-2">${status}${games}</div>`;
    },
    betsHtml(all) {
        if (!all.length) return `<p class="text-center text-sm text-slate-400 py-6">No bets yet. Record your numbers or scan your ticket.</p><p class="text-[11px] text-slate-400 text-center">${esc(this.nextDrawsText())}</p>`;
        const stat = { won: (e) => e.state === 'won', lost: (e) => e.state === 'lost', pending: (e) => e.state === 'upcoming' || e.state === 'waiting' };
        const evs = all.filter(([b, e]) => this.inRange(b.Draw_Date) && (this.gameFilter === 'all' || b.Game === this.gameFilter) && (this.status === 'all' || stat[this.status](e)));
        evs.sort((x, y) => y[0].Draw_Date.localeCompare(x[0].Draw_Date));
        const sets = evs.reduce((n, [, e]) => n + e.lines.length, 0), winSets = evs.reduce((n, [, e]) => n + (e.wins || 0), 0);
        const head = this.filterBar('bets') + `<p class="text-[11px] text-slate-500">${evs.length} ticket${evs.length === 1 ? '' : 's'} · ${sets} set${sets === 1 ? '' : 's'} · <span class="${winSets ? 'font-bold text-emerald-700' : ''}">${winSets} winning set${winSets === 1 ? '' : 's'}</span></p>`;
        if (!evs.length) return head + '<p class="text-center text-sm text-slate-400 py-6">No tickets match these filters.</p>';
        return head + evs.map(([b, e]) => {
            const g = GAMES[b.Game] || { name: b.Game };
            const win = e.result ? new Set(nums(e.result.Numbers)) : null;
            const balls = e.lines.map((l, li) => `<div class="flex flex-wrap items-center gap-1">${e.lines.length > 1 ? `<span class="w-12 text-[10px] font-semibold ${win && e.per[li].length >= 3 ? 'text-emerald-600' : 'text-slate-400'}">Line ${li + 1}${win ? ' · ' + e.per[li].length : ''}</span>` : ''}${l.map((n) => this.ball(n, win ? (win.has(n) ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400') : 'bg-rose-100 text-rose-700')).join('')}</div>`).join('');
            const badge = { upcoming: ['Upcoming', 'bg-blue-50 text-blue-700'], waiting: ['Result pending', 'bg-amber-50 text-amber-700'], won: [`${b.Claimed_At ? 'CLAIMED · ' : ''}${e.wins} winning set${e.wins > 1 ? 's' : ''}`, b.Claimed_At ? 'bg-slate-100 text-slate-500' : 'bg-emerald-100 text-emerald-700'], lost: [e.k ? `${e.k} matched` : 'No match', 'bg-slate-100 text-slate-500'] }[e.state];
            return `<div class="bg-white border ${e.state === 'won' ? 'border-emerald-300' : 'border-slate-200'} rounded-2xl p-2.5 shadow-sm">
                <div class="flex justify-between items-start gap-2"><div class="min-w-0"><p class="text-sm font-bold text-slate-800 truncate">${esc(g.name)}</p><p class="text-[11px] text-slate-500">${fmtDate(b.Draw_Date)}${e.lines.length > 1 ? ' · ' + e.lines.length + ' lines' : ''}${b.Note ? ' · ' + esc(b.Note) : ''}</p></div><span class="shrink-0 text-[11px] font-bold rounded-full px-2 py-1 ${badge[1]}">${badge[0]}</span></div>
                <div class="space-y-1 mt-1.5">${balls}</div>
                ${e.state === 'won' ? `<p class="text-xs font-semibold text-emerald-700 mt-1.5">${esc(this.tierLabel(e))}</p>${this.prizeHtml(b, e)}` : ''}
                <div class="flex gap-3 mt-1.5 text-[11px] font-semibold">
                    ${e.state === 'waiting' ? `<button type="button" data-act="enter" data-game="${esc(b.Game)}" data-date="${esc(b.Draw_Date)}" class="text-red-700">Enter result</button>` : ''}
                    ${e.state === 'won' ? `<button type="button" data-act="claim" data-id="${esc(b.Bet_ID)}" data-claimed="${b.Claimed_At ? '0' : '1'}" class="${b.Claimed_At ? 'text-slate-500' : 'text-emerald-700'}">${b.Claimed_At ? 'Undo claimed' : 'Mark as claimed'}</button>` : ''}
                    <button type="button" data-act="edit" data-id="${esc(b.Bet_ID)}" class="text-blue-700">Edit</button>
                    <button type="button" data-act="del" data-id="${esc(b.Bet_ID)}" class="text-slate-400">Delete</button>
                </div></div>`;
        }).join('');
    },
    drawsHtml() {
        const inRange = (d) => this.inRange(d);
        const okGame = (g) => this.gameFilter === 'all' || g === this.gameFilter;
        const rows = this.results.filter((r) => inRange(r.Draw_Date) && okGame(r.Game)).map((r) => ({ r, game: r.Game, date: r.Draw_Date }));
        // past draws I have a bet on but no result for
        this.missingDraws().forEach((b) => { if (inRange(b.Draw_Date) && okGame(b.Game) && !rows.some((x) => x.game === b.Game && x.date === b.Draw_Date)) rows.push({ r: null, game: b.Game, date: b.Draw_Date }); });
        rows.sort((a, b) => b.date.localeCompare(a.date) || ORDER.indexOf(a.game) - ORDER.indexOf(b.game));
        const head = this.filterBar('draws');
        if (!rows.length) return head + '<p class="text-center text-sm text-slate-400 py-6">No draws in this range. Change the dates above, or tap “Fetch results”.</p>';
        const mineFor = (g, d) => new Set(this.bets.filter((b) => b.Game === g && b.Draw_Date === d).flatMap((b) => this.lines(b).flat()));
        const list = rows.map(({ r, game, date }) => {
            const g = GAMES[game] || { name: game, short: game };
            if (!r) return `<div class="px-3 py-2 flex justify-between items-center gap-2"><div class="text-xs"><span class="font-bold text-slate-800">${esc(g.short)}</span> <span class="text-slate-500">${fmtShort(date)}</span></div><button type="button" data-act="enter" data-game="${esc(game)}" data-date="${esc(date)}" class="text-[11px] font-semibold text-red-700">Enter result</button></div>`;
            const mine = mineFor(game, date);
            const info = [r.Jackpot ? 'Pot ' + peso(r.Jackpot) : '', r.Winners != null ? r.Winners + (r.Winners === 1 ? ' winner' : ' winners') : '', r.Source === 'manual' ? 'typed' : ''].filter(Boolean).join(' · ');
            return `<div class="px-3 py-2"><div class="flex justify-between items-baseline gap-2 text-xs"><span class="min-w-0"><span class="font-bold text-slate-800">${esc(g.short)}</span> <span class="text-slate-500">${fmtShort(date)}</span></span><span class="text-slate-500 text-right">${esc(info)}</span></div><div class="flex flex-wrap gap-1 mt-1">${nums(r.Numbers).map((n) => this.ball(n, mine.has(n) ? 'bg-emerald-500 text-white' : 'bg-rose-100 text-rose-700')).join('')}<button type="button" data-act="delres" data-game="${esc(game)}" data-date="${esc(date)}" class="ml-auto self-center text-slate-300 hover:text-red-500 px-2 py-1" aria-label="Delete this result"><i class="fas fa-trash-can text-xs"></i></button></div></div>`;
        }).join('');
        return head + `<p class="text-[11px] text-slate-500">${rows.length} draw${rows.length === 1 ? '' : 's'}</p><div class="bg-white border border-slate-200 rounded-2xl shadow-sm divide-y divide-slate-100">${list}</div>`;
    },
    panelClick(e) {
        const gf = e.target.closest('[data-game-filter]');
        if (gf) { this.gameFilter = gf.dataset.gameFilter; this.render(); return; }
        const sf = e.target.closest('[data-status-filter]');
        if (sf) { this.status = sf.dataset.statusFilter; this.render(); return; }
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'enter') this.openResult(b.dataset.game, b.dataset.date);
        if (b.dataset.act === 'add') this.openBet();
        if (b.dataset.act === 'prize') { this.prizeFor = b.dataset.id; this.render(); document.querySelector('#lottoList [data-prize-in]')?.focus({ preventScroll: true }); return; }
        if (b.dataset.act === 'prizecancel') { this.prizeFor = null; this.render(); return; }
        if (b.dataset.act === 'prizeundo') { this.savePrize(b.dataset.id, 0); return; }
        if (b.dataset.act === 'prizesave') {
            const inp = document.querySelector('#lottoList [data-prize-in]'); if (!inp) return;
            if (!window.FormKit.validate(inp.closest('div'))) return;
            window.FormKit.calc(inp);
            const v = Number(String(inp.value).replace(/,/g, ''));
            if (!(v > 0)) { window.FormKit.setError(inp, 'Enter the prize you received.'); return; }
            this.savePrize(b.dataset.id, v); return;
        }
        if (b.dataset.act === 'claim') this.claimBet(b.dataset.id, b.dataset.claimed === '1');
        if (b.dataset.act === 'edit') this.openBet(b.dataset.id);
        if (b.dataset.act === 'del') this.delBet(b.dataset.id);
        if (b.dataset.act === 'delres') this.delResult(b.dataset.game, b.dataset.date);
    },

    // ---- forms ----
    boxes(host) {
        if (host === 'lottoBetInputs') { document.getElementById(host).innerHTML = ''; this.addLine(); }
        else document.getElementById(host).innerHTML = this.boxHtml();
    },
    boxHtml() { return Array.from({ length: 6 }, () => `<input type="text" inputmode="numeric" maxlength="2" data-n class="w-full text-center border border-slate-300 rounded-lg py-2.5 text-sm font-bold text-slate-800" aria-label="Number">`).join(''); },
    addLine(arr) {
        const row = document.createElement('div');
        row.className = 'lotto-line flex items-center gap-1.5';
        row.innerHTML = `<div class="grid grid-cols-6 gap-1.5 flex-1">${this.boxHtml()}</div><button type="button" data-rm class="w-8 text-slate-400 text-lg" aria-label="Remove line">&times;</button>`;
        document.getElementById('lottoBetInputs').appendChild(row);
        if (arr) row.querySelectorAll('[data-n]').forEach((x, i) => { x.value = arr[i] ? String(arr[i]).padStart(2, '0') : ''; });
        this.syncLines();
    },
    syncLines() { const rows = document.querySelectorAll('#lottoBetInputs .lotto-line'); rows.forEach((r) => r.querySelector('[data-rm]').classList.toggle('invisible', rows.length < 2)); },
    numInput(e) {
        const i = e.target; if (!i.matches?.('[data-n]')) return;
        i.value = i.value.replace(/\D/g, '').slice(0, 2);
        const all = [...i.parentElement.querySelectorAll('[data-n]')];
        if (i.value.length === 2) all[all.indexOf(i) + 1]?.focus();
    },
    readBoxes(host) { return [...document.querySelectorAll(`#${host} [data-n]`)].map((x) => parseInt(x.value, 10)); },
    readLines() { return [...document.querySelectorAll('#lottoBetInputs .lotto-line')].map((r) => [...r.querySelectorAll('[data-n]')].map((x) => parseInt(x.value, 10))); },
    fillBoxes(host, arr) { document.querySelectorAll(`#${host} [data-n]`).forEach((x, i) => { x.value = arr?.[i] ? String(arr[i]).padStart(2, '0') : ''; }); },
    show(id) { const m = document.getElementById(id); m.classList.remove('hidden'); m.classList.add('flex'); },
    close(id) { const m = document.getElementById(id); m.classList.add('hidden'); m.classList.remove('flex'); },
    fillBetDates(sel) {
        const f = document.getElementById('lottoBetForm'), g = GAMES[f.elements.game.value];
        let want = sel;
        if (!want) { want = this.today; for (let i = 0; i < 8 && !g.days.includes(wd(want)); i++) want = addDays(want, 1); }
        f.elements.date.value = want;
        this.drawDaysHint();
    },
    drawDaysHint() {
        const f = document.getElementById('lottoBetForm'), g = GAMES[f.elements.game.value], el = document.getElementById('lottoDrawDays');
        const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        el.textContent = `${g.short} draws on ${g.days.map((d) => names[d]).join(', ')}`;
    },
    openBet(id) {
        const f = document.getElementById('lottoBetForm'), bet = id ? this.bets.find((b) => b.Bet_ID === id) : null;
        this.editId = bet ? bet.Bet_ID : null;
        document.getElementById('lottoBetTitle').textContent = bet ? 'Edit bet' : 'Add bet';
        document.getElementById('lottoSaveAgain').classList.toggle('hidden', !!bet);
        this.boxes('lottoBetInputs');
        if (bet) { f.elements.game.value = bet.Game; this.fillBetDates(bet.Draw_Date); document.getElementById('lottoBetInputs').innerHTML = ''; this.lines(bet).forEach((l) => this.addLine(l)); f.elements.note.value = bet.Note || ''; }
        else { f.elements.game.value = this._lastGame || 'super'; this.fillBetDates(); f.elements.note.value = ''; }
        document.getElementById('lottoBetErr').classList.add('hidden');
        document.getElementById('lottoScanMsg').classList.add('hidden');
        document.getElementById('lottoScanBox').classList.toggle('hidden', !!bet);
        this.show('lottoBetModal');
    },
    async scanTicket(file) {
        const msg = document.getElementById('lottoScanMsg'), lab = document.getElementById('lottoScanLabel');
        const show = (t, bad) => { msg.textContent = t; msg.className = `text-xs mt-1.5 ${bad ? 'text-amber-700' : 'text-slate-500'}`; };
        lab.textContent = 'Reading ticket…'; show('The first scan downloads the reader (a few MB).');
        try {
            const { TicketScan } = await import('./lotto-scan.js');
            const r = await TicketScan.scan(file, { onProgress: (t) => show(t) });
            const f = document.getElementById('lottoBetForm'), notes = [];
            if (!r.lines.length) { show('No numbers found. Retake the photo flat, in good light, with the numbers filling the frame.', true); return; }
            if (r.game) { f.elements.game.value = r.game; }
            else if (r.candidates && r.candidates.length) notes.push(`Confirm the game (could be ${r.candidates.map((k) => GAMES[k].short).join(', ')}).`);
            else notes.push('Choose the game; it is not readable from the photo.');
            if (r.date) f.elements.date.value = r.date; else { notes.push('Check the draw date.'); }
            document.getElementById('lottoBetInputs').innerHTML = '';
            r.lines.forEach((l) => this.addLine(l.numbers || []));
            this.drawDaysHint();
            const unread = r.lines.filter((l) => !l.numbers).length;
            if (unread) notes.push(`${unread} line${unread > 1 ? 's' : ''} could not be read. Fill them in.`);
            notes.push('Check the numbers against your ticket, then save.');
            show(`Found ${r.lines.length} line${r.lines.length > 1 ? 's' : ''}. ${notes.join(' ')}`, unread || !r.game || !r.date);
        } catch (e) { show(String(e.message || 'Could not read the ticket.') + ' You can still type the numbers.', true); }
        finally { lab.textContent = 'Scan ticket'; }
    },
    check(arr, max) {
        if (arr.some((n) => !Number.isInteger(n))) return 'Fill in all 6 numbers.';
        if (arr.some((n) => n < 1 || n > max)) return `Numbers must be from 1 to ${max}.`;
        if (new Set(arr).size !== 6) return 'The 6 numbers must be different.';
        return null;
    },
    async saveBet(again) {
        const f = document.getElementById('lottoBetForm'), err = document.getElementById('lottoBetErr');
        const game = f.elements.game.value, lines = this.readLines();
        const bad = lines.map((l, i) => { const m = this.check(l, GAMES[game].max); return m ? (lines.length > 1 ? `Line ${i + 1}: ${m}` : m) : null; }).find(Boolean);
        const dv = f.elements.date.value;
        const dateBad = !/^\d{4}-\d{2}-\d{2}$/.test(dv) ? 'Pick the draw date.' : (!GAMES[game].days.includes(wd(dv)) ? `${GAMES[game].short} has no draw on that day. ${document.getElementById('lottoDrawDays').textContent}.` : null);
        if (bad || dateBad) { err.textContent = bad || dateBad; err.classList.remove('hidden'); return; }
        const bet = { id: this.editId || undefined, clientId: this.editId ? undefined : (crypto.randomUUID ? crypto.randomUUID() : undefined), game, drawDate: f.elements.date.value, lines, note: f.elements.note.value.trim() };
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_lotto_bet', bet });
            if (res?.status !== 'success') { err.textContent = res?.message || 'Could not save.'; err.classList.remove('hidden'); return; }
        } catch { err.textContent = 'You are offline. Try again when connected.'; err.classList.remove('hidden'); return; }
        this._lastGame = game;
        if (again) { this.editId = null; this.boxes('lottoBetInputs'); document.querySelector('#lottoBetInputs [data-n]')?.focus(); } else this.close('lottoBetModal');
        await this.refresh();
    },
    async delBet(id) {
        if (!confirm('Delete this bet?')) return;
        try { await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_lotto_bet', id }); } catch { this.say('You are offline.'); return; }
        await this.refresh();
    },
    async delResult(game, date) {
        if (!confirm('Delete this draw result? Fetching again can bring an official one back.')) return;
        try { const r = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_lotto_result', game, date }); if (r?.status !== 'success') { this.say(r?.message || 'Could not delete.'); return; } }
        catch { this.say('You are offline.'); return; }
        this.results = this.results.filter((x) => !(x.Game === game && x.Draw_Date === date));
        this.render();
    },
    openResult(game, date) {
        this._res = { game, date };
        document.getElementById('lottoResultWho').textContent = `${GAMES[game].name} · ${fmtDate(date)}`;
        this.boxes('lottoResultInputs');
        document.getElementById('lottoResultForm').elements.jackpot.value = '';
        document.getElementById('lottoResultErr').classList.add('hidden');
        this.show('lottoResultModal');
    },
    async saveResult() {
        const { game, date } = this._res, err = document.getElementById('lottoResultErr');
        const arr = this.readBoxes('lottoResultInputs'), bad = this.check(arr, GAMES[game].max);
        if (bad) { err.textContent = bad; err.classList.remove('hidden'); return; }
        const jackpot = Number(document.getElementById('lottoResultForm').elements.jackpot.value) || undefined;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_lotto_result', result: { game, drawDate: date, numbers: arr, jackpot } });
            if (res?.status !== 'success') { err.textContent = res?.message || 'Could not save.'; err.classList.remove('hidden'); return; }
        } catch { err.textContent = 'You are offline.'; err.classList.remove('hidden'); return; }
        this.close('lottoResultModal');
        await this.refresh();
    }
};
window.LottoManager = LottoManager;
