import { CONFIG, API } from './globals.js';

let resourcesData = [];

export const initResources = () => {
    const cancelBtn = document.getElementById('cancelResourceBtn');
    const form = document.getElementById('resourceForm');
    const actionType = document.getElementById('resourceActionType');
    const deleteForm = document.getElementById('deleteResourceForm');
    
    if (form && !form.dataset.bound) {
        if (cancelBtn) cancelBtn.addEventListener('click', closeResourceModal);
        form.addEventListener('submit', handleResourceSubmit);
        
        if (actionType) {
            actionType.addEventListener('change', (e) => {
                const val = e.target.value;
                const urlContainer = document.getElementById('urlContainer');
                const urlLabel = document.getElementById('urlLabel');
                const urlInput = document.getElementById('resourceUrl');
                
                if (val.startsWith('create_')) {
                    urlContainer.classList.add('hidden');
                    urlInput.required = false;
                    urlInput.value = '';
                } else {
                    urlContainer.classList.remove('hidden');
                    urlLabel.textContent = val === 'duplicate' ? 'Original File URL to Duplicate' : 'URL Address';
                    urlInput.required = true;
                }
            });
        }
        
        form.dataset.bound = true;
    }

    if (deleteForm && !deleteForm.dataset.bound) {
        deleteForm.addEventListener('submit', handleResourceDeleteSubmit);
        deleteForm.dataset.bound = true;
    }

    window.openResourceModal = openAddModal;

    fetchResources();
};

// ---------------------------------------------------------------------------------------------
// Presentation: one collapsible card per category, a search box on top, a single "more" menu.
// ---------------------------------------------------------------------------------------------
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const TILES = [
    'bg-blue-50 text-blue-600', 'bg-violet-50 text-violet-600', 'bg-emerald-50 text-emerald-600',
    'bg-amber-50 text-amber-600', 'bg-rose-50 text-rose-600', 'bg-cyan-50 text-cyan-600', 'bg-indigo-50 text-indigo-600'
];
const tileFor = (name) => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return TILES[h % TILES.length]; };

// What kind of link is it? Drives the row icon and the small caption under the title
function describeLink(url) {
    let u;
    try { u = new URL(url); } catch (e) { return { icon: 'fas fa-link', tone: 'bg-slate-100 text-slate-500', kind: 'Link', host: '' }; }
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname;
    if (host === 'docs.google.com' && path.startsWith('/document')) return { icon: 'fas fa-file-lines', tone: 'bg-blue-50 text-blue-600', kind: 'Google Doc', host };
    if (host === 'docs.google.com' && path.startsWith('/spreadsheets')) return { icon: 'fas fa-table', tone: 'bg-emerald-50 text-emerald-600', kind: 'Google Sheet', host };
    if (host === 'docs.google.com' && path.startsWith('/presentation')) return { icon: 'fas fa-display', tone: 'bg-amber-50 text-amber-600', kind: 'Google Slides', host };
    if (host === 'docs.google.com' && path.startsWith('/forms')) return { icon: 'fas fa-list-check', tone: 'bg-violet-50 text-violet-600', kind: 'Google Form', host };
    if (host === 'drive.google.com') return { icon: 'fas fa-folder-open', tone: 'bg-sky-50 text-sky-600', kind: 'Google Drive', host };
    if (/(^|\.)youtube\.com$|^youtu\.be$/.test(host)) return { icon: 'fab fa-youtube', tone: 'bg-red-50 text-red-600', kind: 'Video', host };
    if (/\.pdf($|\?)/i.test(path)) return { icon: 'fas fa-file-pdf', tone: 'bg-rose-50 text-rose-600', kind: 'PDF', host };
    return { icon: 'fas fa-link', tone: 'bg-slate-100 text-slate-500', kind: 'Link', host };
}

const safeHref = (url) => /^https?:\/\//i.test(String(url || '').trim()) ? esc(String(url).trim()) : '#';

function highlight(text, q) {
    const t = String(text ?? '');
    if (!q) return esc(t);
    const i = t.toLowerCase().indexOf(q);
    if (i < 0) return esc(t);
    return esc(t.slice(0, i)) + '<mark class="bg-yellow-200/80 text-inherit rounded px-0.5">' + esc(t.slice(i, i + q.length)) + '</mark>' + esc(t.slice(i + q.length));
}

let query = '';
const openCats = new Set();   // categories left open (all start collapsed)
let uiBound = false;

function bindResourceUi() {
    if (uiBound) return;
    uiBound = true;
    const panel = document.getElementById('resourcePanel');
    const search = document.getElementById('resSearch');
    search.addEventListener('input', () => { query = search.value.trim().toLowerCase(); renderGrid(); });
    document.getElementById('resSearchClear').addEventListener('click', () => { search.value = ''; query = ''; renderGrid(); search.focus(); });
    document.getElementById('resToggleAll').addEventListener('click', () => {
        const cats = groupByCategory().map(g => g.name);
        if (cats.every(c => openCats.has(c))) openCats.clear(); else cats.forEach(c => openCats.add(c));
        renderGrid();
    });

    panel.addEventListener('click', (e) => {
        const head = e.target.closest('.res-head');
        if (head) {
            const c = head.dataset.cat;
            if (openCats.has(c)) openCats.delete(c); else openCats.add(c);
            renderGrid();
            return;
        }
        const more = e.target.closest('.res-more');
        if (more) { e.stopPropagation(); openMenu(more, more.dataset.id); }
    });

    document.getElementById('resArchiveBtn').addEventListener('click', openArchive);
    const arc = document.getElementById('resArchiveModal');
    document.getElementById('resArchiveClose').addEventListener('click', closeArchive);
    document.getElementById('resArchiveSearch').addEventListener('input', renderArchive);
    arc.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-restore]');
        if (b) setArchived(b.dataset.restore, false, b);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !arc.classList.contains('hidden')) closeArchive(); });

    const menu = document.getElementById('resMenu');
    menu.addEventListener('click', async (e) => {
        const it = e.target.closest('button[data-act]');
        if (!it) return;
        const id = menu.dataset.id, act = it.dataset.act;
        closeMenu();
        if (act === 'edit') openEditModal(id);
        else if (act === 'dup') openDuplicateModal(id);
        else if (act === 'arc') setArchived(id, true);
        else if (act === 'del') confirmDeleteResource(id);
        else if (act === 'copy') {
            const r = resourcesData.find(x => x.Resource_ID === id);
            try { await navigator.clipboard.writeText(r?.URL || ''); toast('Link copied'); } catch (err) { toast('Could not copy'); }
        }
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#resMenu')) closeMenu(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
    document.getElementById('main-view')?.addEventListener('scroll', closeMenu, { passive: true });
}

function toast(msg, undo) {
    let t = document.getElementById('resToast');
    if (!t) {
        document.body.insertAdjacentHTML('beforeend', '<div id="resToast" class="fixed left-1/2 -translate-x-1/2 bottom-28 z-[310] bg-slate-900 text-white text-xs font-semibold pl-3.5 pr-2 py-2 rounded-full shadow-lg transition-opacity opacity-0 pointer-events-none flex items-center gap-2 whitespace-nowrap"></div>');
        t = document.getElementById('resToast');
    }
    t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button type="button" class="px-2 py-0.5 rounded-full bg-white/15 font-bold">Undo</button>' : '');
    t.style.opacity = '1'; t.style.pointerEvents = undo ? 'auto' : 'none';
    t.querySelector('button')?.addEventListener('click', () => { t.style.opacity = '0'; t.style.pointerEvents = 'none'; undo(); });
    clearTimeout(t._h); t._h = setTimeout(() => { t.style.opacity = '0'; t.style.pointerEvents = 'none'; }, undo ? 4500 : 1600);
}

async function setArchived(id, archived, btn) {
    const r = resourcesData.find(x => x.Resource_ID === id);
    if (!r) return;
    if (btn) { btn.disabled = true; }
    const before = r.Is_Archived;
    r.Is_Archived = archived ? 1 : 0;
    renderGrid(); renderArchive();
    try {
        const res = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'archive_resource', resourceId: id, archived });
        if (res.status !== 'success') throw new Error(res.message || 'failed');
        toast(archived ? 'Archived' : 'Restored', archived ? () => setArchived(id, false) : null);
    } catch (e) {
        r.Is_Archived = before;
        renderGrid(); renderArchive();
        toast('Could not update. Check your connection.');
    }
}

// Archive: a plain, full-screen list of hidden links
function openArchive() {
    const m = document.getElementById('resArchiveModal');
    document.getElementById('resArchiveSearch').value = '';
    renderArchive();
    m.classList.remove('hidden'); m.classList.add('flex');
}
function closeArchive() {
    const m = document.getElementById('resArchiveModal');
    m.classList.add('hidden'); m.classList.remove('flex');
}
function renderArchive() {
    const list = document.getElementById('resArchiveList');
    if (!list) return;
    const q = document.getElementById('resArchiveSearch').value.trim().toLowerCase();
    const all = archivedResources();
    const items = all.filter(r => matches(r, q) || String(r.Category || '').toLowerCase().includes(q));
    document.getElementById('resArchiveTitleCount').textContent = all.length ? `${all.length} hidden link${all.length === 1 ? '' : 's'}` : '';
    if (!all.length) {
        list.innerHTML = '<div class="text-center py-16 px-6 text-slate-400 text-sm"><i class="fas fa-box-archive text-3xl mb-3 block"></i>Nothing is archived.</div>';
        if (!document.getElementById('resArchiveModal').classList.contains('hidden')) closeArchive();
        return;
    }
    list.innerHTML = items.length ? items.map(r => {
        const d = describeLink(r.URL);
        return `<li class="flex items-center">
            <a href="${safeHref(r.URL)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 flex items-center gap-3 px-4 py-3">
                <span class="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${d.tone}"><i class="${d.icon} text-sm"></i></span>
                <span class="min-w-0"><span class="block text-sm font-semibold text-slate-800 truncate">${highlight(r.Title, q)}</span>
                <span class="block text-[11px] text-slate-400 truncate">${highlight(r.Category || 'Uncategorized', q)} · ${esc(d.kind)}</span></span>
            </a>
            <button type="button" data-restore="${esc(r.Resource_ID)}" class="shrink-0 mr-3 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 text-xs font-bold hover:bg-blue-100 disabled:opacity-50"><i class="fas fa-box-open mr-1"></i>Restore</button>
        </li>`;
    }).join('') : `<li class="text-center py-12 text-sm text-slate-400">Nothing matches &ldquo;${esc(q)}&rdquo;</li>`;
}

function openMenu(btn, id) {
    const menu = document.getElementById('resMenu');
    menu.dataset.id = id;
    menu.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    const mh = menu.offsetHeight, mw = menu.offsetWidth;
    const top = (r.bottom + 6 + mh > innerHeight - 80) ? Math.max(8, r.top - mh - 6) : r.bottom + 6;
    menu.style.top = top + 'px';
    menu.style.left = Math.min(Math.max(8, r.right - mw), innerWidth - mw - 8) + 'px';
}
function closeMenu() { document.getElementById('resMenu')?.classList.add('hidden'); }

const isArchived = (r) => Number(r.Is_Archived) === 1;
const activeResources = () => resourcesData.filter(r => !isArchived(r));
const archivedResources = () => resourcesData.filter(isArchived).sort((a, b) => String(a.Title).localeCompare(String(b.Title), undefined, { sensitivity: 'base' }));

function groupByCategory() {
    const map = new Map();
    for (const r of activeResources()) {
        const name = r.Category || 'Uncategorized';
        if (!map.has(name)) map.set(name, []);
        map.get(name).push(r);
    }
    return [...map.entries()]
        .sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }))
        .map(([name, items]) => ({ name, items: items.sort((a, b) => String(a.Title).localeCompare(String(b.Title), undefined, { sensitivity: 'base' })) }));
}

const matches = (r, q) => !q || [r.Title, r.Category, describeLink(r.URL).host, describeLink(r.URL).kind].some(v => String(v || '').toLowerCase().includes(q));

function renderRow(r, q) {
    const d = describeLink(r.URL);
    return `<div class="flex items-center">
        <a href="${safeHref(r.URL)}" target="_blank" rel="noopener noreferrer" class="flex-1 min-w-0 flex items-center gap-3 pl-3.5 pr-2 py-2.5 hover:bg-slate-50 active:bg-slate-100 transition">
            <span class="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${d.tone}"><i class="${d.icon} text-sm"></i></span>
            <span class="min-w-0">
                <span class="block text-sm font-semibold text-slate-800 truncate">${highlight(r.Title, q)}</span>
                <span class="block text-[11px] text-slate-400 truncate">${esc(d.kind)}${d.host ? ' · ' + highlight(d.host, q) : ''}</span>
            </span>
        </a>
        <button type="button" class="res-more w-11 h-11 shrink-0 flex items-center justify-center text-slate-400 hover:text-slate-700" data-id="${esc(r.Resource_ID)}" aria-label="More actions for ${esc(r.Title)}" aria-haspopup="menu"><i class="fas fa-ellipsis-vertical"></i></button>
    </div>`;
}

function renderGrid() {
    const grid = document.getElementById('resourceGrid');
    const q = query;
    const groups = groupByCategory()
        .map(g => ({ ...g, shown: g.items.filter(r => matches(r, q) || String(g.name).toLowerCase().includes(q)) }))
        .filter(g => g.shown.length);

    document.getElementById('resSearchClear').classList.toggle('hidden', !q);
    const arcN = archivedResources().length;
    const arcBtn = document.getElementById('resArchiveBtn');
    arcBtn.style.display = arcN ? '' : 'none';
    document.getElementById('resArchiveCount').textContent = arcN;
    const total = activeResources().length;
    const shownCount = groups.reduce((n, g) => n + g.shown.length, 0);
    document.getElementById('resSummary').textContent = !total ? 'No links yet'
        : q ? `${shownCount} of ${total} link${total === 1 ? '' : 's'}`
        : `${total} link${total === 1 ? '' : 's'} in ${groups.length} categor${groups.length === 1 ? 'y' : 'ies'}`;
    const allOpen = groups.length && groups.every(g => q || openCats.has(g.name));
    const toggle = document.getElementById('resToggleAll');
    toggle.style.display = groups.length > 1 && !q ? '' : 'none';
    toggle.querySelector('span').textContent = allOpen ? 'Collapse all' : 'Expand all';
    toggle.querySelector('i').className = 'fas ' + (allOpen ? 'fa-compress' : 'fa-expand') + ' text-[10px]';

    if (!total) {
        grid.innerHTML = `<div class="text-center py-14 px-6 bg-white rounded-2xl border border-dashed border-slate-200">
            <span class="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-500 flex items-center justify-center mb-3"><i class="fas fa-link text-xl"></i></span>
            <p class="font-bold text-slate-700 text-sm">${arcN ? 'All your links are archived' : 'No links saved yet'}</p>
            <p class="text-xs text-slate-400 mt-1">${arcN ? 'Open the archive to bring any back.' : 'Tap the + button, then Resource link, to add your first one.'}</p></div>`;
        return;
    }
    if (!groups.length) {
        grid.innerHTML = `<div class="text-center py-12 px-6 bg-white rounded-2xl border border-slate-100">
            <span class="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3"><i class="fas fa-magnifying-glass"></i></span>
            <p class="font-bold text-slate-700 text-sm">Nothing matches &ldquo;${esc(query)}&rdquo;</p>
            <p class="text-xs text-slate-400 mt-1">Try a title, a category or a site name.</p></div>`;
        return;
    }

    grid.innerHTML = groups.map(g => {
        const open = !!q || openCats.has(g.name);
        return `<section class="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            <button type="button" class="res-head w-full flex items-center gap-3 px-3.5 py-3 text-left" data-cat="${esc(g.name)}" aria-expanded="${open}">
                <span class="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${tileFor(g.name)}"><i class="fas fa-folder"></i></span>
                <span class="flex-1 min-w-0 font-bold text-slate-800 text-sm truncate">${highlight(g.name, q)}</span>
                <span class="shrink-0 text-[11px] font-bold text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">${g.shown.length}</span>
                <i class="fas fa-chevron-down text-xs text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}"></i>
            </button>
            ${open ? `<div class="border-t border-slate-100 divide-y divide-slate-100">${g.shown.map(r => renderRow(r, q)).join('')}</div>` : ''}
        </section>`;
    }).join('');
}

async function fetchResources() {
    const grid = document.getElementById('resourceGrid');
    bindResourceUi();

    grid.innerHTML = [1, 2, 3].map(() => '<div class="bg-white rounded-2xl border border-slate-100 p-3.5 flex items-center gap-3 animate-pulse"><span class="w-9 h-9 rounded-xl bg-slate-100"></span><span class="h-3 w-32 rounded bg-slate-100"></span></div>').join('');

    try {
        resourcesData = await API.get(CONFIG.ENDPOINTS.GET_DATA, { path: 'resources' });
        if (!Array.isArray(resourcesData)) resourcesData = [];
        renderGrid();
        updateDatalist();
    } catch (e) {
        grid.innerHTML = `<div class="text-center py-12 px-6 bg-white rounded-2xl border border-slate-100">
            <span class="w-12 h-12 mx-auto rounded-2xl bg-red-50 text-red-500 flex items-center justify-center mb-3"><i class="fas fa-triangle-exclamation"></i></span>
            <p class="font-bold text-slate-700 text-sm">Couldn't load your links</p>
            <button type="button" id="resRetry" class="mt-3 px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold">Try again</button></div>`;
        document.getElementById('resRetry')?.addEventListener('click', fetchResources);
    }
}

function updateDatalist() {
    const datalist = document.getElementById('existingCategories');
    const categories = [...new Set(resourcesData.map(r => r.Category))].filter(Boolean).sort();
    datalist.innerHTML = categories.map(c => `<option value="${esc(c)}">`).join('');
}

function openAddModal() {
    document.getElementById('resourceId').value = '';
    document.getElementById('resourceForm').reset();
    
    const actionType = document.getElementById('resourceActionType');
    if (actionType) {
        if (actionType.tagName === 'SELECT' && !Array.from(actionType.options).some(opt => opt.value === 'link')) {
            actionType.add(new Option('Link', 'link'));
        }
        actionType.value = 'link';
        actionType.disabled = false;
    }
    document.getElementById('urlContainer')?.classList.remove('hidden');
    const urlLabel = document.getElementById('urlLabel');
    if (urlLabel) urlLabel.textContent = 'URL Address';
    const urlInput = document.getElementById('resourceUrl');
    if (urlInput) urlInput.required = true;

    document.getElementById('resourceModalTitle').textContent = 'Add New Link';
    document.getElementById('resourceModal').classList.remove('hidden');
    document.getElementById('resourceModal').classList.add('flex');
}

function openEditModal(id) {
    const resource = resourcesData.find(r => r.Resource_ID === id);
    if (!resource) return;
    
    document.getElementById('resourceId').value = resource.Resource_ID;
    document.getElementById('resourceCategory').value = resource.Category;
    document.getElementById('resourceTitle').value = resource.Title;
    document.getElementById('resourceUrl').value = resource.URL;
    
    const actionType = document.getElementById('resourceActionType');
    if (actionType) {
        actionType.value = 'link';
        actionType.disabled = true; 
    }
    document.getElementById('urlContainer')?.classList.remove('hidden');
    const urlLabel = document.getElementById('urlLabel');
    if (urlLabel) urlLabel.textContent = 'URL Address';
    const urlInput = document.getElementById('resourceUrl');
    if (urlInput) urlInput.required = true;
    
    document.getElementById('resourceModalTitle').textContent = 'Edit Link';
    document.getElementById('resourceModal').classList.remove('hidden');
    document.getElementById('resourceModal').classList.add('flex');
}

function openDuplicateModal(id) {
    const resource = resourcesData.find(r => r.Resource_ID === id);
    if (!resource) return;
    
    document.getElementById('resourceId').value = '';
    document.getElementById('resourceCategory').value = resource.Category;
    document.getElementById('resourceTitle').value = resource.Title + ' (Copy)';
    document.getElementById('resourceUrl').value = resource.URL;
    
    const actionType = document.getElementById('resourceActionType');
    if (actionType) {
        if (actionType.tagName === 'SELECT' && !Array.from(actionType.options).some(opt => opt.value === 'duplicate')) {
            actionType.add(new Option('Duplicate File', 'duplicate'));
        }
        actionType.value = 'duplicate';
        actionType.disabled = false;
        
        const urlContainer = document.getElementById('urlContainer');
        const urlLabel = document.getElementById('urlLabel');
        const urlInput = document.getElementById('resourceUrl');
        
        urlContainer.classList.remove('hidden');
        urlLabel.textContent = 'Original File URL to Duplicate';
        urlInput.required = true;
    }
    
    document.getElementById('resourceModalTitle').textContent = 'Duplicate Link';
    document.getElementById('resourceModal').classList.remove('hidden');
    document.getElementById('resourceModal').classList.add('flex');
}

function closeResourceModal() {
    document.getElementById('resourceModal').classList.add('hidden');
    document.getElementById('resourceModal').classList.remove('flex');
}

function confirmDeleteResource(id) {
    document.getElementById('deleteResourceId').value = id;
    document.getElementById('deleteResourcePassword').value = '';
    document.getElementById('deleteResourceModal').classList.remove('hidden');
    document.getElementById('deleteResourceModal').classList.add('flex');
}

async function handleResourceSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('resourceId').value;
    const actionType = document.getElementById('resourceActionType');
    
    const payload = {
        action: id ? 'edit_resource' : 'add_resource',
        resourceId: id,
        category: document.getElementById('resourceCategory').value.trim(),
        title: document.getElementById('resourceTitle').value.trim(),
        url: document.getElementById('resourceUrl').value.trim(),
        resourceType: actionType ? actionType.value : 'link'
    };

    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;
    submitBtn.textContent = (payload.resourceType !== 'link' && !id) ? 'Generating Document...' : 'Saving...';
    submitBtn.disabled = true;

    try {
        const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, payload);
        
        if (data.status === 'success') {
            closeResourceModal();
            fetchResources();
        } else {
            alert(data.message || 'Failed to save the resource details.');
        }
    } catch(err) {
        alert('A network error occurred while saving.');
    } finally {
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
    }
}

async function handleResourceDeleteSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('deleteResourceId').value;
    const pwd = document.getElementById('deleteResourcePassword').value;
    const submitBtn = document.getElementById('deleteResourceBtn');
    
    submitBtn.disabled = true;
    submitBtn.textContent = 'Deleting...';
    
    try {
        const data = await API.post(CONFIG.ENDPOINTS.POST_ACTION, { action: 'delete_resource', resourceId: id, password: pwd });
        
        if (data.status === 'success') {
            document.getElementById('deleteResourceModal').classList.add('hidden');
            document.getElementById('deleteResourceModal').classList.remove('flex');
            fetchResources();
        } else {
            alert(data.message || 'Failed to delete the resource. Please ensure your password is correct.');
        }
    } catch(err) {
        alert('A network error occurred while deleting.');
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Delete';
    }
}
