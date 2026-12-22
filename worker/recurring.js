import { ISO_DATE } from './http.js';

export const RECURRING_FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];

// Today's date (YYYY-MM-DD) in Asia/Manila (UTC+8), matching the app's ledger filters.
export function manilaToday() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// The n-th occurrence (0-based) of a schedule, always computed from the start date
// so month-end days never drift (e.g. the 31st becomes the 28th/30th, then back to the 31st).
export function recurringDate(start, frequency, n) {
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
export async function handleRecurring({ env, body, userId, reply }) {

  // ---------- Recurring transactions ----------
  if (body.action === 'get_recurring') {
    try {
      const { results } = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE User_ID = ? ORDER BY Created_At DESC").bind(userId).all();
      return reply({ status: "success", rules: results });
    } catch (e) {
      return reply({ status: "error", message: "Could not prepare the recurring-transactions tables. Check the Worker's D1 database binding." });
    }
  }

  if (body.action === 'save_recurring') {
    const r = body.rule || {};
    const fail = (message) => reply({ status: "error", message });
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
      return reply({ status: "success", id: r.id });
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
    return reply({ status: "success", id: recurringId });
  }

  if (body.action === 'post_recurring_now') {
    // Confirm the rule's next occurrence: booked on its due date, or today when posted early. It keeps the scheduled date as its
    // Recurring_Date, so the unique index stops it being booked again when that date arrives.
    const r = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ? AND Is_Active = 1").bind(body.id, userId).first();
    if (!r || !r.Next_Due) {
      return reply({ status: "error", message: "Nothing left to post for this rule." });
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
    return reply({ status: "success", createdId: id, nextDue: finished ? null : nextDue });
  }

  if (body.action === 'skip_recurring') {
    // Skip the next occurrence (e.g. this month's bill): nothing is booked, the rule moves on.
    const r = await env.DB.prepare("SELECT * FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ? AND Is_Active = 1").bind(body.id, userId).first();
    if (!r || !r.Next_Due) {
      return reply({ status: "error", message: "Nothing left to skip for this rule." });
    }
    const nextN = (r.Occurrence_Count || 0) + 1;
    const nextDue = recurringDate(r.Start_Date, r.Frequency, nextN);
    const finished = r.End_Date && nextDue > r.End_Date;
    await env.DB.prepare("UPDATE Recurring_Transactions SET Occurrence_Count = ?, Next_Due = ? WHERE Recurring_ID = ? AND User_ID = ?").bind(nextN, finished ? null : nextDue, r.Recurring_ID, userId).run();
    return reply({ status: "success", nextDue: finished ? null : nextDue });
  }

  if (body.action === 'delete_recurring') {
    // Already-booked ledger entries are kept; only the rule is removed.
    await env.DB.prepare("DELETE FROM Recurring_Transactions WHERE Recurring_ID = ? AND User_ID = ?").bind(body.id, userId).run();
    return reply({ status: "success" });
  }

  return null;
}
