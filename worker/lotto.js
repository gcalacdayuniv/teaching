// Philippine lotto (PCSO 6-ball games): draw results fetched from a public results page, bets stored per user.
// Matching is done in the app; this file only stores bets/results and reads the results page.

export const LOTTO_GAMES = {
  ultra:  { name: 'Ultra Lotto 6/58',  short: '6/58', max: 58, days: [0, 2, 5], re: /ultra\s*lotto\s*6\s*\/\s*58/i },
  grand:  { name: 'Grand Lotto 6/55',  short: '6/55', max: 55, days: [1, 3, 6], re: /grand\s*lotto\s*6\s*\/\s*55/i },
  super:  { name: 'Super Lotto 6/49',  short: '6/49', max: 49, days: [0, 2, 4], re: /super\s*lotto\s*6\s*\/\s*49/i },
  mega:   { name: 'Mega Lotto 6/45',   short: '6/45', max: 45, days: [1, 3, 5], re: /mega\s*lotto\s*6\s*\/\s*45/i },
  lotto:  { name: 'Lotto 6/42',        short: '6/42', max: 42, days: [2, 4, 6], re: /(?<!ultra |grand |super |mega )(?<![a-z])lotto\s*6\s*\/\s*42/i }
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const weekdayOf = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay(); // 0 = Sunday
export const addDays = (iso, n) => new Date(new Date(iso + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
export const manilaTodayIso = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
export const gamesDrawnOn = (iso) => Object.keys(LOTTO_GAMES).filter((g) => LOTTO_GAMES[g].days.includes(weekdayOf(iso)));

export function validNumbers(game, nums) {
  const g = LOTTO_GAMES[game];
  if (!g || !Array.isArray(nums) || nums.length !== 6) return null;
  const n = nums.map(Number);
  if (n.some((x) => !Number.isInteger(x) || x < 1 || x > g.max) || new Set(n).size !== 6) return null;
  return n;
}

// ---------- reading a results page (lottomatik.com) ----------
const BASE = 'https://lottomatik.com/lotto-results';

export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<img\b[^>]*\balt\s*=\s*["']([^"']*)["'][^>]*>/gi, ' | $1 | ') // game cards are labelled by their image alt text
    .replace(/<[^>]+>/g, ' | ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#8369;|&#x20B1;/gi, '₱')
    .replace(/\s+/g, ' ');
}

// The monthly page lists draws newest first: a date heading ("December 13, 2026"), then one card per game with its name,
// Jackpot, Winners and six balls. Walks the text in order; a card ends at the next game name or date heading.
export function parseLottoText(text) {
  const names = Object.entries(LOTTO_GAMES).map(([k, g]) => `(?<${k}>${g.re.source})`).join('|');
  const dateSrc = `(?<date>(${MONTHS.join('|')})\\s+\\d{1,2},?\\s+\\d{4})`;
  const re = new RegExp(`${dateSrc}|${names}|(?<skip>\\b[2-6]\\s*D\\s*Lotto)`, 'gi'); // digit games only mark where a card ends
  const marks = [...text.matchAll(re)];
  const out = [];
  let curDate = null;
  marks.forEach((m, i) => {
    if (m.groups.date) {
      const d = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(m.groups.date);
      curDate = `${d[3]}-${String(MONTHS.findIndex((x) => x.toLowerCase() === d[1].toLowerCase()) + 1).padStart(2, '0')}-${String(d[2]).padStart(2, '0')}`;
      return;
    }
    if (m.groups.skip) return;
    const game = Object.keys(LOTTO_GAMES).find((k) => m.groups[k]);
    if (!game) return;
    let chunk = text.slice(m.index + m[0].length, marks[i + 1] ? marks[i + 1].index : m.index + 400).slice(0, 400);
    let jackpot = null;
    const jm = /(?:₱|\bP(?:HP)?\s)\s*([\d,]+(?:\.\d+)?)/.exec(chunk);
    if (jm) { jackpot = Number(jm[1].replace(/,/g, '')) || null; chunk = chunk.replace(jm[0], ' | '); }
    const wl = /winners?/i.exec(chunk);
    // a card holds six balls plus (when shown) the winners count; anything after that is page furniture such as a footer year
    const toks = [...chunk.matchAll(/(?<![\d,.])\d{1,6}(?![\d,.])/g)].slice(0, wl ? 7 : 6).map((t) => ({ n: Number(t[0]), at: t.index, end: t.index + t[0].length }));
    let numbers = null, winners = null;
    if (toks.length === 6) { const six = toks.map((t) => t.n); if (validNumbers(game, six)) numbers = six; }
    else if (toks.length === 7) {
      // one extra number: the winners count, next to the word "Winners" (or at either end)
      const cands = [];
      if (wl) {
        const before = toks.filter((t) => t.end <= wl.index).pop(), after = toks.find((t) => t.at >= wl.index);
        [before, after].forEach((t) => { if (t && (t === toks[0] || t === toks[6])) cands.push(t); });
      }
      [toks[0], toks[6]].forEach((t) => { if (!cands.includes(t)) cands.push(t); });
      for (const c of cands) {
        const rest = toks.filter((t) => t !== c).map((t) => t.n);
        if (validNumbers(game, rest)) { numbers = rest; winners = c.n; break; }
      }
    }
    if (!numbers) return;
    out.push({ game, date: curDate, numbers, jackpot, winners });
  });
  return out;
}

// Keeps only entries that make sense: real numbers, a draw day for that game, a date in the window, never in the future.
export function acceptEntries(entries, { pageDate, from, to }) {
  const seen = new Set(), res = [];
  for (const e of entries) {
    const date = e.date || pageDate;
    if (!date || !ISO.test(date) || date < from || date > to) continue;
    const g = LOTTO_GAMES[e.game];
    if (!g.days.includes(weekdayOf(date))) continue;
    const nums = validNumbers(e.game, e.numbers);
    if (!nums) continue;
    const k = `${e.game}|${date}`;
    if (seen.has(k)) continue;
    seen.add(k);
    res.push({ game: e.game, date, numbers: nums, jackpot: e.jackpot, winners: e.winners });
  }
  return res;
}

export async function fetchPage(url, fetcher = fetch) {
  const res = await fetcher(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; MyFinancesBot/1.0)', accept: 'text/html' } });
  if (!res.ok) throw new Error(`Results site answered ${res.status}`);
  return res.text();
}

// Pages to read for a date range: one monthly page (YYYY/MM) per month, newest first.
export function pagesFor(from, to) {
  const pages = [], seen = new Set();
  for (let d = to; d >= from; d = addDays(d, -1)) {
    const ym = d.slice(0, 7);
    if (!seen.has(ym)) { seen.add(ym); pages.push({ url: `${BASE}/${ym.replace('-', '/')}`, date: null }); }
  }
  return pages.slice(0, 5);
}

// ---------- storage ----------
let schemaReady = null;
export function ensureLottoSchema(env) {
  if (!schemaReady) {
    schemaReady = env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Lotto_Results (
        Game TEXT NOT NULL, Draw_Date TEXT NOT NULL, Numbers TEXT NOT NULL, Jackpot REAL, Winners INTEGER,
        Source TEXT NOT NULL DEFAULT 'web', Fetched_At TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (Game, Draw_Date))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Lotto_Bets (
        Bet_ID TEXT PRIMARY KEY, User_ID TEXT NOT NULL, Game TEXT NOT NULL, Draw_Date TEXT NOT NULL, Numbers TEXT NOT NULL,
        Amount REAL, Note TEXT, Created_At TEXT DEFAULT CURRENT_TIMESTAMP)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_lotto_bets_user ON Lotto_Bets(User_ID, Draw_Date)')
    ]).then(async () => {
      // claimed prizes: Claimed_At is set when the person marks a winning ticket as claimed
      const { results } = await env.DB.prepare('PRAGMA table_info(Lotto_Bets)').all();
      if (!(results || []).some((c) => c.name === 'Claimed_At')) {
        try { await env.DB.prepare('ALTER TABLE Lotto_Bets ADD COLUMN Claimed_At TEXT').run(); }
        catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
      }
      // Prize: what was won on this ticket and booked as Income (NULL = nothing yet, 0 = person chose not to record it)
      if (!(results || []).some((c) => c.name === 'Prize')) {
        try { await env.DB.prepare('ALTER TABLE Lotto_Bets ADD COLUMN Prize REAL').run(); }
        catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
      }
    }).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

async function upsertResult(env, r, source) {
  await env.DB.prepare(`INSERT INTO Lotto_Results (Game, Draw_Date, Numbers, Jackpot, Winners, Source) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(Game, Draw_Date) DO UPDATE SET Numbers = excluded.Numbers, Jackpot = excluded.Jackpot, Winners = excluded.Winners, Source = excluded.Source, Fetched_At = CURRENT_TIMESTAMP`)
    .bind(r.game, r.date, r.numbers.join('-'), r.jackpot, r.winners, source).run();
}

// Pull results for the given draw dates (a range). Draws already saved from the web are left alone, except those
// still missing the pot or winners count, and draws of the last 3 days (the site fills these in after the draw):
// those are re-read and updated when the site shows something different. A value already saved is never blanked.
export async function fetchLottoResults(env, dates, { force = false, fetcher = fetch } = {}) {
  await ensureLottoSchema(env);
  const today = manilaTodayIso();
  const want = [...new Set(dates)].filter((d) => ISO.test(d) && d <= today).sort().reverse().slice(0, 93);
  if (!want.length) return { added: 0, updated: 0, missing: [], error: null };
  const from = want[want.length - 1], to = want[0];
  const recent = addDays(today, -3);
  const rows = (await env.DB.prepare("SELECT Game, Draw_Date, Numbers, Jackpot, Winners, Source FROM Lotto_Results WHERE Draw_Date >= ?").bind(from).all()).results;
  const saved = new Map(rows.map((r) => [`${r.Game}|${r.Draw_Date}`, r]));
  // "have" = official, complete and settled. No pot, no winners count, or a very recent draw stays open.
  const have = new Set(rows.filter((r) => r.Source === 'web' && r.Jackpot > 0 && r.Winners != null && r.Draw_Date < recent).map((r) => `${r.Game}|${r.Draw_Date}`));
  const seen = new Set();
  const missing = () => want.flatMap((d) => gamesDrawnOn(d).filter((g) => force || !(have.has(`${g}|${d}`) || seen.has(`${g}|${d}`))).map((game) => ({ game, date: d })));
  let added = 0, updated = 0, error = null;
  for (const p of pagesFor(from, to)) {
    if (!missing().length) break;
    if (p.date && !missing().some((x) => x.date === p.date)) continue;
    try {
      const html = await fetchPage(p.url, fetcher);
      for (const e of acceptEntries(parseLottoText(htmlToText(html)), { pageDate: p.date, from, to })) {
        const k = `${e.game}|${e.date}`;
        if (have.has(k) && !force) continue;
        const old = saved.get(k);
        const merged = { game: e.game, date: e.date, numbers: e.numbers, jackpot: e.jackpot > 0 ? e.jackpot : (old && old.Jackpot > 0 ? old.Jackpot : e.jackpot), winners: e.winners != null ? e.winners : (old ? old.Winners : null) };
        if (!old) { await upsertResult(env, merged, 'web'); added++; }
        else if (old.Source === 'manual' || old.Numbers !== merged.numbers.join('-') || old.Jackpot !== merged.jackpot || old.Winners !== merged.winners) { await upsertResult(env, merged, 'web'); updated++; }
        saved.set(k, { ...merged, Numbers: merged.numbers.join('-'), Jackpot: merged.jackpot, Winners: merged.winners, Source: 'web' });
        seen.add(k);
      }
    } catch (e) { error = String(e.message || e); }
  }
  const stillMissing = missing();
  return { added, updated, missing: stillMissing, error: stillMissing.length ? error : null };
}

// Cron helper: after the 9 PM draw, keep trying until today's results are in.
export async function lottoCron(env) {
  const nowM = new Date(Date.now() + 8 * 3600e3);
  const today = manilaTodayIso();
  // After the 9 PM draw keep trying for today; earlier (once an hour) only re-check the last 3 days
  // for results that are still missing a pot or winners count.
  const late = nowM.getUTCHours() >= 21;
  if (!late && nowM.getUTCMinutes() >= 15) return;
  const days = [addDays(today, -3), addDays(today, -2), addDays(today, -1)];
  if (late) days.push(today);
  await fetchLottoResults(env, days);
}

// ---------- actions ----------
export const LOTTO_ACTIONS = new Set(['get_lotto', 'save_lotto_bet', 'delete_lotto_bet', 'save_lotto_result', 'delete_lotto_result', 'claim_lotto_bet', 'fetch_lotto_results']);

export async function handleLotto(env, body, userId, fetcher = fetch) {
  await ensureLottoSchema(env);
  const err = (message) => ({ status: 'error', message });
  const today = manilaTodayIso();

  if (body.action === 'get_lotto') {
    const since = ISO.test(body.from || '') && body.from >= addDays(today, -800) && body.from < addDays(today, -120) ? body.from : addDays(today, -120);
    const bets = (await env.DB.prepare('SELECT * FROM Lotto_Bets WHERE User_ID = ? ORDER BY Draw_Date DESC, Created_At DESC LIMIT 500').bind(userId).all()).results;
    const results = (await env.DB.prepare('SELECT * FROM Lotto_Results WHERE Draw_Date >= ? ORDER BY Draw_Date DESC LIMIT 1500').bind(since).all()).results;
    return { status: 'success', bets, results, today };
  }

  if (body.action === 'save_lotto_bet') {
    const b = body.bet || {};
    if (!LOTTO_GAMES[b.game]) return err('Pick a game.');
    // One bet card can hold several lines (each a set of 6), stored as "1-2-3-4-5-6|7-8-9-10-11-12"
    const rawLines = Array.isArray(b.lines) ? b.lines : [b.numbers];
    if (!rawLines.length || rawLines.length > 20) return err('Add 1 to 20 lines.');
    const lineSet = [];
    for (const ln of rawLines) {
      const nums = validNumbers(b.game, ln);
      if (!nums) return err(`Each line needs 6 different numbers from 1 to ${LOTTO_GAMES[b.game].max}.`);
      const key = [...nums].sort((a, c) => a - c).join('-');
      if (!lineSet.includes(key)) lineSet.push(key);
    }
    if (!ISO.test(b.drawDate || '')) return err('Pick the draw date.');
    if (!LOTTO_GAMES[b.game].days.includes(weekdayOf(b.drawDate))) return err(`${LOTTO_GAMES[b.game].name} has no draw on that day.`);
    const amount = b.amount === '' || b.amount == null ? null : Number(b.amount);
    if (amount != null && (!Number.isFinite(amount) || amount < 0)) return err('Enter a valid amount.');
    const sorted = lineSet.join('|');
    const note = String(b.note || '').trim().slice(0, 200) || null;
    if (b.id) {
      // Changing the numbers or draw can change the win, so the claim and its booked prize are taken back
      const r = await env.DB.prepare('UPDATE Lotto_Bets SET Game = ?, Draw_Date = ?, Numbers = ?, Amount = ?, Note = ?, Prize = CASE WHEN Game = ? AND Draw_Date = ? AND Numbers = ? THEN Prize ELSE NULL END, Claimed_At = CASE WHEN Game = ? AND Draw_Date = ? AND Numbers = ? THEN Claimed_At ELSE NULL END WHERE Bet_ID = ? AND User_ID = ?').bind(b.game, b.drawDate, sorted, amount, note, b.game, b.drawDate, sorted, b.game, b.drawDate, sorted, b.id, userId).run();
      if (r.meta && r.meta.changes === 0) return err('Bet not found.');
      const pz = await env.DB.prepare('SELECT Prize as p FROM Lotto_Bets WHERE Bet_ID = ?').bind(b.id).first();
      if (!pz || pz.p == null) await env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID = ? AND User_ID = ?').bind(`lotto:${b.id}`, userId).run().catch(() => {});
      return { status: 'success', id: b.id };
    }
    // A client id makes a retry harmless
    const id = /^[0-9a-f-]{36}$/i.test(b.clientId || '') ? b.clientId.toLowerCase() : crypto.randomUUID();
    await env.DB.prepare('INSERT OR IGNORE INTO Lotto_Bets (Bet_ID, User_ID, Game, Draw_Date, Numbers, Amount, Note) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, userId, b.game, b.drawDate, sorted, amount, note).run();
    return { status: 'success', id };
  }

  // Claiming a winning ticket books the prize as Income dated the day it is claimed (one record per ticket, so repeating is harmless).
  // Un-claiming takes the Income back. `prize` is what was received (fixed prizes are filled in by the app, shared prizes are typed).
  if (body.action === 'claim_lotto_bet') {
    if (!body.id) return err('Missing bet.');
    const bet = await env.DB.prepare('SELECT Bet_ID as id, Game as game, Draw_Date as date, Claimed_At as at FROM Lotto_Bets WHERE Bet_ID = ? AND User_ID = ?').bind(body.id, userId).first();
    if (!bet) return err('Bet not found.');
    const tid = `lotto:${bet.id}`;
    const dropTx = env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID = ? AND User_ID = ?').bind(tid, userId);
    if (body.claimed === false) {
      await env.DB.batch([env.DB.prepare('UPDATE Lotto_Bets SET Claimed_At = NULL, Prize = NULL WHERE Bet_ID = ? AND User_ID = ?').bind(bet.id, userId), dropTx]);
      return { status: 'success' };
    }
    const prize = body.prize == null || body.prize === '' ? null : Math.round(Number(body.prize) * 100) / 100;
    if (prize != null && (!Number.isFinite(prize) || prize < 0 || prize > 1e9)) return err('Enter the prize you received.');
    const at = bet.at || new Date().toISOString();
    const day = new Date(Date.parse(at) + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const st = [env.DB.prepare('UPDATE Lotto_Bets SET Claimed_At = ?, Prize = ? WHERE Bet_ID = ? AND User_ID = ?').bind(at, prize, bet.id, userId), dropTx];
    if (prize > 0) st.push(env.DB.prepare("INSERT INTO Finance_Transactions (Transaction_ID, User_ID, Date, Type, Main_Group, Sub_Group_1, Description, Amount) VALUES (?, ?, ?, 'Income', 'Lotto', 'Winnings', ?, ?)").bind(tid, userId, day, `${(LOTTO_GAMES[bet.game] || { name: bet.game }).name} winnings (draw ${bet.date})`, prize));
    await env.DB.batch(st);
    return { status: 'success', prize, claimedAt: at };
  }
  if (body.action === 'delete_lotto_bet') {
    await env.DB.prepare('DELETE FROM Lotto_Bets WHERE Bet_ID = ? AND User_ID = ?').bind(body.id, userId).run();
    await env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID = ? AND User_ID = ?').bind(`lotto:${body.id}`, userId).run().catch(() => {});
    return { status: 'success' };
  }

  if (body.action === 'delete_lotto_result') {
    if (!LOTTO_GAMES[body.game] || !ISO.test(body.date || '')) return err('Pick a draw.');
    await env.DB.prepare('DELETE FROM Lotto_Results WHERE Game = ? AND Draw_Date = ?').bind(body.game, body.date).run();
    return { status: 'success' };
  }

  if (body.action === 'save_lotto_result') {
    const r = body.result || {};
    if (!LOTTO_GAMES[r.game]) return err('Pick a game.');
    const nums = validNumbers(r.game, r.numbers);
    if (!nums) return err(`Enter 6 different numbers from 1 to ${LOTTO_GAMES[r.game].max}.`);
    if (!ISO.test(r.drawDate || '') || r.drawDate > today) return err('Pick a draw date that has already happened.');
    if (!LOTTO_GAMES[r.game].days.includes(weekdayOf(r.drawDate))) return err(`${LOTTO_GAMES[r.game].name} has no draw on that day.`);
    const ex = await env.DB.prepare('SELECT Source FROM Lotto_Results WHERE Game = ? AND Draw_Date = ?').bind(r.game, r.drawDate).first();
    if (ex && ex.Source === 'web') return err('The official result for that draw is already saved.');
    const jackpot = r.jackpot === '' || r.jackpot == null ? null : Number(r.jackpot);
    await env.DB.prepare(`INSERT INTO Lotto_Results (Game, Draw_Date, Numbers, Jackpot, Winners, Source) VALUES (?, ?, ?, ?, NULL, 'manual')
      ON CONFLICT(Game, Draw_Date) DO UPDATE SET Numbers = excluded.Numbers, Jackpot = excluded.Jackpot, Source = 'manual', Fetched_At = CURRENT_TIMESTAMP`)
      .bind(r.game, r.drawDate, nums.join('-'), Number.isFinite(jackpot) ? jackpot : null).run();
    return { status: 'success' };
  }

  if (body.action === 'fetch_lotto_results') {
    let from = ISO.test(body.from || '') ? body.from : addDays(today, -(Math.min(Math.max(parseInt(body.days, 10) || 3, 1), 31) - 1));
    let to = ISO.test(body.to || '') ? body.to : today;
    if (to > today) to = today;
    if (from > to) return err('The start date must be before the end date.');
    if (from < addDays(to, -92)) return err('Pick a range of up to 3 months.');
    const range = []; for (let d = from; d <= to; d = addDays(d, 1)) range.push(d);
    const out = await fetchLottoResults(env, range, { fetcher });
    return { status: 'success', ...out, range: { from, to } };
  }
  return err('Unknown lotto action');
}
