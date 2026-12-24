import { CONFIG, Utils, API } from './globals.js';
import { esc } from './format.js';
import { RecordsEdit } from './records-edit.js';

export const RecordsManager = {
    cachedData: [],
    _loaded: false,
    openGroups: {},
    view: (() => { try { return localStorage.getItem('teachRecView') === 'subject' ? 'subject' : 'week'; } catch (e) { return 'week'; } })(),

    init: () => {
        const startInput = document.getElementById('filterStart');
        const endInput = document.getElementById('filterEnd');
        const clearDatesBtn = document.getElementById('clearDatesBtn');

        window.RecordsManager = RecordsManager;
        // Same rule as My Finances: the saved range comes back (follows the account); "this month" is a rule that
        // moves to the current month; the first time ever it starts on the current month.
        if (!RecordsManager.restoreRange()) RecordsManager.setMonthRange();
        RecordsManager._rangeReady = true;

        if (startInput) startInput.addEventListener('change', RecordsManager.fetchData);
        if (endInput) endInput.addEventListener('change', RecordsManager.fetchData);
        
        if (clearDatesBtn) {
            clearDatesBtn.addEventListener('click', () => {
                if (startInput) startInput.value = '';
                if (endInput) endInput.value = '';
                RecordsManager.fetchData();
            });
        }

        // Previous and Next Month Toggle Buttons
        document.getElementById('prevMonthBtn')?.addEventListener('click', () => RecordsManager.shiftMonth(-1));
        document.getElementById('nextMonthBtn')?.addEventListener('click', () => RecordsManager.shiftMonth(1));

        document.querySelectorAll('.record-tab').forEach(tab => {
            tab.addEventListener('click', (e) => {
                document.querySelectorAll('.record-tab').forEach(t => {
                    const on = t === e.currentTarget;
                    t.className = 'record-tab py-2 rounded-[10px] text-xs font-bold ' + (on ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500');
                    t.setAttribute('aria-selected', String(on));
                });
                document.getElementById('filterType').value = e.currentTarget.dataset.type;
                RecordsManager.fetchData();
            });
        });

        // Month chip opens the custom range; search and grouping re-draw from the loaded data
        document.getElementById('recMonthChip')?.addEventListener('click', () => {
            const box = document.getElementById('recRangeBox'), chip = document.getElementById('recMonthChip');
            const open = box.style.display === 'none';
            box.style.display = open ? 'block' : 'none';
            chip.setAttribute('aria-expanded', String(open));
        });
        document.getElementById('recSearch')?.addEventListener('input', () => RecordsManager.render());
        // Group cards fold like the Finances groups
        document.getElementById('dataTableBody')?.addEventListener('click', (e) => {
            const h = e.target.closest('[data-group-toggle]'); if (!h) return;
            const key = h.dataset.groupToggle, sec = h.closest('section'), body = sec.querySelector('[data-group-body]');
            const open = body.classList.contains('hidden');
            body.classList.toggle('hidden', !open);
            h.setAttribute('aria-expanded', String(open));
            h.querySelector('.fa-chevron-down')?.classList.toggle('rotate-180', open);
            RecordsManager.openGroups[key] = open;
        });
        document.getElementById('recViewToggle')?.addEventListener('click', () => {
            RecordsManager.view = RecordsManager.view === 'subject' ? 'week' : 'subject';
            try { localStorage.setItem('teachRecView', RecordsManager.view); } catch (e) { /* optional */ }
            RecordsManager.render();
        });
        document.getElementById('viewPanel')?.addEventListener('change', (e) => {
            if (e.target.classList.contains('record-checkbox') || e.target.id === 'selectAllRecords') RecordsManager.updateSelection();
        });
        ['cardRendered', 'cardPaid', 'cardUnpaid'].forEach(id => document.getElementById(id)?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }));

        const selectAll = document.getElementById('selectAllRecords');
        if (selectAll) {
            selectAll.addEventListener('change', (e) => {
                document.querySelectorAll('.record-checkbox').forEach(cb => {
                    cb.checked = e.target.checked;
                });
            });
        }

        RecordsManager.updateSelection();

        // Action Buttons Events
        const markPaidBtn = document.getElementById('markPaidBtn');
        if (markPaidBtn) markPaidBtn.addEventListener('click', RecordsManager.openPaymentModal);

        const cancelPaymentBtn = document.getElementById('cancelPaymentBtn');
        if (cancelPaymentBtn) cancelPaymentBtn.addEventListener('click', () => RecordsManager.closeModal('paymentModal'));

        const confirmPaymentBtn = document.getElementById('confirmPaymentBtn');
        if (confirmPaymentBtn) confirmPaymentBtn.addEventListener('click', RecordsManager.confirmMarkAsPaid);

        // Edit and Delete Events
        document.getElementById('editRecordsBtn')?.addEventListener('click', RecordsManager.openEditModal);
        document.getElementById('deleteRecordsBtn')?.addEventListener('click', RecordsManager.deleteSelectedRecords);
        document.getElementById('closeEditRecordsBtn')?.addEventListener('click', () => RecordsManager.closeModal('editRecordsModal'));
        document.getElementById('cancelEditRecordsBtn')?.addEventListener('click', () => RecordsManager.closeModal('editRecordsModal'));
        document.getElementById('editRecordsForm')?.addEventListener('submit', RecordsManager.submitEdits);

        // Duplicate Events
        document.getElementById('duplicateRecordsBtn')?.addEventListener('click', RecordsManager.openDuplicateModal);
        document.getElementById('closeDuplicateRecordsBtn')?.addEventListener('click', () => RecordsManager.closeModal('duplicateRecordsModal'));
        document.getElementById('cancelDuplicateRecordsBtn')?.addEventListener('click', () => RecordsManager.closeModal('duplicateRecordsModal'));
        document.getElementById('duplicateRecordsForm')?.addEventListener('submit', RecordsManager.submitDuplicates);

        // Summary Modals Events
        const closeSummaryBtn = document.getElementById('closeSummaryBtn');
        if (closeSummaryBtn) closeSummaryBtn.addEventListener('click', () => RecordsManager.closeModal('summaryModal'));

        const cardRendered = document.getElementById('cardRendered');
        if (cardRendered) cardRendered.addEventListener('click', () => RecordsManager.openSummaryModal('Rendered'));
        
        const cardPaid = document.getElementById('cardPaid');
        if (cardPaid) cardPaid.addEventListener('click', () => RecordsManager.openSummaryModal('Paid'));
        
        const cardUnpaid = document.getElementById('cardUnpaid');
        if (cardUnpaid) cardUnpaid.addEventListener('click', () => RecordsManager.openSummaryModal('Unpaid'));
    },

    monthBounds: () => {
        const now = new Date();
        return [Utils.formatDateYYYYMMDD(new Date(now.getFullYear(), now.getMonth(), 1)), Utils.formatDateYYYYMMDD(new Date(now.getFullYear(), now.getMonth() + 1, 0))];
    },
    setMonthRange: () => {
        const [a, b] = RecordsManager.monthBounds();
        const s = document.getElementById('filterStart'), e = document.getElementById('filterEnd');
        if (s) s.value = a; if (e) e.value = b;
    },
    // "month" = follows the current month; anything else is kept as exact dates (all dates = both empty)
    saveRange: () => {
        if (!RecordsManager._rangeReady) return;
        const from = document.getElementById('filterStart')?.value || '', to = document.getElementById('filterEnd')?.value || '';
        const [a, b] = RecordsManager.monthBounds();
        const str = JSON.stringify(from === a && to === b ? { mode: 'month' } : { mode: 'custom', from, to });
        try { if (localStorage.getItem('finRecRange') !== str) localStorage.setItem('finRecRange', str); } catch (e) { /* optional */ }
    },
    restoreRange: () => {
        let o = null;
        try { o = JSON.parse(localStorage.getItem('finRecRange') || 'null'); } catch (e) { return false; }
        const s = document.getElementById('filterStart'), e = document.getElementById('filterEnd');
        if (!o || !s || !e) return false;
        if (o.mode === 'month') { RecordsManager.setMonthRange(); return true; }
        if (o.mode === 'custom') { s.value = o.from || ''; e.value = o.to || ''; return true; }
        return false;
    },
    // Settings arrived from the account (new device / another device changed them)
    applySettings: () => {
        const s = document.getElementById('filterStart'), e = document.getElementById('filterEnd');
        const before = (s?.value || '') + '|' + (e?.value || '');
        if (!RecordsManager.restoreRange()) return;
        if (before !== (s.value || '') + '|' + (e.value || '')) { if (RecordsManager._loaded) RecordsManager.render(); RecordsManager.syncRangeUi?.(); }
    },
    // Opening the Records tab: a "this month" rule rolls over to the new month; load the data the first time
    show: () => {
        window.FinanceManager?.ensureSettings?.().catch?.(() => {});
        const s = document.getElementById('filterStart'), e = document.getElementById('filterEnd');
        const before = (s?.value || '') + '|' + (e?.value || '');
        RecordsManager.restoreRange();
        if (!RecordsManager._loaded || before !== (s?.value || '') + '|' + (e?.value || '')) RecordsManager.fetchData();
    },

    shiftMonth: (offset) => {
        const startInput = document.getElementById('filterStart');
        const endInput = document.getElementById('filterEnd');
        
        const { from, to } = Utils.monthBounds(startInput?.value, offset);
        if (startInput) startInput.value = from;
        if (endInput) endInput.value = to;
        
        RecordsManager.fetchData();
    },

    closeModal: (id) => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('hidden'); 
            el.classList.remove('flex');
        }
    },

    openSummaryModal: (type) => {
        const start = document.getElementById('filterStart').value; 
        const end = document.getElementById('filterEnd').value; 
        const currentTab = document.getElementById('filterType').value; 

        // Filter the cached data exactly like the main view
        const filtered = RecordsManager.cachedData.filter(r => {
            if (currentTab === 'Paid' && r.Payment_Status !== 'Paid') return false;
            if (currentTab === 'Unpaid' && r.Payment_Status === 'Paid') return false;

            const d = RecordsManager.day(currentTab === 'Paid' ? r.Date_Paid : r.Date);
            let match = true;
            if (start && (!d || d < start)) match = false;
            if (end && (!d || d > end)) match = false;
            return match;
        });

        const tbody = document.getElementById('summaryTableBody');
        const title = document.getElementById('summaryModalTitle');
        const col1 = document.getElementById('summaryCol1');
        const col2 = document.getElementById('summaryCol2');

        let map = {};
        let html = '';

        const formatDisplayDate = (dStr) => {
            if (!dStr) return '-';
            const date = new Date(dStr);
            return isNaN(date) ? dStr : date.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
        };

        if (type === 'Paid') {
            title.innerText = 'Paid History';
            col1.innerText = 'Date Paid';
            col2.innerText = 'Amount';
            filtered.filter(r => r.Payment_Status === 'Paid').forEach(r => {
                const d = r.Date_Paid || 'Unknown';
                map[d] = (map[d] || 0) + Utils.parseCurrency(r.Total_Earnings);
            });
            Object.keys(map).sort((a, b) => b.localeCompare(a)).forEach(d => {
                html += `<tr class="hover:bg-gray-50"><td class="p-3 whitespace-nowrap">${d === 'Unknown' ? '-' : formatDisplayDate(d)}</td><td class="p-3 text-right font-bold text-gray-800">${Utils.formatCurrency(map[d])}</td></tr>`;
            });
        } else if (type === 'Unpaid') {
            title.innerText = 'Unpaid Records';
            col1.innerText = 'Record Date';
            col2.innerText = 'Amount';
            filtered.filter(r => r.Payment_Status !== 'Paid').forEach(r => {
                const d = r.Date;
                map[d] = (map[d] || 0) + Utils.parseCurrency(r.Total_Earnings);
            });
            Object.keys(map).sort((a, b) => b.localeCompare(a)).forEach(d => {
                html += `<tr class="hover:bg-gray-50"><td class="p-3 whitespace-nowrap">${formatDisplayDate(d)}</td><td class="p-3 text-right font-bold text-amber-600">${Utils.formatCurrency(map[d])}</td></tr>`;
            });
        } else if (type === 'Rendered') {
            title.innerText = 'Rendered Hours';
            col1.innerText = 'Record Date';
            col2.innerText = 'Hours';
            filtered.forEach(r => {
                const d = r.Date;
                map[d] = (map[d] || 0) + parseFloat(r.Total_Hours || 0);
            });
            Object.keys(map).sort((a, b) => b.localeCompare(a)).forEach(d => {
                html += `<tr class="hover:bg-gray-50"><td class="p-3 whitespace-nowrap">${formatDisplayDate(d)}</td><td class="p-3 text-right font-bold text-gray-800">${map[d]} hrs</td></tr>`;
            });
        }

        if (!html) html = `<tr><td colspan="2" class="p-6 text-center text-gray-400">No records found.</td></tr>`;
        tbody.innerHTML = html;

        const modal = document.getElementById('summaryModal');
        modal.classList.remove('hidden');
        modal.classList.add('flex');
    },

    // ---------- list ----------
    // Whole pesos without trailing .00 (fits the tiles on a phone)
    money: (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 }),

    day: (v) => String(v || '').slice(0, 10),

    fmtDate: (v, opts = { month: 'short', day: 'numeric' }) => {
        const d = RecordsManager.day(v);
        if (!d) return '-';
        const [y, m, dd] = d.split('-').map(Number);
        return new Date(y, m - 1, dd).toLocaleDateString('en-US', opts);
    },

    fmtTime: (t) => {
        const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
        if (!m) return '';
        const h = Number(m[1]);
        return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
    },

    monthLabel: (start, end) => {
        if (!start && !end) return 'All time';
        const s = RecordsManager.day(start), e = RecordsManager.day(end);
        const [sy, sm] = s.split('-').map(Number);
        if (s && e && s.slice(0, 7) === e.slice(0, 7) && s.endsWith('-01') && Number(e.slice(8)) === new Date(sy, sm, 0).getDate()) {
            return RecordsManager.fmtDate(s, { month: 'long', year: 'numeric' });
        }
        return `${RecordsManager.fmtDate(s || e)} – ${RecordsManager.fmtDate(e || s, { month: 'short', day: 'numeric', year: 'numeric' })}`;
    },

    daysSince: (v) => {
        const [y, m, d] = RecordsManager.day(v).split('-').map(Number);
        const now = new Date();
        return Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 86400000);
    },

    // Pay schedule: teaching on the 1st-15th is paid on the 25th of that month, the 16th-end on the 10th of the next month
    payDate: (v) => {
        const [y, m, d] = RecordsManager.day(v).split('-').map(Number);
        return d <= 15 ? Utils.formatDateYYYYMMDD(new Date(y, m - 1, 25)) : Utils.formatDateYYYYMMDD(new Date(y, m, 10));
    },

    weekStart: (v) => {
        const [y, m, d] = RecordsManager.day(v).split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
        return Utils.formatDateYYYYMMDD(dt);
    },

    updateSelection: () => {
        const boxes = [...document.querySelectorAll('.record-checkbox')];
        const checked = boxes.filter(b => b.checked);
        const sum = checked.reduce((a, b) => a + (Number(b.dataset.earn) || 0), 0);
        const bar = document.getElementById('recSelBar');
        if (!bar) return;
        bar.style.display = checked.length ? 'flex' : 'none';
        document.getElementById('recSelCount').textContent = checked.length;
        document.getElementById('recSelAmt').textContent = RecordsManager.money(sum);
        document.getElementById('recSelectRow').style.display = boxes.length ? 'flex' : 'none';
        const all = document.getElementById('selectAllRecords');
        if (all) { all.checked = boxes.length > 0 && checked.length === boxes.length; all.indeterminate = checked.length > 0 && checked.length < boxes.length; }
        // Paid records can be edited, duplicated or deleted, but not marked paid again
        const markPaid = document.getElementById('markPaidBtn');
        if (markPaid) markPaid.style.display = checked.some(b => b.dataset.paid) ? 'none' : '';
        boxes.forEach(b => b.closest('[data-row]')?.classList.toggle('ring-2', b.checked));
        boxes.forEach(b => b.closest('[data-row]')?.classList.toggle('ring-blue-400', b.checked));
    },

    rowHtml: (r) => {
        const paid = r.Payment_Status === 'Paid';
        const earn = Utils.parseCurrency(r.Total_Earnings);
        const t1 = RecordsManager.fmtTime(r.Start_Time), t2 = RecordsManager.fmtTime(r.End_Time);
        const days = RecordsManager.daysSince(r.Date);
        let chip;
        if (paid) chip = `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-700"><i class="fas fa-check mr-0.5"></i>Paid${r.Date_Paid ? ' ' + RecordsManager.fmtDate(r.Date_Paid) : ''}</span>`;
        else if (days < 0) chip = '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-500">Upcoming</span>';
        else {
            const pd = RecordsManager.payDate(r.Date), late = RecordsManager.daysSince(pd);
            chip = late > 0
                ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">Overdue · ${late}d</span>`
                : `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-700">Pay ${RecordsManager.fmtDate(pd)}</span>`;
        }
        return `
            <label data-row class="flex items-start gap-3 px-3 py-2.5 cursor-pointer rounded-xl transition">
                <span class="w-5 pt-0.5 shrink-0 flex justify-center"><input type="checkbox" value="${esc(r.Entry_ID)}" data-earn="${earn}" data-paid="${paid ? '1' : ''}" aria-label="Select ${esc(r.Subject_Code)} ${esc(RecordsManager.day(r.Date))}" class="record-checkbox w-4 h-4 rounded ${paid ? 'text-green-600' : 'text-blue-600'}"></span>
                <span class="flex-1 min-w-0">
                    <span class="flex items-baseline justify-between gap-2"><span class="font-bold text-sm text-slate-800 truncate">${esc(r.Subject_Code)}</span><span class="font-bold text-sm text-slate-800 shrink-0">${RecordsManager.money(earn)}</span></span>
                    <span class="block text-[11px] text-slate-500 truncate">${RecordsManager.fmtDate(r.Date, { weekday: 'short', month: 'short', day: 'numeric' })}${t1 ? ` · ${t1}${t2 ? '–' + t2 : ''}` : ''} · ${parseFloat(r.Total_Hours || 0)} hr${parseFloat(r.Total_Hours) === 1 ? '' : 's'}</span>
                    <span class="flex items-center justify-between gap-2 mt-1"><span class="text-[10px] text-slate-400 truncate">${esc(r.University)}${r.College ? ' · ' + esc(r.College) : ''}</span>${chip}</span>
                </span>
            </label>`;
    },

    render: () => {
        const body = document.getElementById('dataTableBody');
        if (!body) return;
        const start = document.getElementById('filterStart').value, end = document.getElementById('filterEnd').value, type = document.getElementById('filterType').value;
        const q = (document.getElementById('recSearch')?.value || '').trim().toLowerCase();

        // Rows for the month and status (these drive the summary tiles)
        const scoped = RecordsManager.cachedData.filter(r => {
            if (type === 'Paid' && r.Payment_Status !== 'Paid') return false;
            if (type === 'Unpaid' && r.Payment_Status === 'Paid') return false;
            const d = RecordsManager.day(type === 'Paid' ? r.Date_Paid : r.Date);
            if (start && (!d || d < start)) return false;
            if (end && (!d || d > end)) return false;
            return true;
        });

        let hours = 0, paid = 0, unpaid = 0, lastPaid = '', maxLate = 0, nextPay = '';
        scoped.forEach(r => {
            hours += parseFloat(r.Total_Hours || 0);
            const earn = Utils.parseCurrency(r.Total_Earnings);
            if (r.Payment_Status === 'Paid') { paid += earn; const dp = RecordsManager.day(r.Date_Paid); if (dp > lastPaid) lastPaid = dp; }
            else {
                unpaid += earn;
                const dd = RecordsManager.day(r.Date);
                if (RecordsManager.daysSince(dd) >= 0) {
                    const pd = RecordsManager.payDate(dd), late = RecordsManager.daysSince(pd);
                    if (late > 0) maxLate = Math.max(maxLate, late); else if (!nextPay || pd < nextPay) nextPay = pd;
                }
            }
        });
        document.getElementById('summaryHours').innerText = hours % 1 ? hours.toFixed(1) : hours;
        document.getElementById('summarySessions').textContent = `${scoped.length} session${scoped.length === 1 ? '' : 's'}`;
        document.getElementById('summaryPaid').innerText = RecordsManager.money(paid);
        document.getElementById('summaryPaidSub').textContent = lastPaid ? `Last ${RecordsManager.fmtDate(lastPaid)}` : ' ';
        document.getElementById('summaryUnpaid').innerText = RecordsManager.money(unpaid);
        const us = document.getElementById('summaryUnpaidSub');
        if (maxLate) { us.textContent = `Overdue ${maxLate}d`; us.className = 'mt-0.5 text-[11px] truncate font-semibold text-red-300'; }
        else if (nextPay) { us.textContent = `Pay ${RecordsManager.fmtDate(nextPay)}`; us.className = 'mt-0.5 text-[11px] truncate font-semibold text-amber-300'; }
        else { us.textContent = unpaid > 0 ? 'Upcoming only' : (scoped.length ? 'All settled' : ' '); us.className = 'mt-0.5 text-[11px] truncate text-slate-400'; }
        document.getElementById('recMonthText').textContent = RecordsManager.monthLabel(start, end);

        const rows = scoped.filter(r => !q || `${r.Subject_Code} ${r.University} ${r.College}`.toLowerCase().includes(q))
            .sort((a, b) => RecordsManager.day(type === 'Paid' ? b.Date_Paid : b.Date).localeCompare(RecordsManager.day(type === 'Paid' ? a.Date_Paid : a.Date)) || String(a.Start_Time || '').localeCompare(String(b.Start_Time || '')));

        if (!rows.length) {
            body.innerHTML = `<div data-empty class="py-12 text-center"><span class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 inline-flex items-center justify-center mb-3"><i class="far fa-calendar-xmark text-xl"></i></span><p class="font-bold text-slate-700 text-sm">${q ? 'No sessions match your search' : 'No sessions here'}</p><p class="text-xs text-slate-400 mt-1">${q ? 'Try another subject or school.' : 'Try another month, or add your teaching load.'}</p>${q ? '' : '<a href="#/log" class="inline-block mt-3 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">Add teaching load</a>'}</div>`;
            RecordsManager.updateSelection();
            return;
        }

        const groups = new Map();
        rows.forEach(r => {
            const key = RecordsManager.view === 'subject' ? (r.Subject_Code || 'No subject') : RecordsManager.weekStart(type === 'Paid' ? r.Date_Paid : r.Date);
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(r);
        });
        const keys = [...groups.keys()];
        if (RecordsManager.view === 'subject') keys.sort((a, b) => a.localeCompare(b)); else keys.sort((a, b) => b.localeCompare(a));
        document.getElementById('recViewText').textContent = RecordsManager.view === 'subject' ? 'By subject' : 'By week';

        body.innerHTML = keys.map((k, idx) => {
            const list = groups.get(k);
            const gh = list.reduce((a, r) => a + parseFloat(r.Total_Hours || 0), 0);
            const ge = list.reduce((a, r) => a + Utils.parseCurrency(r.Total_Earnings), 0);
            const gu = list.filter(r => r.Payment_Status !== 'Paid').reduce((a, r) => a + Utils.parseCurrency(r.Total_Earnings), 0);
            const bySubject = RecordsManager.view === 'subject';
            const title = bySubject ? esc(k) : `Week of ${RecordsManager.fmtDate(k)}`;
            const gk = RecordsManager.view + ':' + k;
            // open: what the person chose, else groups that still have unpaid sessions (and always the first one)
            const open = gk in RecordsManager.openGroups ? RecordsManager.openGroups[gk] : (gu > 0 || idx === 0);
            const settled = gu === 0;
            return `<section class="rounded-2xl bg-white border border-slate-100 shadow-sm overflow-hidden">
                <header>
                    <button type="button" data-group-toggle="${esc(gk)}" aria-expanded="${open}" class="w-full px-3.5 py-3 flex items-center gap-3 text-left active:bg-slate-50 transition">
                        <span class="w-10 h-10 shrink-0 rounded-full ${settled ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'} flex items-center justify-center"><i class="fas ${bySubject ? 'fa-book-open' : 'fa-calendar-week'}"></i></span>
                        <span class="flex-1 min-w-0">
                            <span class="block font-extrabold text-sm text-slate-800 truncate">${title}</span>
                            <span class="block text-[11px] text-slate-400 truncate">${list.length} session${list.length === 1 ? '' : 's'} · ${gh % 1 ? gh.toFixed(1) : gh} hrs${gu > 0 ? ` · <span class="text-amber-600 font-semibold">${RecordsManager.money(gu)} unpaid</span>` : ''}</span>
                        </span>
                        <span class="shrink-0 font-bold text-sm ${settled ? 'text-emerald-600' : 'text-slate-700'}">${RecordsManager.money(ge)}</span>
                        <i class="fas fa-chevron-down text-[11px] text-slate-400 transition-transform ${open ? 'rotate-180' : ''}"></i>
                    </button>
                </header>
                <div data-group-body class="${open ? '' : 'hidden'} p-1 divide-y divide-slate-50 border-t border-slate-50">${list.map(RecordsManager.rowHtml).join('')}</div>
            </section>`;
        }).join('');
        RecordsManager.updateSelection();
    },

    fetchData: async () => {
        RecordsManager.saveRange();
        const body = document.getElementById('dataTableBody');
        body.innerHTML = '<p class="py-12 text-center text-blue-500"><i class="fas fa-spinner fa-spin text-xl"></i></p>';
        try {
            RecordsManager.cachedData = await API.get(CONFIG.ENDPOINTS.GET_DATA);
            RecordsManager._loaded = true;
            RecordsManager.render();
        } catch (e) {
            body.innerHTML = '<p class="py-12 text-center text-red-500 font-bold text-sm">Failed to load data. Pull to refresh or try again.</p>';
        }
    }
};

Object.assign(RecordsManager, RecordsEdit);
