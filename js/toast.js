// js/toast.js - one toast system for the whole app (window.Toast).
//  * Stays 4 s + 1 s per word (4 s + 10 s for every 10 words); hovering the stack or switching tabs pauses the timers.
//  * Bottom of the screen on phones held upright; bottom right in landscape and on desktop.
//  * At most 3 at once: newest in front, older ones peek out behind. Hovering / focusing spreads them out.
//  * The same message again updates the existing toast and adds a count (x2) instead of piling up.
//  * Undo / Redo (or any action) can ride on a toast. Blocking errors do NOT belong here: show them next to the field.
//  * Announced politely to screen readers, with a soft tick and a short vibration.
const MAX = 3;
const BASE_MS = 4000;
const PER_WORD_MS = 1000;

const state = { items: [], root: null, hover: false, hidden: false, audio: null };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;

function ensureRoot() {
    if (state.root && document.body.contains(state.root)) return state.root;
    const r = document.createElement('div');
    r.id = 'toastRoot';
    r.setAttribute('role', 'status');
    r.setAttribute('aria-live', 'polite');
    r.setAttribute('aria-relevant', 'additions text');
    r.addEventListener('pointerenter', () => { state.hover = true; layout(); });
    r.addEventListener('pointerleave', () => { state.hover = false; layout(); });
    r.addEventListener('focusin', () => { state.hover = true; layout(); });
    r.addEventListener('focusout', () => { state.hover = false; layout(); });
    document.body.appendChild(r);
    state.root = r;
    return r;
}

// Soft tick through WebAudio; silently skipped when the browser has not allowed audio yet
function tick(kind) {
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        state.audio = state.audio || new AC();
        const ac = state.audio;
        if (ac.state === 'suspended') ac.resume().catch(() => {});
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine';
        o.frequency.value = kind === 'error' ? 330 : 660;
        g.gain.setValueAtTime(0.0001, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.06, ac.currentTime + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.14);
        o.connect(g); g.connect(ac.destination);
        o.start(); o.stop(ac.currentTime + 0.16);
    } catch (e) { /* sound is a nicety */ }
}
function buzz() { try { navigator.vibrate?.(30); } catch (e) { /* not supported */ } }

function paused() { return state.hover || state.hidden || document.hidden; }

// One shared clock: each toast counts down only while nothing is pausing it
let last = 0, raf = 0;
function loop(now) {
    raf = 0;
    if (!state.items.length) { last = 0; return; }
    const dt = last ? now - last : 0;
    last = now;
    if (!paused()) {
        for (const t of [...state.items]) {
            t.left -= dt;
            if (t.left <= 0) dismiss(t.id);
        }
    }
    if (state.items.length) raf = requestAnimationFrame(loop);
    else last = 0;
}
function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(loop); } }

// A bottom sheet / modal covers the tab bar and has its own buttons along the bottom: float above them
const modalOpen = () => [...document.querySelectorAll('.fixed.inset-0')].some((el) => el.id !== 'toastRoot' && !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none' && Number(getComputedStyle(el).zIndex) >= 100);

function layout() {
    const root = ensureRoot();
    root.classList.toggle('toast-over-modal', modalOpen());
    root.classList.toggle('toast-spread', state.hover);
    const n = state.items.length;
    state.items.forEach((t, i) => {
        const depth = n - 1 - i; // 0 = newest, in front
        t.el.style.setProperty('--d', depth);
        t.el.style.zIndex = String(10 - depth);
        t.el.setAttribute('aria-hidden', depth > 0 && !state.hover ? 'true' : 'false');
    });
}

function render(t) {
    t.el.innerHTML = `<span class="toast-msg">${esc(t.message)}</span>${t.count > 1 ? `<span class="toast-count" aria-label="${t.count} times">×${t.count}</span>` : ''}`
        + (t.actions || []).map((a, i) => `<button type="button" class="toast-act" data-i="${i}">${esc(a.label)}</button>`).join('')
        + '<button type="button" class="toast-x" aria-label="Dismiss"><i class="fas fa-times text-xs"></i></button>';
}

export function dismiss(id) {
    const i = state.items.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [t] = state.items.splice(i, 1);
    t.el.classList.add('toast-out');
    setTimeout(() => t.el.remove(), 180);
    layout();
}

// show(message, { actions: [{label, run}], kind: 'info'|'success'|'error', key })
export function show(message, opts = {}) {
    message = String(message ?? '').trim();
    if (!message) return null;
    const root = ensureRoot();
    const actions = (opts.actions || []).filter((a) => a && a.label);
    const key = opts.key || `${opts.kind || 'info'}|${message}|${actions.map((a) => a.label).join(',')}`;
    const dur = BASE_MS + words(message) * PER_WORD_MS;
    let t = state.items.find((x) => x.key === key);
    if (t) {
        // Same news again: bump the counter, restart the clock, bring it to the front
        t.count += 1; t.left = dur; t.actions = actions;
        state.items.splice(state.items.indexOf(t), 1); state.items.push(t);
        render(t); root.appendChild(t.el);
    } else {
        t = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), key, message, count: 1, left: dur, actions, kind: opts.kind || 'info', el: document.createElement('div') };
        t.el.className = `toast toast-${t.kind}`;
        t.el.dataset.id = t.id;
        render(t);
        state.items.push(t);
        root.appendChild(t.el);
        while (state.items.length > MAX) dismiss(state.items[0].id);
    }
    t.el.onclick = (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.classList.contains('toast-x')) return dismiss(t.id);
        const a = t.actions[Number(b.dataset.i)];
        dismiss(t.id);
        try { a?.run?.(); } catch (err) { console.error(err); }
    };
    layout(); kick();
    tick(t.kind); buzz();
    return t.id;
}

function init() {
    document.addEventListener('visibilitychange', () => { state.hidden = document.hidden; last = 0; });
}
init();

export const Toast = { show, dismiss, duration: (m) => BASE_MS + words(m) * PER_WORD_MS, _state: state };
window.Toast = Toast;
