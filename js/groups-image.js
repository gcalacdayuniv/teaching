import { peso as money } from './format.js';
// js/groups-image.js - a picture of a group's summary (items, who paid, balances, who pays whom) for a story or a chat.
const W = 1080, H = 1920, PAD = 56;
const FONT = '-apple-system, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const INK = '#0f172a', MUTE = '#64748b', FAINT = '#94a3b8', LINE = '#e2e8f0', CARD = '#f8fafc';
const day = (iso) => { const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }); };

function fit(ctx, text, maxW) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

// One dashboard screen (1080 x 1920). k scales the row heights so a big group still fits; returns the height used at that k.
function paint(ctx, g, k, dry) {
  const nm = (id) => (g.members.find((m) => m.id === id) || {}).name || '?';
  const spend = g.items.filter((i) => !i.transfer);
  const dates = g.items.map((i) => i.date).filter(Boolean).sort();
  const text = (s, x, y, size, weight, color, align = 'left', maxW) => {
    if (dry) return;
    ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.fillText(maxW ? fit(ctx, s, maxW) : s, x, y);
  };
  const box = (x, y, w, h, r = 32) => { if (dry) return; ctx.fillStyle = CARD; rr(ctx, x, y, w, h, r); ctx.fill(); ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.stroke(); };
  const rule = (y) => { if (!dry) { ctx.fillStyle = LINE; ctx.fillRect(PAD + 36, y, W - PAD * 2 - 72, 2); } };
  if (!dry) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); }
  const IN = PAD + 40, OUT = W - PAD - 40;

  // header
  let y = 96;
  text('SPLIT SUMMARY', PAD, y, 26, 800, FAINT);
  text(g.status === 'settled' ? 'SETTLED' : 'NOT SETTLED YET', W - PAD, y, 26, 800, g.status === 'settled' ? '#059669' : '#d97706', 'right');
  y += 76; text(g.name, PAD, y, 70, 800, INK, 'left', W - PAD * 2);
  y += 48;
  const range = dates.length ? (dates[0] === dates[dates.length - 1] ? day(dates[0]) : `${day(dates[0])} to ${day(dates[dates.length - 1])}`) : '';
  text(range, PAD, y, 30, 600, MUTE);

  // KPI tiles
  y += 42;
  const th = 176, gap = 24, w1 = Math.round((W - PAD * 2 - gap * 2) * 0.5), w2 = Math.round((W - PAD * 2 - gap * 2) * 0.25);
  const tiles = [[w1, 'TOTAL SPENT', money(g.total), 64], [w2, 'EXPENSES', String(spend.length), 64], [w2, 'MEMBERS', String(g.members.length), 64]];
  let x = PAD;
  tiles.forEach(([w, lab, val, sz]) => { box(x, y, w, th); text(lab, x + 30, y + 54, 22, 800, FAINT); text(val, x + 30, y + 130, sz, 800, INK, 'left', w - 50); x += w + gap; });
  y += th + 56;

  // spent on: bars by first sub-group
  const by = new Map();
  spend.forEach((i) => { const key = (i.s1 || '').trim() || (i.mainGroup || '').trim() || 'Other'; const e = by.get(key) || { name: key, amount: 0, n: 0 }; e.amount += i.amount; e.n++; by.set(key, e); });
  let subs = [...by.values()].sort((a, b) => b.amount - a.amount);
  if (subs.length > 5) { const rest = subs.slice(4); subs = [...subs.slice(0, 4), { name: `${rest.length} more`, amount: rest.reduce((t, e) => t + e.amount, 0), n: rest.reduce((t, e) => t + e.n, 0) }]; }
  const sum = subs.reduce((t, e) => t + e.amount, 0) || 1;
  text('SPENT ON', PAD, y, 24, 800, FAINT); y += 20;
  const sh = Math.round(86 * k);
  box(PAD, y, W - PAD * 2, subs.length * sh + 24);
  y += 12;
  subs.forEach((e, i) => {
    const top = y + i * sh;
    text(e.name, IN, top + sh * 0.46, 34, 700, INK, 'left', 520);
    text(`${Math.round(e.amount / sum * 100)}%`, IN + 540, top + sh * 0.46, 26, 600, MUTE);
    text(money(e.amount), OUT, top + sh * 0.46, 36, 800, INK, 'right');
    if (!dry) { ctx.fillStyle = LINE; rr(ctx, IN, top + sh * 0.62, OUT - IN, 12, 6); ctx.fill(); ctx.fillStyle = INK; rr(ctx, IN, top + sh * 0.62, Math.max(12, (OUT - IN) * e.amount / sum), 12, 6); ctx.fill(); }
  });
  y += subs.length * sh + 12 + 52;

  // each person
  let people = [...g.balances].sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  const hidden = Math.max(0, people.length - 5); people = people.slice(0, 5);
  text('EACH PERSON', PAD, y, 24, 800, FAINT); y += 20;
  const ph = Math.round(92 * k), extra = hidden ? Math.round(52 * k) : 0;
  box(PAD, y, W - PAD * 2, people.length * ph + extra + 24);
  y += 12;
  people.forEach((b, i) => {
    const top = y + i * ph;
    if (i) rule(top);
    text(nm(b.id), IN, top + ph * 0.45, 34, 700, INK, 'left', 480);
    text(`Paid ${money(b.paid)}  ·  Share ${money(b.owed)}`, IN, top + ph * 0.8, 24, 500, MUTE, 'left', 560);
    const col = b.net > 0.004 ? '#059669' : b.net < -0.004 ? '#dc2626' : FAINT;
    text(`${b.net > 0.004 ? '+' : b.net < -0.004 ? '-' : ''}${money(Math.abs(b.net))}`, OUT, top + ph * 0.58, 38, 800, col, 'right');
  });
  if (hidden) text(`+ ${hidden} more people`, W / 2, y + people.length * ph + extra * 0.7, 24, 600, MUTE, 'center');
  y += people.length * ph + extra + 12 + 52;

  // who pays whom
  const tr = g.transfers.slice(0, 4), tmore = g.transfers.length - tr.length;
  text(g.transfers.length ? 'WHO PAYS WHOM' : 'ALL SETTLED', PAD, y, 24, 800, FAINT); y += 20;
  const trh = Math.round(76 * k), trExtra = tmore > 0 ? Math.round(48 * k) : 0, rows = Math.max(1, tr.length);
  box(PAD, y, W - PAD * 2, rows * trh + trExtra + 24);
  y += 12;
  if (!tr.length) text('Everyone is even. Nobody owes anything.', IN, y + trh * 0.62, 30, 600, MUTE);
  tr.forEach((t, i) => {
    const top = y + i * trh;
    if (i) rule(top);
    text(`${nm(t.from)}  pays  ${nm(t.to)}`, IN, top + trh * 0.62, 32, 700, INK, 'left', 640);
    text(money(t.amount), OUT, top + trh * 0.62, 36, 800, INK, 'right');
  });
  if (tmore > 0) text(`+ ${tmore} more payments`, W / 2, y + tr.length * trh + trExtra * 0.7, 24, 600, MUTE, 'center');
  y += rows * trh + trExtra + 12;
  return y;
}

// One portrait phone screen (1080 x 1920) laid out like a dashboard.
export async function summaryImage(g) {
  const probe = document.createElement('canvas').getContext('2d');
  const h1 = paint(probe, g, 1, true), h0 = paint(probe, g, 0.5, true), foot = 110;
  // rows grow to fill a small group's screen and shrink for a big one
  const k = Math.max(0.55, Math.min(1.6, 1 - (h1 + foot - H) / (2 * (h1 - h0))));
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  paint(ctx, g, k, false);
  ctx.font = `600 24px ${FONT}`; ctx.fillStyle = FAINT; ctx.textAlign = 'center'; ctx.fillText('Made with My Finances · Split', W / 2, H - 56);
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
