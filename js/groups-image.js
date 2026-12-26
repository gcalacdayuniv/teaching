import { peso as money } from './format.js';
// js/groups-image.js - a picture of a group's summary (items, who paid, balances, who pays whom) for a story or a chat.
const W = 1080, PAD = 64, MAX_ITEMS = 40;
const FONT = '-apple-system, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const day = (iso) => { const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }); };
const dayShort = (iso) => { const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }); };

function fit(ctx, text, maxW) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

// Draws everything; with dry = true only measures. Returns the height used.
function paint(ctx, g, H, dry) {
  const nm = (id) => (g.members.find((m) => m.id === id) || {}).name || '?';
  const spend = g.items.filter((i) => !i.transfer).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const pays = g.items.filter((i) => i.transfer);
  const dates = g.items.map((i) => i.date).filter(Boolean).sort();
  const text = (s, x, y, size, weight, color, align = 'left', maxW) => {
    if (dry) return;
    ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillText(maxW ? fit(ctx, s, maxW) : s, x, y);
  };
  if (!dry) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  }
  let y = 120;
  text('SPLIT SUMMARY', PAD, y, 30, 800, '#94a3b8');
  y += 84;
  text(g.name, PAD, y, 76, 800, '#0f172a', 'left', W - PAD * 2);
  y += 56;
  const range = dates.length ? (dates[0] === dates[dates.length - 1] ? day(dates[0]) : `${day(dates[0])} to ${day(dates[dates.length - 1])}`) : '';
  text(`${range}${range ? '  ·  ' : ''}${g.status === 'settled' ? 'Settled' : 'Not settled yet'}`, PAD, y, 32, 600, '#64748b');
  y += 90;
  // total card
  if (!dry) { ctx.fillStyle = '#f8fafc'; rr(ctx, PAD, y, W - PAD * 2, 200, 36); ctx.fill(); ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.stroke(); }
  text('TOTAL SPENT', PAD + 44, y + 70, 28, 800, '#94a3b8');
  text(money(g.total), PAD + 44, y + 148, 78, 800, '#0f172a');
  text(`${spend.length} expense${spend.length === 1 ? '' : 's'}`, W - PAD - 44, y + 148, 34, 700, '#64748b', 'right');
  y += 200 + 70;

  // items
  text('SPENT ON', PAD, y, 28, 800, '#94a3b8'); y += 24;
  // Subtotals by first sub-group (main group when there is none), biggest first, so the list stays short
  const bySub = new Map();
  spend.forEach((i) => { const k = (i.s1 || '').trim() || (i.mainGroup || '').trim() || 'Other'; const e = bySub.get(k) || { name: k, amount: 0, n: 0 }; e.amount += i.amount; e.n++; bySub.set(k, e); });
  const subs = [...bySub.values()].sort((a, b) => b.amount - a.amount);
  const shown = subs.slice(0, MAX_ITEMS);
  const rowH = 118;
  if (!dry) { ctx.fillStyle = '#f8fafc'; rr(ctx, PAD, y, W - PAD * 2, shown.length * rowH + 20, 36); ctx.fill(); ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.stroke(); }
  y += 10;
  shown.forEach((e, k) => {
    const top = y + k * rowH;
    if (!dry && k) { ctx.fillStyle = '#e2e8f0'; ctx.fillRect(PAD + 40, top, W - PAD * 2 - 80, 2); }
    text(e.name, PAD + 44, top + 56, 40, 700, '#0f172a', 'left', 620);
    text(`${e.n} item${e.n === 1 ? '' : 's'}`, PAD + 44, top + 94, 26, 500, '#64748b');
    text(money(e.amount), W - PAD - 44, top + 72, 42, 800, '#0f172a', 'right');
  });
  y += shown.length * rowH + 10;
  if (subs.length > shown.length) { y += 44; text(`+ ${subs.length - shown.length} more`, W / 2, y, 30, 700, '#64748b', 'center'); y += 10; }
  if (pays.length) { y += 52; text(`${pays.length} payment${pays.length === 1 ? '' : 's'} between members, ${money(pays.reduce((t, i) => t + i.amount, 0))}`, PAD, y, 28, 600, '#64748b'); }
  y += 80;

  // balances
  text('EACH PERSON', PAD, y, 28, 800, '#94a3b8'); y += 24;
  const bh = 124;
  if (!dry) { ctx.fillStyle = '#f8fafc'; rr(ctx, PAD, y, W - PAD * 2, g.balances.length * bh + 20, 36); ctx.fill(); ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.stroke(); }
  y += 10;
  g.balances.forEach((b, k) => {
    const top = y + k * bh;
    if (!dry && k) { ctx.fillStyle = '#e2e8f0'; ctx.fillRect(PAD + 40, top, W - PAD * 2 - 80, 2); }
    text(nm(b.id), PAD + 44, top + 56, 38, 700, '#0f172a', 'left', 520);
    text(`Paid ${money(b.paid)}  ·  Share ${money(b.owed)}`, PAD + 44, top + 98, 26, 500, '#64748b', 'left', 560);
    const col = b.net > 0.004 ? '#059669' : b.net < -0.004 ? '#dc2626' : '#94a3b8';
    text(`${b.net > 0.004 ? '+' : b.net < -0.004 ? '-' : ''}${money(Math.abs(b.net))}`, W - PAD - 44, top + 76, 42, 800, col, 'right');
  });
  y += g.balances.length * bh + 10 + 80;

  // who pays whom
  text(g.transfers.length ? 'WHO PAYS WHOM' : 'ALL SETTLED', PAD, y, 28, 800, '#94a3b8'); y += 24;
  if (g.transfers.length) {
    const th = 112;
    if (!dry) { ctx.fillStyle = '#f8fafc'; rr(ctx, PAD, y, W - PAD * 2, g.transfers.length * th + 20, 36); ctx.fill(); ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.stroke(); }
    y += 10;
    g.transfers.forEach((t, k) => {
      const top = y + k * th;
      text(`${nm(t.from)}  pays  ${nm(t.to)}`, PAD + 44, top + 68, 36, 700, '#0f172a', 'left', 640);
      text(money(t.amount), W - PAD - 44, top + 68, 42, 800, '#0f172a', 'right');
    });
    y += g.transfers.length * th + 10;
  } else {
    y += 30; text('Everyone is even. Nobody owes anything.', PAD, y + 20, 34, 600, '#64748b'); y += 40;
  }
  y += 90;
  text('Made with My Finances · Split', W / 2, y, 26, 600, '#94a3b8', 'center');
  return y + 90;
}

// A PNG of the summary: story shaped (1080 x 1920) at least, as tall as needed for a long list.
export async function summaryImage(g) {
  const probe = document.createElement('canvas').getContext('2d');
  const h = Math.max(1920, Math.ceil(paint(probe, g, 0, true)));
  const c = document.createElement('canvas'); c.width = W; c.height = h;
  paint(c.getContext('2d'), g, h, false);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Could not make the picture.');
  return blob;
}

const fileName = (g) => `${String(g.name || 'split').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'split'}-summary.png`;

// Preview window with Share / Save, so the share sheet opens from a fresh tap (iOS requires that).
export async function openImagePreview(g) {
  const blob = await summaryImage(g);
  const file = new File([blob], fileName(g), { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  document.getElementById('grpImgModal')?.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div id="grpImgModal" class="fixed inset-0 z-[120] bg-slate-900/80 flex flex-col items-center p-4" role="dialog" aria-modal="true" aria-label="Summary picture">
      <div class="w-full max-w-sm flex-1 min-h-0 overflow-y-auto rounded-2xl"><img id="grpImgPic" alt="Summary of ${String(g.name || '').replace(/[<>"&]/g, '')}" class="w-full rounded-2xl shadow-2xl" src="${url}"></div>
      <div class="w-full max-w-sm flex gap-2 pt-3" style="padding-bottom:env(safe-area-inset-bottom,0px)">
        <button type="button" id="grpImgClose" class="h-11 px-4 rounded-xl bg-white/15 text-white text-sm font-bold">Close</button>
        <button type="button" id="grpImgSave" class="h-11 flex-1 rounded-xl bg-white/15 text-white text-sm font-bold"><i class="fas fa-download mr-1.5"></i>Save</button>
        <button type="button" id="grpImgShare" class="h-11 flex-[1.4] rounded-xl bg-violet-600 text-white text-sm font-bold"><i class="fas fa-share-nodes mr-1.5"></i>Share</button>
      </div></div>`);
  const m = document.getElementById('grpImgModal');
  const close = () => { m.remove(); URL.revokeObjectURL(url); };
  const toast = (t, kind) => window.Toast?.show(t, { kind, key: 'grp-img' });
  document.getElementById('grpImgClose').addEventListener('click', close);
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  document.getElementById('grpImgSave').addEventListener('click', () => {
    const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    toast('Picture saved. If nothing downloaded, press and hold the picture to save it.', 'success');
  });
  document.getElementById('grpImgShare').addEventListener('click', async () => {
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: g.name }); return; }
      toast('Sharing a picture is not supported here. Use Save, or press and hold the picture.', 'info');
    } catch (e) { if (!e || e.name !== 'AbortError') toast('Could not share the picture. Use Save instead.', 'error'); }
  });
  return m;
}
