// js/groups-io.js - Import / Export for a Split group, in the same layout as the Finances export (and its Import).
// The 14 Finances columns come first, so a group export can be imported into Finances and a Finances file can be
// imported into a group. Two extra columns carry the split details and are optional when importing:
//   Paid By        "Ana"  or  "Ana:600; Ben:400"      (blank = you)
//   Split Between  "Ana; Ben; Cara"  or  "Ana:300; Ben:700"   (blank = everyone, equally)
import { parseCSV, normalizeDate, parseAmount, normHeader, HEADER_ALIASES, loadSheetJS } from './finance-import.js';

export const HEADERS = ['Date', 'Type', 'Amount', 'Main Group', 'Sub Group 1', 'Sub Group 2', 'Sub Group 3', 'Sub Group 4', 'Sub Group 5', 'Description', 'Project', 'Regularity', 'Need/Want', 'Not Counted', 'Paid By', 'Split Between'];
const EXTRA = { paidBy: ['paidby', 'payer', 'paidbyname'], split: ['splitbetween', 'split', 'sharedby', 'sharedwith', 'participants'] };
const MAX_ROWS = 150;

const safeText = (v) => { const s = String(v ?? ''); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; };
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const r2 = (n) => Math.round(n * 100) / 100;

// "Ana:600; Ben:400" -> [{name, amount}]; "Ana; Ben" -> [{name, amount: null}]
function parseParts(text) {
    return String(text ?? '').split(/[;|\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
        const m = x.match(/^(.*?)\s*[:=]\s*([0-9.,]+)$/);
        return m ? { name: m[1].trim(), amount: r2(parseAmount(m[2])) } : { name: x, amount: null };
    });
}

export function exportCsv(g) {
    const nameOf = (id) => (g.members.find((m) => m.id === id) || {}).name || '';
    const rows = g.items.filter((i) => !i.transfer).sort((a, b) => String(a.date).localeCompare(String(b.date))).map((i) => {
        const payers = i.payers || [{ memberId: i.payer, amount: i.amount }];
        const paid = payers.length === 1 ? nameOf(payers[0].memberId) : payers.map((p) => `${nameOf(p.memberId)}:${p.amount}`).join('; ');
        const amts = i.shares.map((s) => s.amount);
        const even = amts.length && Math.max(...amts) - Math.min(...amts) <= 0.011;
        const split = even ? i.shares.map((s) => nameOf(s.memberId)).join('; ') : i.shares.map((s) => `${nameOf(s.memberId)}:${s.amount}`).join('; ');
        return [i.date, 'Expense', Number(Number(i.amount).toFixed(2)), safeText(i.mainGroup), safeText(i.s1), safeText(i.s2), safeText(i.s3), safeText(i.s4), safeText(i.s5), safeText(i.title), safeText(g.name), '', '', '', safeText(paid), safeText(split)];
    });
    const csv = [HEADERS, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' }));
    a.download = `split_${String(g.name).replace(/[^\w-]+/g, '_').slice(0, 40) || 'group'}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function templateCsv() {
    const csv = [HEADERS.join(','),
        '2026-12-01,Expense,3000,Travel,Hotel,,,,,Hotel 2 nights,,,,,Ana,Ana; Ben; Cara',
        '2026-12-02,Expense,900,Food,Dinner,,,,,Dinner,,,,,Ana:600; Ben:300,Ana:300; Ben:300; Cara:300',
        '2026-12-03,Expense,450.50,Transport,Taxi,,,,,Airport taxi,,,,,,'].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    a.download = 'split_template.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readFile(file) {
    const ext = file.name.includes('.') ? file.name.split('.').pop().toLowerCase() : '';
    const type = String(file.type || '').toLowerCase();
    // Phones sometimes hand over a CSV with no extension or an odd one: go by the type too
    if (['csv', 'tsv', 'txt'].includes(ext) || /csv|text\/plain|comma-separated/.test(type)) return parseCSV(await file.text());
    if (ext === 'xlsx' || ext === 'xls' || /spreadsheetml|ms-excel/.test(type)) {
        await loadSheetJS();
        const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
        return window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
    }
    throw new Error('Unsupported file type. Use a .csv, .xlsx or .xls file.');
}

// matrix -> [{ line, errors[], item }] ready for the import_group_items action
export function parseRows(matrix, g, fmt = 'mdy') {
    const nonEmpty = matrix.filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
    if (nonEmpty.length < 2) throw new Error('File has no data rows.');
    if (nonEmpty.length - 1 > MAX_ROWS) throw new Error(`Import up to ${MAX_ROWS} expenses at a time.`);
    const map = {};
    nonEmpty[0].forEach((h, i) => {
        const n = normHeader(h);
        for (const [field, aliases] of Object.entries({ ...HEADER_ALIASES, ...EXTRA })) if (aliases.includes(n) && map[field] === undefined) map[field] = i;
    });
    // Main Group is optional here: a plain list of expenses (Date, Description, Amount) imports under "Other"
    const missing = ['date', 'amount'].filter((f) => map[f] === undefined);
    if (missing.length) throw new Error('Missing required column(s): ' + missing.map((m) => ({ date: 'Date', amount: 'Amount' }[m])).join(', ') + `. Found: ${nonEmpty[0].map((h) => String(h).trim()).filter(Boolean).slice(0, 8).join(', ') || 'nothing'}`);

    const byName = new Map(g.members.map((m) => [m.name.trim().toLowerCase(), m.id]));
    const who = (name) => (/^(me|you|i|myself)$/i.test(name) ? g.meId : byName.get(name.toLowerCase()));
    const get = (row, f) => (map[f] === undefined ? '' : row[map[f]]);
    const text = (v) => String(v ?? '').trim();

    return nonEmpty.slice(1).map((row, k) => {
        const errors = [];
        const date = normalizeDate(get(row, 'date'), fmt);
        if (!date) errors.push('Invalid date');
        let amount = parseAmount(get(row, 'amount'));
        if (isNaN(amount) || amount === 0) errors.push('Invalid amount');
        const type = text(get(row, 'type')).toLowerCase();
        if (['income', 'in', 'credit', 'cr'].includes(type)) errors.push('Income cannot be split');
        amount = isNaN(amount) ? 0 : r2(Math.abs(amount));
        const mainGroup = text(get(row, 'group')) || 'Other';
        const title = (text(get(row, 'desc')) || mainGroup).slice(0, 100);

        const item = { groupId: g.id, title, amount, date, mainGroup, s1: text(get(row, 'sub1')), s2: text(get(row, 'sub2')), s3: text(get(row, 'sub3')), s4: text(get(row, 'sub4')), s5: text(get(row, 'sub5')) };

        const paid = parseParts(get(row, 'paidBy'));
        if (!paid.length) item.payer = g.meId;
        else {
            const ids = paid.map((p) => who(p.name));
            const bad = paid.find((p, i) => !ids[i]);
            if (bad) errors.push(`Unknown person: ${bad.name}`);
            else if (paid.length === 1) item.payer = ids[0];
            else if (paid.some((p) => p.amount === null)) errors.push('Paid By needs an amount for each person, like Ana:600; Ben:400');
            else item.payers = paid.map((p, i) => ({ memberId: ids[i], amount: p.amount }));
        }

        const split = parseParts(get(row, 'split'));
        if (!split.length) item.participants = g.members.map((m) => m.id);
        else {
            const ids = split.map((p) => who(p.name));
            const bad = split.find((p, i) => !ids[i]);
            if (bad) errors.push(`Unknown person: ${bad.name}`);
            else if (split.every((p) => p.amount === null)) item.participants = ids;
            else if (split.some((p) => p.amount === null)) errors.push('Split Between needs an amount for each person, or none');
            else item.custom = split.map((p, i) => ({ memberId: ids[i], amount: p.amount }));
        }
        const sum = (list) => r2(list.reduce((t, x) => t + x.amount, 0));
        if (item.payers && Math.abs(sum(item.payers) - amount) > 0.01) errors.push('Paid By amounts must add up to the amount');
        if (item.custom && Math.abs(sum(item.custom) - amount) > 0.01) errors.push('Split Between amounts must add up to the amount');
        return { line: k + 2, errors, item };
    });
}
