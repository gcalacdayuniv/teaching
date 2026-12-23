import {
  ensureTagsSchema, ensureBalanceSchema, ensureRecurringSchema, ensureBudgetsSchema,
  ensureImportedDbSchema, ensureGoalsSchema, ensureSettingsSchema, ensureResourcesSchema,
} from './schema.js';
import { ensureLottoSchema } from './lotto.js';

// Backup and restore of one person's own data. Shared data (circle, split groups) and the photo are not included.
// table name -> its id column
export const BACKUP_TABLES = {
  Teaching_Hours: 'Entry_ID',
  Resource_Links: 'Resource_ID',
  Projects: 'Project_ID',
  Finance_Transactions: 'Transaction_ID',
  Recurring_Transactions: 'Recurring_ID',
  Budgets: 'Budget_ID',
  Savings_Goals: 'Goal_ID',
  Balance_Items: 'Item_ID',
  Balance_Payments: 'Payment_ID',
  Lotto_Bets: 'Bet_ID',
  Imported_Databases: 'ID',
};
export const BACKUP_APP = 'my-finances-backup';
const MAX_ROWS = 20000;

async function ensureAll(env) {
  for (const f of [ensureTagsSchema, ensureBalanceSchema, ensureRecurringSchema, ensureBudgetsSchema, ensureImportedDbSchema, ensureGoalsSchema, ensureSettingsSchema, ensureResourcesSchema, ensureLottoSchema]) {
    try { await f(env); } catch (e) { console.error('backup schema', e); }
  }
}

const cleanSettings = (s) => {
  const out = {};
  if (s && typeof s === 'object') {
    for (const [k, v] of Object.entries(s)) {
      if (/^fin[A-Za-z0-9]{1,40}$/.test(k) && typeof v === 'string' && v.length <= 8000) out[k] = v;
    }
  }
  return out;
};

export async function handleBackup({ env, body, userId, reply }) {
  if (body.action === 'export_backup') {
    await ensureAll(env);
    const tables = {};
    for (const t of Object.keys(BACKUP_TABLES)) {
      try {
        const { results } = await env.DB.prepare(`SELECT * FROM ${t} WHERE User_ID = ?`).bind(userId).all();
        tables[t] = results || [];
      } catch (e) { tables[t] = []; }
    }
    let settings = {};
    try {
      const row = await env.DB.prepare("SELECT Settings FROM User_Settings WHERE User_ID = ?").bind(userId).first();
      settings = cleanSettings(row ? JSON.parse(row.Settings) : {});
    } catch (e) { settings = {}; }
    return reply({ status: "success", backup: { app: BACKUP_APP, version: 1, createdAt: new Date().toISOString(), tables, settings } });
  }

  if (body.action === 'import_backup') {
    const b = body.backup;
    if (!b || b.app !== BACKUP_APP || b.version !== 1 || !b.tables || typeof b.tables !== 'object') {
      return reply({ status: "error", message: "This is not a My Finances backup file." });
    }
    let total = 0;
    for (const t of Object.keys(BACKUP_TABLES)) {
      const rows = b.tables[t];
      if (rows !== undefined && !Array.isArray(rows)) return reply({ status: "error", message: "The backup file is damaged." });
      total += (rows || []).length;
    }
    if (total > MAX_ROWS) return reply({ status: "error", message: "The backup is too large to restore at once." });

    await ensureAll(env);
    const counts = {};
    for (const [t, idCol] of Object.entries(BACKUP_TABLES)) {
      const rows = b.tables[t] || [];
      counts[t] = 0;
      if (!rows.length) continue;
      let cols;
      try {
        const info = await env.DB.prepare(`PRAGMA table_info(${t})`).all();
        cols = (info.results || []).map((c) => c.name);
      } catch (e) { continue; }
      if (!cols.includes(idCol) || !cols.includes('User_ID')) continue;
      for (let i = 0; i < rows.length; i += 25) {
        const stmts = [];
        for (const row of rows.slice(i, i + 25)) {
          if (!row || typeof row !== 'object' || row[idCol] == null) continue;
          const keys = Object.keys(row).filter((k) => cols.includes(k) && k !== 'User_ID');
          const vals = keys.map((k) => { const v = row[k]; return v == null || ['string', 'number'].includes(typeof v) ? v : String(v); });
          stmts.push(env.DB.prepare(`DELETE FROM ${t} WHERE ${idCol} = ? AND User_ID = ?`).bind(row[idCol], userId));
          stmts.push(env.DB.prepare(`INSERT OR IGNORE INTO ${t} (User_ID, ${keys.map((k) => `"${k}"`).join(', ')}) VALUES (?${keys.map(() => ', ?').join('')})`).bind(userId, ...vals));
          counts[t]++;
        }
        if (stmts.length) await env.DB.batch(stmts);
      }
    }

    const incoming = cleanSettings(b.settings);
    if (Object.keys(incoming).length) {
      const row = await env.DB.prepare("SELECT Settings FROM User_Settings WHERE User_ID = ?").bind(userId).first();
      let cur = {};
      try { cur = cleanSettings(row ? JSON.parse(row.Settings) : {}); } catch (e) { cur = {}; }
      const json = JSON.stringify({ ...cur, ...incoming });
      if (json.length <= 30000) {
        await env.DB.prepare("INSERT INTO User_Settings (User_ID, Settings, Updated_At) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(User_ID) DO UPDATE SET Settings = excluded.Settings, Updated_At = CURRENT_TIMESTAMP").bind(userId, json).run();
      }
    }
    return reply({ status: "success", counts });
  }
  return null;
}
