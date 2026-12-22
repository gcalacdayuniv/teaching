// js/split-modes.js - how one expense is divided between people (pure functions, no page code).
// Modes: equal, exact (typed amounts), percent, shares (weights, like 2 adults + 1 child) and adjust
// (everyone pays an equal part of what is left after personal extras). Every mode ends as exact amounts in cents
// that add up to the total, so the server only ever sees amounts.
export const MODES = [['equal', 'Equally'], ['custom', 'Exact'], ['percent', 'Percent'], ['shares', 'Shares'], ['adjust', 'Adjust']];

const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const c2 = (n) => Math.round(n * 100) / 100;
const f2 = (n) => Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Splits cents by weights; leftover cents go to the largest remainders so the parts always add up exactly.
export function allocate(amount, weights) {
  const cents = Math.round(amount * 100), sum = weights.reduce((s, w) => s + w, 0);
  if (!(sum > 0)) return weights.map(() => 0);
  const raw = weights.map((w) => (cents * w) / sum), out = raw.map(Math.floor);
  let left = cents - out.reduce((s, x) => s + x, 0);
  raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return out.map((x) => x / 100);
}

// ids: the people in the expense, in order. vals: { id: typed value } for the mode. Returns { shares, error, note }.
// shares is [{memberId, amount}] (zero amounts kept so the screen can show them); error is a sentence for the field.
export function computeShares(mode, amount, ids, vals = {}) {
  const amt = c2(num(amount));
  if (!ids.length) return { shares: [], error: 'Pick at least one person.' };
  if (!(amt > 0)) return { shares: ids.map((memberId) => ({ memberId, amount: 0 })), error: '', note: '' };
  const wrap = (arr) => ids.map((memberId, i) => ({ memberId, amount: arr[i] }));
  if (mode === 'percent') {
    const p = ids.map((id) => num(vals[id])), t = c2(p.reduce((s, x) => s + x, 0));
    if (p.some((x) => x < 0)) return { shares: wrap(p.map(() => 0)), error: 'Percentages cannot be negative.' };
    const left = c2(100 - t);
    if (Math.abs(left) > 0.001) return { shares: wrap(p.map((x) => c2((amt * x) / 100))), error: left > 0 ? `${left}% left to assign. Percentages must add up to 100%.` : `${-left}% over. Percentages must add up to 100%.`, note: left > 0 ? `${left}% left to assign` : `${-left}% over` };
    return { shares: wrap(allocate(amt, p)), error: '', note: 'Percentages add up.' };
  }
  if (mode === 'shares') {
    const w = ids.map((id) => num(vals[id]));
    if (w.some((x) => x < 0)) return { shares: wrap(w.map(() => 0)), error: 'Shares cannot be negative.' };
    const t = w.reduce((s, x) => s + x, 0);
    if (!(t > 0)) return { shares: wrap(w.map(() => 0)), error: 'Give at least one person a share.', note: 'Give at least one person a share' };
    return { shares: wrap(allocate(amt, w)), error: '', note: `${t} share${t === 1 ? '' : 's'} in total` };
  }
  if (mode === 'adjust') {
    const a = ids.map((id) => c2(num(vals[id]))), t = c2(a.reduce((s, x) => s + x, 0)), rest = c2(amt - t);
    if (rest < 0) return { shares: wrap(a), error: `Adjustments are ${f2(-rest)} more than the amount.`, note: `Adjustments are ${f2(-rest)} more than the amount.` };
    const eq = allocate(rest, ids.map(() => 1));
    return { shares: wrap(eq.map((x, i) => c2(x + a[i]))), error: '', note: `${f2(rest)} is shared equally, the adjustments are added on top` , rest };
  }
  if (mode === 'custom') {
    const a = ids.map((id) => c2(num(vals[id]))), left = c2(amt - a.reduce((s, x) => s + x, 0));
    return { shares: wrap(a), error: left === 0 ? '' : left > 0 ? `${f2(left)} left to assign. The shares must add up to the amount.` : `${f2(-left)} over. The shares must add up to the amount.`, note: left === 0 ? 'Shares add up.' : left > 0 ? `${f2(left)} left to assign` : `${f2(-left)} over`, left };
  }
  return { shares: wrap(allocate(amt, ids.map(() => 1))), error: '', note: '' };
}
