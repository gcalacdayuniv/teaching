const THRESHOLD = 56;   // px a row must be dragged left to open the action bar
const MAX_PULL = 120;

// Swipe a record row to the left to reveal Edit / Duplicate / Delete.
// The ⋮ button stays as the no-gesture fallback (mouse, keyboard).
export const FinanceSwipe = {
    _swipe: null,
    _suppressClick: false,

    initSwipe() {
        const list = document.getElementById('financeGroupsContainer');
        if (!list || list._swipeBound) return;
        list._swipeBound = true;

        list.addEventListener('pointerdown', (e) => {
            const tr = e.target.closest('tr[data-rid]');
            if (!tr || e.target.closest('button, a, input')) return;
            this._swipe = { tr, x: e.clientX, y: e.clientY, dx: 0, active: false, id: e.pointerId };
        });
        list.addEventListener('pointermove', (e) => {
            const s = this._swipe;
            if (!s || e.pointerId !== s.id) return;
            const dx = e.clientX - s.x, dy = e.clientY - s.y;
            if (!s.active) {
                if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5) { s.active = true; this.closeSwipeBar(); }
                else return;
            }
            s.dx = Math.max(-MAX_PULL, Math.min(0, dx));
            this._pull(s.tr, s.dx, false);
        });
        const end = (e) => {
            const s = this._swipe;
            if (!s || e.pointerId !== s.id) return;
            this._swipe = null;
            if (!s.active) return;
            this._suppressClick = true;
            setTimeout(() => { this._suppressClick = false; }, 350);
            this._pull(s.tr, 0, true);
            if (s.dx <= -THRESHOLD) this.openSwipeBar(s.tr);
        };
        list.addEventListener('pointerup', end);
        list.addEventListener('pointercancel', end);
        // A finished swipe must not also trigger the row's "tap to edit"
        list.addEventListener('click', (e) => { if (this._suppressClick) { e.stopPropagation(); e.preventDefault(); } }, true);
        document.addEventListener('click', (e) => { if (!e.target.closest('#finSwipeBar')) this.closeSwipeBar(); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.closeSwipeBar(); });
        window.addEventListener('scroll', () => this.closeSwipeBar(), true);
    },

    _pull(tr, dx, animate) {
        Array.from(tr.children).forEach(td => {
            td.style.transition = animate ? 'transform .2s ease' : 'none';
            td.style.transform = dx ? `translateX(${dx}px)` : '';
        });
    },

    openSwipeBar(tr) {
        this.closeSwipeBar();
        const id = tr.dataset.rid, external = tr.dataset.ext === '1';
        let bar = document.getElementById('finSwipeBar');
        if (!bar) {
            document.body.insertAdjacentHTML('beforeend', '<div id="finSwipeBar" role="toolbar" class="hidden fixed z-[95] flex items-stretch overflow-hidden rounded-xl shadow-lg"></div>');
            bar = document.getElementById('finSwipeBar');
            bar.addEventListener('click', (e) => {
                const b = e.target.closest('button[data-swipe]');
                if (!b) return;
                const rid = bar.dataset.rid;
                this.closeSwipeBar();
                if (b.dataset.swipe === 'edit') this.editRecord(rid);
                else if (b.dataset.swipe === 'duplicate') this.duplicateRecord(rid);
                else if (b.dataset.swipe === 'select') this.enterSelect(rid);
                else this.deleteRecord(rid);
            });
        }
        const btn = (act, icon, label, cls) => `<button type="button" data-swipe="${act}" class="${cls} text-white w-16 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-bold"><i class="fas ${icon} text-sm"></i>${label}</button>`;
        bar.innerHTML = btn('edit', 'fa-pen', 'Edit', 'bg-blue-500')
            + (external ? '' : btn('duplicate', 'fa-copy', 'Copy', 'bg-emerald-600') + btn('select', 'fa-square-check', 'Several', 'bg-slate-600') + btn('delete', 'fa-trash-can', 'Delete', 'bg-red-600'));
        bar.dataset.rid = id;
        bar.classList.remove('hidden');
        bar.classList.add('flex');
        const r = tr.getBoundingClientRect();
        bar.style.top = r.top + 'px';
        bar.style.height = Math.max(r.height, 52) + 'px';
        bar.style.left = Math.max(8, r.right - bar.offsetWidth - 4) + 'px';
        this._openRow = tr;
    },

    closeSwipeBar() {
        const bar = document.getElementById('finSwipeBar');
        bar?.classList.add('hidden');
        bar?.classList.remove('flex');
        this._openRow = null;
    }
};
