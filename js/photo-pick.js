// js/photo-pick.js - photo buttons ask "Take photo" or "Choose photo".
// Android opens only a file list for a plain image input; iOS offers the camera by itself. A small sheet makes both phones the same.
// Any <input type="file" data-photo> opts in; its label (or .click()) opens the sheet, and the input's own change handler still gets the file.
let sheet = null;

function close() { if (sheet) { sheet.remove(); sheet = null; } }

function open(input) {
    close();
    sheet = document.createElement('div');
    sheet.id = 'photoPickSheet';
    sheet.className = 'fixed inset-0 z-[900] flex items-end justify-center bg-gray-900/50';
    sheet.innerHTML = `<div class="w-full max-w-md bg-white rounded-t-2xl p-3 pb-6 shadow-2xl" role="dialog" aria-label="Add a photo">
        <button type="button" data-pp="camera" class="w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-left font-bold text-slate-800 active:bg-slate-100"><i class="fas fa-camera w-5 text-center text-blue-600"></i>Take photo</button>
        <button type="button" data-pp="gallery" class="w-full flex items-center gap-3 px-4 py-3.5 rounded-xl text-left font-bold text-slate-800 active:bg-slate-100"><i class="fas fa-image w-5 text-center text-blue-600"></i>Choose from gallery</button>
        <button type="button" data-pp="cancel" class="w-full mt-1 px-4 py-3 rounded-xl text-center font-semibold text-slate-500 active:bg-slate-100">Cancel</button>
    </div>`;
    sheet.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pp]');
        if (!b && e.target !== sheet) return;
        const k = b && b.dataset.pp;
        close();
        if (k === 'camera' || k === 'gallery') {
            if (k === 'camera') input.setAttribute('capture', 'environment'); else input.removeAttribute('capture');
            input.dataset.ppGo = '1';
            input.click();
            delete input.dataset.ppGo;
        }
    });
    document.body.appendChild(sheet);
}

document.addEventListener('click', (e) => {
    const t = e.target;
    const input = t.matches && t.matches('input[type=file][data-photo]') ? t : (t.closest && t.closest('label[for]') ? document.getElementById(t.closest('label[for]').getAttribute('for')) : null);
    if (!input || !input.matches || !input.matches('input[type=file][data-photo]')) return;
    if (input.dataset.ppGo) return; // the programmatic click after a choice
    e.preventDefault();
    open(input);
}, true);
