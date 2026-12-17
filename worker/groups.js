// worker/groups.js - Group spends: a shared ledger for one occasion (trip, dinner, event).
// Members are circle friends or guests (name only). Each line item has a payer and the people who share it;
// the group nets everyone out (paid minus share) and settling files a Loan / Receivable on each real user's Balance sheet.

export const GROUP_ACTIONS = new Set(['get_groups', 'get_group', 'save_group', 'remove_group_member', 'save_group_item', 'delete_group_item', 'settle_group', 'delete_group']);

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
    ]).catch((e) => { schemaReady = null; throw e; });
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
  const items = (await env.DB.prepare('SELECT Item_ID as id, Title as title, Amount as amount, Date as date, Payer as payer, Created_By as createdBy FROM Group_Items WHERE Group_ID = ? ORDER BY Date DESC, rowid DESC').bind(gid).all()).results;
  const shares = items.length ? (await env.DB.prepare(`SELECT Item_ID as itemId, Member_ID as memberId, Amount as amount FROM Group_Shares WHERE Item_ID IN (${items.map(() => '?').join(',')})`).bind(...items.map((i) => i.id)).all()).results : [];
  const pays = items.length ? (await env.DB.prepare(`SELECT Item_ID as itemId, Member_ID as memberId, Amount as amount FROM Group_Payers WHERE Item_ID IN (${items.map(() => '?').join(',')})`).bind(...items.map((i) => i.id)).all()).results : [];
  // Items saved before several payers were possible have one payer for the full amount
  items.forEach((i) => { const p = pays.filter((x) => x.itemId === i.id).map((x) => ({ memberId: x.memberId, amount: x.amount })); i.payers = p.length ? p : [{ memberId: i.payer, amount: i.amount }]; });
  return { g, members, items, shares };
}

function view(d, userId) {
  const rec = reconcile(d.members, d.items, d.shares);
  const me = d.members.find((m) => m.userId === userId);
  const total = r2(d.items.reduce((s, i) => s + i.amount, 0));
  return {
    id: d.g.Group_ID, name: d.g.Name, status: d.g.Status, isOwner: String(d.g.Owner) === userId, meId: me ? me.id : null,
    members: d.members, total,
    items: d.items.map((i) => ({ ...i, shares: d.shares.filter((s) => s.itemId === i.id).map((s) => ({ memberId: s.memberId, amount: s.amount })), canEdit: d.g.Status === 'open' && (String(d.g.Owner) === userId || i.createdBy === userId) })),
    balances: rec.balances, transfers: rec.transfers,
    myNet: me ? (rec.balances.find((b) => b.id === me.id) || {}).net || 0 : 0
  };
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
    for (const id of ids.slice(0, 60)) { const d = await load(env, id, userId); if (d) { const v = view(d, userId); out.push({ id: v.id, name: v.name, status: v.status, total: v.total, members: v.members.length, myNet: v.myNet, created: d.g.Created_At }); } }
    out.sort((x, y) => (x.status === y.status ? String(y.created).localeCompare(String(x.created)) : x.status === 'open' ? -1 : 1));
    return { status: 'success', groups: out };
  }

  if (a === 'get_group') {
    const d = await load(env, String(body.id || ''), userId);
    return d ? { status: 'success', group: view(d, userId) } : err('Group not found.');
  }

  if (a === 'save_group') {
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) return err('Give the group a name.');
    let gid = String(body.id || ''), d = null;
    const st = [];
    if (gid) {
      d = await load(env, gid, userId);
      if (!d || String(d.g.Owner) !== userId) return err('Only the group creator can change the group.');
      if (d.g.Status !== 'open') return err('This group is settled.');
      st.push(env.DB.prepare('UPDATE Group_Spends SET Name = ? WHERE Group_ID = ?').bind(name, gid));
    } else {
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
        st.push(env.DB.prepare('INSERT INTO Group_Members (Member_ID, Group_ID, User_ID, Name) VALUES (?, ?, NULL, ?)').bind(uid('m'), gid, n));
      }
    }
    await env.DB.batch(st);
    return { status: 'success', id: gid };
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
    const title = String(body.title || '').trim().slice(0, 100);
    const amount = r2(Number(body.amount));
    const date = String(body.date || '');
    if (!title) return err('Enter a description.');
    if (!(amount > 0) || amount > 100000000) return err('Enter the amount paid.');
    if (!DATE_RE.test(date)) return err('Pick a date.');
    const ids = new Set(d.members.map((m) => m.id));
    let payers;
    if (Array.isArray(body.payers) && body.payers.length) {
      payers = body.payers.map((p) => ({ memberId: String(p.memberId), amount: r2(Number(p.amount)) })).filter((p) => p.amount > 0);
      if (!payers.length || payers.some((p) => !ids.has(p.memberId))) return err('Pick who paid.');
      if (new Set(payers.map((p) => p.memberId)).size !== payers.length) return err('A payer is listed twice.');
      if (Math.abs(r2(payers.reduce((t, p) => t + p.amount, 0)) - amount) > 0.01) return err('What the payers paid must add up to the amount.');
    } else {
      if (!ids.has(body.payer)) return err('Pick who paid.');
      payers = [{ memberId: body.payer, amount }];
    }
    let shares;
    if (Array.isArray(body.custom) && body.custom.length) {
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
      st.push(env.DB.prepare('UPDATE Group_Items SET Title = ?, Amount = ?, Date = ?, Payer = ? WHERE Item_ID = ?').bind(title, amount, date, payers[0].memberId, iid));
      st.push(env.DB.prepare('DELETE FROM Group_Payers WHERE Item_ID = ?').bind(iid));
      st.push(env.DB.prepare('DELETE FROM Group_Shares WHERE Item_ID = ?').bind(iid));
    } else {
      iid = uid('i');
      st.push(env.DB.prepare('INSERT INTO Group_Items (Item_ID, Group_ID, Title, Amount, Date, Payer, Created_By) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(iid, d.g.Group_ID, title, amount, date, payers[0].memberId, userId));
    }
    payers.forEach((p) => st.push(env.DB.prepare('INSERT INTO Group_Payers (Item_ID, Member_ID, Amount) VALUES (?, ?, ?)').bind(iid, p.memberId, p.amount)));
    shares.forEach((s) => st.push(env.DB.prepare('INSERT INTO Group_Shares (Item_ID, Member_ID, Amount) VALUES (?, ?, ?)').bind(iid, s.memberId, s.amount)));
    await env.DB.batch(st);
    return { status: 'success', id: iid };
  }

  if (a === 'delete_group_item') {
    const d = await load(env, String(body.groupId || ''), userId);
    if (!d) return err('Group not found.');
    if (d.g.Status !== 'open') return err('This group is settled.');
    const it = d.items.find((i) => i.id === body.id);
    if (!it) return err('Item not found.');
    if (String(d.g.Owner) !== userId && it.createdBy !== userId) return err('Only the organizer or whoever added it can delete this item.');
    await env.DB.batch([env.DB.prepare('DELETE FROM Group_Payers WHERE Item_ID = ?').bind(it.id), env.DB.prepare('DELETE FROM Group_Shares WHERE Item_ID = ?').bind(it.id), env.DB.prepare('DELETE FROM Group_Items WHERE Item_ID = ?').bind(it.id)]);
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

  if (a === 'delete_group') {
    const d = await load(env, String(body.id || ''), userId);
    if (!d || String(d.g.Owner) !== userId) return err('Only the group creator can delete the group.');
    if (d.g.Status !== 'open') return err('A settled group is kept as a record.');
    const st = d.items.flatMap((i) => [env.DB.prepare('DELETE FROM Group_Shares WHERE Item_ID = ?').bind(i.id), env.DB.prepare('DELETE FROM Group_Payers WHERE Item_ID = ?').bind(i.id)]);
    st.push(env.DB.prepare('DELETE FROM Group_Items WHERE Group_ID = ?').bind(d.g.Group_ID), env.DB.prepare('DELETE FROM Group_Members WHERE Group_ID = ?').bind(d.g.Group_ID), env.DB.prepare('DELETE FROM Group_Spends WHERE Group_ID = ?').bind(d.g.Group_ID));
    await env.DB.batch(st);
    return { status: 'success' };
  }

  return err('Unknown action.');
}
