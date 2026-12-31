// js/groups.js - Groups: one shared ledger per occasion. Every expense has a payer and the people who share it
// (not everyone is in every item). The Balances tab nets everyone out and Settle files the Loan / Receivable entries.
import { CONFIG, API } from './globals.js';
import * as IO from './groups-io.js';
import { MODES, computeShares } from './split-modes.js';
import { shareSummary } from './groups-share.js';
import { openImagePreview } from './groups-image.js';
import { esc, peso as money } from './format.js';
const post = (data) => API.post(CONFIG.ENDPOINTS.POST_ACTION, data);
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const CARD = 'bg-white border border-slate-200 rounded-2xl p-3';
const BTN = 'h-10 px-4 rounded-xl bg-violet-600 text-white text-sm font-bold';
const INP = 'w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:border-violet-400';

export const GroupManager = {
    groups: [], guestList: [], io: null, g: null, openItem: null, view: 'list', tab: 'items', draft: null, msg: '', busy: false,

    inject() {
        const host = document.getElementById('splitGroupsHost');
        if (!host || document.getElementById('groupsBody')) return;
        host.innerHTML = `
            <div class="flex items-center gap-2 mb-2 min-h-[28px]">
                <button type="button" id="groupsBack" class="hidden w-8 h-8 -ml-1 text-slate-400 hover:text-slate-700" aria-label="Back"><i class="fas fa-chevron-left"></i></button>
                <h2 id="groupsTitle" class="text-slate-800 font-bold text-base truncate"></h2>
            </div>
            <div id="groupsMsg" class="hidden mb-2 text-xs font-semibold rounded-xl px-3 py-2 bg-red-50 text-red-700"></div>
            <div id="groupsBody" data-fk></div>`;
        document.getElementById('groupsBack').addEventListener('click', () => this.back());
        const body = document.getElementById('groupsBody');
        body.addEventListener('click', (e) => this.onClick(e));
        body.addEventListener('input', (e) => this.onInput(e));
        body.addEventListener('change', (e) => this.onInput(e));
    },

    // Red dot on the Split tab also covers delete / reopen requests waiting for this person
    needCount: 0,
    async refreshBadge() {
        try {
            const r = await post({ action: 'get_groups' });
            if (r.status === 'success') {
                this.needCount = r.groups.filter((g) => g.pending && g.pending.needMe).length;
                const nd = document.getElementById('splitNavBadge');
                const c = window.CircleManager;
                if (nd && c) nd.classList.toggle('hidden', !(c.incoming.length + c.splitsIn.length + this.needCount));
            }
        } catch (e) { /* optional */ }
    },

    // Opening the Split screen: stay where you were inside a group, otherwise show the list
    async show() {
        await window.CircleManager?.load?.();
        if (this.g && this.view !== 'list') { await this.refresh(); this.render(); return; }
        await this.loadList();
    },
    back() {
        if (this.view === 'item' || this.view === 'members' || this.view === 'import') { this.view = 'detail'; this.msg = ''; this.render(); }
        else if (this.view === 'form' && this.g && this.draft?.id) { this.view = 'detail'; this.render(); }
        else { this.g = null; this.loadList(); }
    },
    say(m) {
        const el = document.getElementById('groupsMsg'); if (!el) return;
        el.textContent = m || ''; el.classList.toggle('hidden', !m);
    },

    async loadList() {
        this.view = 'list'; this.render();
        const r = await post({ action: 'get_groups' });
        if (r.status === 'success') { this.groups = r.groups; this.guestList = r.guests || []; } else this.say(r.message || 'Could not load groups.');
        this.render();
    },
    async openGroup(id) {
        const r = await post({ action: 'get_group', id });
        if (r.status !== 'success') { this.say(r.message); return; }
        this.g = r.group; this.view = 'detail'; this.render();
    },
    async refresh() { if (this.g) { const r = await post({ action: 'get_group', id: this.g.id }); if (r.status === 'success') this.g = r.group; } },

    name(id) { const m = this.g?.members.find((x) => x.id === id); return m ? m.name : '?'; },

    render() {
        const body = document.getElementById('groupsBody'); if (!body) return;
        const title = document.getElementById('groupsTitle'), back = document.getElementById('groupsBack');
        back.classList.toggle('hidden', this.view === 'list');
        this.say('');
        if (this.view === 'list') { title.textContent = ''; body.innerHTML = this.listHtml(); }
        else if (this.view === 'form') { title.textContent = this.draft.id ? 'Group settings' : 'Start a new group'; body.innerHTML = this.formHtml(); }
        else if (this.view === 'item' && this.draft.pay) { title.textContent = this.draft.id ? 'Edit payment' : 'Record a payment'; body.innerHTML = this.payHtml(); }
        else if (this.view === 'item') { title.textContent = this.draft.id ? 'Edit expense' : 'Add an expense'; body.innerHTML = this.itemHtml(); this.sumCheck(); }
        else if (this.view === 'import') { title.textContent = 'Import expenses'; body.innerHTML = this.importHtml(); }
        else { title.textContent = this.g.name; body.innerHTML = this.detailHtml(); }
    },

    netChip(n) {
        if (Math.abs(n) < 0.005) return '<span class="text-[11px] font-bold text-slate-400">Even</span>';
        return n > 0 ? `<span class="text-[11px] font-bold text-emerald-600">You are owed ${money(n)}</span>` : `<span class="text-[11px] font-bold text-red-600">You owe ${money(-n)}</span>`;
    },

    dayLabel(iso) {
        if (!iso) return '';
        const d = new Date(iso + 'T00:00:00');
        return isNaN(d) ? iso : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
    },
    // Groups, newest activity first
    listHtml() {
        const rows = this.groups.map((g) => `<button type="button" data-open="${esc(g.id)}" class="w-full text-left flex items-center gap-3 py-3 border-b border-slate-100">
            <span class="w-10 h-10 rounded-full ${g.status === 'open' ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-400'} flex items-center justify-center shrink-0"><i class="fas ${g.status === 'open' ? 'fa-users' : 'fa-check'}"></i></span>
            <span class="flex-1 min-w-0"><span class="block text-sm font-bold text-slate-800 truncate">${esc(g.name)}</span><span class="block text-xs text-slate-500">${esc(this.dayLabel(g.lastDate))} · ${g.expenses} expense${g.expenses === 1 ? '' : 's'} · ${money(g.total)}${g.status === 'settled' ? ' · Settled' : ''}</span>
                ${g.pending ? `<span class="inline-block mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${g.pending.needMe ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}">${g.pending.needMe ? 'Needs your answer' : 'Waiting for others'}: ${g.pending.kind === 'delete' ? 'delete' : 'reopen'}</span>` : ''}</span>
            <span class="shrink-0 text-right">${g.status === 'open' ? this.netChip(g.myNet) : ''}</span></button>`).join('');
        return `<div class="max-w-xl mx-auto"><button type="button" data-new class="${BTN} w-full mb-1"><i class="fas fa-plus mr-1.5"></i>Start a new group</button>
            ${rows || '<p class="text-sm text-slate-400 text-center py-6">You have no groups yet. Start one for a trip, dinner or event.</p>'}</div>`;
    },

    // ---- create / add people ----
    newGroup() { this.draft = { name: '', picked: new Set(), guests: [] }; this.view = 'form'; this.render(); },
    editMembers() {
        this.draft = { id: this.g.id, name: this.g.name, orig: this.g.name, picked: new Set(), guests: [] };
        this.view = 'form'; this.render();
    },
    formHtml() {
        const d = this.draft, have = new Set((this.g && d.id ? this.g.members : []).map((m) => m.userId).filter(Boolean));
        const friends = (window.CircleManager?.friends || []).filter((f) => !have.has(String(f.userId)));
        const fr = friends.map((f) => `<label class="flex items-center gap-2 py-1.5 text-sm text-slate-700"><input type="checkbox" data-pick="${esc(f.userId)}" class="w-4 h-4 accent-violet-600" ${d.picked.has(String(f.userId)) ? 'checked' : ''}>${esc(f.name)} <span class="text-xs text-slate-400">@${esc(f.username)}</span></label>`).join('');
        const inGroup = new Set((this.g && d.id ? this.g.members : []).filter((m) => !m.userId).map((m) => m.name.toLowerCase()));
        const names = [...new Set([...this.guestList, ...d.guests])].filter((n) => !inGroup.has(n.toLowerCase()));
        const guests = names.map((n) => `<span class="inline-flex items-center gap-1.5 bg-slate-100 rounded-full pl-2.5 pr-1.5 py-1 text-xs font-semibold text-slate-700"><label class="inline-flex items-center gap-1.5"><input type="checkbox" data-pickguest="${esc(n)}" class="w-4 h-4 accent-violet-600" ${d.guests.includes(n) ? 'checked' : ''}>${esc(n)}</label>${this.guestList.includes(n) ? `<button type="button" data-delguest="${esc(n)}" class="tap-s text-slate-400 px-1" aria-label="Remove from guest list"><i class="fas fa-times"></i></button>` : ''}</span>`).join(' ');
        const existing = d.id ? `<div class="${CARD}"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Group members</p><ul class="divide-y divide-slate-100">${this.g.members.map((m) => `<li class="py-1.5 flex items-center justify-between text-sm text-slate-700">${esc(m.name)}${m.userId ? '' : ' <span class="text-xs text-slate-400">guest</span>'}${this.g.isOwner && m.id !== this.g.meId ? `<button type="button" data-rmmember="${esc(m.id)}" class="text-xs font-bold text-red-500">Remove</button>` : ''}</li>`).join('')}</ul></div>` : '';
        return `<div class="max-w-xl mx-auto space-y-3">
            <div class="${CARD}"><input data-f="name" data-fl="${d.id ? 'Group name (only you see this name)' : 'Group name'}" data-msg="Give the group a name." required value="${esc(d.name)}" maxlength="80" class="${INP}"></div>
            ${existing}
            ${d.id && !this.g.isOwner ? '' : `<div class="${CARD}"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Add friends</p>
                ${fr || '<p class="text-xs text-slate-400 py-2">No friends to add yet. Add friends in Profile > Circle, or add a guest below.</p>'}</div>
            <div class="${CARD}"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Guest list (friends without an account)</p>
                <div class="flex gap-2 mt-1"><input data-f="guest" data-fl="Guest name" maxlength="40" class="${INP} flex-1 min-w-0"><button type="button" data-addguest class="h-10 px-3 rounded-xl border border-violet-200 text-violet-700 text-sm font-bold shrink-0">Add</button></div>
                <div class="flex flex-wrap gap-1.5 mt-2">${guests || '<p class="text-xs text-slate-400">No guests saved yet. Add a name to keep it for next time.</p>'}</div></div>`}
            <button type="button" data-saveform class="${BTN} w-full">${d.id ? 'Save' : 'Create group'}</button></div>`;
    },
    async saveForm() {
        const d = this.draft;
        if (!window.FormKit.validate(document.getElementById('groupsBody'))) return;
        const members = [...[...d.picked].map((userId) => ({ userId })), ...d.guests.map((name) => ({ name }))];
        let id = d.id;
        if (id) {
            if (d.name.trim() !== d.orig) { const rn = await post({ action: 'rename_group', id, name: d.name }); if (rn.status !== 'success') { this.say(rn.message); return; } }
            if (this.g.isOwner && members.length) { const r = await post({ action: 'save_group', id, members }); if (r.status !== 'success') { this.say(r.message); return; } }
        } else {
            const r = await post({ action: 'save_group', name: d.name, members });
            if (r.status !== 'success') { this.say(r.message); return; }
            id = r.id;
        }
        await this.openGroup(id);
    },

    // ---- group detail ----
    detailHtml() {
        const g = this.g, open = g.status === 'open';
        const tabs = ['items', 'balances'].map((t) => `<button type="button" data-tab="${t}" class="flex-1 py-2 rounded-lg text-sm font-bold ${this.tab === t ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500'}">${t === 'items' ? `Expenses · ${g.items.length}` : 'Balances'}</button>`).join('');
        const head = `<div class="${CARD} flex items-center justify-between"><div><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total group spending${open ? '' : ' · Settled'}</p><p class="text-xl font-extrabold text-slate-800">${money(g.total)}</p></div>
            <div class="text-right">${this.netChip(g.myNet)}<button type="button" data-rename class="block mt-1 text-xs font-bold text-violet-700 ml-auto"><i class="fas fa-pen mr-1"></i>Rename</button><button type="button" data-people class="block mt-1 text-xs font-bold text-violet-700 ml-auto"><i class="fas fa-user-group mr-1"></i>${g.members.length} people</button></div></div>`;
        return `<div class="max-w-xl mx-auto space-y-3">${head}${this.pendingHtml()}${this.projectHtml()}<div class="flex gap-1 bg-slate-100 rounded-xl p-1">${tabs}</div>${this.tab === 'items' ? this.itemsHtml() : this.balancesHtml()}${this.footerHtml()}</div>`;
    },
    // Per person: file this group's shares under a project in my Finances, or as ordinary (non-project) expenses
    projectHtml() {
        const g = this.g; if (!g.meId) return '';
        return `<label class="${CARD} flex items-start gap-3 cursor-pointer"><input type="checkbox" data-asproject class="w-5 h-5 mt-0.5 accent-violet-600 shrink-0" ${g.asProject ? 'checked' : ''}>
            <span class="text-xs text-slate-600"><b class="text-slate-800 text-sm">File under a project in my Finances</b><br>${g.asProject ? 'My share of each expense goes into a project named after this group. Untick to book it as ordinary expenses instead.' : 'My share is booked as ordinary expenses, not in any project.'}</span></label>`;
    },
    // A delete / reopen request that needs every member with an account to agree
    pendingHtml() {
        const p = this.g.pending; if (!p) return '';
        const what = p.kind === 'delete' ? 'delete this group (its expenses leave everyone\'s Finances)' : 'reopen this group (the settle-up entries are removed)';
        return `<div class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p><b>${esc(p.by)}</b> asked to ${what}. ${p.approved} of ${p.needed} members agreed.</p>
            <div class="mt-2 flex gap-2">${p.needMe ? `<button type="button" data-vote="1" class="h-9 px-4 rounded-lg bg-violet-600 text-white text-xs font-bold">Agree</button>` : ''}<button type="button" data-vote="0" class="h-9 px-4 rounded-lg border border-amber-300 bg-white text-xs font-bold text-amber-800">${p.mine ? 'Cancel request' : 'Decline'}</button></div></div>`;
    },
    footerHtml() {
        const g = this.g, canAct = !!g.meId && !g.pending;
        const io = `<div class="flex gap-2"><button type="button" data-export class="flex-1 h-10 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"><i class="fas fa-file-export mr-1.5 text-sky-600"></i>Export CSV</button>${g.status === 'open' && g.meId ? '<button type="button" data-import class="flex-1 h-10 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"><i class="fas fa-file-import mr-1.5 text-emerald-600"></i>Import</button>' : ''}</div>`;
        if (!canAct) return `<div class="pt-1">${io}</div>`;
        return `<div class="pt-1 flex flex-col gap-1">${io}${g.status === 'settled' ? '<button type="button" data-propose="reopen" class="w-full text-xs font-bold text-violet-700 py-2">Reopen group</button>' : ''}<button type="button" data-propose="delete" class="w-full text-xs font-bold text-red-500 py-2">Delete group</button></div>`;
    },
    // Same file layout as the Finances export / import; see js/groups-io.js
    importHtml() {
        const io = this.io || (this.io = { rows: null, fmt: 'mdy', name: '' });
        const ok = (io.rows || []).filter((r) => !r.errors.length), bad = (io.rows || []).filter((r) => r.errors.length);
        const list = io.rows ? `<div class="${CARD}"><p class="text-sm font-bold text-slate-800">${ok.length} ready${bad.length ? `, <span class="text-red-600">${bad.length} with problems</span>` : ''}</p>
            <ul class="mt-2 divide-y divide-slate-100 max-h-72 overflow-y-auto">${io.rows.slice(0, 60).map((r) => `<li class="py-1.5 text-xs ${r.errors.length ? 'text-red-600' : 'text-slate-700'}"><span class="font-semibold">${esc(r.item.title || 'Row ' + r.line)}</span> · ${esc(r.item.date || '?')} · ${r.item.amount ? money(r.item.amount) : '?'}${r.errors.length ? `<br>Row ${r.line}: ${esc(r.errors.join(', '))}` : ''}</li>`).join('')}</ul>
            ${io.rows.length > 60 ? `<p class="text-[11px] text-slate-400 mt-1">Showing the first 60 of ${io.rows.length} rows.</p>` : ''}
            ${io.failed?.length ? `<p class="mt-2 text-xs text-red-600">Not saved: ${io.failed.map((f) => `row ${f.line} (${esc(f.message)})`).join('; ')}</p>` : ''}
            <button type="button" data-doimport ${ok.length ? '' : 'disabled'} class="${BTN} w-full mt-3 disabled:opacity-40">Import ${ok.length} expense${ok.length === 1 ? '' : 's'}</button></div>` : '';
        return `<div class="max-w-xl mx-auto space-y-3"><div class="${CARD}">
            <p class="text-sm text-slate-600">Use a CSV or Excel file with at least Date and Amount (Description and Main Group are optional; no group means Other). It also reads the Finances export layout: Date, Type, Amount, Main Group, Sub Group 1 to 5, Description. Add <b>Paid By</b> and <b>Split Between</b> columns to set who paid and who shares (for example <i>Ana:600; Ben:400</i>). Left blank, you paid and everyone shares equally.</p>
            <label class="mt-3 flex items-center gap-2 h-10 px-3 rounded-xl border border-dashed border-slate-300 text-sm font-semibold text-slate-600 cursor-pointer"><i class="fas fa-file-arrow-up"></i><span class="truncate">${esc(io.name || 'Choose a CSV or Excel file')}</span><input type="file" id="groupsImportFile" accept=".csv,.tsv,.txt,.xlsx,.xls,text/csv,text/plain,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="hidden"></label>
            <div class="flex items-center justify-between mt-3 text-xs text-slate-500"><label class="flex items-center gap-2">Date format <select data-iofmt class="h-8 rounded-lg border border-slate-200 bg-white px-2"><option value="mdy" ${io.fmt === 'mdy' ? 'selected' : ''}>MM/DD/YYYY</option><option value="dmy" ${io.fmt === 'dmy' ? 'selected' : ''}>DD/MM/YYYY</option></select></label><button type="button" data-iotemplate class="font-bold text-violet-700">Download template</button></div></div>${list}</div>`;
    },
    // Expenses as a list, newest date first, grouped by day; tap a row for its details
    itemsHtml() {
        const g = this.g, open = g.status === 'open';
        const items = [...g.items].sort((x, y) => String(y.date).localeCompare(String(x.date)));
        let last = '';
        const rows = items.map((i) => {
            const mine = i.shares.find((x) => x.memberId === g.meId);
            const eq = i.shares.length > 1 && i.shares.every((x) => Math.abs(x.amount - i.shares[0].amount) < 0.02);
            const who = i.shares.length === g.members.length ? 'Everyone' : i.shares.map((x) => esc(this.name(x.memberId))).join(', ');
            const cat = [i.mainGroup, i.s1, i.s2, i.s3, i.s4, i.s5].filter(Boolean).map(esc).join(' › ');
            const head = i.date !== last ? `<p class="pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">${esc(this.dayLabel(i.date))}</p>` : '';
            last = i.date;
            const openRow = this.openItem === i.id;
            if (i.transfer) {
                const from = i.payers[0].memberId, to = i.shares[0] ? i.shares[0].memberId : '';
                const mineT = from === g.meId ? 'you gave' : to === g.meId ? 'you received' : '';
                return head + `<div class="border-b border-slate-100"><button type="button" data-row="${esc(i.id)}" class="w-full text-left py-2.5 flex items-center gap-3">
                    <span class="w-8 h-8 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0" aria-hidden="true"><i class="fas fa-right-left text-xs"></i></span>
                    <span class="min-w-0 flex-1"><span class="block text-sm font-bold text-slate-800 truncate">${esc(this.name(from))} paid ${esc(this.name(to))}</span><span class="block text-xs text-slate-500 truncate">${i.title && i.title !== 'Payment' ? esc(i.title) : 'Payment'}</span></span>
                    <span class="shrink-0 text-right"><span class="block text-sm font-extrabold text-emerald-600">${money(i.amount)}</span><span class="block text-[11px] text-slate-400">${mineT}</span></span></button>
                    ${openRow && i.canEdit ? `<div class="pb-2.5 text-xs flex gap-4 font-bold"><button type="button" data-edititem="${esc(i.id)}" class="text-violet-700">Edit</button><button type="button" data-delitem="${esc(i.id)}" class="text-red-500">Delete</button></div>` : ''}</div>`;
            }
            return head + `<div class="border-b border-slate-100"><button type="button" data-row="${esc(i.id)}" class="w-full text-left py-2.5 flex items-center gap-3">
                <span class="min-w-0 flex-1"><span class="block text-sm font-bold text-slate-800 truncate">${esc(i.title)}</span><span class="block text-xs text-slate-500 truncate">Paid by ${i.payers.length === 1 ? esc(this.name(i.payers[0].memberId)) : i.payers.map((p) => `${esc(this.name(p.memberId))} ${money(p.amount)}`).join(' + ')}</span></span>
                <span class="shrink-0 text-right"><span class="block text-sm font-extrabold text-slate-800">${money(i.amount)}</span><span class="block text-[11px] ${mine ? 'text-slate-500' : 'text-slate-300'}">${mine ? 'your share ' + money(mine.amount) : 'not in this'}</span></span></button>
                ${openRow ? `<div class="pb-2.5 text-xs text-slate-500 space-y-1"><p>${eq || i.shares.length === 1 ? 'Split equally' : 'Split unequally'} · ${who}${eq ? ` · ${money(i.shares[0].amount)} each` : ''}</p>${cat ? `<p>Category: ${cat}</p>` : ''}
                    ${i.canEdit ? `<div class="flex gap-4 pt-0.5 font-bold"><button type="button" data-edititem="${esc(i.id)}" class="text-violet-700">Edit</button><button type="button" data-delitem="${esc(i.id)}" class="text-red-500">Delete</button></div>` : ''}</div>` : ''}</div>`;
        }).join('');
        return `${open ? `<div class="flex gap-2"><button type="button" data-additem class="${BTN} flex-1"><i class="fas fa-plus mr-1.5"></i>Add an expense</button><button type="button" data-addpay class="h-10 px-4 rounded-xl border border-emerald-300 text-emerald-700 bg-white text-sm font-bold"><i class="fas fa-right-left mr-1.5"></i>Payment</button></div>` : ''}${rows || '<p class="text-sm text-slate-400 text-center py-6">No expenses yet. Add what was paid, who paid and how it is split.</p>'}`;
    },
    balancesHtml() {
        const g = this.g, open = g.status === 'open';
        const rows = g.balances.map((b) => `<li class="py-2 flex items-center justify-between gap-2"><span class="min-w-0"><span class="block text-sm font-bold text-slate-800 truncate">${esc(this.name(b.id))}</span><span class="block text-xs text-slate-500">Paid ${money(b.paid)} · Share ${money(b.owed)}</span></span>
            <span class="text-sm font-extrabold shrink-0 ${b.net > 0.004 ? 'text-emerald-600' : b.net < -0.004 ? 'text-red-600' : 'text-slate-400'}">${b.net > 0.004 ? '+' : ''}${money(b.net)}</span></li>`).join('');
        const tr = g.transfers.map((t) => `<li class="py-2 text-sm text-slate-700 flex items-center justify-between gap-2"><span><b>${esc(this.name(t.from))}</b> owes <b>${esc(this.name(t.to))}</b></span><span class="font-extrabold text-slate-800">${money(t.amount)}</span></li>`).join('');
        return `<div class="${CARD}"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Group balances</p><ul class="divide-y divide-slate-100">${rows}</ul></div>
            <div class="${CARD}"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Simplified debts</p>${tr ? `<ul class="divide-y divide-slate-100">${tr}</ul>` : '<p class="text-sm text-slate-400 py-2">Everyone is settled up.</p>'}</div>
            <div class="flex gap-2"><button type="button" data-shareimg class="flex-[1.4] h-10 rounded-xl bg-violet-600 text-white text-sm font-bold"><i class="fas fa-image mr-1.5"></i>Share as picture</button><button type="button" data-share class="flex-1 h-10 rounded-xl border border-violet-200 text-violet-700 text-sm font-bold bg-white"><i class="fas fa-share-nodes mr-1.5"></i>As text</button></div>
            ${open && g.isOwner ? `<button type="button" data-settle class="${BTN} w-full"><i class="fas fa-check mr-1.5"></i>Settle up</button><p class="text-[11px] text-slate-400">Settling up locks the group and files an "I owe" entry for each person who pays and an "I lent" entry for each person who is paid, on their Balance sheet. Guests have no sheet, so track their payments yourself.</p>`
                : open ? '<p class="text-[11px] text-slate-400">The group creator settles up.</p>' : '<p class="text-[11px] text-slate-400">Settled up. The entries are on each person\'s Balance sheet.</p>'}`;
    },

    // ---- line item editor ----
    // A payment: money one member handed to another (paying back a debt, or giving cash). It moves the balances but is not spending.
    newPay(it) {
        const g = this.g, me = g.meId || g.members[0].id, other = (g.members.find((m) => m.id !== me) || g.members[0]).id;
        this.draft = it ? { pay: true, id: it.id, from: it.payers[0].memberId, to: it.shares[0].memberId, amount: String(it.amount), date: it.date, title: it.title === 'Payment' ? '' : it.title }
            : { pay: true, from: me, to: other, amount: '', date: today(), title: '' };
        this.view = 'item'; this.render();
    },
    payHtml() {
        const d = this.draft, g = this.g;
        const sel = (f, v) => `<select data-f="${f}" aria-label="${f === 'from' ? 'Who gave the money' : 'Who received it'}" class="${INP}">${g.members.map((m) => `<option value="${esc(m.id)}" ${m.id === v ? 'selected' : ''}>${esc(m.name)}${m.id === g.meId ? ' (you)' : ''}</option>`).join('')}</select>`;
        return `<div class="max-w-xl mx-auto space-y-3"><div class="${CARD} space-y-2">
            <div><label class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Who gave the money</label>${sel('from', d.from)}</div>
            <div><label class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Who received it</label>${sel('to', d.to)}</div>
            <div class="flex gap-2"><input data-f="amount" data-num="calc" data-min="0.01" data-fl="Amount" data-msg="Enter the amount." required inputmode="decimal" value="${esc(d.amount)}" class="${INP} flex-1 min-w-0"><input data-f="date" type="date" data-fl="Date" required value="${esc(d.date)}" class="${INP} flex-1 min-w-0"></div>
            <input data-f="title" data-fl="Note (optional)" maxlength="100" value="${esc(d.title)}" placeholder="Note (optional), e.g. GCash" class="${INP}">
            <p class="text-[11px] text-slate-500">Use this when someone pays back what they owe, or hands over money. The giver is credited and the receiver owes it. It is not counted as spending and is not added to anyone's Finances.</p>
        </div><button type="button" data-saveitem class="${BTN} w-full">Save payment</button></div>`;
    },
    newItem(it) {
        if (it && it.transfer) return this.newPay(it);
        const g = this.g, me = g.meId || g.members[0].id;
        this.draft = it ? { id: it.id, mainGroup: it.mainGroup || '', subs: [it.s1, it.s2, it.s3, it.s4, it.s5].map((x) => x || ''), lines: [this.newLine({ title: it.title, amount: String(it.amount), mode: this._isEqual(it) ? 'equal' : 'custom', who: new Set(it.shares.map((s) => s.memberId)), custom: Object.fromEntries(it.shares.map((s) => [s.memberId, String(s.amount)])) })], amount: String(it.amount), date: it.date, payer: it.payers[0].memberId, multi: it.payers.length > 1, payWho: new Set(it.payers.map((p) => p.memberId)), payAmt: Object.fromEntries(it.payers.map((p) => [p.memberId, String(p.amount)])) }
            : { mainGroup: '', subs: ['', '', '', '', ''], lines: [this.newLine({ who: new Set(g.members.map((m) => m.id)) })], amount: '', date: today(), payer: me, multi: false, payWho: new Set([me]), payAmt: {} };
        this.scan = null;
        this.draft.subShown = Math.max(1, ...this.draft.subs.map((x, n) => (x ? n + 1 : 0)));
        this.draft.grpOpen = !this.draft.mainGroup;
        this.view = 'item'; this.render();
    },
    newLine(o = {}) {
        const l = { title: '', amount: '', mainGroup: '', subs: ['', '', '', '', ''], mode: 'equal', who: new Set(), custom: {}, ...o };
        l.val = { percent: {}, shares: {}, adjust: {}, ...(o.val || {}) };
        l.subShown = Math.max(1, ...l.subs.map((x, n) => (x ? n + 1 : 0)));
        return l;
    },
    // The form total: what the split and the payers are measured against
    syncTotal() {
        const d = this.draft;
        d.amount = d.lines.length === 1 ? d.lines[0].amount : String(Math.round(d.lines.reduce((t, l) => t + (Number(String(l.amount).replace(/,/g, '')) || 0), 0) * 100) / 100 || '');
    },
    lineHtml(l, i) {
        const d = this.draft, many = d.lines.length > 1;
        const scan = i === 0 && !d.id ? `<label for="grpScan" title="Scan a receipt" aria-label="Scan a receipt" class="cursor-pointer text-slate-400 hover:text-violet-600 w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0"><i class="fas fa-receipt"></i></label><input type="file" id="grpScan" accept="image/*" data-photo data-scanfile class="hidden">` : '';
        const rm = many ? `<button type="button" data-rmline="${i}" class="tap-s w-9 h-10 text-slate-400 hover:text-red-500 shrink-0" aria-label="Remove item ${i + 1}"><i class="fas fa-xmark"></i></button>` : '';
        return `<div class="${many ? 'rounded-xl border border-slate-200 bg-slate-50/60 p-2' : ''}" data-line="${i}">
            <div class="flex gap-1.5"><input data-li="${i}" data-lf="title" data-fl="Description (e.g. Hotel)" data-msg="Describe the expense." required value="${esc(l.title)}" maxlength="100" placeholder="${many ? 'Item ' + (i + 1) : 'Description (e.g. Hotel)'}" aria-label="Description" class="${INP} flex-1 min-w-0"><input data-li="${i}" data-lf="amount" data-num="calc" data-min="0.01" data-fl="Amount" data-msg="Enter the amount." required inputmode="decimal" value="${esc(l.amount)}" placeholder="Amount" aria-label="Amount" class="${INP} !w-24 shrink-0 text-right">${scan}${rm}</div>
            ${this.splitHtml(l, i)}</div>`;
    },
    _isEqual(it) { return it.shares.every((s) => Math.abs(s.amount - it.shares[0].amount) < 0.02); },
    itemHtml() {
        const d = this.draft, g = this.g;
        const payRows = g.members.map((m) => {
            const on = d.payWho.has(m.id);
            return `<div class="flex items-center gap-2 py-1.5"><label class="flex items-center gap-2 flex-1 min-w-0 text-sm text-slate-700"><input type="checkbox" data-payw="${esc(m.id)}" class="w-4 h-4 accent-violet-600" ${on ? 'checked' : ''}><span class="truncate">${esc(m.name)}</span></label>${on ? `<input data-paya="${esc(m.id)}" data-num="calc" inputmode="decimal" value="${esc(d.payAmt[m.id] ?? '')}" placeholder="0.00" class="w-24 h-9 px-2 rounded-lg border border-slate-200 text-sm text-right">` : ''}</div>`;
        }).join('');
        const subs = Array.from({ length: d.subShown }, (_, n) => `<input data-sub="${n}" list="dl_SubGroup${n + 1}" value="${esc(d.subs[n])}" maxlength="80" data-fl="Sub-group ${n + 1}" placeholder="Sub-group ${n + 1}" aria-label="Sub-group ${n + 1}" autocomplete="off" class="${INP} w-full">`).join('');
        const grpSum = [d.mainGroup, ...d.subs].filter(Boolean).map(esc).join(' › ');
        const grpOpen = !!d.grpOpen;
        return `<div class="max-w-xl mx-auto space-y-2">
            <div class="${CARD} space-y-2">
                <div class="flex gap-1.5 items-end"><div class="shrink-0"><label class="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5" for="grpDate">Date</label><input id="grpDate" data-f="date" type="date" data-fl="Date" required value="${esc(d.date)}" class="${INP} !w-[9.5rem]"></div>
                    <div class="flex-1 min-w-0"><div class="flex items-center justify-between mb-0.5"><label class="block text-[10px] font-bold uppercase tracking-wider text-slate-400" for="grpPayer">Paid by</label><button type="button" data-multipay class="text-[10px] font-bold text-violet-700">${d.multi ? 'One person' : 'Several people'}</button></div>
                    ${d.multi ? `<div class="h-10 flex items-center text-xs text-slate-500">${[...d.payWho].length} paying, see below</div>` : `<select id="grpPayer" data-f="payer" class="${INP}">${g.members.map((m) => `<option value="${esc(m.id)}" ${m.id === d.payer ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`}</div></div>
                ${d.multi ? `<div class="divide-y divide-slate-100 rounded-xl border border-slate-200 px-2">${payRows}</div><p data-paysum class="text-[11px] text-slate-500"></p>` : ''}
                <div class="rounded-xl border border-slate-200 bg-slate-50/60">
                    <button type="button" data-togglegrp class="w-full flex items-center gap-2 px-3 h-10 text-left" aria-expanded="${grpOpen}"><i class="fas fa-layer-group text-violet-500 text-xs"></i><span class="flex-1 min-w-0 truncate text-sm ${grpSum ? 'font-semibold text-slate-800' : 'text-slate-400'}">${grpSum || 'Group (main and sub-groups)'}</span><i class="fas fa-chevron-${grpOpen ? 'up' : 'down'} text-[10px] text-slate-400"></i></button>
                    <div class="${grpOpen ? '' : 'hidden'} px-3 pb-3 space-y-1.5">
                        <input data-f="mainGroup" list="dl_MainGroup" data-fl="Main group" data-msg="Pick a main group, like Food or Travel." required value="${esc(d.mainGroup)}" placeholder="Main group (whole receipt)" aria-label="Main group" maxlength="80" autocomplete="off" class="${INP} w-full">
                        ${subs}
                        ${d.subShown < 5 ? `<button type="button" data-addsub class="text-xs font-bold text-blue-600 py-1"><i class="fas fa-plus text-[10px] mr-1"></i>Sub-group</button>` : ''}
                    </div>
                </div>
                ${d.id ? '' : this.scanHtml()}
            </div>
            <div class="${CARD} space-y-2">
                ${d.lines.map((l, i) => this.lineHtml(l, i)).join('')}
                ${d.id ? '' : `<button type="button" data-addline class="w-full h-9 rounded-xl border border-dashed border-violet-300 text-xs font-bold text-violet-700"><i class="fas fa-plus mr-1.5"></i>Add another item</button>`}
                ${d.lines.length > 1 ? `<p data-linetotal class="text-xs font-bold text-slate-700 text-right">${d.lines.length} items · ${money(Number(d.amount) || 0)}</p>` : ''}
            </div>
            <button type="button" data-saveitem class="${BTN} w-full">Save</button></div>`;
    },
    // Who shares one item and how: a one-line summary that opens into the full split
    splitHtml(l, i) {
        const g = this.g;
        const calc = ['percent', 'shares', 'adjust'].includes(l.mode);
        const ph = { percent: '%', shares: '1', adjust: '+0.00' }[l.mode];
        const vals = this.valsFor(l);
        const names = g.members.filter((m) => l.who.has(m.id)).map((m) => m.name);
        const who = !names.length ? 'nobody' : names.length === g.members.length ? 'Everyone' : names.length <= 3 ? names.join(', ') : `${names.length} people`;
        const modeLab = (MODES.find(([k]) => k === l.mode) || [])[1] || 'equal';
        const sum = `<button type="button" data-togglesplit="${i}" aria-expanded="${!!l.open}" class="mt-1.5 w-full flex items-center gap-1.5 text-left text-[11px] text-slate-500"><i class="fas fa-users text-[10px] text-violet-500"></i><span class="font-bold text-slate-700 truncate">${esc(who)}</span><span class="shrink-0">· ${esc(String(modeLab).toLowerCase())}</span><i class="fas fa-chevron-${l.open ? 'up' : 'down'} ml-auto text-[10px]"></i></button>`;
        if (!l.open) return sum + `<p data-sl="${i}" data-sum class="hidden"></p>`;
        const people = g.members.map((m) => {
            const on = l.who.has(m.id);
            const right = !on ? '' : l.mode === 'custom' ? `<input data-sl="${i}" data-cust="${esc(m.id)}" data-num="calc" inputmode="decimal" value="${esc(l.custom[m.id] ?? '')}" placeholder="0.00" class="w-24 h-8 px-2 rounded-lg border border-slate-200 text-sm text-right">`
                : calc ? `<input data-sl="${i}" data-val="${esc(m.id)}" data-num="calc" inputmode="decimal" value="${esc(vals[m.id] ?? '')}" placeholder="${ph}" aria-label="${esc(m.name)} ${l.mode === 'percent' ? 'percent' : l.mode === 'shares' ? 'shares' : 'adjustment'}" class="w-16 h-8 px-2 rounded-lg border border-slate-200 text-sm text-right"><span data-sl="${i}" data-eq="${esc(m.id)}" class="text-xs text-slate-500 w-20 text-right">${this.eqText(m.id, l)}</span>`
                : `<span data-sl="${i}" data-eq="${esc(m.id)}" class="text-xs text-slate-400 w-24 text-right">${this.eqText(m.id, l)}</span>`;
            return `<div class="flex items-center gap-2 py-1"><label class="flex items-center gap-2 flex-1 min-w-0 text-sm text-slate-700"><input type="checkbox" data-sl="${i}" data-who="${esc(m.id)}" class="w-4 h-4 accent-violet-600" ${on ? 'checked' : ''}><span class="truncate">${esc(m.name)}</span></label>${right}</div>`;
        }).join('');
        return sum + `<div class="mt-1 rounded-xl bg-white border border-slate-200 p-2"><div class="flex flex-wrap gap-1 text-[11px] font-bold mb-1" role="group" aria-label="How to split">${MODES.map(([k, lab]) => `<button type="button" data-sl="${i}" data-mode="${k}" aria-pressed="${l.mode === k}" class="tap-s px-2.5 py-1 rounded-lg ${l.mode === k ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-600'}">${lab}</button>`).join('')}</div>
            <div class="divide-y divide-slate-100">${people}</div><p data-sl="${i}" data-sum class="mt-1 text-[11px] text-slate-500"></p></div>`;
    },
    // Receipt photo (same reader as the transaction log): fills the first item, and can list every purchased line as an item
    scanHtml() {
        const sc = this.scan || {};
        const list = sc.items && sc.items.length >= 2 ? `<br><button type="button" data-scanlist class="underline font-bold text-violet-700">List ${sc.items.length} items as separate entries</button> <span class="text-slate-400">${sc.same ? '(adds up to the total)' : '(items add up to ' + money(sc.sum) + (sc.total != null ? ', total is ' + money(sc.total) : '') + '; check)'}</span>` : '';
        return `<p data-scanmsg role="status" aria-live="polite" class="${sc.msg ? '' : 'hidden '}text-[11px] ${sc.bad ? 'text-amber-700' : 'text-slate-500'}">${esc(sc.msg || '')}${list}</p>`;
    },
    async scanReceipt(file) {
        const d = this.draft, say = (t, bad) => { this.scan = { ...(this.scan || {}), msg: t, bad: !!bad }; const el = document.querySelector('#groupsBody [data-scanmsg]'); if (el) { el.classList.remove('hidden'); el.textContent = t; el.className = 'text-[11px] ' + (bad ? 'text-amber-700' : 'text-slate-500'); } };
        this.scan = null; say('Reading the receipt… the first scan downloads the reader (a few MB).');
        try {
            const { ReceiptScan } = await import('./receipt-scan.js');
            const r = await ReceiptScan.scan(file, { onProgress: (t) => say(t) });
            if (this.draft !== d) return;
            const l0 = d.lines[0], notes = [];
            if (r.total != null) { l0.amount = r.total.toFixed(2); notes.push(money(r.total)); } else notes.push('No total found, type the amount');
            if (r.date) { d.date = r.date; notes.push(r.date); } else notes.push('check the date');
            if (r.merchant && !String(l0.title).trim()) { l0.title = r.merchant; notes.push(r.merchant); }
            const items = r.items || [], sum = Math.round(items.reduce((t, i) => t + i.amount, 0) * 100) / 100;
            this.syncTotal();
            this.scan = { msg: `${r.total != null && r.date ? 'Filled' : 'Partly filled'}: ${notes.join(' · ')}. Check it against the receipt, then save.`, bad: r.total == null || !r.date, items, sum, total: r.total, merchant: r.merchant, same: r.total != null && Math.abs(sum - r.total) < 0.01 };
            this.render();
        } catch (e) { say(String(e.message || 'Could not read the receipt.') + ' You can still type it in.', true); }
    },
    // Replace the first item with one item per purchased line (group and sub-groups copied from the first); nothing is saved yet
    listScanItems() {
        const d = this.draft, sc = this.scan; if (!sc?.items?.length) return;
        const base = d.lines[0];
        d.lines = sc.items.map((it) => this.newLine({ title: it.name, amount: it.amount.toFixed(2), who: new Set(base.who) }));
        this.syncTotal();
        this.scan = { ...sc, items: null, msg: `Listed ${d.lines.length} items${sc.merchant ? ' from ' + sc.merchant : ''}. Check each one, set its group if needed, then save.`, bad: false };
        this.render();
    },
    // What each mode types in (shares start at 1 each)
    valsFor(l) { l = l || this.draft.lines[0]; if (l.mode !== 'shares') return l.val[l.mode] || {}; const v = {}; l.who.forEach((id) => { v[id] = l.val.shares[id] ?? '1'; }); return v; },
    // One item's split as the server will get it, people in the group's order
    calcSplit(amount, l) {
        l = l || this.draft.lines[0];
        const ids = this.g.members.map((m) => m.id).filter((id) => l.who.has(id));
        return computeShares(l.mode, amount ?? l.amount, ids, l.mode === 'custom' ? l.custom : this.valsFor(l));
    },
    eqText(id, l) {
        l = l || this.draft.lines[0];
        if (!(Number(String(l.amount).replace(/,/g, '')) > 0) || !l.who.has(id) || l.mode === 'custom') return '';
        const s = this.calcSplit(undefined, l).shares.find((x) => x.memberId === id);
        return s ? money(s.amount) : '';
    },
    refreshEq() { const d = this.draft; if (!d?.lines) return; document.querySelectorAll('#groupsBody [data-eq]').forEach((el) => { el.textContent = this.eqText(el.dataset.eq, d.lines[Number(el.dataset.sl)]); }); },
    sumCheck() {
        const d = this.draft; if (!d || !d.lines) return;
        const pe = document.querySelector('#groupsBody [data-paysum]');
        if (pe) {
            const a = Number(d.amount) || 0, t = [...d.payWho].reduce((x, id) => x + (Number(d.payAmt[id]) || 0), 0), r = Math.round((a - t) * 100) / 100;
            pe.textContent = r === 0 ? 'Payments add up.' : r > 0 ? `${money(r)} left to assign` : `${money(-r)} over`;
            pe.className = 'mt-1 text-[11px] ' + (r === 0 ? 'text-emerald-600' : 'text-amber-600');
        }
        document.querySelectorAll('#groupsBody [data-sum]').forEach((el) => {
            const l = d.lines[Number(el.dataset.sl)]; if (!l) return;
            const amt = Number(String(l.amount).replace(/,/g, '')) || 0;
            if (l.mode === 'equal') { el.textContent = l.who.size ? `${l.who.size} ${l.who.size === 1 ? 'person' : 'people'}, split equally` : 'Pick at least one person'; el.className = 'mt-1 text-[11px] text-slate-500'; return; }
            const r = this.calcSplit(undefined, l), ok = !r.error;
            el.textContent = !(amt > 0) ? { custom: 'Enter the amount first.', percent: 'Enter the amount, then the percent for each person.', shares: 'Enter the amount first. Each share is a part, so 2 pays double 1.', adjust: 'Enter the amount first. Adjustments are extras one person pays on top of an equal split.' }[l.mode] : (r.note || r.error || '');
            el.className = 'mt-1 text-[11px] ' + (!(amt > 0) ? 'text-slate-500' : ok ? 'text-emerald-600' : 'text-amber-600');
        });
    },
    // A rejected expense is explained next to the part that is wrong (payments, split, or the form as a whole)
    itemError(msg, line) {
        const m = String(msg || 'Could not save.');
        const el = this.draft?.pay ? document.querySelector(/different people|gave|received/i.test(m) ? '#groupsBody select[data-f="to"]' : '#groupsBody [data-f="amount"]')
            : /pay/i.test(m) && document.querySelector('#groupsBody [data-paysum]') ? document.querySelector('#groupsBody [data-paysum]')
            : /share|split|person|people|add up/i.test(m) ? document.querySelector(`#groupsBody [data-sum]${line != null ? `[data-sl="${line}"]` : ''}`) : document.querySelector('#groupsBody [data-lf="amount"]');
        window.FormKit.setError(el, m);
        el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    },
    async saveItem() {
        const d = this.draft;
        if (!d.pay && !d.mainGroup && !d.grpOpen) { this.draft.grpOpen = true; this.render(); } // the required main group must be visible to be flagged
        if (!window.FormKit.validate(document.getElementById('groupsBody'))) return;
        if (d.pay) {
            if (d.from === d.to) return this.itemError('Choose two different people.');
            const r = await post({ action: 'save_group_item', groupId: this.g.id, id: d.id, title: d.title, amount: Number(d.amount), date: d.date, transfer: { from: d.from, to: d.to } });
            if (r.status !== 'success') { this.itemError(r.message); return; }
            await this.refresh(); this.view = 'detail'; this.tab = 'items'; this.render(); return;
        }
        const lines = d.lines;
        const base = (l) => ({ action: 'save_group_item', groupId: this.g.id, title: l.title, amount: Number(String(l.amount).replace(/,/g, '')), date: d.date, mainGroup: d.mainGroup, s1: d.subs[0], s2: d.subs[1], s3: d.subs[2], s4: d.subs[3], s5: d.subs[4] });
        const split = (l, amount) => {
            if (!l.who.size) return { error: 'Pick at least one person who shares it.' };
            if (l.mode === 'equal') return { participants: [...l.who] };
            const r = this.calcSplit(amount, l); if (r.error) return { error: r.error };
            return { custom: r.shares.filter((x) => x.amount > 0) };
        };
        const total = Math.round(lines.reduce((t, l) => t + (Number(String(l.amount).replace(/,/g, '')) || 0), 0) * 100) / 100;
        const contrib = d.multi ? [...d.payWho].map((memberId) => ({ memberId, amount: Number(d.payAmt[memberId]) || 0 })) : null;
        if (contrib) {
            const sum = Math.round(contrib.reduce((t, c) => t + c.amount, 0) * 100) / 100;
            if (sum !== total) return this.itemError(`The payments add up to ${money(sum)} but the total is ${money(total)}.`);
        }
        // Several payers: each pays the same share of every item, the last one takes the rounding
        const payersFor = (amount) => {
            let left = amount;
            return contrib.map((c, k) => { const a = k === contrib.length - 1 ? Math.round(left * 100) / 100 : Math.round(amount * c.amount / total * 100) / 100; left -= a; return { memberId: c.memberId, amount: a }; }).filter((x) => x.amount > 0);
        };
        // Work out every item first so nothing is saved when one of them is wrong
        const posts = [];
        for (const [i, l] of lines.entries()) {
            const p = { ...base(l), ...(d.id ? { id: d.id } : {}) };
            if (contrib) p.payers = payersFor(p.amount); else p.payer = d.payer;
            const sp = split(l, p.amount);
            if (sp.error) { if (!l.open) { l.open = true; this.render(); } this.itemError(sp.error, i); return; }
            posts.push({ ...p, ...sp });
        }
        let saved = 0;
        for (const p of posts) {
            const r = await post(p);
            if (r.status !== 'success') {
                if (!saved) { this.itemError(r.message); return; }
                await this.refresh(); this.say(`Saved ${saved} of ${posts.length}. "${p.title}" failed: ${r.message || 'could not save'}.`); return;
            }
            saved++;
        }
        this.scan = null;
        await this.refresh(); this.view = 'detail'; this.tab = 'items'; this.render();
        if (saved > 1) window.Toast.show(`Saved ${saved} expenses. Your share is in Finances.`, { kind: 'success' });
    },

    // ---- events ----
    // File chosen / date format changed on the import screen
    async onIoChange(t) {
        const io = this.io; if (!io) return;
        try {
            if (t.id === 'groupsImportFile' && t.files[0]) { io.name = t.files[0].name; io.matrix = await IO.readFile(t.files[0]); }
            if (t.dataset.iofmt !== undefined) io.fmt = t.value;
            io.failed = null;
            io.rows = io.matrix ? IO.parseRows(io.matrix, this.g, io.fmt) : null;
        } catch (err) { io.rows = null; this.render(); window.Toast.show(err.message || 'Could not read that file.', { kind: 'error' }); return; }
        this.render();
    },
    async runImport() {
        const io = this.io; if (!io?.rows || this.busy) return;
        const good = io.rows.filter((r) => !r.errors.length);
        this.busy = true;
        const r = await post({ action: 'import_group_items', groupId: this.g.id, items: good.map((x) => x.item) });
        this.busy = false;
        if (r.status !== 'success') { window.Toast.show(r.message || 'Import failed.', { kind: 'error' }); return; }
        await this.refresh();
        if (r.failed?.length) {
            io.failed = r.failed.map((f) => ({ line: good[f.index].line, message: f.message }));
            io.rows = io.rows.filter((x) => x.errors.length || io.failed.some((f) => f.line === x.line));
            this.render();
        } else { this.view = 'detail'; this.tab = 'items'; this.render(); }
        window.Toast.show(`Imported ${r.saved} expense${r.saved === 1 ? '' : 's'}. Your share is in Finances.`, { kind: 'success' });
    },
    onInput(e) {
        if (this.view === 'import') { if (e.type === 'change') this.onIoChange(e.target); return; }
        const t = e.target, d = this.draft;
        if (t.dataset.asproject !== undefined) { if (e.type === 'change') this.setAsProject(t.checked); return; }
        if (!d) return;
        if (t.dataset.scanfile !== undefined) { if (e.type !== 'change') return; const f = t.files && t.files[0]; t.value = ''; if (f) this.scanReceipt(f); return; }
        const f = t.dataset.f;
        if (f && (this.view === 'form' || this.view === 'item')) {
            if (f === 'guest') return;
            d[f] = t.value;
            if (this.view === 'item' && (f === 'amount')) { this.sumCheck(); this.refreshEq(); }
        }
        if (t.dataset.pickguest !== undefined) { const n = t.dataset.pickguest; if (t.checked) { if (!d.guests.includes(n)) d.guests.push(n); } else d.guests = d.guests.filter((x) => x !== n); }
        if (t.dataset.pick !== undefined) { t.checked ? d.picked.add(t.dataset.pick) : d.picked.delete(t.dataset.pick); }
        const sl = t.dataset.sl !== undefined && d.lines ? d.lines[Number(t.dataset.sl)] : null;
        if (t.dataset.who !== undefined && sl) { t.checked ? sl.who.add(t.dataset.who) : sl.who.delete(t.dataset.who); if (e.type === 'change') this.render(); }
        if (t.dataset.lf !== undefined) {
            const l = d.lines[Number(t.dataset.li)];
            if (l) {
                l[t.dataset.lf] = t.value;
                if (t.dataset.lf === 'amount') {
                    this.syncTotal(); this.sumCheck();
                    this.refreshEq();
                    const lt = document.querySelector('#groupsBody [data-linetotal]'); if (lt) lt.textContent = `${d.lines.length} items · ${money(Number(d.amount) || 0)}`;
                }
            }
        }
        if (t.dataset.sub !== undefined) d.subs[Number(t.dataset.sub)] = t.value;
        if (t.dataset.payw !== undefined) { t.checked ? d.payWho.add(t.dataset.payw) : d.payWho.delete(t.dataset.payw); if (e.type === 'change') this.render(); }
        if (t.dataset.paya !== undefined) { d.payAmt[t.dataset.paya] = t.value; this.sumCheck(); }
        if (t.dataset.cust !== undefined || t.dataset.paya !== undefined || t.dataset.who !== undefined || t.dataset.payw !== undefined) document.querySelectorAll('#groupsBody [data-sum], #groupsBody [data-paysum]').forEach((x) => window.FormKit.clear(x));
        if (t.dataset.cust !== undefined && sl) { sl.custom[t.dataset.cust] = t.value; this.sumCheck(); }
        if (t.dataset.val !== undefined && sl) {
            sl.val[sl.mode][t.dataset.val] = t.value; this.sumCheck();
            this.refreshEq();
            document.querySelectorAll('#groupsBody [data-sum]').forEach((x) => window.FormKit.clear(x));
        }
    },
    async setAsProject(on) {
        const r = await post({ action: 'set_group_project', id: this.g.id, asProject: on });
        if (r.status !== 'success') { this.say(r.message || 'Could not change that.'); await this.refresh(); return this.render(); }
        await this.refresh(); this.render();
        window.Toast.show(on ? 'Your share now goes under a project in Finances.' : 'Your share is now booked as ordinary expenses.', { kind: 'success', key: 'grp-proj' });
    },
    async onClick(e) {
        const b = e.target.closest('button'); if (!b) return;
        if ('export' in b.dataset) return IO.exportCsv(this.g);
        if ('import' in b.dataset) { this.io = { rows: null, fmt: 'mdy', name: '', matrix: null }; this.view = 'import'; return this.render(); }
        if ('iotemplate' in b.dataset) return IO.templateCsv();
        if ('doimport' in b.dataset) return this.runImport();
        const ds = b.dataset;
        if (ds.open) return this.openGroup(ds.open);
        if ('new' in ds) return this.newGroup();
        if ('saveform' in ds) return this.saveForm();
        if ('addguest' in ds) {
            const inp = document.querySelector('#groupsBody [data-f="guest"]'), n = inp.value.trim();
            if (!n) return;
            const have = [...this.guestList, ...this.draft.guests].find((x) => x.toLowerCase() === n.toLowerCase());
            if (have) { if (!this.draft.guests.includes(have)) this.draft.guests.push(have); return this.render(); }
            const r = await post({ action: 'save_guest', name: n });
            if (r.status === 'success') this.guestList = r.guests;
            this.draft.guests.push(n); return this.render();
        }
        if (ds.delguest !== undefined) {
            const r = await post({ action: 'delete_guest', name: ds.delguest });
            if (r.status === 'success') this.guestList = r.guests;
            this.draft.guests = this.draft.guests.filter((x) => x !== ds.delguest); return this.render();
        }
        if ('rename' in ds) {
            const n = (prompt('Group name (only you see this name)', this.g.name) || '').trim();
            if (!n || n === this.g.name) return;
            const r = await post({ action: 'rename_group', id: this.g.id, name: n });
            if (r.status !== 'success') return this.say(r.message || 'Could not rename.');
            await this.refresh(); return this.render();
        }
        if (ds.rmmember) {
            if (!confirm('Remove this person from the group?')) return;
            const r = await post({ action: 'remove_group_member', id: this.g.id, memberId: ds.rmmember });
            if (r.status !== 'success') return this.say(r.message);
            await this.refresh(); return this.editMembers();
        }
        if (ds.tab) { this.tab = ds.tab; return this.render(); }
        if ('people' in ds) return this.editMembers();
        if ('togglegrp' in ds) { const d = this.draft; d.grpOpen = !d.grpOpen; return this.render(); }
        if ('addsub' in ds) { this.draft.subShown = Math.min(5, this.draft.subShown + 1); return this.render(); }
        if (ds.togglesplit !== undefined) { const l = this.draft.lines[Number(ds.togglesplit)]; l.open = !l.open; return this.render(); }
        if ('addline' in ds) {
            const d = this.draft, last = d.lines[d.lines.length - 1];
            d.lines.push(this.newLine({ who: new Set(last.who) }));
            this.syncTotal(); return this.render();
        }
        if (ds.rmline !== undefined) { const d = this.draft; if (d.lines.length > 1) { d.lines.splice(Number(ds.rmline), 1); this.syncTotal(); this.render(); } return; }
        if (ds.row) { this.openItem = this.openItem === ds.row ? null : ds.row; return this.render(); }
        if (ds.vote !== undefined) {
            const approve = ds.vote === '1';
            const r = await post({ action: 'respond_group_action', id: this.g.id, approve });
            if (r.status !== 'success') return this.say(r.message);
            if (r.done) {
                if (this.g.pending?.kind === 'delete') { this.g = null; return this.loadList(); }
            }
            await this.refresh(); return this.render();
        }
        if (ds.propose) {
            const many = this.g.members.filter((m) => m.userId && m.id !== this.g.meId).length > 0;
            const del = ds.propose === 'delete';
            const msg = del ? (many ? 'Ask everyone in the group to delete it? It is deleted once every member with an account agrees, and each person\'s shares leave their Finances.' : 'Delete this group? Its expenses are removed from your Finances.')
                : (many ? 'Ask everyone to reopen this group? It reopens once every member with an account agrees. The settle-up entries are removed.' : 'Reopen this group? The settle-up entries are removed.');
            if (!confirm(msg)) return;
            const r = await post({ action: 'propose_group_action', id: this.g.id, kind: ds.propose });
            if (r.status !== 'success') return this.say(r.message);
            if (r.done && del) { this.g = null; return this.loadList(); }
            await this.refresh(); return this.render();
        }
        if ('additem' in ds) return this.newItem();
        if ('addpay' in ds) return this.newPay();
        if (ds.edititem) return this.newItem(this.g.items.find((i) => i.id === ds.edititem));
        if (ds.delitem) {
            const wasPay = (this.g.items.find((x) => x.id === ds.delitem) || {}).transfer;
            if (!confirm(wasPay ? 'Delete this payment?' : 'Delete this expense?')) return;
            const r = await post({ action: 'delete_group_item', groupId: this.g.id, id: ds.delitem });
            if (r.status !== 'success') return this.say(r.message);
            await this.refresh(); return this.render();
        }
        if ('multipay' in ds) {
            const d = this.draft; d.multi = !d.multi;
            if (d.multi && d.payWho.size <= 1) { d.payWho = new Set([d.payer]); d.payAmt = { [d.payer]: d.amount }; }
            else if (!d.multi) d.payer = [...d.payWho][0] || d.payer;
            return this.render();
        }
        if (ds.mode) {
            const l = this.draft.lines[Number(ds.sl)];
            // Typing exact amounts after another mode starts from what that mode worked out
            if (ds.mode === 'custom' && ['percent', 'shares', 'adjust'].includes(l.mode) && !Object.values(l.custom).some((v) => Number(v) > 0)) {
                const r = this.calcSplit(undefined, l); if (!r.error) r.shares.forEach((x) => { l.custom[x.memberId] = x.amount ? String(x.amount) : ''; });
            }
            l.mode = ds.mode; return this.render();
        }
        if ('shareimg' in ds) {
            try { await openImagePreview(this.g); } catch (err) { window.Toast.show(err.message || 'Could not make the picture.', { kind: 'error', key: 'grp-img' }); }
            return;
        }
        if ('share' in ds) {
            const r = await shareSummary(this.g);
            if (r === 'copied') window.Toast.show('Summary copied. Paste it in any chat.', { kind: 'success', key: 'grp-share' });
            else if (r === 'failed') window.Toast.show('Could not share or copy the summary.', { kind: 'error', key: 'grp-share' });
            return;
        }
        if ('scanlist' in ds) return this.listScanItems();
        if ('saveitem' in ds) return this.saveItem();
        if ('settle' in ds) {
            if (!confirm('Settle up this group? Expenses lock and the balances are filed on each person\'s Balance sheet.')) return;
            const r = await post({ action: 'settle_group', id: this.g.id });
            if (r.status !== 'success') return this.say(r.message);
            await this.refresh(); return this.render();
        }
    }
};
window.GroupManager = GroupManager;
