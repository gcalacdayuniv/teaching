// js/lotto-scan.js - read a PCSO lotto ticket photo (OCR in the browser) and return game, draw date and the lines of numbers.
// The result is only a suggestion: the Add bet form is filled in and the person checks it before saving.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const GAMES = { ultra: { max: 58, days: [0, 2, 5] }, grand: { max: 55, days: [1, 3, 6] }, super: { max: 49, days: [0, 2, 4] }, mega: { max: 45, days: [1, 3, 5] }, lotto: { max: 42, days: [2, 4, 6] } };
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

export const TicketScan = {
    // ---- pure parsing (also used by the tests) ----
    gameFromText(text) {
        const t = String(text).toLowerCase().replace(/\s+/g, '');
        const m = /6\/(58|55|49|45|42)/.exec(t);
        if (m) return { 58: 'ultra', 55: 'grand', 49: 'super', 45: 'mega', 42: 'lotto' }[m[1]];
        if (/ultra/.test(t)) return 'ultra'; if (/grand/.test(t)) return 'grand'; if (/super/.test(t)) return 'super'; if (/mega/.test(t)) return 'mega';
        return null;
    },
    // "Draw 0000496 TUE 08-Dec-26" -> 2026-12-08 (the draw date, not the purchase date printed above it)
    drawDate(text) {
        const parse = (s) => {
            const m = /(\d{1,2})\s*[-.]\s*([A-Za-z]{3})\s*[-.]\s*(\d{2,4})/.exec(s);
            const mi = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
            if (mi < 0) return null;
            const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
            return `${y}-${String(mi + 1).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
        };
        const lines = String(text).split(/\n/);
        const dl = lines.find((l) => /draw/i.test(l) && parse(l)) || lines.find((l) => /\b(MON|TUE|WED|THU|FRI|SAT|SUN)\b/i.test(l) && parse(l));
        return dl ? parse(dl) : null;
    },
    // Six different numbers from a noisy line like "B:15 17 25 41 46 55 LP". Returns null unless it is clean.
    lineNumbers(text, max = 58) {
        const body = String(text).replace(/^\s*[A-Ja-j]\s*[:;.]?\s*/, '').replace(/\b(L|LP|P)\b.*$/i, '');
        const toks = body.match(/\d+/g) || [];
        if (toks.length !== 6 || toks.some((t) => t.length > 2)) return null;
        const n = toks.map(Number);
        if (n.some((x) => x < 1 || x > max) || new Set(n).size !== 6) return null;
        return n;
    },
    // Which games could this ticket be? (the logo itself is not readable by OCR)
    candidateGames(dateIso, lines) {
        const wd = new Date(dateIso + 'T00:00:00Z').getUTCDay();
        const top = Math.max(0, ...lines.flat());
        return Object.keys(GAMES).filter((k) => GAMES[k].days.includes(wd) && GAMES[k].max >= top);
    },
    pickByVote(cands) {
        const count = new Map();
        cands.forEach((c) => { const k = c.join('-'); count.set(k, (count.get(k) || 0) + 1); });
        let best = null;
        for (const [k, v] of count) if (!best || v > best.v) best = { k, v };
        return best ? best.k.split('-').map(Number) : null;
    },

    // ---- image + OCR ----
    async loadTesseract(url = TESS_URL) {
        if (window.Tesseract) return window.Tesseract;
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = url; s.onload = res; s.onerror = () => rej(new Error('Could not load the scanner. Check your connection.')); document.head.appendChild(s); });
        return window.Tesseract;
    },
    async toCanvas(file) {
        const bmp = await (window.createImageBitmap ? createImageBitmap(file) : new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }));
        const w0 = bmp.width, h0 = bmp.height, scale = Math.min(1, 1700 / Math.max(w0, h0));
        const c = document.createElement('canvas'); c.width = Math.round(w0 * scale); c.height = Math.round(h0 * scale);
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, c.width, c.height);
        return c;
    },
    gray(canvas) {
        const g = canvas.getContext('2d', { willReadFrequently: true }), d = g.getImageData(0, 0, canvas.width, canvas.height).data;
        const out = new Uint8Array(canvas.width * canvas.height);
        for (let i = 0, j = 0; i < d.length; i += 4, j++) out[j] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
        return out;
    },
    otsu(gray) {
        const h = new Array(256).fill(0); gray.forEach((v) => h[v]++);
        const total = gray.length; let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
        let sb = 0, wb = 0, best = 0, th = 128;
        for (let i = 0; i < 256; i++) { wb += h[i]; if (!wb) continue; const wf = total - wb; if (!wf) break; sb += i * h[i]; const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) * (mb - mf); if (v > best) { best = v; th = i; } }
        return th;
    },
    // Black text on white, the faint pink background pattern dropped. rect = {x0,y0,x1,y1} in canvas pixels.
    binarize(canvas, gray, th, rect) {
        const r = rect || { x0: 0, y0: 0, x1: canvas.width, y1: canvas.height };
        const w = r.x1 - r.x0, h = r.y1 - r.y0, o = document.createElement('canvas'); o.width = w; o.height = h;
        const g = o.getContext('2d'), img = g.createImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = gray[(y + r.y0) * canvas.width + x + r.x0] > th ? 255 : 0, i = (y * w + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
        g.putImageData(img, 0, 0);
        return o;
    },

    // Returns { game, candidates, date, lines: [{numbers|null, raw}], note }
    async scan(file, { onProgress, tesseractUrl, workerOptions } = {}) {
        const say = (m) => onProgress && onProgress(m);
        say('Loading scanner…');
        const T = await this.loadTesseract(tesseractUrl);
        const worker = await T.createWorker('eng', 1, workerOptions || {});
        try {
            say('Reading the ticket…');
            const canvas = await this.toCanvas(file), gray = this.gray(canvas), t0 = this.otsu(gray);
            const ths = [t0 + 25, t0 + 10, t0 - 10, t0 - 25, t0 + 40].map((x) => Math.max(60, Math.min(235, x)));
            await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
            const first = await worker.recognize(this.binarize(canvas, gray, ths[0]), {}, { blocks: true });
            const textBlocks = first.data.text || '';
            const flat = first.data.lines || (first.data.blocks || []).flatMap((b) => (b.paragraphs || []).flatMap((p) => p.lines || []));
            // number lines: start with a letter label, or hold at least 5 two-digit groups
            const cand = flat.filter((l) => /^\s*[A-Ja-j]\s*[:;.]?\s*\d/.test(l.text) || (l.text.match(/\b\d{2}\b/g) || []).length >= 5).filter((l) => !/ticket|draw|price|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov/i.test(l.text));
            const date = this.drawDate(textBlocks);
            const lines = [];
            say(`Reading ${cand.length} line${cand.length === 1 ? '' : 's'}…`);
            await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: 'ABCDEFGHIJLP:0123456789 ' });
            for (const l of cand.slice(0, 12)) {
                const b = l.bbox, pad = 14, rect = { x0: Math.max(0, b.x0 - 12), y0: Math.max(0, b.y0 - pad), x1: Math.min(canvas.width, b.x1 + 12), y1: Math.min(canvas.height, b.y1 + pad) };
                const found = []; let lastRaw = l.text;
                for (const th of ths) {
                    const r = await worker.recognize(this.binarize(canvas, gray, th, rect));
                    lastRaw = r.data.text.trim();
                    const n = this.lineNumbers(lastRaw);
                    if (n) found.push(n);
                }
                const n = this.pickByVote(found) || this.lineNumbers(l.text);
                lines.push({ numbers: n, raw: lastRaw, sure: found.length >= 2 });
            }
            const good = lines.filter((x) => x.numbers).map((x) => x.numbers);
            const candidates = date ? this.candidateGames(date, good) : [];
            return { date, lines, candidates, game: candidates.length === 1 ? candidates[0] : (this.gameFromText(textBlocks) || null) };
        } finally { await worker.terminate(); }
    }
};
