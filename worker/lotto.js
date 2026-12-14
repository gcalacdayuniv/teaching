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

// ---------- reading a results page ----------
export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' | ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#8211;|&ndash;/g, '-').replace(/&#x2F;|&#47;/g, '/')
    .replace(/\s+/g, ' ');
}

// Walks the page text in order: a date heading sets the date, a game name opens an entry, then its numbers, jackpot and winners.
// Returns candidate entries; callers decide which dates to trust.
export function parseLottoText(text) {
  const gameAlt = Object.values(LOTTO_GAMES).map((g) => g.re.source).join('|');
  const dateAlt = `(${MONTHS.join('|')})\\s+(\\d{1,2}),?\\s+(\\d{4})`;
  const comboAlt = '(\\d{1,2})(?:\\s*-\\s*\\d{1,2}){5}(?![\\d-])';
  const jackAlt = 'P(?:HP)?\\s*([\\d,]+(?:\\.\\d+)?)|₱\\s*([\\d,]+(?:\\.\\d+)?)';
  const re = new RegExp(`(?<date>${dateAlt})|(?<game>${gameAlt})|(?<combo>${comboAlt})|(?<pdate>\\d{1,2}\\/\\d{1,2}\\/\\d{4})|(?<jack>${jackAlt})`, 'gi');
  const out = [];
  let curDate = null, cur = null, m;
  while ((m = re.exec(text))) {
    const g = m.groups;
    if (g.date) {
      const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
      curDate = `${m[4]}-${String(mi + 1).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
      cur = null;
    } else if (g.game) {
      const key = Object.keys(LOTTO_GAMES).find((k) => LOTTO_GAMES[k].re.test(g.game));
      cur = key ? { game: key, date: curDate, numbers: null, jackpot: null, winners: null } : null;
    } else if (g.combo && cur && !cur.numbers) {
      cur.numbers = g.combo.split(/\s*-\s*/).map(Number);
      out.push(cur);
    } else if (g.pdate && cur && cur.numbers && !cur.pcso) {
      // PCSO table row: game | combination | mm/dd/yyyy | jackpot | winners
      const [mo, d, y] = g.pdate.split('/').map(Number);
      cur.date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cur.pcso = true;
      const t = /^[\s|]*([\d,]+(?:\.\d+)?)[\s|]+(\d{1,6})(?![\d,.\/-])/.exec(text.slice(re.lastIndex, re.lastIndex + 60));
      if (t) { cur.jackpot = Number(t[1].replace(/,/g, '')) || null; cur.winners = Number(t[2]); }
    } else if (g.jack && cur && cur.numbers && cur.jackpot == null) {
      cur.jackpot = Number(String(m[0]).replace(/[^\d.]/g, '')) || null;
      const w = /^[\s|]*(\d{1,5})(?![\d\-\/,.])(?=[\s|]|$)/.exec(text.slice(re.lastIndex, re.lastIndex + 24));
      if (w) cur.winners = Number(w[1]);
    }
  }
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

const pageUrl = (iso) => {
  const [y, mo, d] = iso.split('-').map(Number);
  return `https://www.inquirer.net/lotto-results/${MONTHS[mo - 1]}-${d}-${y}`;
};

// Official PCSO page: its default view already lists the last few days of every game.
export async function fetchPcsoPage(fetcher = fetch) {
  const res = await fetcher('https://www.pcso.gov.ph/searchlottoresult.aspx', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; MyFinancesBot/1.0)', accept: 'text/html' }, cf: { cacheTtl: 120 } });
  if (!res.ok) throw new Error(`PCSO site answered ${res.status}`);
  return res.text();
}

export async function fetchResultsPage(iso, fetcher = fetch) {
  const res = await fetcher(pageUrl(iso), { headers: { 'user-agent': 'Mozilla/5.0 (compatible; MyFinancesBot/1.0)', accept: 'text/html' }, cf: { cacheTtl: 300 } });
  if (!res.ok) throw new Error(`Results site answered ${res.status}`);
  return res.text();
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
    ]).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

async function upsertResult(env, r, source) {
  // An official (web) result may replace a hand-typed one, never the other way round
  await env.DB.prepare(`INSERT INTO Lotto_Results (Game, Draw_Date, Numbers, Jackpot, Winners, Source) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(Game, Draw_Date) DO UPDATE SET Numbers = excluded.Numbers, Jackpot = excluded.Jackpot, Winners = excluded.Winners, Source = excluded.Source, Fetched_At = CURRENT_TIMESTAMP
    WHERE Lotto_Results.Source = 'manual' AND excluded.Source = 'web'`)
    .bind(r.game, r.date, r.numbers.join('-'), r.jackpot, r.winners, source).run();
}

// Pull results for the given draw dates. Returns what was added and which draws are still missing.
export async function fetchLottoResults(env, dates, { force = false, fetcher = fetch } = {}) {
  await ensureLottoSchema(env);
  const today = manilaTodayIso();
  const want = [...new Set(dates)].filter((d) => ISO.test(d) && d <= today).sort().reverse().slice(0, 8);
  const have = new Set((await env.DB.prepare('SELECT Game, Draw_Date FROM Lotto_Results WHERE Source = \'web\' AND Draw_Date >= ?').bind(want[want.length - 1] || today).all()).results.map((r) => `${r.Game}|${r.Draw_Date}`));
  const missing = () => want.flatMap((d) => gamesDrawnOn(d).filter((g) => force || !have.has(`${g}|${d}`)).map((game) => ({ game, date: d })));
  let added = 0, error = null;
  const from = want[want.length - 1], to = today;
  // 1) official PCSO page, 2) inquirer.net page by date as a fallback
  if (missing().length) {
    try {
      const html = await fetchPcsoPage(fetcher);
      for (const e of acceptEntries(parseLottoText(htmlToText(html)), { pageDate: null, from: addDays(from, -1), to })) {
        const k = `${e.game}|${e.date}`;
        if (have.has(k) && !force) continue;
        await upsertResult(env, e, 'web');
        if (!have.has(k)) added++;
        have.add(k);
      }
    } catch (e) { error = String(e.message || e); }
  }
  for (const d of want) {
    if (!missing().length) break;
    if (!missing().some((x) => x.date <= d)) continue; // a page lists its own day and the days just before it
    try {
      const html = await fetchResultsPage(d, fetcher);
      for (const e of acceptEntries(parseLottoText(htmlToText(html)), { pageDate: d, from: addDays(from, -1), to })) {
        const k = `${e.game}|${e.date}`;
        if (have.has(k) && !force) continue;
        await upsertResult(env, e, 'web');
        if (!have.has(k)) added++;
        have.add(k);
      }
    } catch (e) { error = String(e.message || e); }
  }
  const stillMissing = missing();
  return { added, missing: stillMissing, error: stillMissing.length ? error : null };
}

// Cron helper: after the 9 PM draw, keep trying until today's results are in.
export async function lottoCron(env) {
  const nowM = new Date(Date.now() + 8 * 3600e3);
  if (nowM.getUTCHours() < 21) return;
  const today = manilaTodayIso();
  if (!gamesDrawnOn(today).length) return;
  await fetchLottoResults(env, [today]);
}

// ---------- actions ----------
export const LOTTO_ACTIONS = new Set(['get_lotto', 'save_lotto_bet', 'delete_lotto_bet', 'save_lotto_result', 'fetch_lotto_results']);

export async function handleLotto(env, body, userId, fetcher = fetch) {
  await ensureLottoSchema(env);
  const err = (message) => ({ status: 'error', message });
  const today = manilaTodayIso();

  if (body.action === 'get_lotto') {
    const since = addDays(today, -120);
    const bets = (await env.DB.prepare('SELECT * FROM Lotto_Bets WHERE User_ID = ? ORDER BY Draw_Date DESC, Created_At DESC LIMIT 500').bind(userId).all()).results;
    const results = (await env.DB.prepare('SELECT * FROM Lotto_Results WHERE Draw_Date >= ? ORDER BY Draw_Date DESC LIMIT 600').bind(since).all()).results;
    return { status: 'success', bets, results, today };
  }

  if (body.action === 'save_lotto_bet') {
    const b = body.bet || {};
    if (!LOTTO_GAMES[b.game]) return err('Pick a game.');
    const nums = validNumbers(b.game, b.numbers);
    if (!nums) return err(`Enter 6 different numbers from 1 to ${LOTTO_GAMES[b.game].max}.`);
    if (!ISO.test(b.drawDate || '')) return err('Pick the draw date.');
    if (!LOTTO_GAMES[b.game].days.includes(weekdayOf(b.drawDate))) return err(`${LOTTO_GAMES[b.game].name} has no draw on that day.`);
    const amount = b.amount === '' || b.amount == null ? null : Number(b.amount);
    if (amount != null && (!Number.isFinite(amount) || amount < 0)) return err('Enter a valid amount.');
    const sorted = [...nums].sort((a, c) => a - c).join('-');
    const note = String(b.note || '').trim().slice(0, 200) || null;
    if (b.id) {
      const r = await env.DB.prepare('UPDATE Lotto_Bets SET Game = ?, Draw_Date = ?, Numbers = ?, Amount = ?, Note = ? WHERE Bet_ID = ? AND User_ID = ?').bind(b.game, b.drawDate, sorted, amount, note, b.id, userId).run();
      if (r.meta && r.meta.changes === 0) return err('Bet not found.');
      return { status: 'success', id: b.id };
    }
    // A client id makes a retry harmless
    const id = /^[0-9a-f-]{36}$/i.test(b.clientId || '') ? b.clientId.toLowerCase() : crypto.randomUUID();
    await env.DB.prepare('INSERT OR IGNORE INTO Lotto_Bets (Bet_ID, User_ID, Game, Draw_Date, Numbers, Amount, Note) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, userId, b.game, b.drawDate, sorted, amount, note).run();
    return { status: 'success', id };
  }

  if (body.action === 'delete_lotto_bet') {
    await env.DB.prepare('DELETE FROM Lotto_Bets WHERE Bet_ID = ? AND User_ID = ?').bind(body.id, userId).run();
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
    const days = Math.min(Math.max(parseInt(body.days, 10) || 2, 1), 8);
    const dates = Array.from({ length: days }, (_, i) => addDays(today, -i));
    const out = await fetchLottoResults(env, dates, { fetcher });
    return { status: 'success', ...out };
  }
  return err('Unknown lotto action');
}
