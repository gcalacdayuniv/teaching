// On-screen keyboard: phones (iOS especially) do not shrink the page when the keyboard opens, so bottom-pinned buttons
// (Save / Cancel in sheets) end up behind it. We measure the visible area and publish it as CSS variables; styles.css
// lifts every open sheet above the keyboard, and the focused field is scrolled into view.
const root = document.documentElement;

export function syncKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    root.style.setProperty('--kb', kb + 'px');
    document.body.classList.toggle('kb-open', kb > 80);
}

export function initKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    vv.addEventListener('resize', syncKeyboard);
    vv.addEventListener('scroll', syncKeyboard);
    document.addEventListener('focusin', (e) => {
        if (!e.target.matches?.('input, textarea, select')) return;
        syncKeyboard();
        // wait for the keyboard animation, then keep the field (and the buttons under it) visible
        setTimeout(() => { syncKeyboard(); e.target.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); }, 320);
    });
    document.addEventListener('focusout', () => setTimeout(syncKeyboard, 150));
    syncKeyboard();
}
