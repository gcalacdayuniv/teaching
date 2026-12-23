import { CONFIG, API } from './globals.js';
import { esc, peso } from './format.js';
const r2 = (n) => Math.round(n * 100) / 100;
// Same month maths as the Worker: the nth monthly date after `start`, clamped to the month's last day
function monthlyDate(start, n) {
    const [y, m, d] = start.split('-').map(Number);
    const total = (m - 1) + n;
    const ty = y + Math.floor(total / 12), tm = total % 12;
    const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
    return new Date(Date.UTC(ty, tm, Math.min(d, last))).toISOString().slice(0, 10);
}
const KIND = {
    Loan: { title: 'Loans I owe', add: 'Loan I owe', more: 'Borrow more', moreHist: 'Borrowed more', verb: 'Pay', past: 'Paid', icon: 'fa-hand-holding-dollar', tone: 'text-rose-600', bar: 'bg-rose-500', cash: -1 },
    Receivable: { title: 'Credit I gave', add: 'Credit I gave', more: 'Lend more', moreHist: 'Lent more', verb: 'Collect', past: 'Collected', icon: 'fa-hand-holding-heart', tone: 'text-emerald-600', bar: 'bg-emerald-500', cash: 1 }
};

// Balance sheet: loans you owe and credit you gave out, with their payments. Cash on the Net card is
// Net Income plus these money movements; they never change Net Income itself.
export const FinanceBalance = {
    balance: { items: [], payments: [] },
    balanceLoaded: false,
    _balEdit: null,
    _balOpenPay: null,
    _balMode: 'Pay',
    _balOpenHist: new Set(),
    _balTab: 'Loan',

    async loadBalance() {
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'get_balance' });
            if (res.status === 'success') {
                this.balance = { items: res.items || [], payments: res.payments || [] };
                this.balanceLoaded = true;
            }
        } catch (e) { /* offline: keep what we have */ }
        this.updateCashLine();
        this.renderUpcoming?.();
        if (this._balVisible()) this.renderBalance();
    },

    // Loans and credit that are overdue or due within `days` days, soonest first
    balanceAlerts(today, days = 7) {
        const [y, m, d] = today.split('-').map(Number);
        const horizon = new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
        return this.balance.items
            .filter(i => this.dueOf(i) && this.dueOf(i) <= horizon && this.remainingOf(i) > 0)
            .sort((a, b) => this.dueOf(a).localeCompare(this.dueOf(b)));
    },

    // Payments/collections reduce the balance; "more borrowed/lent" lines (Kind 'Add') raise it on the same entry.
    paidOf(id) { return r2(this.balance.payments.filter(p => p.Item_ID === id && p.Kind !== 'Add').reduce((a, p) => a + Number(p.Amount), 0)); },
    addedOf(id) { return r2(this.balance.payments.filter(p => p.Item_ID === id && p.Kind === 'Add').reduce((a, p) => a + Number(p.Amount), 0)); },
    totalOf(item) { return r2(Number(item.Principal) + this.addedOf(item.Item_ID)); },
    remainingOf(item) { return Math.max(0, r2(this.totalOf(item) - this.paidOf(item.Item_ID))); },

    // Installment plan state: which installment is next, its amount and date (null when the entry has no plan or is settled)
    planOf(i) {
        const n = Number(i.Inst_Count);
        if (!n || !i.Inst_First) return null;
        const each = r2(this.totalOf(i) / n);
        const done = Math.min(n, Math.floor((this.paidOf(i.Item_ID) + 0.005) / each));
        if (done >= n || this.remainingOf(i) <= 0) return { n, each, done: n, next: null, date: null };
        const k = done + 1;
        return { n, each, done, next: k, date: monthlyDate(i.Inst_First, k - 1), amount: k === n ? this.remainingOf(i) : each };
    },
    // The date that matters for alerts: the next installment, else the plain due date
    dueOf(i) { const p = this.planOf(i); return p ? p.date : (i.Due_Date || null); },

    balanceTotals() {
        const today = this.manilaToday();
        const t = { owe: 0, owed: 0, overdue: 0 };
        this.balance.items.forEach(i => {
            const left = this.remainingOf(i);
            if (i.Kind === 'Loan') t.owe += left; else t.owed += left;
            if (left > 0 && this.dueOf(i) && this.dueOf(i) < today) t.overdue++;
        });
        t.owe = r2(t.owe); t.owed = r2(t.owed);
        return t;
    },

    // Cash movement caused by loans and credit inside the date range the ledger is showing
    cashDelta(inRange = () => true) {
        let d = 0;
        const items = new Map(this.balance.items.map(i => [i.Item_ID, i]));
        this.balance.items.forEach(i => { if (inRange(i.Start_Date)) d += (i.Kind === 'Loan' ? 1 : -1) * Number(i.Principal); });
        this.balance.payments.forEach(p => {
            const it = items.get(p.Item_ID);
            if (it && inRange(p.Date)) d += ((it.Kind === 'Loan' ? -1 : 1) * (p.Kind === 'Add' ? -1 : 1)) * Number(p.Amount);
        });
        return r2(d);
    },

    updateCashLine() {
        const el = document.getElementById('finCashLine');
        if (!el) return;
        const has = this.balance.items.length > 0;
        const net = this._lastNet || 0;
        const cash = net + this.cashDelta(this._dateFilter || (() => true));
        el.innerHTML = has
            ? `<span class="font-semibold">Cash ${cash < 0 ? '-' : ''}${peso(Math.abs(cash))}</span><span class="opacity-60 mx-1">·</span><span>Balance sheet</span><i class="fas fa-chevron-right text-[9px] ml-1"></i>`
            : `<i class="fas fa-scale-balanced mr-1"></i><span>Balance sheet</span><i class="fas fa-chevron-right text-[9px] ml-1"></i>`;
    },

    initBalance() {
        if (document.getElementById('financeBalanceModal')) return;
        document.getElementById('main-view').insertAdjacentHTML('beforeend', `
            <div id="financeBalanceModal" class="hidden fixed inset-0 bg-white z-[110] flex">
                <div class="bg-white w-full h-full overflow-hidden flex flex-col">
                    <div class="bg-white border-b border-slate-100 p-3 sm:p-4 flex justify-between items-center shrink-0">
                        <div class="flex items-center gap-2 min-w-0">
                            <button type="button" id="finBalBack" class="hidden text-slate-400 hover:text-slate-700 mr-1" aria-label="Back"><i class="fas fa-chevron-left"></i></button>
                            <h2 id="finBalTitle" class="text-slate-800 font-bold text-base truncate"><i class="fas fa-scale-balanced mr-2 text-blue-500"></i>Balance sheet</h2>
                        </div>
                        <button type="button" id="finBalClose" class="text-slate-400 hover:text-slate-700 shrink-0" aria-label="Close"><i class="fas fa-times text-lg"></i></button>
                    </div>
                    <div id="finBalMsg" class="hidden mx-4 mt-3 text-xs font-semibold rounded-xl px-3 py-2 bg-red-50 text-red-700"></div>
                    <div id="finBalList" class="p-3 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50 space-y-3"></div>
                    <form id="finBalForm" data-fk style="display:none" class="flex-col flex-1 overflow-hidden">
                        <div class="p-4 overflow-y-auto flex-1 custom-scrollbar bg-gray-50/50"><div class="max-w-xl mx-auto space-y-3">
                            <div class="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg" role="group" aria-label="Kind">
                                <button type="button" data-kind="Loan" class="finBalKind py-1.5 rounded-md text-[13px] font-bold">Loan I owe</button>
                                <button type="button" data-kind="Receivable" class="finBalKind py-1.5 rounded-md text-[13px] font-bold">Credit I gave</button>
                            </div>
                            <div id="finBalTxWrap" class="hidden"><label class="block text-xs font-semibold text-slate-600 mb-1">Link an expense <span class="text-slate-400 font-normal">(optional)</span></label>
                                <select id="finBalTx" class="fin-sel"><option value="">Not linked</option></select>
                                <p class="mt-1 text-[11px] text-slate-400">Pick an expense you haven't paid yet; it fills the amount, date and note.</p></div>
                            <div><label id="finBalPartyLbl" class="block text-xs font-semibold text-slate-600 mb-1">Lender</label>
                                <input id="finBalParty" list="finBalParties" required autocomplete="off" class="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500" placeholder="Name"><datalist id="finBalParties"></datalist>
                                <p id="finBalPartyHint" class="hidden mt-1 text-[11px] font-semibold text-blue-700 bg-blue-50 rounded-lg px-2 py-1"></p></div>
                            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Amount</label>
                                <input id="finBalAmount" type="text" data-num="calc" data-min="0.01" required class="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500" placeholder="0.00"></div>
                            <div class="grid grid-cols-2 gap-3">
                                <div><label class="block text-xs font-semibold text-slate-600 mb-1">Date</label><input id="finBalStart" type="date" required class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></div>
                                <div><label class="block text-xs font-semibold text-slate-600 mb-1">Due <span class="text-slate-400 font-normal">(optional)</span></label><input id="finBalDue" type="date" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></div>
                            </div>
                            <div class="grid grid-cols-2 gap-3">
                                <div><label class="block text-xs font-semibold text-slate-600 mb-1">Installments <span class="text-slate-400 font-normal">(optional)</span></label><input id="finBalInst" type="text" inputmode="numeric" data-num="int" data-min="2" placeholder="e.g. 12" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></div>
                                <div><label class="block text-xs font-semibold text-slate-600 mb-1">First due</label><input id="finBalFirst" type="date" class="w-full border border-slate-200 rounded-lg px-2 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500"></div>
                                <p id="finBalInstHint" class="col-span-2 text-[11px] text-slate-400 -mt-1">Monthly payments. The due date above is then the last installment.</p>
                            </div>
                            <div><label class="block text-xs font-semibold text-slate-600 mb-1">Note <span class="text-slate-400 font-normal">(optional)</span></label>
                                <input id="finBalNote" maxlength="300" class="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm bg-white outline-none focus:ring-2 focus:ring-blue-500" placeholder="What it was for"></div>
                        </div></div>
                        <div class="p-3 border-t border-slate-100 bg-white flex gap-2 shrink-0">
                            <button type="button" id="finBalCancel" class="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-600">Cancel</button>
                            <button type="submit" id="finBalSave" class="flex-1 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold">Save</button>
                        </div>
                    </form>
                </div>
            </div>`);

        const $ = (id) => document.getElementById(id);
        $('finBalClose').addEventListener('click', () => this.closeBalance());
        $('finBalBack').addEventListener('click', () => this.showBalanceList());
        $('finBalCancel').addEventListener('click', () => this.showBalanceList());
        $('financeBalanceModal').addEventListener('click', (e) => { if (e.target.id === 'financeBalanceModal') this.closeBalance(); });
        document.querySelectorAll('.finBalKind').forEach(b => b.addEventListener('click', () => this.setBalKind(b.dataset.kind)));
        $('finBalParty').addEventListener('input', () => this.updatePartyHint());
        $('finBalTx').addEventListener('change', () => this.pickLinkedExpense());
        $('finBalForm').addEventListener('submit', (e) => this.submitBalanceItem(e));
        $('finBalList').addEventListener('click', (e) => this.handleBalanceClick(e));
        $('finBalList').addEventListener('submit', (e) => this.submitBalancePayment(e));
        document.getElementById('finCashLine')?.addEventListener('click', (e) => { e.stopPropagation(); this.openBalance(); });
        this.updateCashLine();
        if (!this.balanceLoaded) this.loadBalance();
    },

    _balVisible() { const m = document.getElementById('financeBalanceModal'); return !!m && !m.classList.contains('hidden'); },

    openBalance() {
        this.initBalance();
        document.getElementById('financeBalanceModal').classList.remove('hidden');
        this.showBalanceList();
        this.loadBalance();
    },

    closeBalance() { document.getElementById('financeBalanceModal')?.classList.add('hidden'); },

    balMsg(text) {
        const el = document.getElementById('finBalMsg');
        if (!el) return;
        el.textContent = text || '';
        el.classList.toggle('hidden', !text);
    },

    showBalanceList() {
        this.balMsg('');
        document.getElementById('finBalList').style.display = '';
        document.getElementById('finBalForm').style.display = 'none';
        document.getElementById('finBalBack').classList.add('hidden');
        document.getElementById('finBalTitle').innerHTML = '<i class="fas fa-scale-balanced mr-2 text-blue-500"></i>Balance sheet';
        this.renderBalance();
    },

    setBalKind(kind) {
        this._balKind = kind;
        document.querySelectorAll('.finBalKind').forEach(b => {
            const on = b.dataset.kind === kind;
            b.className = 'finBalKind py-1.5 rounded-md text-[13px] font-bold ' + (on ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500');
            b.setAttribute('aria-pressed', String(on));
        });
        document.getElementById('finBalPartyLbl').textContent = kind === 'Loan' ? 'Lender (who you owe)' : 'Borrower (who owes you)';
        this.fillPartyList();
        this.updatePartyHint();
        this.fillTxList();
    },

    // Expenses that can be tagged as "something I owe": not already linked to another entry (the one being edited stays).
    linkableExpenses() {
        const taken = new Set(this.balance.items.filter(i => i.Tx_ID && i.Item_ID !== this._balEdit).map(i => i.Tx_ID));
        const idOf = (t) => t.ID || t.id || t.Entry_ID || t.Transaction_ID || t.Record_ID || t.transaction_id;
        return (this.rawData?.transactions || []).filter(t => t.Type === 'Expense' && !taken.has(idOf(t)))
            .sort((a, b) => String(b.Date).localeCompare(String(a.Date))).slice(0, 80).map(t => ({ id: idOf(t), date: t.Date, desc: t.Description || '', amount: Number(t.Amount) || 0 }));
    },

    fillTxList(selected = '') {
        const wrap = document.getElementById('finBalTxWrap'), sel = document.getElementById('finBalTx');
        if (!wrap || !sel) return;
        const list = this._balKind === 'Loan' ? this.linkableExpenses() : [];
        wrap.classList.toggle('hidden', this._balKind !== 'Loan');
        sel.innerHTML = '<option value="">Not linked</option>' + list.map(x => `<option value="${esc(x.id)}">${esc(x.date)} · ${esc(x.desc.slice(0, 30))} · ${peso(x.amount)}</option>`).join('');
        sel.value = list.some(x => x.id === selected) ? selected : '';
        this._balTxList = list;
    },

    pickLinkedExpense() {
        const x = (this._balTxList || []).find(v => v.id === document.getElementById('finBalTx').value);
        if (!x) return;
        document.getElementById('finBalAmount').value = x.amount;
        document.getElementById('finBalStart').value = x.date;
        if (!document.getElementById('finBalNote').value) document.getElementById('finBalNote').value = x.desc.slice(0, 300);
        document.getElementById('finBalParty').focus();
    },

    // Same lender/borrower again = a new entry under the same name (its own date, due date and payments).
    partyKey(name) { return String(name || '').trim().toLowerCase().replace(/\s+/g, ' '); },

    fillPartyList() {
        const list = document.getElementById('finBalParties');
        if (!list) return;
        const names = new Map();
        this.balance.items.filter(i => i.Kind === this._balKind).forEach(i => { if (!names.has(this.partyKey(i.Party))) names.set(this.partyKey(i.Party), i.Party); });
        list.innerHTML = [...names.values()].map(p => `<option value="${esc(p)}">`).join('');
    },

    updatePartyHint() {
        const hint = document.getElementById('finBalPartyHint');
        if (!hint) return;
        const key = this.partyKey(document.getElementById('finBalParty').value);
        const same = key && !this._balEdit ? this.balance.items.filter(i => i.Kind === this._balKind && this.partyKey(i.Party) === key) : [];
        if (!same.length) { hint.classList.add('hidden'); return; }
        const open = same.filter(i => this.remainingOf(i) > 0);
        const left = r2(open.reduce((a, i) => a + this.remainingOf(i), 0));
        hint.innerHTML = `<i class="fas fa-circle-plus mr-1"></i>Adds another entry for ${esc(same[0].Party)}${open.length ? ` (${peso(left)} still open in ${open.length} ${open.length === 1 ? 'entry' : 'entries'})` : ''}`;
        hint.classList.remove('hidden');
    },

    showBalanceForm(item = null, kind = 'Loan', party = '') {
        this.balMsg('');
        this._balEdit = item ? item.Item_ID : null;
        document.getElementById('finBalList').style.display = 'none';
        const form = document.getElementById('finBalForm');
        form.style.display = 'flex';
        document.getElementById('finBalBack').classList.remove('hidden');
        document.getElementById('finBalTitle').innerHTML = `<i class="fas fa-scale-balanced mr-2 text-blue-500"></i>${item ? 'Edit entry' : (party ? 'Add more' : 'New entry')}`;
        this.setBalKind(item ? item.Kind : kind);
        const set = (id, v) => { document.getElementById(id).value = v ?? ''; };
        set('finBalParty', item ? item.Party : party); set('finBalAmount', item?.Principal);
        set('finBalStart', item?.Start_Date || this.manilaToday()); set('finBalDue', item?.Due_Date); set('finBalInst', item?.Inst_Count); set('finBalFirst', item?.Inst_First); set('finBalNote', item?.Note);
        this.fillPartyList();
        this.updatePartyHint();
        this.fillTxList(item?.Tx_ID || '');
        document.getElementById(party ? 'finBalAmount' : 'finBalParty').focus();
    },

    async submitBalanceItem(e) {
        e.preventDefault();
        const btn = document.getElementById('finBalSave');
        btn.disabled = true;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'save_balance_item', item: {
                id: this._balEdit, kind: this._balKind, party: document.getElementById('finBalParty').value,
                principal: document.getElementById('finBalAmount').value, startDate: document.getElementById('finBalStart').value,
                dueDate: document.getElementById('finBalDue').value || null,
                installments: document.getElementById('finBalInst').value || null, firstDue: document.getElementById('finBalFirst').value || null, note: document.getElementById('finBalNote').value,
                txId: this._balKind === 'Loan' ? (document.getElementById('finBalTx').value || null) : null
            } });
            if (res.status !== 'success') { this.balMsg(res.message || 'Could not save.'); return; }
            await this.loadBalance();
            this.showBalanceList();
        } catch (err) { this.balMsg('Could not save. Check your connection.'); }
        finally { btn.disabled = false; }
    },

    async submitBalancePayment(e) {
        const f = e.target.closest('form[data-pay]');
        if (!f) return;
        e.preventDefault();
        const btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
            const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'add_balance_payment', itemId: f.dataset.pay, amount: f.elements.amount.value, date: f.elements.date.value, kind: f.dataset.mode === 'Add' ? 'Add' : undefined });
            if (res.status !== 'success') { this.balMsg(res.message || 'Could not save.'); return; }
            this._balOpenPay = null;
            await this.loadBalance();
        } catch (err) { this.balMsg('Could not save. Check your connection.'); }
        finally { btn.disabled = false; }
    },

    async handleBalanceClick(e) {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const id = b.dataset.id;
        const item = this.balance.items.find(i => i.Item_ID === id);
        const act = b.dataset.act;
        if (act === 'tab') { this._balTab = b.dataset.kind; return this.renderBalance(); }
        if (act === 'add') return this.showBalanceForm(null, b.dataset.kind);
        if (act === 'more' && item) return this.showBalanceForm(null, item.Kind, item.Party);
        if (act === 'edit' && item) return this.showBalanceForm(item);
        if (act === 'pay' || act === 'addmore') {
            const mode = act === 'addmore' ? 'Add' : 'Pay';
            this._balOpenPay = (this._balOpenPay === id && this._balMode === mode) ? null : id; this._balMode = mode; return this.renderBalance();
        }
        if (act === 'hist') { this._balOpenHist.has(id) ? this._balOpenHist.delete(id) : this._balOpenHist.add(id); return this.renderBalance(); }
        if (act === 'cancelpay') { this._balOpenPay = null; return this.renderBalance(); }
        try {
            if (act === 'del' && item) {
                if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Tap again to delete'; setTimeout(() => { if (b.isConnected) { b.dataset.armed = ''; b.textContent = 'Delete'; } }, 3000); return; }
                await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_balance_item', id });
            } else if (act === 'delpay') {
                await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_balance_payment', id });
            } else return;
            await this.loadBalance();
        } catch (err) { this.balMsg('Could not update. Check your connection.'); }
    },

    renderBalance() {
        const box = document.getElementById('finBalList');
        if (!box) return;
        const t = this.balanceTotals();
        const net = r2(t.owed - t.owe);
        const tile = (label, value, sub, tone = 'text-slate-800') => `<div class="rounded-2xl border border-slate-100 bg-white p-2.5"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">${label}</p><p class="text-[15px] font-bold ${tone} mt-0.5 truncate">${value}</p><p class="text-[10px] text-slate-500 mt-0.5">${sub}</p></div>`;
        const summary = `
            <div class="grid grid-cols-3 gap-2">
                ${tile('You owe', peso(t.owe), 'Loans left', 'text-rose-600')}
                ${tile('Owed to you', peso(t.owed), 'Credit left', 'text-emerald-600')}
                ${tile('Net position', `${net < 0 ? '-' : ''}${peso(Math.abs(net))}`, net < 0 ? '▼ you owe more' : net > 0 ? '▲ owed more to you' : 'Even', net < 0 ? 'text-rose-600' : 'text-slate-800')}
            </div>
            ${t.overdue ? `<p class="text-xs font-semibold text-red-700 bg-red-50 rounded-xl px-3 py-2"><i class="fas fa-triangle-exclamation mr-1"></i>${t.overdue} overdue</p>` : ''}
            <p class="text-[11px] text-slate-500 leading-relaxed">Cash on the Net card = Net Income + money borrowed − loan payments − credit given + collections. These never change Net Income.</p>`;

        const section = (kind) => {
            const k = KIND[kind];
            const all = this.balance.items.filter(i => i.Kind === kind);
            const open = all.filter(i => this.remainingOf(i) > 0).sort((a, b) => String(this.dueOf(a) || '9999').localeCompare(String(this.dueOf(b) || '9999')));
            const done = all.filter(i => this.remainingOf(i) <= 0);
            const left = r2(open.reduce((a, i) => a + this.remainingOf(i), 0));
            return `
                <section>
                    <div class="flex items-center justify-between mb-1.5">
                        <h3 class="text-[11px] font-bold uppercase tracking-wider text-slate-400"><i class="fas ${k.icon} mr-1.5 ${k.tone}"></i>${k.title}${open.length ? ` · ${peso(left)}` : ''}</h3>
                        <button type="button" data-act="add" data-kind="${kind}" class="text-xs font-bold text-blue-600 py-1 px-2"><i class="fas fa-plus mr-1"></i>Add</button>
                    </div>
                    <div class="space-y-2">${open.length ? this.balanceGroups(open) : `<p class="text-xs text-slate-400 bg-white border border-dashed border-slate-200 rounded-xl px-3 py-4 text-center">${all.length ? 'All settled.' : 'Nothing here yet.'}</p>`}</div>
                    ${done.length ? `<details class="mt-2"><summary class="text-xs font-semibold text-slate-500 cursor-pointer py-1">Settled (${done.length})</summary><div class="space-y-2 mt-1.5">${done.map(i => this.balanceCard(i)).join('')}</div></details>` : ''}
                </section>`;
        };
        const tab = (kind, label, amt) => {
            const on = this._balTab === kind, k = KIND[kind];
            return `<button type="button" role="tab" aria-selected="${on}" data-act="tab" data-kind="${kind}" class="py-2 rounded-lg text-[13px] font-bold ${on ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500'}">${label}<span class="block text-[11px] font-bold ${on ? k.tone : 'text-slate-400'}">${peso(amt)}</span></button>`;
        };
        const tabs = `<div class="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-xl sticky top-0 z-10" role="tablist">${tab('Loan', 'I owe', t.owe)}${tab('Receivable', 'I lent', t.owed)}</div>`;
        box.innerHTML = `<div class="max-w-2xl mx-auto space-y-3">${summary}${tabs}${section(this._balTab)}</div>`;
    },

    // Several open entries for the same person are shown together with one combined total.
    balanceGroups(open) {
        const groups = new Map();
        open.forEach(i => { const k = this.partyKey(i.Party); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
        return [...groups.values()].map(list => {
            if (list.length === 1) return this.balanceCard(list[0]);
            const k = KIND[list[0].Kind], left = r2(list.reduce((a, i) => a + this.remainingOf(i), 0));
            return `<div class="rounded-2xl border border-slate-200 bg-slate-100/60 p-2 space-y-2">
                <div class="flex items-center justify-between gap-2 px-1">
                    <div class="min-w-0"><p class="font-bold text-slate-800 truncate">${esc(list[0].Party)}</p><p class="text-[11px] text-slate-500">${list.length} entries · <span class="font-bold ${k.tone}">${peso(left)}</span> left in total</p></div>
                    <button type="button" data-act="more" data-id="${esc(list[0].Item_ID)}" class="shrink-0 text-xs font-bold text-blue-600 py-1 px-2"><i class="fas fa-plus mr-1"></i>New entry</button>
                </div>
                ${list.map(i => this.balanceCard(i)).join('')}
            </div>`;
        }).join('');
    },

    balanceCard(i) {
        const k = KIND[i.Kind], today = this.manilaToday();
        const paid = this.paidOf(i.Item_ID), added = this.addedOf(i.Item_ID), total = this.totalOf(i), left = this.remainingOf(i), pct = Math.min(100, Math.round(paid / total * 100));
        let badge = '';
        if (left <= 0) badge = '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600"><i class="fas fa-check mr-0.5"></i>Settled</span>';
        else if (this.dueOf(i)) {
            const days = Math.round((new Date(this.dueOf(i)) - new Date(today)) / 86400000);
            badge = days < 0 ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700"><i class="fas fa-triangle-exclamation mr-0.5"></i>Overdue ${-days}d</span>`
                : `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">${days === 0 ? 'Due today' : `Due in ${days}d`}</span>`;
        }
        const plan = this.planOf(i);
        const planLine = plan ? `<p class="text-[11px] font-semibold text-slate-600 mt-0.5" data-plan><i class="fas fa-calendar-check mr-1 text-slate-400"></i>${plan.next ? `Installment ${plan.next} of ${plan.n} · ${peso(plan.amount)} due ${esc(plan.date)}` : `All ${plan.n} installments paid`} <span class="text-slate-400 font-normal">· ${plan.done} paid</span></p>` : '';
        const pays = this.balance.payments.filter(p => p.Item_ID === i.Item_ID);
        const id = esc(i.Item_ID);
        const adding = this._balMode === 'Add';
        const payForm = this._balOpenPay === i.Item_ID ? `
            <form data-pay="${id}" data-fk data-fk-field data-mode="${adding ? 'Add' : 'Pay'}" class="mt-2 flex items-center gap-1.5">
                <input name="amount" type="text" data-num="calc" data-min="0.01" ${adding ? 'placeholder="Amount"' : `data-max="${left}" value="${left}"`} required aria-label="Amount" class="flex-1 min-w-0 border border-slate-200 rounded-lg px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-blue-500">
                <input name="date" type="date" value="${today}" required aria-label="Date" class="w-[8.5rem] border border-slate-200 rounded-lg px-1.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-blue-500">
                <button type="submit" class="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold">Save</button>
                <button type="button" data-act="cancelpay" data-id="${id}" class="px-2 py-1.5 text-slate-400" aria-label="Cancel"><i class="fas fa-times"></i></button>
            </form>` : '';
        const hist = this._balOpenHist.has(i.Item_ID) ? `<ul class="mt-2 divide-y divide-slate-100 text-xs">${pays.length ? pays.map(p => `<li class="flex items-center gap-2 py-1.5"><span class="text-slate-400 w-20 shrink-0">${esc(p.Date)}</span><span class="flex-1 font-semibold ${p.Kind === 'Add' ? k.tone : 'text-slate-700'}">${p.Kind === 'Add' ? `${k.moreHist} + ${peso(p.Amount)}` : `${k.past} ${peso(p.Amount)}`}</span><button type="button" data-act="delpay" data-id="${esc(p.Payment_ID)}" class="text-slate-300 hover:text-red-500 px-1" aria-label="Remove payment"><i class="fas fa-trash-can"></i></button></li>`).join('') : '<li class="py-1.5 text-slate-400">No payments yet.</li>'}</ul>` : '';
        const btn = 'px-2.5 py-1.5 rounded-lg text-xs font-bold border border-slate-200 text-slate-600 bg-white';
        return `
            <div class="rounded-2xl bg-white border border-slate-100 shadow-sm p-3" data-item="${id}">
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0"><p class="font-bold text-slate-800 truncate">${esc(i.Party)}</p>${i.Note ? `<p class="text-[11px] text-slate-400 truncate">${esc(i.Note)}</p>` : ''}${i.Tx_ID ? '<p class="text-[10px] font-semibold text-blue-600"><i class="fas fa-link mr-1"></i>Linked to an expense</p>' : ''}</div>
                    <div class="text-right shrink-0"><p class="text-base font-extrabold ${left > 0 ? k.tone : 'text-slate-400'}">${peso(left)}</p><p class="text-[10px] text-slate-400">left</p></div>
                </div>
                <div class="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="h-full ${k.bar}" style="width:${pct}%"></div></div>
                <div class="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-500"><span>${k.past} ${peso(paid)} of ${peso(total)} · ${pct}%</span>${badge}</div>
                ${planLine}<p class="text-[10px] text-slate-400 mt-0.5">${added ? `${peso(i.Principal)} + ${peso(added)} more · ` : ''}${esc(i.Start_Date)}${i.Due_Date ? ` → due ${esc(i.Due_Date)}` : ''}</p>
                <div class="flex flex-wrap gap-1.5 mt-2">
                    ${left > 0 ? `<button type="button" data-act="pay" data-id="${id}" class="${btn} !bg-blue-600 !text-white !border-blue-600">${k.verb}</button>` : ''}
                    <button type="button" data-act="hist" data-id="${id}" class="${btn}">History${pays.length ? ` (${pays.length})` : ''}</button>
                    <button type="button" data-act="addmore" data-id="${id}" class="${btn}">${k.more}</button>
                    <button type="button" data-act="edit" data-id="${id}" class="${btn}">Edit</button>
                    <button type="button" data-act="del" data-id="${id}" class="${btn} !text-red-600">Delete</button>
                </div>
                ${payForm}${hist}
            </div>`;
    }
};
