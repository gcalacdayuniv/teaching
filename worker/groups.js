// worker/groups.js - Group spends: a shared ledger for one occasion (trip, dinner, event).
// Members are circle friends or guests (name only). Each line item has a payer and the people who share it;
// the group nets everyone out (paid minus share) and settling files a Loan / Receivable on each real user's Balance sheet.

export const GROUP_ACTIONS = new Set(['get_groups', 'get_group', 'save_group', 'rename_group', 'remove_group_member', 'set_group_project', 'save_group_item', 'delete_group_item', 'settle_group', 'propose_group_action', 'respond_group_action', 'get_guests', 'save_guest', 'delete_guest', 'import_group_items']);

let schemaReady = null;
export function ensureGroupSchema(env) {
  if (!schemaReady) {
    schemaReady = env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Spends (Group_ID TEXT PRIMARY KEY, Owner TEXT NOT NULL, Name TEXT NOT NULL, Status TEXT NOT NULL DEFAULT 'open', Created_At TEXT DEFAULT CURRENT_TIMESTAMP)`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Members (Member_ID TEXT PRIMARY KEY, Group_ID TEXT NOT NULL, User_ID TEXT, Name TEXT NOT NULL)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_gm_group ON Group_Members(Group_ID)'),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_gm_user ON Group_Members(User_ID)'),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Items (Item_ID TEXT PRIMARY KEY, Group_ID TEXT NOT NULL, Title TEXT NOT NULL, Amount REAL NOT NULL, Date TEXT NOT NULL, Payer TEXT NOT NULL, Created_By TEXT, Created_At TEXT DEFAULT CURRENT_TIMESTAMP)`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_gi_group ON Group_Items(Group_ID)'),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Payers (Item_ID TEXT NOT NULL, Member_ID TEXT NOT NULL, Amount REAL NOT NULL, PRIMARY KEY (Item_ID, Member_ID))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Shares (Item_ID TEXT NOT NULL, Member_ID TEXT NOT NULL, Amount REAL NOT NULL, PRIMARY KEY (Item_ID, Member_ID))`)
      ,
      // Each person can call the same group by their own name; the project in their Finances follows it
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Names (Group_ID TEXT NOT NULL, User_ID TEXT NOT NULL, Name TEXT NOT NULL, Project_ID TEXT, Own_Project INTEGER DEFAULT 0, PRIMARY KEY (Group_ID, User_ID))`),
      // Deleting or reopening a group needs every member who has an account to agree
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Proposals (Group_ID TEXT PRIMARY KEY, Kind TEXT NOT NULL, Proposed_By TEXT NOT NULL, Created_At TEXT DEFAULT CURRENT_TIMESTAMP)`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Group_Approvals (Group_ID TEXT NOT NULL, User_ID TEXT NOT NULL, PRIMARY KEY (Group_ID, User_ID))`),
      // Each person's saved guest list: friends without an account, reusable across groups
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Guest_List (User_ID TEXT NOT NULL, Name TEXT NOT NULL, PRIMARY KEY (User_ID, Name))`)
    ]).then(async (r) => {
      for (const col of ['Main_Group', 'Sub_Group_1', 'Sub_Group_2', 'Sub_Group_3', 'Sub_Group_4', 'Sub_Group_5', 'Is_Transfer INTEGER DEFAULT 0']) {
        try { await env.DB.prepare(`ALTER TABLE Group_Items ADD COLUMN ${col.includes(' ') ? col : col + ' TEXT'}`).run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
      }
      try { await env.DB.prepare('ALTER TABLE Group_Names ADD COLUMN No_Project INTEGER DEFAULT 0').run(); } catch (e) { if (!/duplicate column/i.test(String(e && e.message))) throw e; }
      return r;
    }).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

const r2 = (n) => Math.round(n * 100) / 100;
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Pure: given members, items and shares, returns each member's paid / share / net and the fewest transfers that clear it.
export function reconcile(members, items, shares) {
  const bal = new Map(members.map((m) => [m.id, { id: m.id, paid: 0, owed: 0, net: 0 }]));
  for (const it of items) for (const py of it.payers || [{ memberId: it.payer, amount: it.amount }]) { const b = bal.get(py.memberId); if (b) b.paid += py.amount; }
  for (const s of shares) { const b = bal.get(s.memberId); if (b) b.owed += s.amount; }
  const rows = [...bal.values()].map((b) => ({ ...b, paid: r2(b.paid), owed: r2(b.owed), net: r2(b.paid - b.owed) }));
  const cr = rows.filter((r) => r.net > 0.004).map((r) => ({ id: r.id, left: r.net })).sort((a, b) => b.left - a.left);
  const db = rows.filter((r) => r.net < -0.004).map((r) => ({ id: r.id, left: -r.net })).sort((a, b) => b.left - a.left);
  const transfers = [];
  let i = 0, j = 0;
  while (i < db.length && j < cr.length) {
    const amt = r2(Math.min(db[i].left, cr[j].left));
    if (amt > 0) transfers.push({ from: db[i].id, to: cr[j].id, amount: amt });
    db[i].left = r2(db[i].left - amt); cr[j].left = r2(cr[j].left - amt);
    if (db[i].left <= 0.004) i++;
    if (cr[j].left <= 0.004) j++;
  }
  return { balances: rows, transfers };
}

// Equal split in cents; the leftover cents go to the first people so the shares always add up exactly.
export function equalShares(amount, ids) {
  const cents = Math.round(amount * 100), n = ids.length;
  const base = Math.floor(cents / n), extra = cents - base * n;
  return ids.map((id, k) => ({ memberId: id, amount: (base + (k < extra ? 1 : 0)) / 100 }));
}

async function isFriend(env, a, b) {
  const l = await env.DB.prepare("SELECT 1 as x FROM Circle_Links WHERE Status = 'accepted' AND ((Requester = ? AND Addressee = ?) OR (Requester = ? AND Addressee = ?))").bind(a, b, b, a).first();
  return !!l;
}

async function load(env, gid, userId) {
  const g = await env.DB.prepare('SELECT * FROM Group_Spends WHERE Group_ID = ?').bind(gid).first();
  if (!g) return null;
  const members = (await env.DB.prepare('SELECT Member_ID as id, User_ID as userId, Name as name FROM Group_Members WHERE Group_ID = ? ORDER BY rowid').bind(gid).all()).results.map((m) => ({ ...m, userId: m.userId ? String(m.userId) : null }));
  if (String(g.Owner) !== userId && !members.some((m) => m.userId === userId)) return null;
  const items = (await env.DB.prepare('SELECT Item_ID as id, Title as title, Amount as amount, Date as date, Payer as payer, Created_By as createdBy, COALESCE(Is_Transfer, 0) as transfer, Main_Group as mainGroup, Sub_Group_1 as s1, Sub_Group_2 as s2, Sub_Group_3 as s3, Sub_Group_4 as s4, Sub_Group_5 as s5 FROM Group_Items WHERE Group_ID = ? ORDER BY Date DESC, rowid DESC').bind(gid).all()).results;
  const shares = items.length ? (await env.DB.prepare(`SELECT Item_ID as itemId, Member_ID as memberId, Amount as amount FROM Group_Shares WHERE Item_ID IN (${items.map(() => '?').join(',')})`).bind(...items.map((i) => i.id)).all()).results : [];
  const pays = items.length ? (await env.DB.prepare(`SELECT Item_ID as itemId, Member_ID as memberId, Amount as amount FROM Group_Payers WHERE Item_ID IN (${items.map(() => '?').join(',')})`).bind(...items.map((i) => i.id)).all()).results : [];
  // Items saved before several payers were possible have one payer for the full amount
  items.forEach((i) => { const p = pays.filter((x) => x.itemId === i.id).map((x) => ({ memberId: x.memberId, amount: x.amount })); i.payers = p.length ? p : [{ memberId: i.payer, amount: i.amount }]; });
  const names = (await env.DB.prepare('SELECT User_ID as userId, Name as name, Project_ID as projectId, Own_Project as own, COALESCE(No_Project, 0) as noProject FROM Group_Names WHERE Group_ID = ?').bind(gid).all()).results.map((n) => ({ ...n, userId: String(n.userId) }));
  const proposal = await env.DB.prepare('SELECT Kind as kind, Proposed_By as by FROM Group_Proposals WHERE Group_ID = ?').bind(gid).first();
  const approvals = proposal ? (await env.DB.prepare('SELECT User_ID as u FROM Group_Approvals WHERE Group_ID = ?').bind(gid).all()).results.map((r) => String(r.u)) : [];
  return { g, members, items, shares, names, proposal: proposal ? { kind: proposal.kind, by: String(proposal.by) } : null, approvals };
}

const myName = (d, userId) => { const n = d.names.find((x) => x.userId === userId); return n ? n.name : d.g.Name; };
const accounts = (d) => [...new Set(d.members.map((m) => m.userId).filter(Boolean))];
const guestList = async (env, userId) => (await env.DB.prepare('SELECT Name as name FROM Guest_List WHERE User_ID = ? ORDER BY Name COLLATE NOCASE').bind(userId).all()).results.map((r) => r.name);
const clean = (v) => String(v || '').trim().slice(0, 80);

// The project for this group in one person's Finances: created on first use, renamed when they rename the group
async function ensureProject(env, d, userId) {
  const n = d.names.find((x) => x.userId === userId);
  if (n && n.projectId) return n.projectId;
  const name = myName(d, userId);
  const have = await env.DB.prepare('SELECT Project_ID as id FROM Projects WHERE User_ID = ? AND LOWER(Name) = LOWER(?)').bind(userId, name).first();
  const id = have ? have.id : 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const own = have ? 0 : 1;
  const st = [];
  if (!have) st.push(env.DB.prepare('INSERT INTO Projects (Project_ID, User_ID, Name) VALUES (?, ?, ?)').bind(id, userId, name));
  st.push(env.DB.prepare('INSERT INTO Group_Names (Group_ID, User_ID, Name, Project_ID, Own_Project) VALUES (?, ?, ?, ?, ?) ON CONFLICT(Group_ID, User_ID) DO UPDATE SET Project_ID = excluded.Project_ID, Own_Project = excluded.Own_Project').bind(d.g.Group_ID, userId, name, id, own));
  await env.DB.batch(st);
  if (n) { n.projectId = id; n.own = own; } else d.names.push({ userId, name, projectId: id, own });
  return id;
}

// Each member's share of an expense is booked in their own Finances as an Expense under their project for the group
async function financeStatements(env, d, item) {
  const out = [env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID LIKE ?').bind(`grp:${item.id}:%`)];
  const mine = d.shares.filter((s) => s.itemId === item.id);
  for (const m of d.members) {
    if (!m.userId) continue;
    const sh = mine.find((s) => s.memberId === m.id);
    if (!sh || !(sh.amount > 0)) continue;
    // A person can keep the group out of their projects: its shares then count as ordinary (non-project) expenses
    const nm = d.names.find((x) => x.userId === m.userId);
    const pid = nm && nm.noProject ? null : await ensureProject(env, d, m.userId);
    out.push(env.DB.prepare(`INSERT OR REPLACE INTO Finance_Transactions (Transaction_ID, User_ID, Date, Type, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Description, Amount, Project_ID, Attachment) VALUES (?, ?, ?, 'Expense', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`)
      .bind(`grp:${item.id}:${m.userId}`, m.userId, item.date, item.mainGroup || 'Shared expenses', item.s1 || null, item.s2 || null, item.s3 || null, item.s4 || null, item.s5 || null, item.title, sh.amount, pid));
  }
  return out;
}

// Removes a group for everyone: their booked shares, the settle-up entries and the group itself
function wipeStatements(env, d) {
  const gid = d.g.Group_ID, st = [];
  d.items.forEach((i) => st.push(env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID LIKE ?').bind(`grp:${i.id}:%`), env.DB.prepare('DELETE FROM Group_Shares WHERE Item_ID = ?').bind(i.id), env.DB.prepare('DELETE FROM Group_Payers WHERE Item_ID = ?').bind(i.id)));
  st.push(...settleWipe(env, gid));
  ['Group_Items', 'Group_Members', 'Group_Names', 'Group_Proposals', 'Group_Approvals', 'Group_Spends'].forEach((t) => st.push(env.DB.prepare(`DELETE FROM ${t} WHERE Group_ID = ?`).bind(gid)));
  return st;
}
function settleWipe(env, gid) {
  return [env.DB.prepare('DELETE FROM Balance_Payments WHERE Item_ID LIKE ?').bind(`gset:${gid}:%`), env.DB.prepare('DELETE FROM Balance_Items WHERE Item_ID LIKE ?').bind(`gset:${gid}:%`)];
}

function view(d, userId) {
  const rec = reconcile(d.members, d.items, d.shares);
  const me = d.members.find((m) => m.userId === userId);
  const total = r2(d.items.filter((i) => !i.transfer).reduce((s, i) => s + i.amount, 0));
  const acc = accounts(d);
  const pr = d.proposal ? {
    kind: d.proposal.kind, by: d.proposal.by === userId ? 'You' : ((d.members.find((m) => m.userId === d.proposal.by) || {}).name || 'Someone'),
    mine: d.proposal.by === userId, approved: d.approvals.length, needed: acc.length, needMe: acc.includes(userId) && !d.approvals.includes(userId)
  } : null;
  return {
    id: d.g.Group_ID, name: myName(d, userId), defaultName: d.g.Name, status: d.g.Status, isOwner: String(d.g.Owner) === userId, meId: me ? me.id : null,
    members: d.members, total, pending: pr, asProject: !((d.names.find((x) => x.userId === userId) || {}).noProject),
    items: d.items.map((i) => ({ ...i, shares: d.shares.filter((s) => s.itemId === i.id).map((s) => ({ memberId: s.memberId, amount: s.amount })), canEdit: d.g.Status === 'open' && (String(d.g.Owner) === userId || i.createdBy === userId) })),
    balances: rec.balances, transfers: rec.transfers,
    myNet: me ? (rec.balances.find((b) => b.id === me.id) || {}).net || 0 : 0
  };
}

// Runs a request everyone agreed to
async function execute(env, d) {
  if (d.proposal.kind === 'delete') { await env.DB.batch(wipeStatements(env, d)); return; }
  await env.DB.batch([
    env.DB.prepare("UPDATE Group_Spends SET Status = 'open' WHERE Group_ID = ?").bind(d.g.Group_ID),
    ...settleWipe(env, d.g.Group_ID),
    env.DB.prepare('DELETE FROM Group_Proposals WHERE Group_ID = ?').bind(d.g.Group_ID),
    env.DB.prepare('DELETE FROM Group_Approvals WHERE Group_ID = ?').bind(d.g.Group_ID)
  ]);
}

export async function handleGroups(env, body, userId) {
  const err = (message) => ({ status: 'error', message });
  if (!userId) return err('Not signed in.');
  userId = String(userId);
  await ensureGroupSchema(env);
  const a = body.action;

  if (a === 'get_groups') {
    const ids = (await env.DB.prepare('SELECT Group_ID as id FROM Group_Spends WHERE Owner = ? UNION SELECT Group_ID FROM Group_Members WHERE User_ID = ?').bind(userId, userId).all()).results.map((r) => r.id);
    const out = [];
    for (const id of ids.slice(0, 60)) {
      const d = await load(env, id, userId);
      if (!d) continue;
      const v = view(d, userId);
      const last = d.items.reduce((m, i) => (i.date > m ? i.date : m), '') || String(d.g.Created_At || '').slice(0, 10);
      out.push({ id: v.id, name: v.name, status: v.status, total: v.total, members: v.members.length, myNet: v.myNet, created: d.g.Created_At, lastDate: last, expenses: d.items.filter((i) => !i.transfer).length, pending: v.pending ? { kind: v.pending.kind, needMe: v.pending.needMe } : null });
    }
    // Newest activity first
    out.sort((x, y) => String(y.lastDate).localeCompare(String(x.lastDate)) || String(y.created).localeCompare(String(x.created)));
    return { status: 'success', groups: out, guests: await guestList(env, userId) };
  }

  if (a === 'get_guests') return { status: 'success', guests: await guestList(env, userId) };
  if (a === 'save_guest') {
    const n = clean(body.name).slice(0, 40);
    if (!n) return err('Give the guest a name.');
    await env.DB.prepare('INSERT OR IGNORE INTO Guest_List (User_ID, Name) VALUES (?, ?)').bind(userId, n).run();
    return { status: 'success', guests: await guestList(env, userId) };
  }
  if (a === 'delete_guest') {
    await env.DB.prepare('DELETE FROM Guest_List WHERE User_ID = ? AND Name = ?').bind(userId, clean(body.name)).run();
    return { status: 'success', guests: await guestList(env, userId) };
  }

  if (a === 'get_group') {
    const d = await load(env, String(body.id || ''), userId);
    return d ? { status: 'success', group: view(d, userId) } : err('Group not found.');
  }

  if (a === 'save_group') {
    const name = String(body.name || '').trim().slice(0, 80);
    let gid = String(body.id || ''), d = null;
    const st = [];
    if (gid) {
      d = await load(env, gid, userId);
      if (!d || String(d.g.Owner) !== userId) return err('Only the group creator can add people.');
      if (d.g.Status !== 'open') return err('This group is settled.');
    } else {
      if (!name) return err('Give the group a name.');
      gid = uid('g');
      st.push(env.DB.prepare('INSERT INTO Group_Spends (Group_ID, Owner, Name) VALUES (?, ?, ?)').bind(gid, userId, name));
      const o = await env.DB.prepare('SELECT Name as name, Username as username FROM Users WHERE User_ID = ?').bind(userId).first();
      st.push(env.DB.prepare('INSERT INTO Group_Members (Member_ID, Group_ID, User_ID, Name) VALUES (?, ?, ?, ?)').bind(uid('m'), gid, userId, (o && (o.name || o.username)) || 'Me'));
    }
    const have = new Set((d ? d.members : []).map((m) => m.userId).filter(Boolean));
    const haveNames = new Set((d ? d.members : []).filter((m) => !m.userId).map((m) => m.name.toLowerCase()));
    for (const m of (Array.isArray(body.members) ? body.members : []).slice(0, 30)) {
      if (m && m.userId) {
        const f = String(m.userId);
        if (have.has(f) || f === userId) continue;
        if (!(await isFriend(env, userId, f))) return err('You can only add people from your circle.');
        const u = await env.DB.prepare('SELECT Name as name, Username as username FROM Users WHERE User_ID = ?').bind(f).first();
        if (!u) continue;
        have.add(f);
        st.push(env.DB.prepare('INSERT INTO Group_Members (Member_ID, Group_ID, User_ID, Name) VALUES (?, ?, ?, ?)').bind(uid('m'), gid, f, u.name || u.username));
      } else if (m && String(m.name || '').trim()) {
        const n = String(m.name).trim().slice(0, 40);
        if (haveNames.has(n.toLowerCase())) continue;
        haveNames.add(n.toLowerCase());
        st.push(env.DB.prepare('INSERT OR IGNORE INTO Guest_List (User_ID, Name) VALUES (?, ?)').bind(userId, n));
        st.push(env.DB.prepare('INSERT INTO Group_Members (Member_ID, Group_ID, User_ID, Name) VALUES (?, ?, NULL, ?)').bind(uid('m'), gid, n));
      }
    }
    await env.DB.batch(st);
    return { status: 'success', id: gid };
  }

  // Choose whether this group's shares are filed under a project in the caller's own Finances, or as ordinary expenses
  if (a === 'set_group_project') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || !accounts(d).includes(userId)) return err('Group not found.');
    const asProject = body.asProject !== false && body.asProject !== 0;
    await env.DB.prepare('INSERT INTO Group_Names (Group_ID, User_ID, Name, No_Project) VALUES (?, ?, ?, ?) ON CONFLICT(Group_ID, User_ID) DO UPDATE SET No_Project = excluded.No_Project').bind(d.g.Group_ID, userId, myName(d, userId), asProject ? 0 : 1).run();
    const n = d.names.find((x) => x.userId === userId);
    if (n) n.noProject = asProject ? 0 : 1; else d.names.push({ userId, name: myName(d, userId), projectId: null, own: 0, noProject: asProject ? 0 : 1 });
    const pid = asProject ? await ensureProject(env, d, userId) : null;
    const st = d.items.filter((i) => !i.transfer).map((i) => env.DB.prepare('UPDATE Finance_Transactions SET Project_ID = ? WHERE Transaction_ID = ? AND User_ID = ?').bind(pid, `grp:${i.id}:${userId}`, userId));
    for (let k = 0; k < st.length; k += 50) await env.DB.batch(st.slice(k, k + 50));
    return { status: 'success', asProject };
  }

  if (a === 'rename_group') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || !accounts(d).includes(userId)) return err('Group not found.');
    const name = clean(body.name);
    if (!name) return err('Give the group a name.');
    const n = d.names.find((x) => x.userId === userId);
    const st = [env.DB.prepare('INSERT INTO Group_Names (Group_ID, User_ID, Name) VALUES (?, ?, ?) ON CONFLICT(Group_ID, User_ID) DO UPDATE SET Name = excluded.Name').bind(d.g.Group_ID, userId, name)];
    // The project in this person's Finances follows the name (only when the group created that project)
    if (n && n.projectId && n.own) st.push(env.DB.prepare('UPDATE Projects SET Name = ? WHERE Project_ID = ? AND User_ID = ?').bind(name, n.projectId, userId));
    await env.DB.batch(st);
    return { status: 'success' };
  }

  if (a === 'propose_group_action') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || !accounts(d).includes(userId)) return err('Group not found.');
    const kind = body.kind === 'reopen' ? 'reopen' : body.kind === 'delete' ? 'delete' : '';
    if (!kind) return err('Unknown request.');
    if (kind === 'reopen' && d.g.Status !== 'settled') return err('Only a settled group can be reopened.');
    if (d.proposal) return err('There is already a request waiting for everyone to answer.');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO Group_Proposals (Group_ID, Kind, Proposed_By) VALUES (?, ?, ?)').bind(d.g.Group_ID, kind, userId),
      env.DB.prepare('INSERT INTO Group_Approvals (Group_ID, User_ID) VALUES (?, ?)').bind(d.g.Group_ID, userId)
    ]);
    const d2 = await load(env, d.g.Group_ID, userId);
    if (d2.approvals.length >= accounts(d2).length) { await execute(env, d2); return { status: 'success', done: true }; }
    return { status: 'success', done: false };
  }

  if (a === 'respond_group_action') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || !accounts(d).includes(userId) || !d.proposal) return err('Nothing is waiting for you.');
    if (!body.approve) {
      await env.DB.batch([env.DB.prepare('DELETE FROM Group_Proposals WHERE Group_ID = ?').bind(d.g.Group_ID), env.DB.prepare('DELETE FROM Group_Approvals WHERE Group_ID = ?').bind(d.g.Group_ID)]);
      return { status: 'success', done: false };
    }
    await env.DB.prepare('INSERT OR IGNORE INTO Group_Approvals (Group_ID, User_ID) VALUES (?, ?)').bind(d.g.Group_ID, userId).run();
    const d2 = await load(env, d.g.Group_ID, userId);
    if (accounts(d2).every((u) => d2.approvals.includes(u))) { await execute(env, d2); return { status: 'success', done: true }; }
    return { status: 'success', done: false };
  }

  if (a === 'remove_group_member') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || String(d.g.Owner) !== userId) return err('Only the group creator can remove people.');
    if (d.g.Status !== 'open') return err('This group is settled.');
    const m = d.members.find((x) => x.id === body.memberId);
    if (!m || m.userId === userId) return err('That person cannot be removed.');
    if (d.items.some((i) => i.payers.some((p) => p.memberId === m.id)) || d.shares.some((s) => s.memberId === m.id)) return err('They are part of a line item. Remove or edit those items first.');
    await env.DB.prepare('DELETE FROM Group_Members WHERE Member_ID = ?').bind(m.id).run();
    return { status: 'success' };
  }

  if (a === 'save_group_item') {
    const d = await load(env, String(body.groupId || ''), userId);
    if (!d) return err('Group not found.');
    if (d.g.Status !== 'open') return err('This group is settled.');
    return saveItemCore(env, d, userId, body);
  }

  // Bulk add (CSV / Excel import): every row goes through the same checks as a single expense
  if (a === 'import_group_items') {
    const d = await load(env, String(body.groupId || ''), userId);
    if (!d) return err('Group not found.');
    if (d.g.Status !== 'open') return err('This group is settled.');
    const rows = Array.isArray(body.items) ? body.items : [];
    if (!rows.length) return err('Nothing to import.');
    if (rows.length > 150) return err('Import up to 150 expenses at a time.');
    let saved = 0; const failed = [];
    for (let i = 0; i < rows.length; i++) {
      const r = await saveItemCore(env, d, userId, { ...rows[i], id: '' });
      if (r.status === 'success') saved++; else failed.push({ index: i, message: r.message });
    }
    return { status: 'success', saved, failed };
  }

  if (a === 'delete_group_item') {
    const d = await load(env, String(body.groupId || ''), userId);
    if (!d) return err('Group not found.');
    if (d.g.Status !== 'open') return err('This group is settled.');
    const it = d.items.find((i) => i.id === body.id);
    if (!it) return err('Item not found.');
    if (String(d.g.Owner) !== userId && it.createdBy !== userId) return err('Only the organizer or whoever added it can delete this item.');
    await env.DB.batch([env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID LIKE ?').bind(`grp:${it.id}:%`), env.DB.prepare('DELETE FROM Group_Payers WHERE Item_ID = ?').bind(it.id), env.DB.prepare('DELETE FROM Group_Shares WHERE Item_ID = ?').bind(it.id), env.DB.prepare('DELETE FROM Group_Items WHERE Item_ID = ?').bind(it.id)]);
    return { status: 'success' };
  }

  if (a === 'settle_group') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || String(d.g.Owner) !== userId) return err('Only the group creator can settle the group.');
    if (d.g.Status !== 'open') return err('Already settled.');
    if (!d.items.length) return err('Add at least one item first.');
    const { transfers } = reconcile(d.members, d.items, d.shares);
    const by = new Map(d.members.map((m) => [m.id, m]));
    const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const note = ('Group: ' + d.g.Name).slice(0, 300);
    const st = [env.DB.prepare("UPDATE Group_Spends SET Status = 'settled' WHERE Group_ID = ?").bind(d.g.Group_ID)];
    transfers.forEach((t, n) => {
      const f = by.get(t.from), to = by.get(t.to);
      // The debtor owes the creditor: a Loan on the debtor's sheet, a Receivable on the creditor's (guests have no sheet)
      if (f.userId) st.push(env.DB.prepare("INSERT OR IGNORE INTO Balance_Items (Item_ID, User_ID, Kind, Party, Principal, Start_Date, Due_Date, Note) VALUES (?, ?, 'Loan', ?, ?, ?, NULL, ?)").bind(`gset:${d.g.Group_ID}:${n}:d`, f.userId, to.name, t.amount, day, note));
      if (to.userId) st.push(env.DB.prepare("INSERT OR IGNORE INTO Balance_Items (Item_ID, User_ID, Kind, Party, Principal, Start_Date, Due_Date, Note) VALUES (?, ?, 'Receivable', ?, ?, ?, NULL, ?)").bind(`gset:${d.g.Group_ID}:${n}:c`, to.userId, f.name, t.amount, day, note));
    });
    await env.DB.batch(st);
    return { status: 'success', transfers: transfers.length };
  }

  return err('Unknown action.');
}

async function saveItemCore(env, d, userId, body) {
  const err = (message) => ({ status: 'error', message });
  const isTransfer = !!body.transfer;
  const title = String(body.title || '').trim().slice(0, 100) || (isTransfer ? 'Payment' : '');
  const amount = r2(Number(body.amount));
  const date = String(body.date || '');
  if (!title) return err('Enter a description.');
  const cat = isTransfer ? { mainGroup: '', s1: '', s2: '', s3: '', s4: '', s5: '' } : { mainGroup: clean(body.mainGroup), s1: clean(body.s1), s2: clean(body.s2), s3: clean(body.s3), s4: clean(body.s4), s5: clean(body.s5) };
  if (!isTransfer && !cat.mainGroup) return err('Pick a main group.');
  if (!(amount > 0) || amount > 100000000) return err('Enter the amount paid.');
  if (!DATE_RE.test(date)) return err('Pick a date.');
  const ids = new Set(d.members.map((m) => m.id));
  let payers;
  let shares;
  if (isTransfer) {
    // Money handed from one member to another: the giver is credited, the receiver is debited, nothing is booked as spending
    const from = String(body.transfer.from || ''), to = String(body.transfer.to || '');
    if (!ids.has(from) || !ids.has(to)) return err('Pick who gave and who received.');
    if (from === to) return err('Choose two different people.');
    payers = [{ memberId: from, amount }];
    shares = [{ memberId: to, amount }];
  } else if (Array.isArray(body.payers) && body.payers.length) {
    payers = body.payers.map((p) => ({ memberId: String(p.memberId), amount: r2(Number(p.amount)) })).filter((p) => p.amount > 0);
    if (!payers.length || payers.some((p) => !ids.has(p.memberId))) return err('Pick who paid.');
    if (new Set(payers.map((p) => p.memberId)).size !== payers.length) return err('A payer is listed twice.');
    if (Math.abs(r2(payers.reduce((t, p) => t + p.amount, 0)) - amount) > 0.01) return err('What the payers paid must add up to the amount.');
  } else {
    if (!ids.has(body.payer)) return err('Pick who paid.');
    payers = [{ memberId: body.payer, amount }];
  }
  if (isTransfer) { /* shares already set */ }
  else if (Array.isArray(body.custom) && body.custom.length) {
    shares = body.custom.map((s) => ({ memberId: String(s.memberId), amount: r2(Number(s.amount)) })).filter((s) => s.amount > 0);
    if (!shares.length || shares.some((s) => !ids.has(s.memberId))) return err('Check who shares this item.');
    if (new Set(shares.map((s) => s.memberId)).size !== shares.length) return err('A person is listed twice.');
    if (Math.abs(r2(shares.reduce((t, s) => t + s.amount, 0)) - amount) > 0.01) return err('The shares must add up to the amount.');
  } else {
    const who = [...new Set((Array.isArray(body.participants) ? body.participants : []).map(String))];
    if (!who.length || who.some((w) => !ids.has(w))) return err('Pick at least one person who shares it.');
    shares = equalShares(amount, who);
  }
  let iid = String(body.id || '');
  const st = [];
  if (iid) {
    const old = d.items.find((i) => i.id === iid);
    if (!old) return err('Item not found.');
    if (String(d.g.Owner) !== userId && old.createdBy !== userId) return err('Only the organizer or whoever added it can edit this item.');
    if (!!old.transfer !== isTransfer) return err('A payment cannot be turned into an expense, or the other way round.');
    st.push(env.DB.prepare('UPDATE Group_Items SET Title = ?, Amount = ?, Date = ?, Payer = ?, Main_Group = ?, Sub_Group_1 = ?, Sub_Group_2 = ?, Sub_Group_3 = ?, Sub_Group_4 = ?, Sub_Group_5 = ? WHERE Item_ID = ?').bind(title, amount, date, payers[0].memberId, cat.mainGroup, cat.s1, cat.s2, cat.s3, cat.s4, cat.s5, iid));
    st.push(env.DB.prepare('DELETE FROM Group_Payers WHERE Item_ID = ?').bind(iid));
    st.push(env.DB.prepare('DELETE FROM Group_Shares WHERE Item_ID = ?').bind(iid));
  } else {
    iid = uid('i');
    st.push(env.DB.prepare('INSERT INTO Group_Items (Item_ID, Group_ID, Title, Amount, Date, Payer, Created_By, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Is_Transfer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(iid, d.g.Group_ID, title, amount, date, payers[0].memberId, userId, cat.mainGroup, cat.s1, cat.s2, cat.s3, cat.s4, cat.s5, isTransfer ? 1 : 0));
  }
  payers.forEach((p) => st.push(env.DB.prepare('INSERT INTO Group_Payers (Item_ID, Member_ID, Amount) VALUES (?, ?, ?)').bind(iid, p.memberId, p.amount)));
  shares.forEach((s) => st.push(env.DB.prepare('INSERT INTO Group_Shares (Item_ID, Member_ID, Amount) VALUES (?, ?, ?)').bind(iid, s.memberId, s.amount)));
  // Everyone's share lands in their own Finances right away
  const d2 = { ...d, shares: [...d.shares.filter((x) => x.itemId !== iid), ...shares.map((x) => ({ itemId: iid, memberId: x.memberId, amount: x.amount }))] };
  if (isTransfer) st.push(env.DB.prepare('DELETE FROM Finance_Transactions WHERE Transaction_ID LIKE ?').bind(`grp:${iid}:%`));
  else st.push(...(await financeStatements(env, d2, { id: iid, title, date, ...cat })));
  await env.DB.batch(st);
  return { status: 'success', id: iid };
}
