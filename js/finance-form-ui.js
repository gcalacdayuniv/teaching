// Friendlier Log Transaction form. The fields keep their ids (finType_, finAmt_, finDate_, finDesc_,
// finGroup_, finSubGroupN_, finProject_), so saving, editing, duplicating and templates are unchanged;
// this layer adds a type switch, quick dates, a live amount preview, recent categories and
// description autofill, and keeps the Save button's label honest.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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

        $('finAmt').addEventListener('input', () => { this.syncEntry(idx); this.updateSaveLabel(); });
        $('finAmt').addEventListener('blur', () => { this.syncEntry(idx); this.updateSaveLabel(); });

        // Typing a description you have used before offers the amount and category you used with it
        $('finDesc').addEventListener('focus', () => this.fillDescriptionChoices(idx));
        $('finDesc').addEventListener('change', () => this.autofillFromDescription(idx));
        div.querySelectorAll('.fin-tag').forEach(b => b.addEventListener('click', () => {
            const f = b.dataset.reg ? $('finReg') : $('finNec');
            const v = b.dataset.reg || b.dataset.nec;
            f.value = f.value === v ? '' : v;
            this.syncEntry(idx);
        }));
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

        // Tag chips: highlight the chosen ones; "Type" (need/want/savings) only applies to expenses
        const reg = $('finReg').value, nec = $('finNec').value;
        document.querySelectorAll(`#fin-entry-${idx} .fin-tag`).forEach(b => {
            const on = (b.dataset.reg && b.dataset.reg === reg) || (b.dataset.nec && b.dataset.nec === nec);
            b.className = 'fin-tag shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ' + (on ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-gray-200 text-slate-600');
            b.setAttribute('aria-pressed', String(!!on));
        });
        const necRow = document.getElementById(`finNecRow_${idx}`);
        if (necRow) necRow.style.display = type === 'Expense' ? 'flex' : 'none';

        this.renderRecents(idx);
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

    // Most recent distinct category paths for this type, offered while the main group is empty
    renderRecents(idx) {
        const box = document.getElementById(`finRecents_${idx}`);
        if (!box) return;
        const group = document.getElementById(`finGroup_${idx}`).value.trim();
        const type = document.getElementById(`finType_${idx}`).value;
        const tx = this.rawData?.transactions || [];
        if (group || !tx.length) { box.style.display = 'none'; return; }
        const seen = new Set(), out = [];
        for (const t of [...tx].sort((a, b) => String(b.Date).localeCompare(String(a.Date)))) {
            if (t.Type !== type || !t.Main_Group) continue;
            const path = [t.Main_Group, t.Sub_Group_1, t.Sub_Group_2, t.Sub_Group_3, t.Sub_Group_4, t.Sub_Group_5].filter(Boolean);
            const key = path.join('\u0001');
            if (seen.has(key)) continue;
            seen.add(key); out.push(path);
            if (out.length >= 6) break;
        }
        if (!out.length) { box.style.display = 'none'; return; }
        const html = '<span class="shrink-0 text-[10px] font-bold uppercase tracking-wider text-slate-400 self-center">Recent</span>' +
            out.map(p => `<button type="button" class="fin-recent shrink-0 max-w-[14rem] truncate px-3 py-1.5 rounded-full bg-white border border-gray-200 text-xs font-semibold text-slate-700 hover:border-blue-300" data-path='${esc(JSON.stringify(p))}'>${esc(p.join(' › '))}</button>`).join('');
        // Only touch the DOM when the list changed: re-rendering between mousedown and mouseup would swallow the tap
        if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
        box.style.display = 'flex';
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
