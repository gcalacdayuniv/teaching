// js/form-kit.js - shared form behaviour (window.FormKit).
//  * Floating labels: put data-fl="Label" on an input / textarea / select; it is wrapped and labelled automatically.
//  * Validation runs when the person leaves a field (blur), the error sits right under that field, and it clears
//    on the next keystroke. Submitting checks every field, lists the failures in a summary at the top of the form
//    (each line jumps to its field) and focuses the first one.
//  * Rules come from attributes: required, type=email|url, minlength, min / max (or data-min / data-max),
//    data-num ("decimal" | "int" | "calc"), data-match="#otherField", data-msg="custom required message".
//  * Numeric fields get a numeric keyboard and only accept digits (and one dot for decimals).
//  Mark a form (or any container) data-fk to turn the checks on. Blocking errors are shown inline, never as a toast.
const FIELD = 'input:not([type=hidden]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select';
const uid = (() => { let n = 0; return () => 'fk' + (++n); })();

const labelOf = (el) => {
    if (el.dataset.fl) return el.dataset.fl;
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
    const l = el.id && document.querySelector(`label[for="${el.id}"]`);
    return (l ? l.textContent : el.name || 'This field').replace(/\(optional\)/i, '').replace(/[:*]/g, '').trim();
};
const visible = (el) => !el.disabled && !el.closest('.hidden, [hidden]') && el.getClientRects().length > 0;
const scopeOf = (el) => el.closest('[data-fk]');
const hostOf = (el) => el.closest('[data-fk-field]') || el.closest('.fl') || el;

// ---- calculator: amount boxes take sums like 120+35.50, 1,200-300, 450/3, (20+5)*4, 12×3 ----
export function evalCalc(v) {
    const t = String(v ?? '').replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').trim();
    if (!t || !/^[0-9.+\-*/() ]+$/.test(t)) return NaN;
    try { const n = Function('"use strict"; return (' + t + ')')(); return typeof n === 'number' && isFinite(n) ? n : NaN; } catch (e) { return NaN; }
}
const hasOp = (v) => /[+*/×÷()]|.-|−/.test(String(v).trim().replace(/^-/, ''));
// Turn an expression into its result (2 decimals); plain numbers are left exactly as typed
export function calc(el) {
    if (!el || el.dataset?.num !== 'calc' || !hasOp(el.value)) return false;
    const n = evalCalc(el.value);
    if (isNaN(n)) return false;
    el.value = (Math.round(n * 100) / 100).toFixed(2);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
}

// ---- the rules ----
export function check(el) {
    const v = String(el.value ?? '').trim();
    const name = labelOf(el);
    const num = el.dataset.num;
    const isNum = !!num || el.type === 'number';
    if (el.validity?.badInput) return 'Enter a number.';
    if (!v) return el.required || el.dataset.req !== undefined ? (el.dataset.msg || `${name} is required.`) : '';
    if (el.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'Enter a valid email address, like name@example.com.';
    if (el.type === 'url') { try { const u = new URL(v); if (!/^https?:$/.test(u.protocol)) throw 0; } catch (e) { return 'Enter a full web address starting with https://'; } }
    if (isNum) {
        const bad = num === 'int' ? 'Enter a whole number.' : 'Enter a number, like 250.00.';
        const t = v.replace(/,/g, '');
        let n = NaN;
        if (num === 'calc') { // the amount box also takes sums like 120+35.50
            n = evalCalc(t);
        } else if (/^-?\d*\.?\d+$/.test(t)) n = Number(t);
        if (!isFinite(n)) return bad;
        if (num === 'int' && !Number.isInteger(n)) return bad;
        const min = el.dataset.min ?? el.min, max = el.dataset.max ?? el.max;
        if (min !== '' && min != null && n < Number(min)) return Number(min) > 0 && Number(min) < 1 ? `${name} must be greater than zero.` : `${name} must be at least ${min}.`;
        if (max !== '' && max != null && n > Number(max)) return `${name} must be at most ${max}.`;
    }
    if (el.minLength > 0 && v.length < el.minLength) return `${name} needs at least ${el.minLength} characters.`;
    if (el.dataset.match) { const o = document.querySelector(el.dataset.match); if (o && o.value !== el.value) return 'The passwords do not match.'; }
    if (typeof el._fkCheck === 'function') { const m = el._fkCheck(v); if (m) return m; }
    return '';
}

// ---- showing and clearing errors ----
function errEl(el) {
    if (!el.id) el.id = uid();
    let p = document.getElementById(el.id + '-err');
    if (!p) { p = document.createElement('p'); p.id = el.id + '-err'; p.className = 'fk-err'; hostOf(el).after(p); }
    return p;
}
export function setError(el, msg) {
    if (!el) return;
    if (!msg) return clear(el);
    const p = errEl(el);
    p.textContent = msg;
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-describedby', p.id);
    const fl = el.closest('.fl'); fl ? fl.classList.add('fl-err') : el.classList.add('fk-bad');
    summarize(scopeOf(el));
}
export function clear(el) {
    if (!el) return;
    document.getElementById(el.id + '-err')?.remove();
    el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby');
    el.closest('.fl')?.classList.remove('fl-err'); el.classList.remove('fk-bad');
    summarize(scopeOf(el));
}

function summarize(root) {
    if (!root) return;
    const bad = [...root.querySelectorAll('[aria-invalid="true"]')];
    let box = root.querySelector(':scope > .fk-summary, :scope > form > .fk-summary') || root.querySelector('.fk-summary');
    if (!bad.length) { box?.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'fk-summary'; box.setAttribute('role', 'alert'); root.prepend(box); }
    box.innerHTML = `<b>${bad.length === 1 ? 'Fix this to continue:' : `Fix these ${bad.length} to continue:`}</b><ul>${bad.map((f) => `<li><button type="button" data-fk-go="${f.id}"></button></li>`).join('')}</ul>`;
    bad.forEach((f, i) => { box.querySelectorAll('button')[i].textContent = document.getElementById(f.id + '-err')?.textContent || ''; });
}

// Check one field and show / clear its error. Returns true when fine.
export function validateField(el) {
    const msg = check(el);
    msg ? setError(el, msg) : clear(el);
    return !msg;
}
// Check every field inside a container (a form or any [data-fk] block)
export function validate(root, { focus = true } = {}) {
    let first = null;
    root.querySelectorAll('[data-num="calc"]').forEach(calc);
    root.querySelectorAll(FIELD).forEach((el) => {
        if (!visible(el)) return;
        if (!validateField(el) && !first) first = el;
    });
    if (first && focus) { first.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); first.focus({ preventScroll: true }); }
    return !first;
}

// ---- floating labels + numeric keyboards ----
function wrap(el) {
    if (el.dataset.flDone) return;
    el.dataset.flDone = '1';
    const text = el.dataset.fl;
    const w = document.createElement('div');
    w.className = 'fl';
    if (el.classList.contains('flex-1')) w.classList.add('flex-1', 'min-w-0');
    if (el.dataset.flX) w.style.setProperty('--fl-x', el.dataset.flX);
    const lab = document.createElement('label');
    if (!el.id) el.id = uid();
    lab.htmlFor = el.id;
    lab.textContent = text;
    el.replaceWith(w);
    w.append(el, lab);
    if (el.tagName === 'SELECT' || /^(date|time|month|datetime-local)$/.test(el.type)) w.classList.add('fl-on');
    else el.placeholder = ' ';
    if (el.tagName !== 'SELECT' && !el.getAttribute('aria-label')) el.removeAttribute('aria-label');
}
function numeric(el) {
    const kind = el.dataset.num || (el.type === 'number' ? (Number(el.step) && Number(el.step) < 1 ? 'decimal' : 'int') : '');
    if (!kind) return;
    if (!el.getAttribute('inputmode')) el.setAttribute('inputmode', kind === 'int' ? 'numeric' : 'decimal');
    else if (el.getAttribute('inputmode') === 'text') el.setAttribute('inputmode', kind === 'int' ? 'numeric' : 'decimal');
    el.setAttribute('autocomplete', 'off');
}
export function enhance(root = document) {
    root.querySelectorAll('[data-fl]').forEach(wrap);
    root.querySelectorAll('input[data-num], input[type=number]').forEach(numeric);
    root.querySelectorAll('form[data-fk]').forEach((f) => { f.noValidate = true; });
}

// Phones' number pads have no + - × ÷, so a slim bar of them rides above the keyboard while a calc box is focused
function calcBar() {
    if (!window.matchMedia?.('(pointer: coarse)').matches) return;
    let bar = null, cur = null;
    const place = () => { if (!bar) return; const v = window.visualViewport; bar.style.bottom = v ? Math.max(0, innerHeight - v.height - v.offsetTop) + 'px' : '0'; };
    const hide = () => { bar?.remove(); bar = null; cur = null; };
    document.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!el.matches?.('[data-num="calc"]')) { if (!e.target.closest?.('#fkCalcBar')) hide(); return; }
        cur = el;
        if (bar) return place();
        bar = document.createElement('div'); bar.id = 'fkCalcBar';
        bar.innerHTML = ['+', '−', '×', '÷', '(', ')', '.', '='].map((k) => `<button type="button" data-k="${k}" aria-label="${k === '=' ? 'Calculate' : k}">${k}</button>`).join('');
        bar.addEventListener('pointerdown', (ev) => ev.preventDefault()); // keep the keyboard and the caret where they are
        bar.addEventListener('click', (ev) => {
            const k = ev.target.closest('button')?.dataset.k; if (!k || !cur) return;
            if (k === '=') return void calc(cur);
            const a = cur.selectionStart ?? cur.value.length, b = cur.selectionEnd ?? a;
            cur.value = cur.value.slice(0, a) + k + cur.value.slice(b);
            cur.setSelectionRange?.(a + 1, a + 1);
            cur.dispatchEvent(new Event('input', { bubbles: true }));
        });
        document.body.appendChild(bar); place();
    });
    document.addEventListener('focusout', (e) => { if (e.target.matches?.('[data-num="calc"]')) setTimeout(() => { if (!document.activeElement?.matches?.('[data-num="calc"]')) hide(); }, 120); });
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
}

// ---- wiring (once) ----
function init() {
    if (window.__fkInit) return; window.__fkInit = true;
    document.addEventListener('focusout', (e) => {
        const el = e.target;
        if (el.matches?.('[data-num="calc"]')) calc(el);
        if (!el.matches?.(FIELD) || !scopeOf(el) || !visible(el)) return;
        // leaving through a Cancel / close control should not nag
        if (e.relatedTarget?.closest?.('[data-fk-skip]')) return;
        setTimeout(() => { if (document.body.contains(el) && scopeOf(el)) validateField(el); }, 0);
    }, true);
    document.addEventListener('input', (e) => {
        const el = e.target;
        if (!el.matches?.(FIELD)) return;
        const kind = el.dataset?.num;
        if (kind === 'decimal') { const c = el.value.replace(/[^0-9.,]/g, '').replace(/(\..*)\./g, '$1'); if (c !== el.value) el.value = c; }
        else if (kind === 'int') { const c = el.value.replace(/[^0-9]/g, ''); if (c !== el.value) el.value = c; }
        // calc fields (amount) keep + - * / ( ) for the quick calculator
        else if (kind === 'calc') { const c = el.value.replace(/[^0-9.+\-*/×÷−() ,]/g, ''); if (c !== el.value) el.value = c; }
        if (el.getAttribute('aria-invalid') === 'true') clear(el);
        // a match field (confirm password) is re-judged when the first one changes
        document.querySelectorAll(`[data-match="#${el.id}"][aria-invalid="true"]`).forEach(clear);
    }, true);
    document.addEventListener('submit', (e) => {
        const f = e.target;
        f.querySelectorAll?.('[data-num="calc"]').forEach(calc); // any form: sums are resolved before it is read
        if (!f.matches?.('form[data-fk]')) return;
        if (!validate(f)) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('[data-num="calc"]')) calc(e.target); }, true);
    calcBar();
    document.addEventListener('click', (e) => {
        const go = e.target.closest?.('[data-fk-go]');
        if (go) { const t = document.getElementById(go.dataset.fkGo); t?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); t?.focus({ preventScroll: true }); }
    });
    new MutationObserver((muts) => {
        for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType !== 1) return; if (n.matches?.('[data-fl]')) wrap(n); if (n.matches?.('input[data-num], input[type=number]')) numeric(n); if (n.matches?.('form[data-fk]')) n.noValidate = true; enhance(n); });
    }).observe(document.body, { childList: true, subtree: true });
    enhance(document);
}
init();

export const FormKit = { calc, evalCalc, check, validate, validateField, setError, clear, enhance };
window.FormKit = FormKit;
