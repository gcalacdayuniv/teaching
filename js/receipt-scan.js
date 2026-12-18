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
    parse(text, todayIso) { return { total: this.total(text), date: this.date(text, todayIso), merchant: this.merchant(text) }; },

    // ---- image + OCR (reuses the ticket scanner's helpers) ----
    async scan(file, { onProgress, tesseractUrl, workerOptions, todayIso } = {}) {
        const say = (m) => onProgress && onProgress(m);
        say('Loading scanner…');
        const T = await TicketScan.loadTesseract(tesseractUrl);
        const worker = await T.createWorker('eng', 1, workerOptions || {});
        try {
            say('Reading the receipt…');
            const canvas = await TicketScan.toCanvas(file);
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
