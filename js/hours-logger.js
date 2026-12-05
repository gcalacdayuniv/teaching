import { CONFIG, API } from './globals.js';

const LS_INST = 'teachLastInstitution';
const LS_RATES = 'teachSubjectRates';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be unavailable */ } }
};
// Local calendar maths (no UTC shifts): 'YYYY-MM-DD' <-> Date at local midnight
const parseDay = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const shortDay = (s) => parseDay(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const field = 'w-full border border-slate-200 rounded-xl px-3 py-2.5 text-[15px] bg-white outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-400';
const label = 'block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1';

export const LoggerManager = {
    existing: new Set(),   // "date|subject|start" of sessions already saved, to flag duplicates
    blockSeq: 0,

    init: () => {
        const form = document.getElementById('logForm');
        form.addEventListener('submit', LoggerManager.submitForm);
        document.getElementById('addScheduleBtn').addEventListener('click', () => LoggerManager.addScheduleBlock());
        const c = document.getElementById('schedule-container');
        c.addEventListener('input', LoggerManager.handleInputEvent);
        c.addEventListener('change', LoggerManager.handleChangeEvent);
        c.addEventListener('click', LoggerManager.handleClick);

        const inst = store.get(LS_INST, {});
        document.getElementById('commonUniversity').value = inst.university || '';
        document.getElementById('commonCollege').value = inst.college || '';

        LoggerManager.loadAutocomplete();
        LoggerManager.addScheduleBlock();
    },

    blockHtml: (n) => `
        <div class="flex items-center gap-2 mb-3">
            <span class="blk-num w-7 h-7 shrink-0 rounded-full bg-blue-50 text-blue-600 text-xs font-extrabold flex items-center justify-center">${n}</span>
            <input type="text" name="subject" list="subList" required autocomplete="off" aria-label="Subject code" placeholder="Subject code, e.g. MATH 101" class="${field} font-bold flex-1 min-w-0">
            <button type="button" data-act="copy" title="Duplicate for another day" aria-label="Duplicate this subject" class="shrink-0 w-10 h-10 rounded-xl text-slate-400 hover:bg-slate-100"><i class="far fa-clone"></i></button>
            <button type="button" data-act="remove" title="Remove" aria-label="Remove this subject" class="remove-block-btn shrink-0 w-10 h-10 rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-500"><i class="fas fa-times"></i></button>
        </div>
        <div class="grid grid-cols-2 gap-3">
            <div>
                <label class="${label}">Hours per session</label>
                <input type="number" name="hours" step="0.5" min="0.5" required inputmode="decimal" class="${field}" placeholder="e.g. 3">
                <div class="flex gap-1 mt-1.5" role="group" aria-label="Quick hours">${[1, 1.5, 2, 3].map(h => `<button type="button" data-act="hours" data-h="${h}" class="flex-1 py-1 rounded-lg text-[11px] font-bold border border-slate-200 text-slate-500 bg-white">${h}</button>`).join('')}</div>
            </div>
            <div>
                <label class="${label}">Rate per hour</label>
                <input type="number" name="rate" step="0.01" min="0" required inputmode="decimal" class="${field}" placeholder="e.g. 400">
                <p class="text-[10px] text-slate-400 mt-1.5">Remembered for this subject</p>
            </div>
        </div>
        <div class="grid grid-cols-2 gap-3 mt-3">
            <div><label class="${label}">First class</label><input type="date" name="startDate" required class="${field} text-sm"></div>
            <div><label class="${label}">Last class</label><input type="date" name="endDate" required class="${field} text-sm"></div>
            <div><label class="${label}">Start time</label><input type="time" name="startTime" required class="${field} text-sm"></div>
            <div><label class="${label}">End time (auto)</label><input type="time" name="endTime" readonly tabindex="-1" class="w-full rounded-xl px-3 py-2.5 text-sm bg-slate-100 text-slate-500 font-bold pointer-events-none"></div>
        </div>
        <p class="blk-sum mt-3 text-[13px] font-semibold text-slate-500" aria-live="polite">Pick the dates and hours to see the sessions.</p>
        <p class="blk-err hidden mt-1 text-xs font-semibold text-red-600"></p>
        <details class="blk-dates mt-2 hidden">
            <summary class="text-xs font-bold text-blue-600 cursor-pointer py-1">Review dates</summary>
            <p class="text-[11px] text-slate-400 mt-1">Tap a date to skip it (holiday) or bring it back.</p>
            <div class="blk-chips flex flex-wrap gap-1.5 mt-2"></div>
        </details>`,

    addScheduleBlock: (preset = null) => {
        const container = document.getElementById('schedule-container');
        const block = document.createElement('div');
        block.className = 'schedule-block relative rounded-2xl p-3.5 bg-white border border-slate-100 shadow-sm';
        block.dataset.skip = '[]';
        block.dataset.force = '[]';
        block.innerHTML = LoggerManager.blockHtml(container.children.length + 1);
        container.appendChild(block);
        if (preset) {
            Object.entries(preset).forEach(([k, v]) => { const el = block.querySelector(`[name="${k}"]`); if (el) el.value = v; });
        }
        LoggerManager.refreshBlock(block);
        LoggerManager.renumber();
        LoggerManager.updateTotals();
        return block;
    },

    renumber: () => {
        document.querySelectorAll('#schedule-container .schedule-block').forEach((b, i) => { b.querySelector('.blk-num').textContent = i + 1; });
    },

    getVal: (block, name) => block.querySelector(`[name="${name}"]`).value,

    // Dates of one block: weekly from the first class (so the weekday is the first class's weekday)
    datesOf: (block) => {
        const s = LoggerManager.getVal(block, 'startDate'), e = LoggerManager.getVal(block, 'endDate');
        if (!s || !e) return [];
        const out = [];
        let d = parseDay(s);
        const end = parseDay(e);
        for (let i = 0; d <= end && i < 400; i++) { out.push(fmtDay(d)); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7); }
        return out;
    },

    keyOf: (date, subject, start) => `${date}|${String(subject).trim().toLowerCase()}|${start || ''}`,

    isLogged: (block, date) => {
        const subject = LoggerManager.getVal(block, 'subject');
        if (!subject.trim()) return false;
        const start = LoggerManager.getVal(block, 'startTime');
        return LoggerManager.existing.has(LoggerManager.keyOf(date, subject, start)) || LoggerManager.existing.has(LoggerManager.keyOf(date, subject, ''));
    },

    // Dates that will actually be saved for a block
    activeDates: (block) => {
        const skip = new Set(JSON.parse(block.dataset.skip || '[]')), force = new Set(JSON.parse(block.dataset.force || '[]'));
        return LoggerManager.datesOf(block).filter(d => !skip.has(d) && (!LoggerManager.isLogged(block, d) || force.has(d)));
    },

    blockStats: (block) => {
        const n = LoggerManager.activeDates(block).length;
        const hours = parseFloat(LoggerManager.getVal(block, 'hours')) || 0, rate = parseFloat(LoggerManager.getVal(block, 'rate')) || 0;
        return { n, hours: n * hours, earn: n * hours * rate };
    },

    refreshBlock: (block) => {
        const sum = block.querySelector('.blk-sum'), err = block.querySelector('.blk-err'), details = block.querySelector('.blk-dates'), chips = block.querySelector('.blk-chips');
        const s = LoggerManager.getVal(block, 'startDate'), e = LoggerManager.getVal(block, 'endDate');
        err.classList.add('hidden');
        block.dataset.invalid = '';
        if (s && e && parseDay(s) > parseDay(e)) {
            err.textContent = 'The last class is before the first class.';
            err.classList.remove('hidden');
            block.dataset.invalid = '1';
        }
        const all = block.dataset.invalid ? [] : LoggerManager.datesOf(block);
        const st = LoggerManager.blockStats(block);
        const logged = all.filter(d => LoggerManager.isLogged(block, d) && !JSON.parse(block.dataset.force || '[]').includes(d)).length;
        if (!all.length) {
            sum.textContent = 'Pick the dates and hours to see the sessions.';
            details.classList.add('hidden');
        } else {
            const day = DAYS[parseDay(s).getDay()];
            sum.innerHTML = `<span class="text-slate-700">Every ${day}</span> · ${st.n} session${st.n === 1 ? '' : 's'} · ${st.hours % 1 ? st.hours.toFixed(1) : st.hours} hrs · <span class="text-emerald-600">${peso(st.earn)}</span>${logged ? `<span class="block text-[11px] text-amber-600 font-semibold mt-0.5"><i class="fas fa-circle-info mr-1"></i>${logged} already saved, skipped</span>` : ''}`;
            details.classList.remove('hidden');
            const skip = new Set(JSON.parse(block.dataset.skip || '[]')), force = new Set(JSON.parse(block.dataset.force || '[]'));
            chips.innerHTML = all.map(d => {
                const isLogged = LoggerManager.isLogged(block, d), off = skip.has(d) || (isLogged && !force.has(d));
                const cls = off ? 'bg-slate-100 border-slate-200 text-slate-400 line-through' : 'bg-blue-50 border-blue-200 text-blue-700';
                return `<button type="button" data-act="date" data-d="${d}" aria-pressed="${!off}" class="px-2 py-1 rounded-lg border text-[11px] font-bold ${cls}">${shortDay(d)}${isLogged ? ' · saved' : ''}</button>`;
            }).join('');
        }
    },

    updateTotals: () => {
        const blocks = [...document.querySelectorAll('#schedule-container .schedule-block')];
        const t = blocks.reduce((a, b) => { const s = LoggerManager.blockStats(b); return { n: a.n + s.n, hours: a.hours + s.hours, earn: a.earn + s.earn }; }, { n: 0, hours: 0, earn: 0 });
        const invalid = blocks.some(b => b.dataset.invalid);
        document.getElementById('logTotals').innerHTML = `<span class="font-extrabold text-slate-800">${blocks.length}</span> subject${blocks.length === 1 ? '' : 's'} · <span class="font-extrabold text-slate-800">${t.n}</span> sessions · <span class="font-extrabold text-slate-800">${t.hours % 1 ? t.hours.toFixed(1) : t.hours}</span> hrs · <span class="font-extrabold text-emerald-600">${peso(t.earn)}</span>`;
        const btn = document.getElementById('logSubmitBtn');
        btn.disabled = invalid || t.n === 0;
        btn.innerHTML = t.n ? `<i class="fas fa-save mr-2"></i>Save ${t.n} session${t.n === 1 ? '' : 's'}` : '<i class="fas fa-save mr-2"></i>Save';
    },

    handleInputEvent: (e) => {
        const block = e.target.closest('.schedule-block');
        if (!block) return;
        const n = e.target.name;
        if (n === 'startTime' || n === 'hours') {
            const startTimeStr = LoggerManager.getVal(block, 'startTime'), hoursVal = LoggerManager.getVal(block, 'hours');
            const endTimeInput = block.querySelector('input[name="endTime"]');
            if (startTimeStr && hoursVal) {
                const [h, m] = startTimeStr.split(':').map(Number);
                const totalMinutes = (h * 60) + m + (parseFloat(hoursVal) * 60);
                endTimeInput.value = `${String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0')}:${String(Math.round(totalMinutes % 60)).padStart(2, '0')}`;
            } else {
                endTimeInput.value = '';
            }
        }
        LoggerManager.refreshBlock(block);
        LoggerManager.updateTotals();
    },

    handleChangeEvent: (e) => {
        const block = e.target.closest('.schedule-block');
        if (!block) return;
        if (e.target.name === 'subject') {
            // Reuse the rate last used for this subject
            const rate = store.get(LS_RATES, {})[e.target.value.trim().toLowerCase()];
            const rateInput = block.querySelector('input[name="rate"]');
            if (rate && !rateInput.value) rateInput.value = rate;
            block.dataset.skip = '[]'; block.dataset.force = '[]';
        }
        if (e.target.name === 'startDate') {
            const end = block.querySelector('input[name="endDate"]');
            if (!end.value) end.value = e.target.value;
            block.dataset.skip = '[]'; block.dataset.force = '[]';
        }
        LoggerManager.refreshBlock(block);
        LoggerManager.updateTotals();
    },

    handleClick: (e) => {
        const b = e.target.closest('[data-act]');
        const block = e.target.closest('.schedule-block');
        if (!b || !block) return;
        const act = b.dataset.act;
        if (act === 'remove') {
            if (document.querySelectorAll('#schedule-container .schedule-block').length > 1) {
                block.remove();
                LoggerManager.renumber();
            } else {
                const err = block.querySelector('.blk-err');
                err.textContent = 'Keep at least one subject.';
                err.classList.remove('hidden');
            }
        } else if (act === 'copy') {
            // Same subject on another day: copies everything except the dates
            const copy = LoggerManager.addScheduleBlock({
                subject: LoggerManager.getVal(block, 'subject'), hours: LoggerManager.getVal(block, 'hours'), rate: LoggerManager.getVal(block, 'rate'),
                startTime: LoggerManager.getVal(block, 'startTime'), endTime: LoggerManager.getVal(block, 'endTime'), endDate: LoggerManager.getVal(block, 'endDate')
            });
            copy.querySelector('input[name="startDate"]').focus();
            copy.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (act === 'hours') {
            const input = block.querySelector('input[name="hours"]');
            input.value = b.dataset.h;
            input.dispatchEvent(new Event('input', { bubbles: true }));
        } else if (act === 'date') {
            const d = b.dataset.d;
            const skip = new Set(JSON.parse(block.dataset.skip || '[]')), force = new Set(JSON.parse(block.dataset.force || '[]'));
            if (LoggerManager.isLogged(block, d)) { force.has(d) ? force.delete(d) : force.add(d); }
            else { skip.has(d) ? skip.delete(d) : skip.add(d); }
            block.dataset.skip = JSON.stringify([...skip]); block.dataset.force = JSON.stringify([...force]);
            LoggerManager.refreshBlock(block);
        }
        LoggerManager.updateTotals();
    },

    loadAutocomplete: async () => {
        try {
            const data = await API.get(CONFIG.ENDPOINTS.GET_DATA);
            const list = (key) => [...new Set(data.map(d => d[key]).filter(Boolean))].map(u => `<option value="${esc(u)}">`).join('');
            document.getElementById('uniList').innerHTML = list('University');
            document.getElementById('colList').innerHTML = list('College');
            document.getElementById('subList').innerHTML = list('Subject_Code');
            LoggerManager.existing = new Set(data.filter(d => d.Date && d.Subject_Code).map(d => LoggerManager.keyOf(String(d.Date).slice(0, 10), d.Subject_Code, d.Start_Time || '')));
            document.querySelectorAll('#schedule-container .schedule-block').forEach(LoggerManager.refreshBlock);
            LoggerManager.updateTotals();
        } catch (e) { /* suggestions are optional */ }
    },

    status: (html, tone) => {
        const msg = document.getElementById('logStatusMsg');
        msg.className = `mt-3 text-sm font-semibold rounded-xl px-3 py-2.5 ${tone}`;
        msg.innerHTML = html;
    },

    submitForm: async (e) => {
        e.preventDefault();
        const btn = document.getElementById('logSubmitBtn');
        const university = document.getElementById('commonUniversity').value.trim(), college = document.getElementById('commonCollege').value.trim();
        const records = [];
        const rates = store.get(LS_RATES, {});
        for (const block of document.querySelectorAll('#schedule-container .schedule-block')) {
            const subject = LoggerManager.getVal(block, 'subject').trim();
            for (const date of LoggerManager.activeDates(block)) {
                records.push({
                    University: university, College: college, Subject_Code: subject,
                    Total_Hours: LoggerManager.getVal(block, 'hours'), Rate: LoggerManager.getVal(block, 'rate'),
                    Start_Time: LoggerManager.getVal(block, 'startTime'), End_Time: LoggerManager.getVal(block, 'endTime'), Date: date
                });
            }
            rates[subject.toLowerCase()] = LoggerManager.getVal(block, 'rate');
        }
        if (!records.length) { LoggerManager.status('Nothing to save: every date is skipped or already saved.', 'bg-amber-50 text-amber-700'); return; }

        btn.disabled = true;
        LoggerManager.status('<i class="fas fa-spinner fa-spin mr-1.5"></i>Saving your sessions…', 'bg-blue-50 text-blue-700');
        try {
            const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'add_hours_batch', records });
            if (data.status !== 'success') throw new Error('rejected');
            store.set(LS_INST, { university, college });
            store.set(LS_RATES, rates);
            LoggerManager.status(`<i class="fas fa-circle-check mr-1.5"></i>Saved ${data.count} session${data.count === 1 ? '' : 's'}. <a href="#/records" class="underline font-bold">View records</a>`, 'bg-green-50 text-green-700');
            document.getElementById('schedule-container').innerHTML = '';
            LoggerManager.addScheduleBlock();
            LoggerManager.loadAutocomplete();
        } catch (err) {
            LoggerManager.status('Could not save. Nothing was lost, so check your connection and tap Save again.', 'bg-red-50 text-red-700');
            LoggerManager.updateTotals();
            return;
        }
        LoggerManager.updateTotals();
    }
};
