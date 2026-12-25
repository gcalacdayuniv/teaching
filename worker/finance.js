import { ISO_DATE } from './http.js';
import { NECESSITY_VALUES, REGULARITY_VALUES, ensureBalanceSchema, pickTag } from './schema.js';
import { recurringDate } from './recurring.js';
import { prepareSplits, ensureCircleSchema } from './circle.js';

export async function handleFinance({ env, body, userId, reply }) {

  // ---------- Balance sheet (loans owed, credit given) ----------
  const balErr = (message) => reply({ status: "error", message });
  const balOk = (o = {}) => reply({ status: "success", ...o });
  const ISO = /^\d{4}-\d{2}-\d{2}$/;


  if (body.action === 'create_project') {
    const projectId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO Projects (Project_ID, User_ID, Name) VALUES (?, ?, ?)")
      .bind(projectId, userId, body.name).run();
    return reply({ status: "success", projectId });
  }

  if (body.action === 'set_project_excluded') {
    await env.DB.prepare("UPDATE Projects SET Exclude_From_Total = ? WHERE Project_ID = ? AND User_ID = ?")
      .bind(body.excluded ? 1 : 0, body.projectId, userId).run();
    return reply({ status: "success" });
  }

  if (body.action === 'get_projects') {
    let projects = [];
    try {
      const { results } = await env.DB.prepare("SELECT * FROM Projects WHERE User_ID = ? ORDER BY Created_At DESC").bind(userId).all();
      projects = results;
    } catch(e) { }
    return reply({ status: "success", projects });
  }

  if (body.action === 'get_project_ledger') {
    let transactions = [];
    try {
      const { results } = await env.DB.prepare("SELECT * FROM Finance_Transactions WHERE Project_ID = ? AND User_ID = ? ORDER BY Date DESC").bind(body.projectId, userId).all();
      transactions = results;
    } catch(e) { }
    return reply({ status: "success", transactions });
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
    
    return reply({ status: "success", transactions, teachingHours });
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
        if (sp.error) return reply({ status: "error", message: sp.error });
        splitStatements.push(...sp.statements);
      }
    }
    for (const r of body.records) {
      if (!r.id && r.owe) {
        if (r.type !== 'Expense') return reply({ status: "error", message: "Only an expense can be marked as something you owe." });
        if (!String(r.owe.party || '').trim()) return reply({ status: "error", message: "Enter who you owe for the expense marked 'I owe this'." });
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
    return reply({ status: "success", count: batchList.length, createdIds });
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
    return reply({ status: "success" });
  }

  // Delete many records at once (same loan handling as a single delete)
  if (body.action === 'delete_finance_records') {
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))].filter(Boolean) : [];
    if (!ids.length) return reply({ status: "error", message: "Nothing selected." });
    if (ids.length > 500) return reply({ status: "error", message: "Select up to 500 records at a time." });
    try { await ensureBalanceSchema(env); } catch (e) { console.error('balance schema failed', e); }
    for (let i = 0; i < ids.length; i += 40) {
      const part = ids.slice(i, i + 40), st = [];
      for (const id of part) {
        st.push(env.DB.prepare("DELETE FROM Balance_Items WHERE Tx_ID = ? AND User_ID = ? AND NOT EXISTS (SELECT 1 FROM Balance_Payments p WHERE p.Item_ID = Balance_Items.Item_ID)").bind(id, userId));
        st.push(env.DB.prepare("UPDATE Balance_Items SET Tx_ID = NULL WHERE Tx_ID = ? AND User_ID = ?").bind(id, userId));
        st.push(env.DB.prepare("DELETE FROM Finance_Transactions WHERE Transaction_ID = ? AND User_ID = ?").bind(id, userId));
      }
      await env.DB.batch(st);
    }
    return reply({ status: "success", count: ids.length });
  }

  // Delete a whole project: with its records, or keep the records and just remove the project
  if (body.action === 'delete_project') {
    const pid = String(body.projectId || '');
    const proj = await env.DB.prepare("SELECT Project_ID FROM Projects WHERE Project_ID = ? AND User_ID = ?").bind(pid, userId).first();
    if (!proj) return reply({ status: "error", message: "Project not found." });
    let count = 0;
    try { await ensureBalanceSchema(env); } catch (e) { console.error('balance schema failed', e); }
    const st = [];
    if (!body.keepRecords) {
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM Finance_Transactions WHERE Project_ID = ? AND User_ID = ?").bind(pid, userId).first();
      count = c ? c.n : 0;
      const inProject = "(SELECT Transaction_ID FROM Finance_Transactions WHERE Project_ID = ? AND User_ID = ?)";
      st.push(env.DB.prepare(`DELETE FROM Balance_Items WHERE User_ID = ? AND Tx_ID IN ${inProject} AND NOT EXISTS (SELECT 1 FROM Balance_Payments p WHERE p.Item_ID = Balance_Items.Item_ID)`).bind(userId, pid, userId));
      st.push(env.DB.prepare(`UPDATE Balance_Items SET Tx_ID = NULL WHERE User_ID = ? AND Tx_ID IN ${inProject}`).bind(userId, pid, userId));
      st.push(env.DB.prepare("DELETE FROM Finance_Transactions WHERE Project_ID = ? AND User_ID = ?").bind(pid, userId));
    } else {
      st.push(env.DB.prepare("UPDATE Finance_Transactions SET Project_ID = NULL WHERE Project_ID = ? AND User_ID = ?").bind(pid, userId));
    }
    // Recurring rules that pointed at the project keep running, just without it
    st.push(env.DB.prepare("UPDATE Recurring_Transactions SET Project_ID = NULL WHERE Project_ID = ? AND User_ID = ?").bind(pid, userId));
    st.push(env.DB.prepare("DELETE FROM Projects WHERE Project_ID = ? AND User_ID = ?").bind(pid, userId));
    await env.DB.batch(st);
    return reply({ status: "success", deleted: count, kept: !!body.keepRecords });
  }

  // ---------- Budgets ----------
  if (body.action === 'get_settings') {
    if (!userId) return reply({ status: "error", message: "Not signed in." });
    const row = await env.DB.prepare("SELECT Settings FROM User_Settings WHERE User_ID = ?").bind(userId).first();
    let settings = {};
    try { settings = row ? JSON.parse(row.Settings) : {}; } catch (e) { settings = {}; }
    return reply({ status: "success", settings });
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
      return reply({ status: "error", message: "Settings could not be saved." });
    }
    await env.DB.prepare("INSERT INTO User_Settings (User_ID, Settings, Updated_At) VALUES (?, ?, CURRENT_TIMESTAMP) ON CONFLICT(User_ID) DO UPDATE SET Settings = excluded.Settings, Updated_At = CURRENT_TIMESTAMP").bind(userId, json).run();
    return reply({ status: "success" });
  }

  if (body.action === 'get_budgets') {
    try {
      const { results } = await env.DB.prepare("SELECT * FROM Budgets WHERE User_ID = ? ORDER BY Main_Group ASC").bind(userId).all();
      return reply({ status: "success", budgets: results });
    } catch (e) {
      return reply({ status: "error", message: "Could not prepare the budgets table. Check the Worker's D1 database binding." });
    }
  }

  if (body.action === 'save_budget') {
    const group = body.group && String(body.group).trim();
    const limit = Number(body.limit);
    if (!group) return reply({ status: "error", message: "Main group is required." });
    if (!Number.isFinite(limit) || limit <= 0) return reply({ status: "error", message: "Limit must be greater than zero." });

    const { results: existing } = await env.DB.prepare("SELECT Budget_ID FROM Budgets WHERE User_ID = ? AND LOWER(Main_Group) = LOWER(?)").bind(userId, group).all();
    if (existing.length) {
      await env.DB.prepare("UPDATE Budgets SET Monthly_Limit = ? WHERE Budget_ID = ? AND User_ID = ?").bind(limit, existing[0].Budget_ID, userId).run();
      return reply({ status: "success", id: existing[0].Budget_ID });
    }
    const budgetId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO Budgets (Budget_ID, User_ID, Main_Group, Monthly_Limit) VALUES (?, ?, ?, ?)").bind(budgetId, userId, group, limit).run();
    return reply({ status: "success", id: budgetId });
  }

  if (body.action === 'delete_budget') {
    await env.DB.prepare("DELETE FROM Budgets WHERE Budget_ID = ? AND User_ID = ?").bind(body.id, userId).run();
    return reply({ status: "success" });
  }

  // ---------- Savings goals ----------
  if (body.action === 'get_goals') {
    const { results } = await env.DB.prepare("SELECT * FROM Savings_Goals WHERE User_ID = ? ORDER BY Created_At ASC").bind(userId).all();
    return reply({ status: "success", goals: results });
  }

  if (body.action === 'save_goal') {
    const name = String(body.name || '').trim().slice(0, 80);
    const target = Number(body.target);
    const due = body.due ? String(body.due) : null;
    if (!name) return reply({ status: "error", message: "Give the goal a name." });
    if (!Number.isFinite(target) || target <= 0) return reply({ status: "error", message: "Target must be greater than zero." });
    if (due && !ISO_DATE.test(due)) return reply({ status: "error", message: "Due date is not valid." });
    if (body.id) {
      await env.DB.prepare("UPDATE Savings_Goals SET Name = ?, Target = ?, Due_Date = ? WHERE Goal_ID = ? AND User_ID = ?").bind(name, target, due, body.id, userId).run();
      return reply({ status: "success", id: body.id });
    }
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO Savings_Goals (Goal_ID, User_ID, Name, Target, Saved, Due_Date) VALUES (?, ?, ?, ?, 0, ?)").bind(id, userId, name, target, due).run();
    return reply({ status: "success", id });
  }

  if (body.action === 'add_to_goal') {
    // amount > 0 adds savings, amount < 0 takes money out; the saved total never goes below zero
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount === 0) return reply({ status: "error", message: "Enter an amount." });
    const g = await env.DB.prepare("SELECT Saved FROM Savings_Goals WHERE Goal_ID = ? AND User_ID = ?").bind(body.id, userId).first();
    if (!g) return reply({ status: "error", message: "Goal not found." });
    const saved = Math.max(0, Math.round((Number(g.Saved) + amount) * 100) / 100);
    await env.DB.prepare("UPDATE Savings_Goals SET Saved = ? WHERE Goal_ID = ? AND User_ID = ?").bind(saved, body.id, userId).run();
    return reply({ status: "success", saved });
  }

  if (body.action === 'delete_goal') {
    await env.DB.prepare("DELETE FROM Savings_Goals WHERE Goal_ID = ? AND User_ID = ?").bind(body.id, userId).run();
    return reply({ status: "success" });
  }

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
    // Optional installments: N monthly payments, the first on firstDue. The entry's due date becomes the last one.
    let instCount = null, instFirst = null, dueDate = i.dueDate || null;
    if (i.installments) {
      instCount = Number(i.installments);
      if (!Number.isInteger(instCount) || instCount < 2 || instCount > 360) return balErr('Installments must be a whole number from 2 to 360.');
      if (!ISO.test(i.firstDue || '') || i.firstDue < i.startDate) return balErr('First installment date cannot be before the start date.');
      instFirst = i.firstDue;
      dueDate = recurringDate(instFirst, 'monthly', instCount - 1);
    }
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
      await env.DB.prepare("UPDATE Balance_Items SET Kind = ?, Party = ?, Principal = ?, Start_Date = ?, Due_Date = ?, Note = ?, Tx_ID = ?, Inst_Count = ?, Inst_First = ? WHERE Item_ID = ? AND User_ID = ?")
        .bind(i.kind, party, principal, i.startDate, dueDate, note, txId, instCount, instFirst, i.id, userId).run();
      return balOk({ id: i.id });
    }
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO Balance_Items (Item_ID, User_ID, Kind, Party, Principal, Start_Date, Due_Date, Note, Tx_ID, Inst_Count, Inst_First) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, userId, i.kind, party, principal, i.startDate, dueDate, note, txId, instCount, instFirst).run();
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

  return null;
}
