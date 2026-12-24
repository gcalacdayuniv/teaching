import { peso as money } from './format.js';
// js/groups-share.js - a plain-text summary of a group that can be sent in any chat app (share sheet, else copied).
const day = (iso) => { const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }); };

export function summaryText(g) {
  const nm = (id) => (g.members.find((m) => m.id === id) || {}).name || '?';
  const dates = g.items.map((i) => i.date).filter(Boolean).sort();
  const L = [`${g.name}${g.status === 'settled' ? ' - settled' : ' - not settled yet'}`];
  if (dates.length) L.push(dates[0] === dates[dates.length - 1] ? day(dates[0]) : `${day(dates[0])} to ${day(dates[dates.length - 1])}`);
  const spend = g.items.filter((i) => !i.transfer), pays = g.items.filter((i) => i.transfer);
  L.push(`${spend.length} expense${spend.length === 1 ? '' : 's'}, ${money(g.total)} in total`);
  if (pays.length) L.push(`${pays.length} payment${pays.length === 1 ? '' : 's'} between members, ${money(pays.reduce((t, i) => t + i.amount, 0))}`);
  L.push('');
  const cats = new Map();
  g.items.filter((i) => !i.transfer).forEach((i) => { const k = i.mainGroup || 'Other'; cats.set(k, (cats.get(k) || 0) + i.amount); });
  if (cats.size > 1) { L.push('Spent on'); [...cats].sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([k, v]) => L.push(`- ${k}: ${money(v)}`)); L.push(''); }
  L.push('Each person (paid / share)');
  g.balances.forEach((b) => L.push(`- ${nm(b.id)}: ${money(b.paid)} / ${money(b.owed)}`));
  L.push('', g.transfers.length ? 'Who pays whom' : 'Everyone is even. Nobody owes anything.');
  g.transfers.forEach((t) => L.push(`- ${nm(t.from)} pays ${nm(t.to)} ${money(t.amount)}`));
  return L.join('\n');
}

// Share sheet where the phone has one, otherwise copy. Must run straight from the tap. Returns 'shared' | 'copied' | 'cancel' | 'failed'.
export async function shareSummary(g) {
  const text = summaryText(g);
  if (navigator.share) {
    try { await navigator.share({ title: g.name, text }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
  }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok ? 'copied' : 'failed';
  } catch { return 'failed'; }
}
