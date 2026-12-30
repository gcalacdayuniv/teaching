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
        // permit, accreditation and validity dates printed at the bottom are not the purchase date
        text = String(text).split('\n').filter((l) => !/valid|until|issued|expir|accred|ptu|permit|\bbir\b/i.test(l)).join('\n');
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
            // OCR noise has no real words: want two words of 4+ letters, or one of 5+
            const words = l.match(/[A-Za-z]{4,}/g) || [];
            if (words.length < 2 && !words.some((w) => w.length >= 5)) continue;
            const clean = l.replace(/[^A-Za-z0-9&'.\- ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
            if (clean.length >= 3) return clean === clean.toUpperCase() ? clean.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : clean;
        }
        return null;
    },
    // The purchased lines: "NAME ... price" (the last amount on the line is that line's total). Totals, tax, cash, change and the like are skipped.
    items(text) {
        const skip = /sub\s*-?\s*total|total|amount\s*due|amt\s*due|balance|cash|change|tender|vat|tax|disc|service|s\.?\s*charge|tip\b|card|visa|master|gcash|maya|point|senior|pwd|exempt|zero.?rated|qty|item\s*count|invoice|receipt|\bor\s*(no|#)|\btin\b|serial|terminal|cashier|table|order|date|time|tel\b|phone|ref\b|thank|www\./i;
        const payLine = /\bpay\w*|\bcc\b|cash\s*card|e-?wallet/i;
        // VAT / tax summary lines, including OCR slips (VAI, UAT, V4T, VATable, Non-VAT, 12%)
        const vatLine = /\b[vuy][a4][t1il]\b|vat\s*(able|-?\s*exempt|amount)|non-?\s*vat|\bv\.?a\.?t\b|%|\bnet\s*of\b|\bsales\b|\bzero\s*rated|\bvatable/i;
        const countLine = /\b\d+\s*[a-z]{0,2}t[eca][nm]\b|[it]t?[eca][nm]\s*[\(\{\[]\s*s/i;
        const lines = String(text).split(/\n/).map((l) => l.trim());
        const out = [];
        const clean = (n) => n.replace(/^[\s\d.,xX*@#:\-]+(?=[A-Za-z])/, (q) => (/^\s*\d{1,3}\s*[xX*]?\s*$/.test(q) ? q.replace(/\s+/g, '') + ' ' : '')).replace(/[^A-Za-z0-9&'.\-+ \/]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[\s.\-]+$/, '').replace(/^[1Iil|]\s+(?=[A-Za-z])/, '').slice(0, 50);
        const isName = (n) => (n.match(/[A-Za-z]/g) || []).length >= 3;
        lines.forEach((line0, i) => {
            let line = line0;
            if (!line || skip.test(line) || vatLine.test(line) || payLine.test(line) || countLine.test(line)) return;
            // a trailing VAT flag (V) is often misread as a digit: "252.804" is 252.80 + a flag
            line = line.replace(/(\d[.,]\d{2})\d(?=\s*$)/, '$1').replace(/(\d[.,])\s+(\d{2})(?!\d)/, '$1$2');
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

    // Faint ink (purple, blue or grey thermal print) under a shadow or on a busy background defeats a plain read.
    // Use the green channel (ink is darkest there) and divide by the local paper brightness to flatten shadows.
    normalized(canvas) {
        const w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d', { willReadFrequently: true });
        const d = ctx.getImageData(0, 0, w, h).data, B = 10, gw = Math.ceil(w / B), gh = Math.ceil(h / B);
        // paper brightness = median of each block, then median over 5 x 5 blocks (about a 50 px window): ink and stripes are the minority
        const grid = new Float32Array(gw * gh), hist = new Uint16Array(256);
        for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
            hist.fill(0); let n = 0;
            for (let y = by * B; y < Math.min(h, by * B + B); y++) for (let x = bx * B; x < Math.min(w, bx * B + B); x++) { hist[d[(y * w + x) * 4 + 1]]++; n++; }
            let c = 0, k = 0; while (k < 255 && c + hist[k] < n / 2) c += hist[k++];
            grid[by * gw + bx] = k;
        }
        const sm = new Float32Array(gw * gh), win = [];
        for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
            win.length = 0;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const y = by + dy, x = bx + dx; if (y >= 0 && y < gh && x >= 0 && x < gw) win.push(grid[y * gw + x]); }
            win.sort((a, b) => a - b);
            sm[by * gw + bx] = win[win.length >> 1];
        }
        const small = document.createElement('canvas'); small.width = gw; small.height = gh;
        const sc = small.getContext('2d'), sd = sc.createImageData(gw, gh);
        for (let i = 0; i < gw * gh; i++) { sd.data[i * 4] = sd.data[i * 4 + 1] = sd.data[i * 4 + 2] = sm[i]; sd.data[i * 4 + 3] = 255; }
        sc.putImageData(sd, 0, 0);
        const bg = document.createElement('canvas'); bg.width = w; bg.height = h;
        const bc = bg.getContext('2d', { willReadFrequently: true }); bc.imageSmoothingEnabled = true; bc.drawImage(small, 0, 0, w, h);
        const bd = bc.getImageData(0, 0, w, h).data, out = ctx.createImageData(w, h);
        for (let i = 0; i < w * h; i++) { const v = Math.min(255, d[i * 4 + 1] / Math.max(1, bd[i * 4]) * 255); out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255; }
        const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(out, 0, 0);
        return c;
    },
    // How much a read got: total, date, shop name and up to three item lines; a total that matches the items counts extra
    score(r) { return (r.total != null) + !!r.date + !!r.merchant + Math.min(3, (r.items || []).length) + (this.consistent(r) ? 3 : 0); },
    sum(r) { return Math.round((r.items || []).reduce((a, i) => a + (Number(i.amount) || 0), 0) * 100) / 100; },
    consistent(r) { return r.total != null && (r.items || []).length > 0 && Math.abs(this.sum(r) - r.total) < 0.011; },
    // A misread digit or two (418.86 for 318.80) is the usual OCR slip: when the items add up to a number that close, trust the items
    oneOff(a, b, max = 1) { const x = a.toFixed(2), y = b.toFixed(2); if (x.length !== y.length) return false; let n = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) n++; return n <= max; },
    // Combine several reads of the same photo: the best read, plus whatever the others found that it missed
    merge(reads) {
        const best = reads.slice().sort((p, q) => this.score(q) - this.score(p))[0];
        const r = { ...best };
        for (const o of reads) {
            if (!r.date && o.date) r.date = o.date;
            if (!r.merchant && o.merchant) r.merchant = o.merchant;
        }
        if (r.items.length && !this.consistent(r)) {
            const sum = this.sum(r);
            const alt = reads.map((o) => o.total).find((t) => t != null && Math.abs(t - sum) < 0.011);
            if (alt != null || (r.total != null && sum > 0 && this.oneOff(r.total, sum, r.items.length > 1 ? 2 : 1))) r.total = sum;
            else if (r.total == null && sum > 0 && r.items.length > 1) r.total = sum;
        }
        return r;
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
            const reads = [], texts = [];
            const read = async (cv, psm) => {
                if (psm) await worker.setParameters({ tessedit_pageseg_mode: psm });
                const t = (await worker.recognize(cv)).data.text || '';
                texts.push(t); reads.push(this.parse(t, todayIso));
            };
            await read(canvas);
            // Always compare with a shadow-flattened copy (a clean photo costs a few extra seconds, a shadowed one is rescued); then a black-and-white one if still thin
            const weak = () => { const m = this.merge(reads); return !this.consistent(m) || !m.date || !m.items.length; };
            say('Checking it again…');
            const flat = this.normalized(canvas);
            await read(flat, '4');
            if (weak()) { say('One more look…'); await read(flat, '6'); }
            if (weak()) {
                const gray = TicketScan.gray(canvas), th = TicketScan.otsu(gray);
                await read(TicketScan.binarize(canvas, gray, Math.min(235, th + 10)), '4');
            }
            const r = this.merge(reads);
            const text = texts[reads.map((x) => this.score(x)).indexOf(Math.max(...reads.map((x) => this.score(x))))] || texts[0];
            return { ...r, text };
        } finally { await worker.terminate(); }
    }
};
