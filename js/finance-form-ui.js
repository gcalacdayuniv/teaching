import { esc, peso } from './format.js';
// Friendlier Log Transaction form. The fields keep their ids (finType_, finAmt_, finDate_, finDesc_,
// finGroup_, finSubGroupN_, finProject_), so saving, editing, duplicating and templates are unchanged;
// this layer adds a type switch, quick dates, a live amount preview, recent categories and
// description autofill, and keeps the Save button's label honest.

export const FinanceFormUi = {
    // Local calendar date (toISOString is UTC and gives "yesterday" in Manila before 8 AM)
    localDateStr(offsetDays = 0) {
        const d = new Date();
        d.setDate(d.getDate() + offsetDays);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    // Evaluates "100+50" style input without changing the field. Returns null unless it is a real expression.
    previewAmount(text) {
        const t = String(text || '').trim();
        if (!/[+\-*/]/.test(t.replace(/^[-+]/, ''))) return null;
        const clean = t.replace(/[^0-9.+\-*/()]/g, '');
        if (!clean || clean !== t.replace(/\s/g, '')) return null;
        try {
            const v = new Function('return (' + clean + ')')();
            return Number.isFinite(v) ? v : null;
        } catch (e) { return null; }
    },

    initFormUi() {
        const modal = document.getElementById('financeRecordModal');
        if (!modal || this._formUiBound) return;
        this._formUiBound = true;
        // Any time the form opens (new, edit, duplicate, template), refresh every item from its values
        new MutationObserver(() => {
            if (!modal.classList.contains('hidden')) {
                document.querySelectorAll('#financeEntriesContainer .fin-entry').forEach(el => {
                    const m = el.id.match(/fin-entry-(\d+)/);
                    if (m) this.syncEntry(m[1]);
                });
                this.updateSaveLabel();
            }
        }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    },

    enhanceEntry(div, idx) {
        const $ = (id) => document.getElementById(`${id}_${idx}`);
        const fire = (el) => el.dispatchEvent(new Event('input', { bubbles: true }));

        div.querySelectorAll('.fin-seg-btn').forEach(b => b.addEventListener('click', () => {
            $('finType').value = b.dataset.type;
            $('finType').dispatchEvent(new Event('change', { bubbles: true }));
            this.syncEntry(idx);
            this.updateSaveLabel();
        }));
        div.querySelectorAll('.fin-chip').forEach(b => b.addEventListener('click', () => {
            $('finDate').value = this.localDateStr(Number(b.dataset.day));
            $('finDate').dispatchEvent(new Event('change', { bubbles: true }));
            this.syncEntry(idx);
        }));
        $('finDate').addEventListener('change', () => this.syncEntry(idx));
        $('finScan')?.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) this.scanReceipt(idx, f); });

        $('finAmt').addEventListener('input', () => { this.syncEntry(idx); this.updateSaveLabel(); });
        $('finAmt').addEventListener('blur', () => { this.syncEntry(idx); this.updateSaveLabel(); });

        // Typing a description you have used before offers the amount and category you used with it
        $('finDesc').addEventListener('focus', () => this.fillDescriptionChoices(idx));
        $('finDesc').addEventListener('change', () => this.autofillFromDescription(idx));
        $('finRegSel').addEventListener('change', () => { $('finReg').value = $('finRegSel').value; this.syncEntry(idx); });
        $('finNecSel').addEventListener('change', () => { $('finNec').value = $('finNecSel').value; this.syncEntry(idx); });
        $('finExcl').addEventListener('change', () => this.syncEntry(idx));
        $('finDesc').addEventListener('change', () => this.suggestTags(idx));
        $('finGroup').addEventListener('change', () => this.suggestTags(idx));
        $('finGroup').addEventListener('input', () => this.syncEntry(idx));
        $('finGroup').addEventListener('change', () => this.syncEntry(idx));

        $('finSubToggle').addEventListener('click', () => {
            const next = [1, 2, 3, 4, 5].find(n => document.getElementById(`sg-row-${n}-${idx}`)?.style.display !== 'flex');
            if (next) { this.showNextSubgroup(idx, next); $(`finSubGroup${next}`).focus(); }
        });
        div.addEventListener('click', (e) => {
            const chip = e.target.closest('.fin-recent');
            if (chip) this.applyRecent(idx, JSON.parse(chip.dataset.path));
        });

        this.syncEntry(idx);
        this.updateSaveLabel();
    },

    // Reflect the current field values in the visual helpers
    syncEntry(idx) {
        const $ = (id) => document.getElementById(`${id}_${idx}`);
        if (!$('finType')) return;
        const type = $('finType').value || 'Expense';

        document.querySelectorAll(`#fin-entry-${idx} .fin-seg-btn`).forEach(b => {
            const on = b.dataset.type === type;
            const tone = b.dataset.type === 'Income' ? 'text-green-600' : 'text-red-600';
            b.className = 'fin-seg-btn py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition ' + (on ? `bg-white shadow-sm ${tone}` : 'text-slate-500');
            b.setAttribute('aria-pressed', String(on));
        });
        const amt = $('finAmt');
        amt.style.color = type === 'Income' ? '#16a34a' : '#dc2626';

        const v = this.previewAmount(amt.value);
        const hint = $('finAmtHint');
        hint.textContent = v !== null ? `= ${peso(v)}` : '';

        const date = $('finDate').value;
        document.querySelectorAll(`#fin-entry-${idx} .fin-chip`).forEach(b => {
            const on = date === this.localDateStr(Number(b.dataset.day));
            b.className = 'fin-chip px-3 py-1.5 rounded-full text-xs font-bold border transition ' + (on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-200 text-slate-600');
        });

        // Rows that hold a value are always visible (edit, duplicate, templates, recents)
        let deepest = 0;
        for (let n = 1; n <= 5; n++) if ($(`finSubGroup${n}`)?.value) deepest = n;
        if (deepest) this.showNextSubgroup(idx, deepest); else this.refreshSubgroupUi(idx);

        // Tag dropdowns follow the hidden values; "Type" (need/want/savings) only applies to expenses
        const reg = $('finReg').value, nec = $('finNec').value;
        const regSel = $('finRegSel'), necSel = $('finNecSel');
        regSel.value = reg; necSel.value = nec;
        regSel.classList.toggle('is-empty', !regSel.value);
        necSel.classList.toggle('is-empty', !necSel.value);
        necSel.style.display = type === 'Expense' ? '' : 'none';

        // "Advance setting" stays folded unless something in it is set (edit, duplicate, templates)
        const adv = $('finAdv');
        if (adv && !adv.open && (reg || nec || $('finExcl')?.checked || $('finOwe')?.checked || $('finSplit')?.checked)) adv.open = true;
    },

    // Offer the tags used last time for the same description (or, failing that, the same group), only when untagged
    suggestTags(idx) {
        const $ = (id) => document.getElementById(`${id}_${idx}`);
        if ($('finReg').value || $('finNec').value) return;
        const desc = $('finDesc').value.trim().toLowerCase(), group = $('finGroup').value.trim().toLowerCase(), type = $('finType').value;
        const tagged = (this.rawData?.transactions || []).filter(t => (t.Regularity || t.Necessity) && t.Type === type)
            .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
        const hit = (desc && tagged.find(t => String(t.Description || '').trim().toLowerCase() === desc))
            || (group && tagged.find(t => String(t.Main_Group || '').trim().toLowerCase() === group));
        if (!hit) return;
        $('finReg').value = hit.Regularity || '';
        $('finNec').value = type === 'Expense' ? (hit.Necessity || '') : '';
        this.syncEntry(idx);
    },

    applyRecent(idx, path) {
        const $ = (id) => document.getElementById(`${id}_${idx}`);
        $('finGroup').value = path[0] || '';
        for (let n = 1; n <= 5; n++) {
            const el = $(`finSubGroup${n}`);
            if (!el) continue;
            if (path[n]) { if (n > 1) this.showNextSubgroup(idx, n); el.value = path[n]; } else el.value = '';
        }
        $('finGroup').dispatchEvent(new Event('change', { bubbles: true }));
        this.syncEntry(idx);
        ($('finAmt').value ? $('finDesc') : $('finAmt')).focus();
    },

    fillDescriptionChoices(idx) {
        const dl = document.getElementById(`dl_Desc_${idx}`);
        if (!dl || !this.rawData?.transactions) return;
        const group = document.getElementById(`finGroup_${idx}`).value.trim();
        const seen = new Set();
        for (const t of [...this.rawData.transactions].sort((a, b) => String(b.Date).localeCompare(String(a.Date)))) {
            if (!t.Description || (group && t.Main_Group !== group)) continue;
            seen.add(t.Description);
            if (seen.size >= 40) break;
        }
        dl.innerHTML = [...seen].map(d => `<option value="${esc(d)}">`).join('');
    },

    autofillFromDescription(idx) {
        const $ = (id) => document.getElementById(`${id}_${idx}`);
        const d = $('finDesc').value.trim().toLowerCase();
        if (!d || !this.rawData?.transactions) return;
        const last = [...this.rawData.transactions]
            .sort((a, b) => String(b.Date).localeCompare(String(a.Date)))
            .find(t => String(t.Description || '').trim().toLowerCase() === d);
        if (!last) return;
        let filled = false;
        if (!$('finAmt').value && last.Amount) { $('finAmt').value = Number(last.Amount).toFixed(2); filled = true; }
        if (!$('finGroup').value.trim() && last.Main_Group) {
            this.applyRecent(idx, [last.Main_Group, last.Sub_Group_1, last.Sub_Group_2, last.Sub_Group_3, last.Sub_Group_4, last.Sub_Group_5].filter(Boolean));
            filled = true;
        }
        if (filled) { $('finType').value = last.Type === 'Income' ? 'Income' : 'Expense'; this.syncEntry(idx); this.updateSaveLabel(); }
    },

    // Receipt photo: fills amount, date and shop name (and keeps the photo as the attachment). The person checks it before saving.
    async scanReceipt(idx, file) {
        const $ = (id) => document.getElementById(`${id}_${idx}`);
        const msg = $('finScanMsg');
        const show = (t, bad) => { msg.textContent = t; msg.className = `text-[11px] mb-1.5 ${bad ? 'text-amber-700' : 'text-slate-500'}`; };
        show('Reading the receipt… the first scan downloads the reader (a few MB).');
        try {
            const { ReceiptScan } = await import('./receipt-scan.js');
            const r = await ReceiptScan.scan(file, { onProgress: (t) => show(t) });
            const notes = [];
            if (r.total != null) { $('finAmt').value = r.total.toFixed(2); notes.push(peso(r.total)); } else notes.push('No total found, type the amount');
            if (r.date) { $('finDate').value = r.date; notes.push(r.date); } else notes.push('check the date');
            if (r.merchant && !$('finDesc').value.trim()) { $('finDesc').value = r.merchant; notes.push(r.merchant); this.autofillFromDescription(idx); }
            // Keep the photo as this record's attachment
            try { const dt = new DataTransfer(); dt.items.add(file); const inp = $('finFile'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { /* attachment is optional */ }
            $('finType').value = 'Expense'; this.syncEntry(idx); this.updateSaveLabel();
            show(`${r.total != null && r.date ? 'Filled' : 'Partly filled'}: ${notes.join(' · ')}. Check it against the receipt, then save.`, r.total == null || !r.date);
            // Several purchased lines were read: offer to log each as its own entry
            const items = r.items || [];
            if (items.length >= 2) {
                const sum = Math.round(items.reduce((t, i) => t + i.amount, 0) * 100) / 100;
                const same = r.total != null && Math.abs(sum - r.total) < 0.01;
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ml-1 underline font-bold text-blue-600';
                btn.dataset.receiptSplit = '';
                btn.textContent = `List ${items.length} items as separate entries`;
                btn.addEventListener('click', () => { this.splitReceiptItems(idx, r); });
                msg.appendChild(document.createElement('br'));
                msg.appendChild(btn);
                const note = document.createElement('span');
                note.className = 'text-slate-400';
                note.textContent = same ? ' (adds up to the total)' : ` (items add up to ${peso(sum)}${r.total != null ? `, total is ${peso(r.total)}` : ''}; check)`;
                msg.appendChild(note);
            }
        } catch (e) { show(String(e.message || 'Could not read the receipt.') + ' You can still type it in.', true); }
    },

    // One entry per purchased line: this entry becomes item 1, the rest are added after it. The photo stays on item 1.
    splitReceiptItems(idx, r) {
        const items = r.items || [];
        if (!items.length) return;
        const fill = (i, it) => {
            const $ = (id) => document.getElementById(`${id}_${i}`);
            $('finType').value = 'Expense';
            $('finAmt').value = it.amount.toFixed(2);
            if (r.date) $('finDate').value = r.date;
            $('finDesc').value = it.name;
            this.syncEntry(i);
            this.autofillFromDescription(i);
        };
        fill(idx, items[0]);
        items.slice(1).forEach((it) => {
            this.addRecordEntry();
            fill(this.recordEntries[this.recordEntries.length - 1].idx, it);
        });
        this.updateSaveLabel();
        const msg = document.getElementById(`finScanMsg_${idx}`);
        if (msg) { msg.textContent = `Listed ${items.length} items${r.merchant ? ' from ' + r.merchant : ''}. Check each one, set its group if needed, then save.`; msg.className = 'text-[11px] mb-1.5 text-slate-500'; }
    },

    // "Save 3 records · ₱1,250.00" while logging; edit/duplicate keep their own wording
    updateSaveLabel() {
        const btn = document.getElementById('financeSubmitBtn');
        if (!btn || !/^Save/.test(btn.textContent.trim()) || btn.disabled) return;
        let n = 0, sum = 0, types = new Set();
        document.querySelectorAll('#financeEntriesContainer .fin-entry').forEach(el => {
            const m = el.id.match(/fin-entry-(\d+)/);
            if (!m) return;
            const raw = document.getElementById(`finAmt_${m[1]}`)?.value || '';
            const val = this.previewAmount(raw) ?? Number(raw.replace(/[^0-9.\-]/g, ''));
            n++;
            if (Number.isFinite(val) && val) { sum += Math.abs(val); types.add(document.getElementById(`finType_${m[1]}`).value); }
        });
        btn.textContent = `Save ${n} record${n === 1 ? '' : 's'}` + (sum && types.size === 1 ? ` · ${peso(sum)}` : '');
    }
};
