// App lock: a 4-digit PIN asked when the app opens and after it has been in the background for a while.
// The PIN is kept only on this device (salted SHA-256 in localStorage). It keeps casual eyes out of an
// unlocked phone; it is not a replacement for the device passcode.
const K_HASH = 'appLockHash', K_SALT = 'appLockSalt', K_GRACE = 'appLockGraceMin';
const LEN = 4, MAX_TRIES = 5, COOLDOWN_MS = 30000;

const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    del: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function hashPin(pin, salt) {
    return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`)));
}

export const AppLock = {
    supported: () => !!(window.crypto?.subtle),
    enabled: () => !!store.get(K_HASH),
    grace: () => { const n = Number(store.get(K_GRACE)); return Number.isFinite(n) && n >= 0 ? n : 1; },
    hiddenAt: 0,
    mode: null, entry: '', first: '', tries: 0, until: 0, onDone: null,

    // ---------- overlay ----------
    build() {
        let el = document.getElementById('appLockOverlay');
        if (el) return el;
        el = document.createElement('div');
        el.id = 'appLockOverlay';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'true');
        el.setAttribute('aria-label', 'App lock');
        el.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#f8fafc;display:none;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:18px;overflow:auto';
        const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-k="${n}" class="applock-key">${n}</button>`).join('');
        el.innerHTML = `
            <div class="text-center">
                <div style="font-size:30px;color:#3b82f6"><i class="fas fa-lock"></i></div>
                <p id="appLockTitle" class="font-extrabold text-slate-800 text-lg mt-2"></p>
                <p id="appLockMsg" class="text-sm text-slate-500 min-h-[20px]" role="status" aria-live="polite"></p>
            </div>
            <div id="appLockDots" class="flex gap-3" aria-hidden="true">${'<span class="applock-dot"></span>'.repeat(LEN)}</div>
            <div class="grid grid-cols-3 gap-3" style="width:min(18rem,100%)">
                ${keys}
                <button type="button" data-k="cancel" class="applock-key applock-minor" id="appLockCancel">Cancel</button>
                <button type="button" data-k="0" class="applock-key">0</button>
                <button type="button" data-k="del" class="applock-key applock-minor" aria-label="Delete"><i class="fas fa-delete-left"></i></button>
            </div>
            <button type="button" id="appLockForgot" class="text-xs font-semibold text-slate-500 py-2">Forgot PIN? Sign out</button>`;
        el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-k]');
            if (b) return this.press(b.dataset.k);
            if (e.target.closest('#appLockForgot')) this.forgot();
        });
        document.addEventListener('keydown', (e) => {
            if (el.style.display === 'none') return;
            if (/^\d$/.test(e.key)) this.press(e.key);
            else if (e.key === 'Backspace') this.press('del');
            else if (e.key === 'Escape') this.press('cancel');
        });
        document.body.appendChild(el);
        return el;
    },

    show(mode, title, onDone) {
        const el = this.build();
        this.mode = mode; this.entry = ''; this.first = ''; this.onDone = onDone || null;
        document.getElementById('appLockTitle').textContent = title;
        document.getElementById('appLockCancel').style.visibility = mode === 'unlock' ? 'hidden' : 'visible';
        document.getElementById('appLockForgot').style.display = mode === 'unlock' ? '' : 'none';
        this.msg('');
        this.dots();
        el.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    },

    hide() {
        const el = document.getElementById('appLockOverlay');
        if (el) el.style.display = 'none';
        document.body.style.overflow = '';
        this.mode = null;
    },

    msg(t) { const m = document.getElementById('appLockMsg'); if (m) m.textContent = t; },
    dots() { document.querySelectorAll('#appLockDots .applock-dot').forEach((d, i) => d.classList.toggle('on', i < this.entry.length)); },
    locked: () => document.getElementById('appLockOverlay')?.style.display === 'flex',

    // ---------- input ----------
    async press(k) {
        if (k === 'cancel') { if (this.mode !== 'unlock') this.hide(); return; }
        if (k === 'del') { this.entry = this.entry.slice(0, -1); return this.dots(); }
        if (Date.now() < this.until) return this.msg(`Too many tries. Wait ${Math.ceil((this.until - Date.now()) / 1000)}s.`);
        if (this.entry.length >= LEN) return;
        this.entry += k;
        this.dots();
        if (this.entry.length < LEN) return;
        const pin = this.entry;
        await new Promise(r => setTimeout(r, 120));
        this.entry = '';
        if (this.mode === 'set1') {
            this.first = pin; this.mode = 'set2';
            document.getElementById('appLockTitle').textContent = 'Repeat the PIN';
            this.msg(''); return this.dots();
        }
        if (this.mode === 'set2') {
            if (pin !== this.first) {
                this.mode = 'set1'; this.first = '';
                document.getElementById('appLockTitle').textContent = 'Choose a 4-digit PIN';
                this.msg('PINs did not match. Try again.'); return this.dots();
            }
            const salt = hex(crypto.getRandomValues(new Uint8Array(12)));
            store.set(K_SALT, salt); store.set(K_HASH, await hashPin(pin, salt));
            this.hide(); this.onDone?.(true); return;
        }
        // unlock / verify
        const good = (await hashPin(pin, store.get(K_SALT) || '')) === store.get(K_HASH);
        if (good) { this.tries = 0; this.hide(); this.onDone?.(true); return; }
        this.tries++;
        this.dots();
        if (this.tries >= MAX_TRIES) { this.tries = 0; this.until = Date.now() + COOLDOWN_MS; this.msg('Too many tries. Wait 30s.'); }
        else this.msg(`Wrong PIN. ${MAX_TRIES - this.tries} ${MAX_TRIES - this.tries === 1 ? 'try' : 'tries'} left.`);
    },

    async forgot() {
        if (!window.confirm('Sign out to remove the lock? You will need your password to sign in again.')) return;
        this.disable();
        this.hide();
        (await import('./auth.js')).AuthManager.logout();
    },

    // ---------- actions ----------
    lockNow() { if (this.enabled()) this.show('unlock', 'Enter your PIN'); },
    enable() { return new Promise(res => this.show('set1', 'Choose a 4-digit PIN', (ok) => { this.refreshUi(); res(ok); })); },
    change() { this.show('verify', 'Enter your current PIN', () => this.enable()); },
    turnOff() { this.show('verify', 'Enter your PIN to turn off', () => { this.disable(); this.refreshUi(); }); },
    disable() { store.del(K_HASH); store.del(K_SALT); },
    setGrace(min) { store.set(K_GRACE, String(min)); },

    // ---------- profile page ----------
    refreshUi() {
        const row = document.getElementById('appLockRow');
        if (!row) return;
        const on = this.enabled();
        row.hidden = !this.supported();
        document.getElementById('appLockState').textContent = on ? 'On' : 'Off';
        document.getElementById('appLockOn').style.display = on ? 'none' : '';
        document.getElementById('appLockOpts').style.display = on ? '' : 'none';
        const g = document.getElementById('appLockGrace'); if (g) g.value = String(this.grace());
    },

    init() {
        window.AppLock = AppLock;
        document.getElementById('appLockOn')?.addEventListener('click', () => this.enable());
        document.getElementById('appLockChange')?.addEventListener('click', () => this.change());
        document.getElementById('appLockOff')?.addEventListener('click', () => this.turnOff());
        document.getElementById('appLockGrace')?.addEventListener('change', (e) => this.setGrace(e.target.value));
        this.refreshUi();
        if (!this.supported()) return;
        if (this.enabled()) this.show('unlock', 'Enter your PIN');
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') { this.hiddenAt = Date.now(); return; }
            if (this.enabled() && !this.locked() && this.hiddenAt && Date.now() - this.hiddenAt >= this.grace() * 60000) this.lockNow();
        });
    },
};
