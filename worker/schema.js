import { once } from './http.js';

export const ensureRecurringSchema = once(async (env) => {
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
export const ensureTagsSchema = once(async (env) => {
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
export const ensureBalanceSchema = once(async (env) => {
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
  // Optional installment plan: Inst_Count payments, monthly, the first on Inst_First (Due_Date holds the last one)
  const { results: bc } = await env.DB.prepare("PRAGMA table_info(Balance_Items)").all();
  for (const [col, type] of [['Inst_Count', 'INTEGER'], ['Inst_First', 'TEXT']]) {
    if ((bc || []).some((c) => c.name === col)) continue;
    try { await env.DB.prepare(`ALTER TABLE Balance_Items ADD COLUMN ${col} ${type}`).run(); }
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
export const ensureImportedDbSchema = once(async (env) => {
  for (const [col, type] of [['Default_Regularity', 'TEXT'], ['Default_Necessity', 'TEXT'], ['Default_Exclude', 'INTEGER DEFAULT 0'], ['Default_Main_Group', 'TEXT'], ['Default_Sub_Group', 'TEXT']]) {
    try {
      await env.DB.prepare(`ALTER TABLE Imported_Databases ADD COLUMN ${col} ${type}`).run();
    } catch (e) {
      if (!/duplicate column|no such table/i.test(String(e && e.message))) throw e;
    }
  }
});

export const cleanLabel = (v) => String(v == null ? '' : v).trim().slice(0, 80);
export const REGULARITY_VALUES = ['Fixed', 'Regular', 'Occasional', 'One-time'];
export const NECESSITY_VALUES = ['Need', 'Want', 'Savings'];
export const pickTag = (v, list) => list.find((x) => x.toLowerCase() === String(v || '').trim().toLowerCase()) || null;

export const ensureBudgetsSchema = once(async (env) => {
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

export const ensureGoalsSchema = once(async (env) => {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS Savings_Goals (
      Goal_ID TEXT PRIMARY KEY,
      User_ID TEXT NOT NULL,
      Name TEXT NOT NULL,
      Target REAL NOT NULL,
      Saved REAL NOT NULL DEFAULT 0,
      Due_Date TEXT,
      Created_At TEXT DEFAULT CURRENT_TIMESTAMP
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_goals_user ON Savings_Goals(User_ID)")
  ]);
});

export const ensureSettingsSchema = once(async (env) => {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS User_Settings (
    User_ID TEXT PRIMARY KEY,
    Settings TEXT NOT NULL,
    Updated_At TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();
});

// Avatar stays a small picture (it travels with every friend/group list); Avatar_Full is the sharp copy, only sent when someone opens the photo
export const ensureAvatarSchema = once(async (env) => {
  try {
    await env.DB.prepare("ALTER TABLE Users ADD COLUMN Avatar_Full TEXT").run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message))) throw e;
  }
});

export const ensureResourcesSchema = once(async (env) => {
  try {
    await env.DB.prepare("ALTER TABLE Resource_Links ADD COLUMN Is_Archived INTEGER DEFAULT 0").run();
  } catch (e) {
    if (!/duplicate column/i.test(String(e && e.message))) throw e;
  }
});

// Push subscriptions + VAPID key (see the Web Push section below).
export const ensurePushSchema = once(async (env) => {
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
export const SCHEMA_GUARDS = {
  update_avatar: ensureAvatarSchema,
  get_avatar_full: ensureAvatarSchema,
  get_finance_ledger: ensureTagsSchema,
  add_finance_records: ensureTagsSchema,
  get_projects: ensureTagsSchema,
  delete_finance_records: ensureTagsSchema,
  delete_project: async (env) => { await ensureTagsSchema(env); await ensureRecurringSchema(env); },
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
  get_goals: ensureGoalsSchema,
  save_goal: ensureGoalsSchema,
  add_to_goal: ensureGoalsSchema,
  delete_goal: ensureGoalsSchema,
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
