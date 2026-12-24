// js/receipt-scan.js - read a receipt photo (OCR in the browser) and suggest the total, date and shop name.
// The result only fills the Log transaction form; the person checks it before saving.
import { TicketScan } from './lotto-scan.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONEY = /(?:^|[^\d.,])(\d{1,3}(?:,\d{3})+|\d+)[.,](\d{2})(?!\d)/g;

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const valid = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && d >= 1 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };

export const ReceiptScan = {
    // ---- pure parsing (also used by the tests) ----
    amounts(line) {
        const out = []; let m; MONEY.lastIndex = 0;
        while ((m = MONEY.exec(line))) out.push(Number(m[1].replace(/,/g, '') + '.' + m[2]));
        return out;
    },
    // The amount to pay: a "TOTAL" / "AMOUNT DUE" line (not SUBTOTAL), else the biggest amount that is not cash, change, tax or discount.
    total(text) {
        const lines = String(text).split(/\n/);
        const isTotal = (l) => /(total|amount\s*due|amt\s*due|balance\s*due|grand)/i.test(l) && !/sub\s*-?\s*total|vatable|vat\s*amount|total\s*items?|item\s*count|qty/i.test(l);
        for (const l of lines) if (isTotal(l)) { const a = this.amounts(l); if (a.length) return Math.max(...a); }
        // "TOTAL" with the amount on the next line
        for (let i = 0; i < lines.length - 1; i++) if (isTotal(lines[i]) && !this.amounts(lines[i]).length) { const a = this.amounts(lines[i + 1]); if (a.length) return Math.max(...a); }
        const rest = lines.filter((l) => !/cash|change|tender|vat|tax|disc|tip|card|visa|master|gcash|maya|point/i.test(l)).flatMap((l) => this.amounts(l));
        return rest.length ? Math.max(...rest) : null;
    },
    // Returns YYYY-MM-DD or null. Dates in the future (OCR slips) are dropped.
    date(text, todayIso) {
        const today = todayIso || new Date().toISOString().slice(0, 10);
        const cands = [];
        let m;
        const iso1 = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/g;
        while ((m = iso1.exec(text))) cands.push([+m[1], +m[2], +m[3]]);
        const num = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/g;
        while ((m = num.exec(text))) {
            let a = +m[1], b = +m[2], y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
            // Philippine receipts are mostly MM/DD/YYYY; flip when only DD/MM makes sense
            if (a > 12 && b <= 12) cands.push([y, b, a]); else cands.push([y, a, b]);
        }
        const mon = new RegExp(`\\b(\\d{1,2})\\s*[-/ ]?\\s*(${MONTHS.join('|')})[a-z]*\\.?\\s*[-/ ,]?\\s*(\\d{2,4})\\b`, 'ig');
        while ((m = mon.exec(text))) cands.push([m[3].length === 2 ? 2000 + +m[3] : +m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]]);
        const mon2 = new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\.?\\s*(\\d{1,2})\\s*,?\\s*(\\d{4})\\b`, 'ig');
        while ((m = mon2.exec(text))) cands.push([+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]]);
        const ok = cands.filter(([y, mo, d]) => valid(y, mo, d)).map(([y, mo, d]) => iso(y, mo, d)).filter((s) => s <= today && s >= '2015-01-01');
        return ok.length ? ok[0] : null;
    },
    // The shop: the first line near the top that looks like a name
    merchant(text) {
        const lines = String(text).split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
        const skip = /receipt|invoice|official|tel|phone|vat|tin\b|address|www\.|@|date|time|cashier|order|table|branch|thank|welcome|customer|^[\d\W]+$/i;
        for (const l of lines) {
            const letters = (l.match(/[A-Za-z]/g) || []).length;
            if (l.length < 3 || skip.test(l) || letters < l.replace(/\s/g, '').length * 0.6) continue;
            const clean = l.replace(/[^A-Za-z0-9&'.\- ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
            if (clean.length >= 3) return clean === clean.toUpperCase() ? clean.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : clean;
        }
        return null;
    },
    // The purchased lines: "NAME ... price" (the last amount on the line is that line's total). Totals, tax, cash, change and the like are skipped.
    items(text) {
        const skip = /sub\s*-?\s*total|total|amount\s*due|amt\s*due|balance|cash|change|tender|vat|tax|disc|service|s\.?\s*charge|tip\b|card|visa|master|gcash|maya|point|senior|pwd|exempt|zero.?rated|qty|item\s*count|invoice|receipt|\bor\s*(no|#)|\btin\b|serial|terminal|cashier|table|order|date|time|tel\b|phone|ref\b|thank|www\./i;
        const lines = String(text).split(/\n/).map((l) => l.trim());
        const out = [];
        const clean = (n) => n.replace(/^[\s\d.,xX*@#:\-]+(?=[A-Za-z])/, (q) => (/^\s*\d{1,3}\s*[xX*]?\s*$/.test(q) ? q.replace(/\s+/g, '') + ' ' : '')).replace(/[^A-Za-z0-9&'.\-+ \/]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[\s.\-]+$/, '').slice(0, 50);
        const isName = (n) => (n.match(/[A-Za-z]/g) || []).length >= 3;
        lines.forEach((line, i) => {
            if (!line || skip.test(line)) return;
            MONEY.lastIndex = 0;
            const ms = []; let m;
            while ((m = MONEY.exec(line))) ms.push({ at: m.index + m[0].indexOf(m[1]), v: Number(m[1].replace(/,/g, '') + '.' + m[2]) });
            if (!ms.length) return;
            const price = ms[ms.length - 1].v;
            if (!(price > 0)) return;
            let name = clean(line.slice(0, ms[0].at));
            // "2 x 25.00   50.00" under a name-only line: take the name from the line above
            if (!isName(name) && i > 0 && lines[i - 1] && !skip.test(lines[i - 1]) && !this.amounts(lines[i - 1]).length) name = clean(lines[i - 1]);
            if (!isName(name) || (name.match(/[A-Za-z]/g) || []).length < name.replace(/\s/g, '').length * 0.5) return;
            if (name === name.toUpperCase()) name = name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
            out.push({ name: name.charAt(0).toUpperCase() + name.slice(1), amount: price });
        });
        return out.slice(0, 40);
    },
    parse(text, todayIso) { return { total: this.total(text), date: this.date(text, todayIso), merchant: this.merchant(text), items: this.items(text) }; },

    // ---- image + OCR (reuses the ticket scanner's helpers) ----
    // Scale by WIDTH so a long, narrow tape receipt keeps readable text (the ticket scanner caps the longest side, which would shrink a tape to mush).
    async toCanvas(file) {
        const bmp = await (window.createImageBitmap ? createImageBitmap(file) : new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }));
        const w0 = bmp.width, h0 = bmp.height;
        // aim for 1600 px wide (at most 2x up), inside ~12 megapixels and 8000 px tall
        const scale = Math.min(1600 / w0, 2, Math.sqrt(12e6 / (w0 * h0)), 8000 / h0);
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w0 * scale)); c.height = Math.max(1, Math.round(h0 * scale));
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, c.width, c.height);
        return c;
    },

    async scan(file, { onProgress, tesseractUrl, workerOptions, todayIso } = {}) {
        const say = (m) => onProgress && onProgress(m);
        say('Loading scanner…');
        const T = await TicketScan.loadTesseract(tesseractUrl);
        const worker = await T.createWorker('eng', 1, workerOptions || {});
        try {
            say('Reading the receipt…');
            const canvas = await this.toCanvas(file);
            await worker.setParameters({ tessedit_pageseg_mode: '4' });
            let text = (await worker.recognize(canvas)).data.text || '';
            let r = this.parse(text, todayIso);
            if (r.total == null || !r.date) {
                // Second try on a cleaned black-and-white copy, keep whichever read more
                say('Trying again…');
                const gray = TicketScan.gray(canvas), th = TicketScan.otsu(gray);
                const text2 = (await worker.recognize(TicketScan.binarize(canvas, gray, Math.min(235, th + 10)))).data.text || '';
                const r2 = this.parse(text2, todayIso);
                if ((r2.total != null) + !!r2.date + !!r2.merchant > (r.total != null) + !!r.date + !!r.merchant) { r = r2; text = text2; }
            }
            return { ...r, text };
        } finally { await worker.terminate(); }
    }
};
