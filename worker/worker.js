import { LOTTO_ACTIONS, handleLotto, lottoCron } from './lotto.js';
import { CIRCLE_ACTIONS, handleCircle, prepareSplits, ensureCircleSchema } from './circle.js';
import { GROUP_ACTIONS, handleGroups } from './groups.js';
const RECURRING_FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------------------
// CORS allow-list
// ALLOWED_ORIGINS is a comma-separated list. Each entry is an exact origin, or a one-level wildcard
// such as https://*.plv.workers.dev (matches https://teaching.plv.workers.dev but not
// https://a.b.plv.workers.dev or https://evil-plv.workers.dev). Browsers only accept a single origin
// in the response header, so we echo back the request's origin when it matches. Not configured =
// open ("*"), as before. ALLOWED_ORIGIN (singular) is still read for backward compatibility.
// ---------------------------------------------------------------------------
function allowedOrigin(request, env) {
  const entries = String(env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  if (!entries.length) return '*';

  const origin = request.headers.get('Origin');
  if (!origin) return null; // not a browser request; no CORS header needed

  for (const entry of entries) {
    if (entry === '*') return '*';
    if (entry === origin) return origin;
    const wild = entry.match(/^(https?:\/\/)\*\.(.+)$/);
    if (wild && origin.startsWith(wild[1])) {
      const host = origin.slice(wild[1].length);
      const suffix = '.' + wild[2];
      if (host.endsWith(suffix) && /^[a-z0-9-]+$/i.test(host.slice(0, -suffix.length))) return origin;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Self-migrating schema
// Pushing this Worker is the only deploy step: every table/column/index the code needs is created
// lazily, by an ensure*() function that runs before a route first touches it. Rules:
//   - statements are idempotent (CREATE ... IF NOT EXISTS, ALTER guarded by PRAGMA table_info)
//   - once() caches the result per Worker instance, so it costs nothing after the first request
//   - a failure is never cached, so the next request retries
//   - setup must never block a request: callers log failures and carry on
// To add a table, write a new ensureXSchema = once(async (env) => { ... }) and list it in
// SCHEMA_GUARDS below for the actions that use it.
// ---------------------------------------------------------------------------
function once(fn) {
  let pending = null;
  return (env) => {
    if (!pending) {
      pending = Promise.resolve().then(() => fn(env)).catch((err) => {
        pending = null;
        throw err;
      });
    }
    return pending;
  };
}

// D1 throws on `undefined` bind values. Treat missing fields as NULL everywhere, once, here.
function nullSafeDb(db) {
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const bind = stmt.bind.bind(stmt);
      stmt.bind = (...args) => bind(...args.map((v) => (v === undefined ? null : v)));
      return stmt;
    },
    batch: (statements) => db.batch(statements),
    exec: (sql) => db.exec(sql)
  };
}

const ensureRecurringSchema = once(async (env) => {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS Recurring_Transactions (
      Recurring_ID TEXT PRIMARY KEY,
      User_ID TEXT NOT NULL,
      Type TEXT NOT NULL,
      Main_Group TEXT NOT NULL,
      Sub_Group_1 TEXT, Sub_Group_2 TEXT, Sub_Group_3 TEXT, Sub_Group_4 TEXT, Sub_Group_5 TEXT,
      Description TEXT,
      Amount REAL NOT NULL,
      Project_ID TEXT,
      Frequency TEXT NOT NULL,
      Start_Date TEXT NOT NULL,
      End_Date TEXT,
      Occurrence_Count INTEGER NOT NULL DEFAULT 0,
      Next_Due TEXT,
      Is_Active INTEGER NOT NULL DEFAULT 1,
      Created_At TEXT DEFAULT CURRENT_TIMESTAMP
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_recurring_user ON Recurring_Transactions(User_ID)")
  ]);

  // SQLite has no "ADD COLUMN IF NOT EXISTS", so look first. A concurrent instance may add the
  // column between the check and the ALTER; that "duplicate column" error is harmless.
  const { results: cols } = await env.DB.prepare("PRAGMA table_info(Finance_Transactions)").all();
  const existing = new Set((cols || []).map((c) => c.name));
  for (const col of ['Recurring_ID', 'Recurring_Date']) {
    if (existing.has(col)) continue;
    try {
      await env.DB.prepare(`ALTER TABLE Finance_Transactions ADD COLUMN ${col} TEXT`).run();
    } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  }

  await env.DB.prepare(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_recurring_once ON Finance_Transactions(Recurring_ID, Recurring_Date) WHERE Recurring_ID IS NOT NULL"
  ).run();
});

// Tags: Regularity (Fixed/Regular/Occasional/One-time), Necessity (Need/Want/Savings) and
// Exclude_From_Total (record or whole project is left out of the net balance).
const ensureTagsSchema = once(async (env) => {
  await ensureRecurringSchema(env);
  const add = async (table, col, type) => {
    const { results: cols } = await env.DB.prepare(`PRAGMA table_info(${table})`).all();
    if ((cols || []).some((c) => c.name === col)) return;
    try {
      await env.DB.prepare(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`).run();
    } catch (e) {
      if (!/duplicate column/i.test(String(e && e.message))) throw e;
    }
  };
  for (const t of ['Finance_Transactions', 'Recurring_Transactions']) {
    await add(t, 'Regularity', 'TEXT');
    await add(t, 'Necessity', 'TEXT');
  }
  await add('Finance_Transactions', 'Exclude_From_Total', 'INTEGER DEFAULT 0');
  await add('Projects', 'Exclude_From_Total', 'INTEGER DEFAULT 0');
});

// Balance sheet: loans the user owes ('Loan') and credit the user gave out ('Receivable'), each with payments.
const ensureBalanceSchema = once(async (env) => {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS Balance_Items (
      Item_ID TEXT PRIMARY KEY,
      User_ID TEXT NOT NULL,
      Kind TEXT NOT NULL,
      Party TEXT NOT NULL,
      Principal REAL NOT NULL,
      Start_Date TEXT NOT NULL,
      Due_Date TEXT,
      Note TEXT,
      Created_At TEXT DEFAULT CURRENT_TIMESTAMP
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_balance_items_user ON Balance_Items(User_ID)"),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS Balance_Payments (
      Payment_ID TEXT PRIMARY KEY,
      Item_ID TEXT NOT NULL,
      User_ID TEXT NOT NULL,
      Date TEXT NOT NULL,
      Amount REAL NOT NULL,
      Note TEXT,
      Created_At TEXT DEFAULT CURRENT_TIMESTAMP
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_balance_pay_item ON Balance_Payments(Item_ID)")
  ]);
  // Balance_Payments.Kind: NULL = a payment/collection, 'Add' = more borrowed/lent on the same entry (raises the balance)
  const { results: pcols } = await env.DB.prepare("PRAGMA table_info(Balance_Payments)").all();
  if (!(pcols || []).some((c) => c.name === 'Kind')) {
    try { await env.DB.prepare("ALTER TABLE Balance_Payments ADD COLUMN Kind TEXT").run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
  // An expense can be linked to a loan entry ("I owe this"): Tx_ID is the Finance_Transactions id.
  const { results: cols } = await env.DB.prepare("PRAGMA table_info(Balance_Items)").all();
  if (!(cols || []).some((c) => c.name === 'Tx_ID')) {
    try { await env.DB.prepare("ALTER TABLE Balance_Items ADD COLUMN Tx_ID TEXT").run(); }
    catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
  }
});

// Connected databases can carry default tags (applied to rows that arrive without their own).
const ensureImportedDbSchema = once(async (env) => {
  for (const [col, type] of [['Default_Regularity', 'TEXT'], ['Default_Necessity', 'TEXT'], ['Default_Exclude', 'INTEGER DEFAULT 0'], ['Default_Main_Group', 'TEXT'], ['Default_Sub_Group', 'TEXT']]) {
    try {
      await env.DB.prepare(`ALTER TABLE Imported_Databases ADD COLUMN ${col} ${type}`).run();
    } catch (e) {
      if (!/duplicate column|no such table/i.test(String(e && e.message))) throw e;
    }
  }
});

const cleanLabel = (v) => String(v == null ? '' : v).trim().slice(0, 80);
const REGULARITY_VALUES = ['Fixed', 'Regular', 'Occasional', 'One-time'];
const NECESSITY_VALUES = ['Need', 'Want', 'Savings'];
const pickTag = (v, list) => list.find((x) => x.toLowerCase() === String(v || '').trim().toLowerCase()) || null;

const ensureBudgetsSchema = once(async (env) => {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS Budgets (
      Budget_ID TEXT PRIMARY KEY,
      User_ID TEXT NOT NULL,
      Main_Group TEXT NOT NULL,
      Monthly_Limit REAL NOT NULL,
      Created_At TEXT DEFAULT CURRENT_TIMESTAMP
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_budgets_user ON Budgets(User_ID)")
  ]);
});

const ensureSettingsSchema = once(async (env) => {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS User_Settings (
    User_ID TEXT PRIMARY KEY,
    Settings TEXT NOT NULL,
    Updated_At TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();
});

// Avatar stays a small picture (it travels with every friend/group list); Avatar_Full is the sharp copy, only sent when someone opens the photo
const ensureAvatarSchema = once(async (env) => {
  try {
    await env.DB.prepare("ALTER TABLE Users ADD COLUMN Avatar_Full TEXT").run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message))) throw e;
  }
});

const ensureResourcesSchema = once(async (env) => {
  try {
    await env.DB.prepare("ALTER TABLE Resource_Links ADD COLUMN Is_Archived INTEGER DEFAULT 0").run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message))) throw e;
  }
});

// Push subscriptions + VAPID key (see the Web Push section below).
const ensurePushSchema = once(async (env) => {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS Push_Subscriptions (
      Endpoint TEXT PRIMARY KEY,
      User_ID TEXT NOT NULL,
      P256dh TEXT,
      Auth TEXT,
      Test_Pending INTEGER NOT NULL DEFAULT 0,
      Last_Sent TEXT,
      Created_At TEXT DEFAULT CURRENT_TIMESTAMP
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_push_user ON Push_Subscriptions(User_ID)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS Push_Config (Key TEXT PRIMARY KEY, Value TEXT NOT NULL)"),
    // One row per alert already announced, so the same bill or loan is never pushed twice.
    env.DB.prepare("CREATE TABLE IF NOT EXISTS Push_Sent (User_ID TEXT NOT NULL, Alert_Key TEXT NOT NULL, Sent_At TEXT DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (User_ID, Alert_Key))")
  ]);
});

// action -> the ensure*() that must have run before that route touches its tables
const SCHEMA_GUARDS = {
  update_avatar: ensureAvatarSchema,
  get_avatar_full: ensureAvatarSchema,
  get_finance_ledger: ensureTagsSchema,
  add_finance_records: ensureTagsSchema,
  get_projects: ensureTagsSchema,
  get_project_ledger: ensureTagsSchema,
  set_project_excluded: ensureTagsSchema,
  get_recurring: ensureTagsSchema,
  save_recurring: ensureTagsSchema,
  delete_recurring: ensureRecurringSchema,
  post_recurring_now: ensureTagsSchema,
  skip_recurring: ensureRecurringSchema,
  archive_resource: ensureResourcesSchema,
  get_settings: ensureSettingsSchema,
  save_settings: ensureSettingsSchema,
  get_budgets: ensureBudgetsSchema,
  get_balance: ensureBalanceSchema,
  respond_split: ensureBalanceSchema,
  cancel_split: ensureBalanceSchema,
  save_balance_item: ensureBalanceSchema,
  delete_balance_item: ensureBalanceSchema,
  add_balance_payment: ensureBalanceSchema,
  delete_balance_payment: ensureBalanceSchema,
  add_imported_db: ensureImportedDbSchema,
  get_imported_dbs: ensureImportedDbSchema,
  update_imported_db_defaults: ensureImportedDbSchema,
  save_budget: ensureBudgetsSchema,
  delete_budget: ensureBudgetsSchema,
  get_push_key: ensurePushSchema,
  save_push_subscription: ensurePushSchema,
  remove_push_subscription: ensurePushSchema,
  get_push_summary: ensurePushSchema,
  push_test: ensurePushSchema
};

// Today's date (YYYY-MM-DD) in Asia/Manila (UTC+8), matching the app's ledger filters.
function manilaToday() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// The n-th occurrence (0-based) of a schedule, always computed from the start date
// so month-end days never drift (e.g. the 31st becomes the 28th/30th, then back to the 31st).
function recurringDate(start, frequency, n) {
  const [y, m, d] = start.split('-').map(Number);
  if (frequency === 'weekly' || frequency === 'biweekly') {
    const step = frequency === 'weekly' ? 7 : 14;
    return new Date(Date.UTC(y, m - 1, d + n * step)).toISOString().slice(0, 10);
  }
  const monthsStep = frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : 12;
  const total = (m - 1) + n * monthsStep;
  const targetYear = y + Math.floor(total / 12);
  const targetMonth = total % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

// Turns every due recurring rule into ledger rows. Safe to call repeatedly: a unique index on
// (Recurring_ID, Recurring_Date) plus INSERT OR IGNORE means a date can never be booked twice.
async function processRecurring(env, userId) {
  const today = manilaToday();
  const { results: rules } = await env.DB.prepare(
    "SELECT * FROM Recurring_Transactions WHERE User_ID = ? AND Is_Active = 1 AND Next_Due IS NOT NULL AND Next_Due <= ?"
  ).bind(userId, today).all();
  if (!rules || rules.length === 0) return 0;

  const insertStmt = env.DB.prepare(`
    INSERT OR IGNORE INTO Finance_Transactions
    (Transaction_ID, User_ID, Date, Type, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Description, Amount, Project_ID, Attachment, Recurring_ID, Recurring_Date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
  `);
  const advanceStmt = env.DB.prepare("UPDATE Recurring_Transactions SET Occurrence_Count = ?, Next_Due = ? WHERE Recurring_ID = ? AND User_ID = ?");

  const statements = [];
  for (const r of rules) {
    let n = r.Occurrence_Count || 0;
    let due = recurringDate(r.Start_Date, r.Frequency, n);
    let guard = 0;
    while (due <= today && (!r.End_Date || due <= r.End_Date) && guard < 400) {
      statements.push(insertStmt.bind(
        crypto.randomUUID(), userId, due, r.Type, r.Main_Group,
        r.Sub_Group_1 || null, r.Sub_Group_2 || null, r.Sub_Group_3 || null, r.Sub_Group_4 || null, r.Sub_Group_5 || null,
        r.Description, r.Amount, r.Project_ID || null, r.Recurring_ID, due
      ));
      n++;
      guard++;
      due = recurringDate(r.Start_Date, r.Frequency, n);
    }
    const finished = r.End_Date && due > r.End_Date;
    statements.push(advanceStmt.bind(n, finished ? null : due, r.Recurring_ID, userId));
  }

  // Chunked to stay well inside D1 batch limits; the unique index keeps retries harmless.
  for (let i = 0; i < statements.length; i += 90) {
    await env.DB.batch(statements.slice(i, i + 90));
  }
  return statements.length;
}

// ---------------------------------------------------------------------------
// Web Push (bill + loan reminders at 08:00 and 17:00 Asia/Manila)
//   - VAPID keypair is generated by the Worker on first use and kept in D1 (Push_Config); nothing to set up by hand
//   - pushes carry NO payload (no RFC 8291 encryption needed): the service worker asks get_push_summary for the text
//   - a dead subscription (404/410 from the push service) is deleted
// ---------------------------------------------------------------------------

const b64u = (buf) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64uToBytes = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function getVapid(env) {
  const read = async () => {
    const row = await env.DB.prepare("SELECT Value FROM Push_Config WHERE Key = 'vapid'").first();
    return row ? JSON.parse(row.Value) : null;
  };
  const existing = await read();
  if (existing) return existing;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  const pub = new Uint8Array(65);
  pub[0] = 4;
  pub.set(b64uToBytes(jwk.x), 1);
  pub.set(b64uToBytes(jwk.y), 33);
  const value = JSON.stringify({ pub: b64u(pub), jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d } });
  // INSERT OR IGNORE + re-read: two simultaneous first requests end up using the same key.
  await env.DB.prepare("INSERT OR IGNORE INTO Push_Config (Key, Value) VALUES ('vapid', ?)").bind(value).run();
  return await read();
}

async function vapidAuthHeader(vapid, endpoint) {
  const enc = (o) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: 'https://teaching.plv.workers.dev'
  });
  const key = await crypto.subtle.importKey('jwk', vapid.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${vapid.pub}`;
}

// Returns the HTTP status from the push service (0 on network failure).
async function sendEmptyPush(env, vapid, sub) {
  try {
    const res = await fetch(sub.Endpoint, {
      method: 'POST',
      headers: { Authorization: await vapidAuthHeader(vapid, sub.Endpoint), TTL: '43200', Urgency: 'normal' }
    });
    if (res.status === 404 || res.status === 410) {
      await env.DB.prepare("DELETE FROM Push_Subscriptions WHERE Endpoint = ?").bind(sub.Endpoint).run();
    }
    return res.status;
  } catch (e) {
    console.error('push send failed', e);
    return 0;
  }
}

// What is waiting for this user: recurring rules due (to post or skip) and loans/credit overdue or due within 3 days.
// Each alert has a stable key (rule + due date; loan + overdue/soon state) used to announce it only once.
async function pushCounts(env, userId) {
  const today = manilaToday();
  const soon = new Date(Date.now() + 8 * 3600 * 1000 + 3 * 86400000).toISOString().slice(0, 10);
  const keys = [];
  let bills = 0, loans = 0;
  try {
    await ensureRecurringSchema(env);
    const { results } = await env.DB.prepare(
      "SELECT Recurring_ID, Next_Due FROM Recurring_Transactions WHERE User_ID = ? AND Is_Active = 1 AND Next_Due IS NOT NULL AND Next_Due <= ? AND (End_Date IS NULL OR Next_Due <= End_Date)"
    ).bind(userId, today).all();
    for (const r of results || []) { bills++; keys.push(`r:${r.Recurring_ID}:${r.Next_Due}`); }
  } catch (e) { console.error('push bills count failed', e); }
  try {
    await ensureBalanceSchema(env);
    const { results } = await env.DB.prepare(
      `SELECT b.Item_ID, b.Due_Date FROM Balance_Items b WHERE b.User_ID = ? AND b.Due_Date IS NOT NULL AND b.Due_Date <= ?
       AND b.Principal - COALESCE((SELECT SUM(CASE WHEN p.Kind = 'Add' THEN -p.Amount ELSE p.Amount END) FROM Balance_Payments p WHERE p.Item_ID = b.Item_ID), 0) > 0.005`
    ).bind(userId, soon).all();
    for (const l of results || []) { loans++; keys.push(`l:${l.Item_ID}:${l.Due_Date}:${l.Due_Date < today ? 'over' : 'soon'}`); }
  } catch (e) { console.error('push loans count failed', e); }
  return { bills, loans, keys };
}

function pushText({ bills, loans }) {
  const parts = [];
  if (bills) parts.push(`${bills} recurring bill${bills === 1 ? '' : 's'} to confirm`);
  if (loans) parts.push(`${loans} loan/credit item${loans === 1 ? '' : 's'} due soon`);
  return parts.join(' · ');
}

// Cron entry: runs every 15 minutes. A device is pushed only when an alert appears that was not announced before.
// Quiet hours (22:00 to 07:00 Manila): nothing is sent, and anything new goes out at 07:00.
async function sendScheduledPushes(rawEnv) {
  const env = { ...rawEnv, DB: nullSafeDb(rawEnv.DB) };
  const manilaHour = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours();
  if (manilaHour >= 22 || manilaHour < 7) return { sent: 0, quiet: true };
  await ensurePushSchema(env);
  const { results: subs } = await env.DB.prepare("SELECT * FROM Push_Subscriptions").all();
  if (!subs || !subs.length) return { sent: 0 };
  const vapid = await getVapid(env);
  const byUser = new Map();
  let sent = 0;
  for (const s of subs) {
    if (!byUser.has(s.User_ID)) {
      const c = await pushCounts(env, s.User_ID);
      const { results: seen } = await env.DB.prepare("SELECT Alert_Key FROM Push_Sent WHERE User_ID = ?").bind(s.User_ID).all();
      const seenSet = new Set((seen || []).map((x) => x.Alert_Key));
      byUser.set(s.User_ID, { fresh: c.keys.filter((k) => !seenSet.has(k)), all: c.keys });
    }
    const u = byUser.get(s.User_ID);
    if (!u.fresh.length) continue;
    const status = await sendEmptyPush(env, vapid, s);
    if (status >= 200 && status < 300) {
      sent++;
      u.delivered = true;
      await env.DB.prepare("UPDATE Push_Subscriptions SET Last_Sent = ? WHERE Endpoint = ?").bind(new Date().toISOString(), s.Endpoint).run();
    }
  }
  // Mark announced only after at least one device accepted the push; forget alerts that no longer apply.
  for (const [userId, u] of byUser) {
    if (u.delivered) {
      for (const k of u.fresh) await env.DB.prepare("INSERT OR IGNORE INTO Push_Sent (User_ID, Alert_Key) VALUES (?, ?)").bind(userId, k).run();
    }
    const { results: seen } = await env.DB.prepare("SELECT Alert_Key FROM Push_Sent WHERE User_ID = ?").bind(userId).all();
    const live = new Set(u.all);
    for (const x of seen || []) {
      if (!live.has(x.Alert_Key)) await env.DB.prepare("DELETE FROM Push_Sent WHERE User_ID = ? AND Alert_Key = ?").bind(userId, x.Alert_Key).run();
    }
  }
  return { sent };
}

export default {
  async fetch(request, rawEnv, ctx) {
    // Every D1 call in this file goes through env.DB; make it null-safe in one place.
    const env = { ...rawEnv, DB: nullSafeDb(rawEnv.DB) };
    const url = new URL(request.url);

    const allowOrigin = allowedOrigin(request, env);
    const corsHeaders = {
      ...(allowOrigin ? { "Access-Control-Allow-Origin": allowOrigin } : {}),
      "Vary": "Origin",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method === "GET" && url.pathname === "/api/data") {
      try {
        const path = url.searchParams.get("path");
        const userId = url.searchParams.get("userId");
        let results;

        if (!userId) {
          return new Response(JSON.stringify({ error: "Unauthorized: Missing User ID" }), { 
            status: 401, headers: { "content-type": "application/json", ...corsHeaders } 
          });
        }

        if (path === 'resources') {
          try { await ensureResourcesSchema(env); } catch (e) { console.error('Resource schema setup failed', e); }
          const { results: res } = await env.DB.prepare("SELECT * FROM Resource_Links WHERE (Is_Deleted IS NULL OR Is_Deleted = 0) AND User_ID = ? ORDER BY Category, Title").bind(userId).all();
          results = res;
        } else {
          const { results: res } = await env.DB.prepare("SELECT * FROM Teaching_Hours WHERE User_ID = ? ORDER BY Date DESC").bind(userId).all();
          results = res;
        }
        
        return new Response(JSON.stringify(results), { 
          headers: { "content-type": "application/json", ...corsHeaders } 
        });
      } catch (error) {
        return new Response(JSON.stringify({ error: "Database fetch failed", details: error.message }), { 
          status: 500, headers: { "content-type": "application/json", ...corsHeaders } 
        });
      }
    }

    if (request.method === "POST" && url.pathname === "/api/action") {
      try {
        const body = await request.json();
        const userId = body.userId;

        // Create whatever this route needs on first use. Never allowed to block the request: if it
        // fails, the action reports its own clear error and the ledger still loads.
        const ensureSchema = SCHEMA_GUARDS[body.action];
        if (ensureSchema) {
          try { await ensureSchema(env); } catch (e) { console.error('Schema setup failed for', body.action, e); }
        }

        if (body.action === 'login') {
          const loginStr = String(body.username).toLowerCase();
          const rawInput = String(body.username);

          const { results } = await env.DB.prepare(`
            SELECT User_ID as id, Username as username, Name as name, Avatar as avatar, Email as email, Contact_Number as contact 
            FROM Users 
            WHERE (LOWER(Username) = ? OR LOWER(Email) = ? OR Contact_Number = ?) AND Password = ?
          `)
            .bind(loginStr, loginStr, rawInput, body.password)
            .all();
            
          if (results.length > 0) {
            return new Response(JSON.stringify({ status: "success", user: results[0] }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          return new Response(JSON.stringify({ status: "error", message: "Invalid credentials" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'update_details') {
          await env.DB.prepare("UPDATE Users SET Name = ?, Username = ?, Email = ?, Contact_Number = ? WHERE User_ID = ?")
            .bind(body.name, body.username, body.email, body.contact, body.id).run();
            
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'update_avatar') {
          const full = typeof body.avatarFull === 'string' && body.avatarFull.startsWith('data:image/') && body.avatarFull.length <= 900000 ? body.avatarFull : null;
          const result = await env.DB.prepare("UPDATE Users SET Avatar = ?, Avatar_Full = ? WHERE User_ID = ? AND Password = ?")
            .bind(body.avatar, full, body.id, body.password).run();
            
          if (result.meta.changes > 0) {
            return new Response(JSON.stringify({ status: "success", newAvatar: body.avatar }), { headers: { "content-type": "application/json", ...corsHeaders } });
          } else {
            return new Response(JSON.stringify({ status: "error", message: "Incorrect password" }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
        }

        // The sharp copy of the signed-in person's own photo (empty if they uploaded before this existed)
        if (body.action === 'get_avatar_full') {
          const row = await env.DB.prepare("SELECT Avatar_Full as full FROM Users WHERE User_ID = ?").bind(userId).first();
          return new Response(JSON.stringify({ status: "success", avatar: (row && row.full) || null }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'update_password') {
          const result = await env.DB.prepare("UPDATE Users SET Password = ? WHERE User_ID = ? AND Password = ?")
            .bind(body.newPassword, body.id, body.currentPassword).run();
            
          if (result.meta.changes > 0) {
            return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
          } else {
            return new Response(JSON.stringify({ status: "error", message: "Incorrect current password" }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
        }

        // ---------- Web Push (get_push_summary identifies the device by its subscription endpoint, not a userId) ----------
        if (body.action === 'get_push_summary') {
          const sub = body.endpoint ? await env.DB.prepare("SELECT * FROM Push_Subscriptions WHERE Endpoint = ?").bind(body.endpoint).first() : null;
          if (!sub) return new Response(JSON.stringify({ status: "success", title: "My Finances", body: "Open the app to review your bills and loans." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          if (sub.Test_Pending) {
            await env.DB.prepare("UPDATE Push_Subscriptions SET Test_Pending = 0 WHERE Endpoint = ?").bind(body.endpoint).run();
            return new Response(JSON.stringify({ status: "success", title: "My Finances", body: "Test notification: alerts are working on this device." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          const counts = await pushCounts(env, sub.User_ID);
          const text = pushText(counts) || "Nothing due right now. Tap to open.";
          return new Response(JSON.stringify({ status: "success", title: "My Finances", body: text }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (!['login', 'update_details', 'update_avatar', 'update_password', 'get_push_summary'].includes(body.action) && !userId) {
            return new Response(JSON.stringify({ status: "error", message: "Unauthorized: Missing User ID" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'add_imported_db') {
          const dbId = crypto.randomUUID();
          // projectName is optional: empty means the records appear as ordinary income and expenses.
          await env.DB.prepare("INSERT INTO Imported_Databases (ID, User_ID, Project_Name, API_URL, Default_Regularity, Default_Necessity, Default_Exclude, Default_Main_Group, Default_Sub_Group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(dbId, body.userId || body.id, cleanLabel(body.projectName), body.apiUrl, pickTag(body.defaultRegularity, REGULARITY_VALUES), pickTag(body.defaultNecessity, NECESSITY_VALUES), body.defaultExclude ? 1 : 0, cleanLabel(body.defaultMainGroup), cleanLabel(body.defaultSubGroup)).run();
          return new Response(JSON.stringify({ status: "success", dbId }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'update_imported_db_defaults') {
          // projectName is optional here too: when sent, it renames the project (empty = ordinary income and expenses)
          const setProject = Object.prototype.hasOwnProperty.call(body, 'projectName');
          await env.DB.prepare("UPDATE Imported_Databases SET Default_Regularity = ?, Default_Necessity = ?, Default_Exclude = ?, Default_Main_Group = ?, Default_Sub_Group = ?" + (setProject ? ", Project_Name = ?" : "") + " WHERE ID = ? AND User_ID = ?")
            .bind(pickTag(body.defaultRegularity, REGULARITY_VALUES), pickTag(body.defaultNecessity, NECESSITY_VALUES), body.defaultExclude ? 1 : 0, cleanLabel(body.defaultMainGroup), cleanLabel(body.defaultSubGroup), ...(setProject ? [cleanLabel(body.projectName)] : []), body.dbId, body.userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'remove_imported_db') {
          await env.DB.prepare("DELETE FROM Imported_Databases WHERE ID = ? AND User_ID = ?")
            .bind(body.dbId, body.userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'get_imported_dbs') {
          let databases = [];
          try {
            const { results } = await env.DB.prepare("SELECT * FROM Imported_Databases WHERE User_ID = ? ORDER BY Project_Name ASC").bind(body.userId).all();
            databases = results;
          } catch(e) { }
          return new Response(JSON.stringify({ status: "success", databases }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'add_hours_batch') {
          const stmt = env.DB.prepare(`
            INSERT INTO Teaching_Hours 
            (Entry_ID, User_ID, Date, Start_Time, End_Time, Total_Hours, University, College, Subject_Code, Payment_Status, Date_Paid, Total_Earnings) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', NULL, ?)
          `);

          const batchList = body.records.map(record => {
            const totalEarnings = parseFloat(record.Total_Hours || 0) * parseFloat(record.Rate || 0);
            const entryId = crypto.randomUUID();
            return stmt.bind(
              entryId, userId, record.Date, record.Start_Time || '', record.End_Time || '', record.Total_Hours, 
              record.University, record.College, record.Subject_Code, totalEarnings
            );
          });

          await env.DB.batch(batchList);
          return new Response(JSON.stringify({ status: "success", count: batchList.length }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'edit_hours_batch') {
          const updateStmt = env.DB.prepare(`
            UPDATE Teaching_Hours 
            SET Date = ?, Start_Time = ?, End_Time = ?, Total_Hours = ?, University = ?, College = ?, Subject_Code = ?, Total_Earnings = ?
            WHERE Entry_ID = ? AND User_ID = ?
          `);

          const batchList = body.records.map(record => {
             return updateStmt.bind(
               record.Date, record.Start_Time || '', record.End_Time || '', record.Total_Hours, 
               record.University, record.College, record.Subject_Code, record.Total_Earnings,
               record.Entry_ID, userId
             );
          });

          await env.DB.batch(batchList);
          return new Response(JSON.stringify({ status: "success", count: batchList.length }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'delete_hours_batch') {
          const placeholders = body.entryIds.map(() => '?').join(',');
          const query = `DELETE FROM Teaching_Hours WHERE User_ID = ? AND Entry_ID IN (${placeholders})`;
          await env.DB.prepare(query).bind(userId, ...body.entryIds).run();
          
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'update_payment') {
          const placeholders = body.entryIds.map(() => '?').join(',');
          const query = `UPDATE Teaching_Hours SET Payment_Status = 'Paid', Date_Paid = ? WHERE User_ID = ? AND Entry_ID IN (${placeholders})`;
          
          await env.DB.prepare(query).bind(body.datePaid, userId, ...body.entryIds).run();
          
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'add_resource') {
          let finalUrl = body.url;

          if (body.resourceType && body.resourceType !== 'link') {
            if (!env.GAS_WEBHOOK_URL) {
              return new Response(JSON.stringify({ status: "error", message: "GAS_WEBHOOK_URL missing in environment." }), { headers: { "content-type": "application/json", ...corsHeaders } });
            }
            
            const driveRes = await fetch(env.GAS_WEBHOOK_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ type: body.resourceType, title: body.title, url: body.url }),
              redirect: 'follow'
            });
            
            const driveText = await driveRes.text();
            let driveData;
            try {
                driveData = JSON.parse(driveText);
            } catch (err) {
                return new Response(JSON.stringify({ status: "error", message: "Google Drive automation failed: " + driveText.substring(0, 150) }), { headers: { "content-type": "application/json", ...corsHeaders } });
            }
            
            if (driveData.error) {
               return new Response(JSON.stringify({ status: "error", message: driveData.error }), { headers: { "content-type": "application/json", ...corsHeaders } });
            }
            finalUrl = driveData.url;
          }

          const resourceId = crypto.randomUUID();
          await env.DB.prepare("INSERT INTO Resource_Links (Resource_ID, User_ID, Category, Title, URL, Is_Deleted) VALUES (?, ?, ?, ?, ?, 0)")
            .bind(resourceId, userId, body.category, body.title, finalUrl).run();
          return new Response(JSON.stringify({ status: "success", resourceId }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'edit_resource') {
          await env.DB.prepare("UPDATE Resource_Links SET Category = ?, Title = ?, URL = ? WHERE Resource_ID = ? AND User_ID = ?")
            .bind(body.category, body.title, body.url, body.resourceId, userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'archive_resource') {
          // Hide (or bring back) a link without deleting it
          await env.DB.prepare("UPDATE Resource_Links SET Is_Archived = ? WHERE Resource_ID = ? AND User_ID = ?")
            .bind(body.archived ? 1 : 0, body.resourceId, userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'delete_resource') {
          await env.DB.prepare("UPDATE Resource_Links SET Is_Deleted = 1 WHERE Resource_ID = ? AND User_ID = ?")
            .bind(body.resourceId, userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'create_project') {
          const projectId = crypto.randomUUID();
          await env.DB.prepare("INSERT INTO Projects (Project_ID, User_ID, Name) VALUES (?, ?, ?)")
            .bind(projectId, userId, body.name).run();
          return new Response(JSON.stringify({ status: "success", projectId }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'set_project_excluded') {
          await env.DB.prepare("UPDATE Projects SET Exclude_From_Total = ? WHERE Project_ID = ? AND User_ID = ?")
            .bind(body.excluded ? 1 : 0, body.projectId, userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'get_projects') {
          let projects = [];
          try {
            const { results } = await env.DB.prepare("SELECT * FROM Projects WHERE User_ID = ? ORDER BY Created_At DESC").bind(userId).all();
            projects = results;
          } catch(e) { }
          return new Response(JSON.stringify({ status: "success", projects }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'get_project_ledger') {
          let transactions = [];
          try {
            const { results } = await env.DB.prepare("SELECT * FROM Finance_Transactions WHERE Project_ID = ? AND User_ID = ? ORDER BY Date DESC").bind(body.projectId, userId).all();
            transactions = results;
          } catch(e) { }
          return new Response(JSON.stringify({ status: "success", transactions }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'get_finance_ledger') {
          // Recurring rules are never booked automatically: each due date waits for the user to
          // confirm it (post_recurring_now) or skip it (skip_recurring).

          let transactions = [];
          try {
            const res = await env.DB.prepare("SELECT * FROM Finance_Transactions WHERE User_ID = ? ORDER BY Date DESC").bind(userId).all();
            transactions = res.results;
          } catch(e) { }

          const { results: teachingHours } = await env.DB.prepare("SELECT * FROM Teaching_Hours WHERE Payment_Status = 'Paid' AND User_ID = ? ORDER BY Date_Paid DESC").bind(userId).all();
          
          return new Response(JSON.stringify({ status: "success", transactions, teachingHours }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'add_finance_records') {
          const insertStmt = env.DB.prepare(`
            INSERT OR IGNORE INTO Finance_Transactions 
            (Transaction_ID, User_ID, Date, Type, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Description, Amount, Project_ID, Attachment, Regularity, Necessity, Exclude_From_Total) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);

          const updateStmt = env.DB.prepare(`
            UPDATE Finance_Transactions 
            SET Date = ?, Type = ?, Main_Group = ?, Sub_Group_1 = ?, Sub_Group_2 = ?, Sub_Group_3 = ?, Sub_Group_4 = ?, Sub_Group_5 = ?, Description = ?, Amount = ?, Project_ID = ?, Attachment = COALESCE(?, Attachment), Regularity = ?, Necessity = ?, Exclude_From_Total = ?
            WHERE Transaction_ID = ? AND User_ID = ?
          `);

          const createdIds = [];
          const oweItems = [];
          // Ids are fixed up front so a split can be tied to its expense (and a retry is harmless)
          const transIds = body.records.map((r) => r.id ? null : (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.clientId || '') ? r.clientId.toLowerCase() : crypto.randomUUID()));
          const splitStatements = [];
          if (body.records.some((r) => !r.id && r.split)) {
            await ensureBalanceSchema(env);
            await ensureCircleSchema(env);
            for (let ri = 0; ri < body.records.length; ri++) {
              const r = body.records[ri];
              if (r.id || !r.split) continue;
              const sp = await prepareSplits(env, userId, r, transIds[ri]);
              if (sp.error) return new Response(JSON.stringify({ status: "error", message: sp.error }), { headers: { "content-type": "application/json", ...corsHeaders } });
              splitStatements.push(...sp.statements);
            }
          }
          for (const r of body.records) {
            if (!r.id && r.owe) {
              if (r.type !== 'Expense') return new Response(JSON.stringify({ status: "error", message: "Only an expense can be marked as something you owe." }), { headers: { "content-type": "application/json", ...corsHeaders } });
              if (!String(r.owe.party || '').trim()) return new Response(JSON.stringify({ status: "error", message: "Enter who you owe for the expense marked 'I owe this'." }), { headers: { "content-type": "application/json", ...corsHeaders } });
            }
          }
          if (body.records.some(r => !r.id && r.owe)) await ensureBalanceSchema(env);
          const batchList = body.records.map((record, ri) => {
            if (record.id) {
                return updateStmt.bind(
                  record.date, record.type, record.group, 
                  record.subGroup1 || null, record.subGroup2 || null, record.subGroup3 || null, record.subGroup4 || null, record.subGroup5 || null, 
                  record.description, record.amount, record.projectId || null, record.attachment || null,
                  pickTag(record.regularity, REGULARITY_VALUES), pickTag(record.necessity, NECESSITY_VALUES), record.excluded ? 1 : 0,
                  record.id, userId
                );
            } else {
                // A client-made id (records saved offline) makes a retry harmless: the same record is never stored twice
                const transId = transIds[ri];
                createdIds.push(transId);
                if (record.owe && record.type === 'Expense') {
                  const due = ISO_DATE.test(record.owe.dueDate || '') && record.owe.dueDate >= record.date ? record.owe.dueDate : null;
                  oweItems.push(env.DB.prepare("INSERT OR IGNORE INTO Balance_Items (Item_ID, User_ID, Kind, Party, Principal, Start_Date, Due_Date, Note, Tx_ID) VALUES (?, ?, 'Loan', ?, ?, ?, ?, ?, ?)")
                    .bind('owe:' + transId, userId, String(record.owe.party).trim().slice(0, 120), Number(record.amount), record.date, due, String(record.description || '').slice(0, 300) || null, transId));
                }
                return insertStmt.bind(
                  transId, userId, record.date, record.type, record.group, 
                  record.subGroup1 || null, record.subGroup2 || null, record.subGroup3 || null, record.subGroup4 || null, record.subGroup5 || null, 
                  record.description, record.amount, record.projectId || null, record.attachment || null,
                  pickTag(record.regularity, REGULARITY_VALUES), pickTag(record.necessity, NECESSITY_VALUES), record.excluded ? 1 : 0
                );
            }
          });

          await env.DB.batch([...batchList, ...oweItems, ...splitStatements]);
          return new Response(JSON.stringify({ status: "success", count: batchList.length, createdIds }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'delete_finance_record') {
          await env.DB.prepare("DELETE FROM Finance_Transactions WHERE Transaction_ID = ? AND User_ID = ?")
            .bind(body.recordId, userId).run();
          // A loan entry linked to this expense: removed if nothing was paid on it, otherwise it stays and is just unlinked.
          try {
            await ensureBalanceSchema(env);
            await env.DB.batch([
              env.DB.prepare("DELETE FROM Balance_Items WHERE Tx_ID = ? AND User_ID = ? AND NOT EXISTS (SELECT 1 FROM Balance_Payments p WHERE p.Item_ID = Balance_Items.Item_ID)").bind(body.recordId, userId),
              env.DB.prepare("UPDATE Balance_Items SET Tx_ID = NULL WHERE Tx_ID = ? AND User_ID = ?").bind(body.recordId, userId)
            ]);
          } catch (e) { console.error('unlink loan failed', e); }
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        // ---------- Recurring transactions ----------
        if (body.action === 'get_recurring') {
          try {
            const { results } = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE User_ID = ? ORDER BY Created_At DESC").bind(userId).all();
            return new Response(JSON.stringify({ status: "success", rules: results }), { headers: { "content-type": "application/json", ...corsHeaders } });
          } catch (e) {
            return new Response(JSON.stringify({ status: "error", message: "Could not prepare the recurring-transactions tables. Check the Worker's D1 database binding." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
        }

        if (body.action === 'save_recurring') {
          const r = body.rule || {};
          const fail = (message) => new Response(JSON.stringify({ status: "error", message }), { headers: { "content-type": "application/json", ...corsHeaders } });
          const amount = Number(r.amount);

          if (r.type !== 'Income' && r.type !== 'Expense') return fail('Type must be Income or Expense.');
          if (!r.group || !String(r.group).trim()) return fail('Main group is required.');
          if (!Number.isFinite(amount) || amount <= 0) return fail('Amount must be greater than zero.');
          if (r.endDate && !ISO_DATE.test(r.endDate)) return fail('Invalid end date.');

          const subs = [r.subGroup1, r.subGroup2, r.subGroup3, r.subGroup4, r.subGroup5].map(s => (s && String(s).trim()) || null);
          const description = (r.description && String(r.description).trim()) || String(r.group).trim();
          const active = r.active === false || r.active === 0 ? 0 : 1;

          if (r.id) {
            // Editing: the schedule (start date and frequency) is locked so already-booked
            // entries are never re-generated. Everything else can change.
            const { results: existing } = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ?").bind(r.id, userId).all();
            if (!existing.length) return fail('Rule not found.');
            const cur = existing[0];
            if (r.endDate && r.endDate < cur.Start_Date) return fail('End date cannot be before the start date.');

            let count = cur.Occurrence_Count || 0;
            let nextDue = cur.Next_Due;
            // Resuming a paused rule skips the dates missed while paused instead of back-filling them.
            if (!cur.Is_Active && active) {
              const today = manilaToday();
              while (recurringDate(cur.Start_Date, cur.Frequency, count) < today) count++;
            }
            nextDue = recurringDate(cur.Start_Date, cur.Frequency, count);
            if (r.endDate && nextDue > r.endDate) nextDue = null;

            await env.DB.prepare(`
              UPDATE Recurring_Transactions
              SET Type = ?, Main_Group = ?, Sub_Group_1 = ?, Sub_Group_2 = ?, Sub_Group_3 = ?, Sub_Group_4 = ?, Sub_Group_5 = ?,
                  Description = ?, Amount = ?, Project_ID = ?, End_Date = ?, Is_Active = ?, Occurrence_Count = ?, Next_Due = ?, Regularity = ?, Necessity = ?
              WHERE Recurring_ID = ? AND User_ID = ?
            `).bind(r.type, String(r.group).trim(), ...subs, description, amount, r.projectId || null, r.endDate || null, active, count, nextDue, r.regularity || null, r.necessity || null, r.id, userId).run();
            return new Response(JSON.stringify({ status: "success", id: r.id }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }

          if (!RECURRING_FREQUENCIES.includes(r.frequency)) return fail('Invalid frequency.');
          if (!r.startDate || !ISO_DATE.test(r.startDate)) return fail('Start date is required.');
          if (r.endDate && r.endDate < r.startDate) return fail('End date cannot be before the start date.');

          const recurringId = crypto.randomUUID();
          await env.DB.prepare(`
            INSERT INTO Recurring_Transactions
            (Recurring_ID, User_ID, Type, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Description, Amount, Project_ID, Frequency, Start_Date, End_Date, Occurrence_Count, Next_Due, Is_Active, Regularity, Necessity)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
          `).bind(recurringId, userId, r.type, String(r.group).trim(), ...subs, description, amount, r.projectId || null, r.frequency, r.startDate, r.endDate || null, r.startDate, active, r.regularity || null, r.necessity || null).run();
          return new Response(JSON.stringify({ status: "success", id: recurringId }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'post_recurring_now') {
          // Confirm the rule's next occurrence: booked on its due date, or today when posted early. It keeps the scheduled date as its
          // Recurring_Date, so the unique index stops it being booked again when that date arrives.
          const r = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ? AND Is_Active = 1").bind(body.id, userId).first();
          if (!r || !r.Next_Due) {
            return new Response(JSON.stringify({ status: "error", message: "Nothing left to post for this rule." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          const n = r.Occurrence_Count || 0;
          const due = recurringDate(r.Start_Date, r.Frequency, n);
          const nextN = n + 1;
          const nextDue = recurringDate(r.Start_Date, r.Frequency, nextN);
          const finished = r.End_Date && nextDue > r.End_Date;
          const id = crypto.randomUUID();
          await env.DB.batch([
            env.DB.prepare(`INSERT OR IGNORE INTO Finance_Transactions
              (Transaction_ID, User_ID, Date, Type, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Description, Amount, Project_ID, Attachment, Recurring_ID, Recurring_Date, Regularity, Necessity)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)`).bind(
              id, userId, due < manilaToday() ? due : manilaToday(), r.Type, r.Main_Group,
              r.Sub_Group_1 || null, r.Sub_Group_2 || null, r.Sub_Group_3 || null, r.Sub_Group_4 || null, r.Sub_Group_5 || null,
              r.Description, r.Amount, r.Project_ID || null, r.Recurring_ID, due, r.Regularity || null, r.Necessity || null),
            env.DB.prepare("UPDATE Recurring_Transactions SET Occurrence_Count = ?, Next_Due = ? WHERE Recurring_ID = ? AND User_ID = ?").bind(nextN, finished ? null : nextDue, r.Recurring_ID, userId)
          ]);
          return new Response(JSON.stringify({ status: "success", createdId: id, nextDue: finished ? null : nextDue }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'skip_recurring') {
          // Skip the next occurrence (e.g. this month's bill): nothing is booked, the rule moves on.
          const r = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ? AND Is_Active = 1").bind(body.id, userId).first();
          if (!r || !r.Next_Due) {
            return new Response(JSON.stringify({ status: "error", message: "Nothing left to skip for this rule." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          const nextN = (r.Occurrence_Count || 0) + 1;
          const nextDue = recurringDate(r.Start_Date, r.Frequency, nextN);
          const finished = r.End_Date && nextDue > r.End_Date;
          await env.DB.prepare("UPDATE Recurring_Transactions SET Occurrence_Count = ?, Next_Due = ? WHERE Recurring_ID = ? AND User_ID = ?").bind(nextN, finished ? null : nextDue, r.Recurring_ID, userId).run();
          return new Response(JSON.stringify({ status: "success", nextDue: finished ? null : nextDue }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'delete_recurring') {
          // Already-booked ledger entries are kept; only the rule is removed.
          await env.DB.prepare("DELETE FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ?").bind(body.id, userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        // ---------- Budgets ----------
        if (body.action === 'get_settings') {
          if (!userId) return new Response(JSON.stringify({ status: "error", message: "Not signed in." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          const row = await env.DB.prepare("SELECT Settings FROM User_Settings WHERE User_ID = ?").bind(userId).first();
          let settings = {};
          try { settings = row ? JSON.parse(row.Settings) : {}; } catch (e) { settings = {}; }
          return new Response(JSON.stringify({ status: "success", settings }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'save_settings') {
          // Remembers screen preferences (view, group order, date range...) per account, on any device.
          // Only plain string values under short keys are kept, and the whole blob stays small.
          const clean = {};
          if (body.settings && typeof body.settings === 'object') {
            for (const [k, v] of Object.entries(body.settings)) {
              if (/^fin[A-Za-z0-9]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 8000) clean[k] = v;
            }
          }
          const json = JSON.stringify(clean);
          if (!userId || json.length > 30000) {
            return new Response(JSON.stringify({ status: "error", message: "Settings could not be saved." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          await env.DB.prepare("INSERT INTO User_Settings (User_ID, Settings, Updated_At) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(User_ID) DO UPDATE SET Settings = excluded.Settings, Updated_At = CURRENT_TIMESTAMP").bind(userId, json).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'get_budgets') {
          try {
            const { results } = await env.DB.prepare("SELECT * FROM Budgets WHERE User_ID = ? ORDER BY Main_Group ASC").bind(userId).all();
            return new Response(JSON.stringify({ status: "success", budgets: results }), { headers: { "content-type": "application/json", ...corsHeaders } });
          } catch (e) {
            return new Response(JSON.stringify({ status: "error", message: "Could not prepare the budgets table. Check the Worker's D1 database binding." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
        }

        if (body.action === 'save_budget') {
          const group = body.group && String(body.group).trim();
          const limit = Number(body.limit);
          if (!group) return new Response(JSON.stringify({ status: "error", message: "Main group is required." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          if (!Number.isFinite(limit) || limit <= 0) return new Response(JSON.stringify({ status: "error", message: "Limit must be greater than zero." }), { headers: { "content-type": "application/json", ...corsHeaders } });

          const { results: existing } = await env.DB.prepare("SELECT Budget_ID FROM Budgets WHERE User_ID = ? AND LOWER(Main_Group) = LOWER(?)").bind(userId, group).all();
          if (existing.length) {
            await env.DB.prepare("UPDATE Budgets SET Monthly_Limit = ? WHERE Budget_ID = ? AND User_ID = ?").bind(limit, existing[0].Budget_ID, userId).run();
            return new Response(JSON.stringify({ status: "success", id: existing[0].Budget_ID }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          const budgetId = crypto.randomUUID();
          await env.DB.prepare("INSERT INTO Budgets (Budget_ID, User_ID, Main_Group, Monthly_Limit) VALUES (?, ?, ?, ?)").bind(budgetId, userId, group, limit).run();
          return new Response(JSON.stringify({ status: "success", id: budgetId }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'delete_budget') {
          await env.DB.prepare("DELETE FROM Budgets WHERE Budget_ID = ? AND User_ID = ?").bind(body.id, userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        // ---------- Circle (friends, by request and acceptance) ----------
        if (CIRCLE_ACTIONS.has(body.action)) {
          return new Response(JSON.stringify(await handleCircle(env, body, userId)), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        // ---------- Group spends (shared ledger with a payer per item, settled by netting) ----------
        if (GROUP_ACTIONS.has(body.action)) {
          return new Response(JSON.stringify(await handleGroups(env, body, userId)), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        // ---------- Lotto (results + bets) ----------
        if (LOTTO_ACTIONS.has(body.action)) {
          return new Response(JSON.stringify(await handleLotto(env, body, userId)), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        // ---------- Balance sheet (loans owed, credit given) ----------
        const balErr = (message) => new Response(JSON.stringify({ status: "error", message }), { headers: { "content-type": "application/json", ...corsHeaders } });
        const balOk = (o = {}) => new Response(JSON.stringify({ status: "success", ...o }), { headers: { "content-type": "application/json", ...corsHeaders } });
        const ISO = /^\d{4}-\d{2}-\d{2}$/;

        if (body.action === 'get_balance') {
          const { results: items } = await env.DB.prepare("SELECT * FROM Balance_Items WHERE User_ID = ? ORDER BY Start_Date DESC").bind(userId).all();
          const { results: payments } = await env.DB.prepare("SELECT * FROM Balance_Payments WHERE User_ID = ? ORDER BY Date DESC, Created_At DESC").bind(userId).all();
          return balOk({ items, payments });
        }

        if (body.action === 'save_balance_item') {
          const i = body.item || {};
          const party = String(i.party || '').trim();
          const principal = Number(i.principal);
          if (i.kind !== 'Loan' && i.kind !== 'Receivable') return balErr('Choose loan or credit given.');
          if (!party) return balErr('Name of the person or lender is required.');
          if (!Number.isFinite(principal) || principal <= 0) return balErr('Amount must be greater than zero.');
          if (!ISO.test(i.startDate || '')) return balErr('Date is required.');
          if (i.dueDate && (!ISO.test(i.dueDate) || i.dueDate < i.startDate)) return balErr('Due date cannot be before the start date.');
          const note = String(i.note || '').trim().slice(0, 300) || null;
          let txId = null;
          if (i.txId) {
            const tx = await env.DB.prepare("SELECT Transaction_ID, Type FROM Finance_Transactions WHERE Transaction_ID = ? AND User_ID = ?").bind(i.txId, userId).first();
            if (!tx || tx.Type !== 'Expense') return balErr('That expense was not found.');
            if (i.kind !== 'Loan') return balErr('Only a loan you owe can be linked to an expense.');
            const taken = await env.DB.prepare("SELECT Item_ID FROM Balance_Items WHERE Tx_ID = ? AND User_ID = ? AND Item_ID != ?").bind(i.txId, userId, i.id || '').first();
            if (taken) return balErr('That expense is already linked to another entry.');
            txId = i.txId;
          }
          if (i.id) {
            const paid = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN Kind = 'Add' THEN -Amount ELSE Amount END),0) AS t FROM Balance_Payments WHERE Item_ID = ? AND User_ID = ?").bind(i.id, userId).first();
            if (principal < (paid?.t || 0)) return balErr('Amount cannot be less than what is already paid.');
            await env.DB.prepare("UPDATE Balance_Items SET Kind = ?, Party = ?, Principal = ?, Start_Date = ?, Due_Date = ?, Note = ?, Tx_ID = ? WHERE Item_ID = ? AND User_ID = ?")
              .bind(i.kind, party, principal, i.startDate, i.dueDate || null, note, txId, i.id, userId).run();
            return balOk({ id: i.id });
          }
          const id = crypto.randomUUID();
          await env.DB.prepare("INSERT INTO Balance_Items (Item_ID, User_ID, Kind, Party, Principal, Start_Date, Due_Date, Note, Tx_ID) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(id, userId, i.kind, party, principal, i.startDate, i.dueDate || null, note, txId).run();
          return balOk({ id });
        }

        if (body.action === 'delete_balance_item') {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM Balance_Payments WHERE Item_ID = ? AND User_ID = ?").bind(body.id, userId),
            env.DB.prepare("DELETE FROM Balance_Items WHERE Item_ID = ? AND User_ID = ?").bind(body.id, userId)
          ]);
          return balOk();
        }

        if (body.action === 'add_balance_payment') {
          const amount = Number(body.amount);
          const item = await env.DB.prepare("SELECT * FROM Balance_Items WHERE Item_ID = ? AND User_ID = ?").bind(body.itemId, userId).first();
          if (!item) return balErr('That entry no longer exists.');
          if (!Number.isFinite(amount) || amount <= 0) return balErr('Amount must be greater than zero.');
          if (!ISO.test(body.date || '')) return balErr('Date is required.');
          const paid = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN Kind = 'Add' THEN -Amount ELSE Amount END),0) AS t FROM Balance_Payments WHERE Item_ID = ? AND User_ID = ?").bind(body.itemId, userId).first();
          const remaining = Math.round((item.Principal - (paid?.t || 0)) * 100) / 100;
          const isAdd = body.kind === 'Add';
          if (!isAdd && amount > remaining + 0.005) return balErr(`Only ${remaining.toFixed(2)} is left to settle.`);
          const id = crypto.randomUUID();
          await env.DB.prepare("INSERT INTO Balance_Payments (Payment_ID, Item_ID, User_ID, Date, Amount, Note, Kind) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(id, body.itemId, userId, body.date, amount, String(body.note || '').trim().slice(0, 200) || null, isAdd ? 'Add' : null).run();
          return balOk({ id });
        }

        if (body.action === 'delete_balance_payment') {
          const row = await env.DB.prepare("SELECT p.Kind, p.Amount, p.Item_ID, b.Principal FROM Balance_Payments p JOIN Balance_Items b ON b.Item_ID = p.Item_ID WHERE p.Payment_ID = ? AND p.User_ID = ?").bind(body.id, userId).first();
          if (row && row.Kind === 'Add') {
            const net = await env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN Kind = 'Add' THEN -Amount ELSE Amount END),0) AS t FROM Balance_Payments WHERE Item_ID = ? AND User_ID = ?").bind(row.Item_ID, userId).first();
            // net = paid - added; removing an addition raises net by its amount, which must not exceed the principal
            if ((net?.t || 0) + Number(row.Amount) > Number(row.Principal) + 0.005) return balErr('Payments already made cover this amount. Remove a payment first.');
          }
          await env.DB.prepare("DELETE FROM Balance_Payments WHERE Payment_ID = ? AND User_ID = ?").bind(body.id, userId).run();
          return balOk();
        }

        // ---------- Web Push (subscribe / unsubscribe / test) ----------
        if (body.action === 'get_push_key') {
          const v = await getVapid(env);
          return new Response(JSON.stringify({ status: "success", key: v.pub }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'save_push_subscription') {
          const s = body.subscription || {};
          const k = s.keys || {};
          if (!/^https:\/\//.test(String(s.endpoint || '')) || !k.p256dh || !k.auth) {
            return new Response(JSON.stringify({ status: "error", message: "Invalid subscription." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          await env.DB.prepare(
            "INSERT INTO Push_Subscriptions (Endpoint, User_ID, P256dh, Auth) VALUES (?, ?, ?, ?) ON CONFLICT(Endpoint) DO UPDATE SET User_ID = excluded.User_ID, P256dh = excluded.P256dh, Auth = excluded.Auth"
          ).bind(s.endpoint, userId, k.p256dh, k.auth).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'remove_push_subscription') {
          await env.DB.prepare("DELETE FROM Push_Subscriptions WHERE Endpoint = ? AND User_ID = ?").bind(String(body.endpoint || ''), userId).run();
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        if (body.action === 'push_test') {
          const sub = await env.DB.prepare("SELECT * FROM Push_Subscriptions WHERE Endpoint = ? AND User_ID = ?").bind(String(body.endpoint || ''), userId).first();
          if (!sub) return new Response(JSON.stringify({ status: "error", message: "This device is not subscribed yet." }), { headers: { "content-type": "application/json", ...corsHeaders } });
          await env.DB.prepare("UPDATE Push_Subscriptions SET Test_Pending = 1 WHERE Endpoint = ?").bind(sub.Endpoint).run();
          const status = await sendEmptyPush(env, await getVapid(env), sub);
          if (status < 200 || status >= 300) {
            return new Response(JSON.stringify({ status: "error", message: status === 404 || status === 410 ? "This device's subscription expired. Turn notifications off and on again." : `Push service refused the test (${status || 'no connection'}).` }), { headers: { "content-type": "application/json", ...corsHeaders } });
          }
          return new Response(JSON.stringify({ status: "success" }), { headers: { "content-type": "application/json", ...corsHeaders } });
        }

        return new Response(JSON.stringify({ status: "error", message: "Unknown action" }), { headers: { "content-type": "application/json", ...corsHeaders } });

      } catch (error) {
        return new Response(JSON.stringify({ status: "error", message: error.message }), { 
          status: 500, headers: { "content-type": "application/json", ...corsHeaders } 
        });
      } 
    }

    return new Response(JSON.stringify({ error: "Endpoint not found" }), { 
      status: 404, headers: { "content-type": "application/json", ...corsHeaders } 
    });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendScheduledPushes(env).catch((e) => console.error('scheduled push failed', e)));
    ctx.waitUntil(lottoCron(env).catch((e) => console.error('lotto fetch failed', e)));
  },
};
