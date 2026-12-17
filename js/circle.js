// js/circle.js - My circle: add other users as friends (they must accept). Lives in the Profile screen;
// pending requests also show in the notification bell.
import { CONFIG, API } from './globals.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const post = (data) => API.post(CONFIG.ENDPOINTS.POST_ACTION, data);

// An invite link (?circle=CODE) is remembered until the person is signed in
try {
    const c = new URLSearchParams(location.search).get('circle');
    if (c) {
        sessionStorage.setItem('pendingCircle', c);
        const u = new URL(location.href); u.searchParams.delete('circle');
        history.replaceState(null, '', u.pathname + u.search + u.hash);
    }
} catch (e) { /* optional */ }

export const CircleManager = {
    code: '', friends: [], incoming: [], outgoing: [], splitsIn: [], splitsOut: [], loaded: false, busy: false,

    injectComponent() {
        const host = document.getElementById('splitFriendsHost');
        if (!host || document.getElementById('circleCard')) return;
        host.insertAdjacentHTML('beforeend', `
        <div id="circleCard" class="bg-white border border-slate-200 rounded-2xl p-4">
            <div class="flex items-center justify-between">
                <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400"><i class="fas fa-user-group mr-1.5"></i>My circle</h3>
                <span id="circleCount" class="text-[11px] font-bold text-slate-400"></span>
            </div>
            <form id="circleAddForm" class="mt-3 relative" autocomplete="off">
                <i class="fas fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-xs pointer-events-none"></i>
                <input id="circleAddInput" type="search" aria-label="Search people" placeholder="Search by name or username" class="w-full h-10 pl-8 pr-3 rounded-xl border border-slate-200 bg-gray-50 text-sm outline-none focus:border-blue-400">
            </form>
            <div id="circleResults" class="mt-1"></div>
            <p id="circleMsg" class="hidden mt-2 text-xs font-semibold"></p>
            <div id="circleList" class="mt-3"></div>
            <div class="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <div class="min-w-0"><p class="text-[10px] font-bold uppercase tracking-wider text-slate-400">My invite code</p><p id="circleCode" class="font-mono font-bold text-slate-800 tracking-widest">········</p></div>
                <div class="flex gap-2 shrink-0">
                    <button type="button" id="circleCopyBtn" class="h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"><i class="fas fa-copy mr-1"></i>Copy</button>
                    <button type="button" id="circleShareBtn" class="h-9 px-3 rounded-xl border border-blue-200 bg-white text-xs font-bold text-blue-700"><i class="fas fa-share-nodes mr-1"></i>Invite link</button>
                </div>
            </div>
        </div>`);
        const input = document.getElementById('circleAddInput');
        document.getElementById('circleAddForm').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(this._t); this.search(input.value); });
        input.addEventListener('input', () => { clearTimeout(this._t); this._t = setTimeout(() => this.search(input.value), 300); });
        document.getElementById('circleResults').addEventListener('click', (e) => {
            const b = e.target.closest('[data-circle-add]');
            if (b) this.request(b.dataset.circleAdd);
        });
        document.getElementById('circleList').addEventListener('click', (e) => this.onClick(e));
        document.getElementById('circleCopyBtn').addEventListener('click', () => this.copy(this.code));
        document.getElementById('circleShareBtn').addEventListener('click', () => this.share());
        document.querySelectorAll('[data-ptab-btn]').forEach((b) => b.addEventListener('click', () => this.showTab(b.dataset.ptabBtn)));
        document.querySelectorAll('[data-stab-btn]').forEach((b) => b.addEventListener('click', () => this.showSplitTab(b.dataset.stabBtn)));
        this.showTab(this.ptab);
        this.showSplitTab(this.stab);
        this.render();
        // Opened from a friend's invite link: go to Split > Friends once signed in
        try { if (sessionStorage.getItem('pendingCircle')) setTimeout(() => { if (localStorage.getItem('teachingPortalUser')) { this.stab = 'friends'; location.hash = '#/split'; } }, 0); } catch (e) { /* optional */ }
    },

    ptab: 'account', stab: 'groups',
    // Profile has two tabs: Account, Settings. Split has two: Groups, Friends.
    showSplitTab(name) {
        this.stab = name;
        document.querySelectorAll('[data-stab]').forEach((el) => el.classList.toggle('hidden', el.dataset.stab !== name));
        document.querySelectorAll('[data-stab-btn]').forEach((b) => {
            const on = b.dataset.stabBtn === name;
            b.className = `flex-1 py-2 rounded-lg ${on ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500'}`;
            b.setAttribute('aria-selected', String(on));
        });
        if (name === 'friends') this.load();
    },
    showTab(name) {
        this.ptab = name;
        document.querySelectorAll('[data-ptab]').forEach((el) => el.classList.toggle('hidden', el.dataset.ptab !== name));
        document.querySelectorAll('[data-ptab-btn]').forEach((b) => {
            const on = b.dataset.ptabBtn === name;
            b.className = `flex-1 py-2 rounded-lg ${on ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500'}`;
            b.setAttribute('aria-selected', String(on));
        });

    },

    onClick(e) {
        const b = e.target.closest('[data-circle]');
        if (!b) return;
        const id = Number(b.dataset.id);
        if (b.dataset.circle === 'accept') this.respond(id, true);
        else if (b.dataset.circle === 'decline') this.respond(id, false);
        else if (b.dataset.circle === 'cancel') this.remove(id, 'Cancel this request?');
        else if (b.dataset.circle === 'remove') this.remove(id, `Remove ${b.dataset.name} from your circle?`);
        else if (b.dataset.circle === 'split-accept') this.respondSplit(b.dataset.id, true);
        else if (b.dataset.circle === 'split-decline') this.respondSplit(b.dataset.id, false);
        else if (b.dataset.circle === 'split-cancel') { if (confirm('Cancel this split?')) this.respondSplit(b.dataset.id, null); }
    },

    say(text, bad) {
        const m = document.getElementById('circleMsg');
        if (!m) return;
        m.textContent = text || '';
        m.className = `mt-2 text-xs font-semibold ${bad ? 'text-red-600' : 'text-emerald-700'} ${text ? '' : 'hidden'}`;
    },

    async load() {
        try {
            const r = await post({ action: 'get_circle' });
            if (r?.status !== 'success') return;
            this.code = r.code; this.friends = r.friends || []; this.incoming = r.incoming || []; this.outgoing = r.outgoing || []; this.splitsIn = r.splitsIn || []; this.splitsOut = r.splitsOut || [];
            this.loaded = true;
        } catch (e) { return; }
        this.render();
        window.FinanceManager?.renderUpcoming?.();
        this.handlePending();
    },
    refreshQuiet() { return this.load(); },

    // Opened from a friend's invite link: ask before sending the request
    handlePending() {
        let code = null;
        try { code = sessionStorage.getItem('pendingCircle'); sessionStorage.removeItem('pendingCircle'); } catch (e) { /* optional */ }
        if (!code || !this.loaded) return;
        if (code.toUpperCase() === this.code) return;
        if (confirm('You opened an invite link. Send a circle request to that person?')) this.request(code);
    },

    // Facebook-style: results appear while typing. A full email or invite code works too.
    async search(text) {
        const q = String(text || '').trim();
        const box = document.getElementById('circleResults');
        if (!box) return;
        const mine = ++this._seq || (this._seq = 1);
        if (q.length < 2) { box.innerHTML = ''; return; }
        let people = [];
        try { const r = await post({ action: 'circle_search', q }); if (r?.status === 'success') people = r.people || []; } catch (e) { box.innerHTML = '<p class="text-xs text-slate-400 py-2">You are offline.</p>'; return; }
        if (mine !== this._seq) return; // a newer search is running
        const state = { friend: '<span class="text-[11px] font-bold text-emerald-700"><i class="fas fa-check mr-1"></i>Friends</span>', sent: '<span class="text-[11px] font-bold text-slate-400">Requested</span>', incoming: '<span class="text-[11px] font-bold text-blue-600">Sent you a request</span>' };
        const rows = people.map((p) => this.row(p, p.relation === 'none' ? `<button type="button" data-circle-add="${esc(p.username)}" class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-bold shrink-0"><i class="fas fa-user-plus mr-1"></i>Add</button>` : state[p.relation])).join('');
        const direct = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(q) || /^[A-Za-z0-9-]{8,9}$/.test(q) && /\d|[A-Z]/.test(q) && q.replace('-', '').length === 8
            ? `<li class="py-2"><button type="button" data-circle-add="${esc(q)}" class="w-full text-left text-sm font-semibold text-blue-700"><i class="fas fa-user-plus mr-2"></i>Send a request to “${esc(q)}”</button></li>` : '';
        box.innerHTML = rows || direct ? `<ul class="divide-y divide-slate-100 border border-slate-100 rounded-xl px-3 bg-white shadow-sm">${rows}${direct}</ul>` : '<p class="text-xs text-slate-400 px-1 py-2">No one found. Try their username, or paste their email or invite code.</p>';
    },

    async request(text) {
        const to = String(text || '').trim();
        if (!to || this.busy) return;
        this.busy = true; this.say('');
        try {
            const r = await post({ action: 'circle_request', to });
            if (r?.status === 'success') { this.say(r.message); const i = document.getElementById('circleAddInput'); if (i) i.value = ''; const rb = document.getElementById('circleResults'); if (rb) rb.innerHTML = ''; await this.load(); }
            else this.say(r?.message || 'Could not send the request.', true);
        } catch (e) { this.say('You are offline.', true); }
        this.busy = false;
    },

    async respond(id, accept) {
        try {
            const r = await post({ action: 'circle_respond', id, accept });
            if (r?.status !== 'success') this.say(r?.message || 'Could not update.', true);
        } catch (e) { this.say('You are offline.', true); return; }
        await this.load();
    },

    async respondSplit(id, accept) {
        try {
            const r = await post(accept === null ? { action: 'cancel_split', id } : { action: 'respond_split', id, accept });
            if (r?.status !== 'success') this.say(r?.message || 'Could not update.', true);
            else if (accept) window.FinanceManager?.loadBalance?.();
        } catch (e) { this.say('You are offline.', true); return; }
        await this.load();
    },

    async remove(id, ask) {
        if (ask && !confirm(ask)) return;
        try {
            const r = await post({ action: 'circle_remove', id });
            if (r?.status !== 'success') this.say(r?.message || 'Could not remove.', true);
        } catch (e) { this.say('You are offline.', true); return; }
        await this.load();
    },

    inviteUrl() { return `${location.origin}${location.pathname}?circle=${encodeURIComponent(this.code)}`; },
    async copy(text) {
        try { await navigator.clipboard.writeText(text); this.say('Copied.'); } catch (e) { this.say(text); }
    },
    async share() {
        if (!this.code) return;
        const text = `Add me to your circle in My Finances. Open this link, or use my code ${this.code}.`;
        if (navigator.share) { try { await navigator.share({ title: 'My circle', text, url: this.inviteUrl() }); return; } catch (e) { if (e.name === 'AbortError') return; } }
        this.copy(this.inviteUrl());
    },

    avatar(p) {
        const initial = esc(String(p.name || p.username || '?').trim().charAt(0).toUpperCase());
        return p.avatar
            ? `<img src="${esc(p.avatar)}" alt="" class="w-9 h-9 rounded-full object-cover bg-slate-100 shrink-0">`
            : `<span class="w-9 h-9 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center shrink-0">${initial}</span>`;
    },
    row(p, actions) {
        return `<li class="py-2 flex items-center gap-3">${this.avatar(p)}<span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(p.name)}</span><span class="block text-[11px] text-slate-400 truncate">@${esc(p.username)}</span></span>${actions}</li>`;
    },
    render() {
        const list = document.getElementById('circleList');
        if (!list) return;
        const pb = document.getElementById('profCircleBadge');
        if (pb) { pb.textContent = this.incoming.length; pb.classList.toggle('hidden', !this.incoming.length); }
        const nd = document.getElementById('splitNavBadge'); if (nd) nd.classList.toggle('hidden', !(this.incoming.length + this.splitsIn.length));
        const code = document.getElementById('circleCode'); if (code && this.code) code.textContent = this.code;
        const cnt = document.getElementById('circleCount'); if (cnt) cnt.textContent = this.friends.length ? `${this.friends.length} friend${this.friends.length > 1 ? 's' : ''}` : '';
        const sect = (title, rows) => rows ? `<p class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mt-2">${title}</p><ul class="divide-y divide-slate-100">${rows}</ul>` : '';
        const inc = this.incoming.map((p) => this.row(p, `<span class="flex gap-1.5 shrink-0"><button type="button" data-circle="accept" data-id="${p.id}" class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-bold">Accept</button><button type="button" data-circle="decline" data-id="${p.id}" class="h-8 px-3 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold">Decline</button></span>`)).join('');
        const out = this.outgoing.map((p) => this.row(p, `<button type="button" data-circle="cancel" data-id="${p.id}" class="shrink-0 text-[11px] font-bold text-slate-500 border border-slate-200 rounded-lg px-2 py-1">Cancel</button>`)).join('');
        const fr = this.friends.map((p) => this.row(p, `<button type="button" data-circle="remove" data-id="${p.id}" data-name="${esc(p.name)}" class="shrink-0 text-slate-300 hover:text-red-500 px-2 py-1" aria-label="Remove ${esc(p.name)}"><i class="fas fa-user-minus text-xs"></i></button>`)).join('');
        const money = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const splitRow = (title, sub, actions) => `<li class="py-2 flex items-center gap-3"><span class="w-9 h-9 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center shrink-0"><i class="fas fa-receipt"></i></span><span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${title}</span><span class="block text-[11px] text-slate-400 truncate">${sub}</span></span>${actions}</li>`;
        const sin = this.splitsIn.map((s) => splitRow(`${esc(s.from)} · ${money(s.amount)}`, esc(s.description || 'Shared expense'), `<span class="flex gap-1.5 shrink-0"><button type="button" data-circle="split-accept" data-id="${esc(s.id)}" class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-bold">Accept</button><button type="button" data-circle="split-decline" data-id="${esc(s.id)}" class="h-8 px-3 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold">Decline</button></span>`)).join('');
        const sout = this.splitsOut.map((s) => splitRow(`${esc(s.to)} · ${money(s.amount)}`, esc(s.description || 'Shared expense'), s.status === 'pending' ? `<button type="button" data-circle="split-cancel" data-id="${esc(s.id)}" class="shrink-0 text-[11px] font-bold text-slate-500 border border-slate-200 rounded-lg px-2 py-1">Waiting · Cancel</button>` : '<span class="shrink-0 text-[11px] font-bold text-emerald-700"><i class="fas fa-check mr-1"></i>Accepted</span>')).join('');
        list.innerHTML = sect(`Split requests · ${this.splitsIn.length}`, sin) + sect('Splits you shared', sout) + sect(`Requests · ${this.incoming.length}`, inc) + sect('Friends', fr) + sect('Waiting for them to accept', out)
            || (this.loaded ? '<p class="text-sm text-slate-400 text-center py-3">No one in your circle yet. Add a friend by username, email or invite code.</p>' : '');
    },

    // ---- Split with friends (inside the Log transaction form) ----
    splitHtml(idx) {
        return `<div id="finSplitWrap_${idx}" class="hidden mt-1.5">
            <label class="flex items-center gap-1.5 text-[12px] font-semibold text-slate-600 cursor-pointer select-none"><input type="checkbox" id="finSplit_${idx}" class="w-4 h-4 accent-violet-600"> Split with friends</label>
            <div id="finSplitBox_${idx}" class="hidden mt-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2">
                <div class="flex gap-1 text-[11px] font-bold mb-1.5"><button type="button" data-split-mode="equal" class="px-2.5 py-1 rounded-lg">Equal</button><button type="button" data-split-mode="custom" class="px-2.5 py-1 rounded-lg">Custom</button></div>
                <div id="finSplitList_${idx}" class="space-y-1"></div>
                <div id="finSplitGuests_${idx}" class="space-y-1 mt-1"></div>
                <button type="button" data-split-guest class="mt-1.5 text-[11px] font-bold text-violet-700"><i class="fas fa-user-plus mr-1"></i>Add a guest (no account)</button>
                <p id="finSplitSum_${idx}" class="mt-1.5 text-[11px] text-slate-500"></p>
            </div>
        </div>`;
    },
    wireSplit(div, idx) {
        const $ = (s) => div.querySelector(`#${s}_${idx}`);
        const wrap = $('finSplitWrap'), chk = $('finSplit'), box = $('finSplitBox'), list = $('finSplitList'), sum = $('finSplitSum');
        if (!wrap) return;
        let mode = 'equal';
        const total = () => Number($('finAmt')?.value) || 0;
        const r2 = (n) => Math.round(n * 100) / 100;
        const gbox = $('finSplitGuests');
        const rows = () => [...list.querySelectorAll('[data-friend]'), ...gbox.querySelectorAll('[data-guest]')];
        const picked = () => rows().filter((r) => r.dataset.guest !== undefined || r.querySelector('input[type=checkbox]').checked);
        const refresh = () => {
            const sel = picked();
            if (mode === 'equal' && sel.length) {
                const each = Math.floor(total() / (sel.length + 1) * 100) / 100;
                rows().forEach((r) => { const on = r.dataset.guest !== undefined || r.querySelector('input[type=checkbox]').checked; const a = r.querySelector('input[type=number]'); a.readOnly = true; a.value = on ? each.toFixed(2) : ''; });
            } else rows().forEach((r) => { r.querySelector('input[type=number]').readOnly = false; });
            const friendsSum = r2(sel.reduce((a, r) => a + (Number(r.querySelector('input[type=number]').value) || 0), 0));
            const mine = r2(total() - friendsSum);
            sum.textContent = sel.length ? `Others owe you ₱${friendsSum.toFixed(2)} · your share ₱${mine.toFixed(2)}` : 'Pick who shared this expense.';
            sum.className = `mt-1.5 text-[11px] ${mine < 0 ? 'text-red-600 font-bold' : 'text-slate-500'}`;
            div.querySelectorAll('[data-split-mode]').forEach((b) => { const on = b.dataset.splitMode === mode; b.className = `px-2.5 py-1 rounded-lg ${on ? 'bg-violet-600 text-white' : 'bg-white border border-slate-200 text-slate-600'}`; });
        };
        const build = () => {
            const keep = new Set(picked().map((r) => r.dataset.friend));
            list.innerHTML = this.friends.map((f) => `<div data-friend="${esc(f.userId)}" class="flex items-center gap-2"><label class="flex-1 min-w-0 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" class="w-4 h-4 accent-violet-600" ${keep.has(f.userId) ? 'checked' : ''}><span class="truncate">${esc(f.name)}</span></label><span class="text-xs text-slate-400">₱</span><input type="number" min="0" step="0.01" inputmode="decimal" class="w-24 h-8 px-2 rounded-lg border border-slate-200 bg-white text-sm text-right" aria-label="Share of ${esc(f.name)}"></div>`).join('');
            refresh();
        };
        const sync = () => {
            const isExp = ($('finType')?.value || 'Expense') === 'Expense';
            const editing = !!div.querySelector(`#finId_${idx}`)?.value;
            wrap.classList.toggle('hidden', !isExp || editing);
            if (!isExp || editing) chk.checked = false;
            box.classList.toggle('hidden', !chk.checked);
        };
        div.addEventListener('change', (e) => { if (e.target === chk && chk.checked && !list.children.length) build(); sync(); refresh(); });
        div.addEventListener('input', (e) => { if (e.target.id === `finType_${idx}`) sync(); if (e.target.id === `finAmt_${idx}` || list.contains(e.target)) refresh(); });
        div.addEventListener('click', (e) => {
            const b = e.target.closest('[data-split-mode]');
            if (b) { mode = b.dataset.splitMode; refresh(); return; }
            if (e.target.closest('[data-split-guest]')) {
                gbox.insertAdjacentHTML('beforeend', `<div data-guest class="flex items-center gap-2"><input type="text" maxlength="60" placeholder="Guest name" aria-label="Guest name" class="flex-1 min-w-0 h-8 px-2 rounded-lg border border-slate-200 bg-white text-sm"><span class="text-xs text-slate-400">₱</span><input type="number" min="0" step="0.01" inputmode="decimal" class="w-24 h-8 px-2 rounded-lg border border-slate-200 bg-white text-sm text-right" aria-label="Guest share"><button type="button" data-guest-del class="text-slate-300 hover:text-red-500 px-1" aria-label="Remove guest"><i class="fas fa-xmark"></i></button></div>`);
                refresh(); gbox.lastElementChild.querySelector('input').focus(); return;
            }
            const d = e.target.closest('[data-guest-del]');
            if (d) { d.closest('[data-guest]').remove(); refresh(); }
        });
        div.addEventListener('focusout', (e) => { if (e.target.id === `finAmt_${idx}`) setTimeout(refresh, 0); });
        sync();
        if (this.loaded) build(); else this.load().then(build);
    },
    // { shares } when the box is ticked, { error } when it can't be saved, null when no split is wanted
    collectSplit(idx, total) {
        if (!document.getElementById(`finSplit_${idx}`)?.checked) return null;
        const amt = (r) => Math.round((Number(r.querySelector('input[type=number]').value) || 0) * 100) / 100;
        const shares = [...document.querySelectorAll(`#finSplitList_${idx} [data-friend]`)]
            .filter((r) => r.querySelector('input[type=checkbox]').checked)
            .map((r) => ({ userId: r.dataset.friend, amount: amt(r) }));
        const guests = [...document.querySelectorAll(`#finSplitGuests_${idx} [data-guest]`)]
            .map((r) => ({ name: r.querySelector('input[type=text]').value.trim(), amount: amt(r) }));
        if (!shares.length && !guests.length) return { error: 'Pick at least one friend or add a guest, or untick "Split with friends".' };
        if (shares.some((s) => !(s.amount > 0))) return { error: 'Each friend needs a share above zero.' };
        if (guests.some((g) => !g.name || !(g.amount > 0))) return { error: 'Each guest needs a name and a share above zero.' };
        if ([...shares, ...guests].reduce((a, s) => a + s.amount, 0) > Number(total) + 0.005) return { error: 'The shares add up to more than the expense.' };
        return { shares, guests };
    },

    // Notification bell
    count() { return this.incoming.length + this.splitsIn.length; },
    bellHtml() {
        if (!this.incoming.length && !this.splitsIn.length) return '';
        const money = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const srows = this.splitsIn.map((s) => `<li class="py-2 flex items-center gap-3"><span class="w-9 h-9 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center shrink-0"><i class="fas fa-receipt"></i></span><span class="flex-1 min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${esc(s.from)} · ${money(s.amount)}</span><span class="block text-[11px] text-slate-400 truncate">${esc(s.description || 'Shared expense')}</span></span><span class="flex gap-1.5 shrink-0"><button type="button" data-split-accept="${esc(s.id)}" class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-bold">Accept</button><button type="button" data-split-decline="${esc(s.id)}" class="h-8 px-3 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold">Decline</button></span></li>`).join('');
        const rows = this.incoming.map((p) => this.row(p, `<span class="flex gap-1.5 shrink-0"><button type="button" data-circle-accept="${p.id}" class="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-bold">Accept</button><button type="button" data-circle-decline="${p.id}" class="h-8 px-3 rounded-lg border border-slate-200 text-slate-600 text-xs font-bold">Decline</button></span>`)).join('');
        return (srows ? `<p class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-2">Split requests · ${this.splitsIn.length}</p><ul class="divide-y divide-slate-100">${srows}</ul>` : '')
            + (rows ? `<p class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mt-2">Circle requests · ${this.incoming.length}</p><ul class="divide-y divide-slate-100">${rows}</ul>` : '');
    }
};

window.CircleManager = CircleManager;
