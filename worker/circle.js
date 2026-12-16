// worker/circle.js - "My circle": add other users as friends. Every link starts as a request and only
// becomes a friendship when the other person accepts.

export const CIRCLE_ACTIONS = new Set(['get_circle', 'circle_search', 'circle_request', 'circle_respond', 'circle_remove']);

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

let schemaReady = null;
export function ensureCircleSchema(env) {
  if (!schemaReady) {
    schemaReady = env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Circle_Codes (User_ID TEXT PRIMARY KEY, Code TEXT NOT NULL UNIQUE)`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS Circle_Links (
        Link_ID INTEGER PRIMARY KEY AUTOINCREMENT,
        Requester TEXT NOT NULL,
        Addressee TEXT NOT NULL,
        Status TEXT NOT NULL DEFAULT 'pending',
        Created_At TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (Requester, Addressee)
      )`),
      env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_circle_addressee ON Circle_Links(Addressee)')
    ]).catch((e) => { schemaReady = null; throw e; });
  }
  return schemaReady;
}

function newCode() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

async function myCode(env, userId) {
  const row = await env.DB.prepare('SELECT Code FROM Circle_Codes WHERE User_ID = ?').bind(userId).first();
  if (row) return row.Code;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    try {
      await env.DB.prepare('INSERT INTO Circle_Codes (User_ID, Code) VALUES (?, ?)').bind(userId, code).run();
      return code;
    } catch (e) {
      const again = await env.DB.prepare('SELECT Code FROM Circle_Codes WHERE User_ID = ?').bind(userId).first();
      if (again) return again.Code;
    }
  }
  throw new Error('Could not make an invite code.');
}

// Avatars are stored in the user row; only small ones go into lists
function person(u) {
  const av = u.avatar && String(u.avatar).length < 30000 ? u.avatar : null;
  return { userId: u.id, name: u.name || u.username, username: u.username, avatar: av };
}

async function usersByIds(env, ids) {
  if (!ids.length) return new Map();
  const q = ids.map(() => '?').join(',');
  const rows = (await env.DB.prepare(`SELECT User_ID as id, Username as username, Name as name, Avatar as avatar FROM Users WHERE User_ID IN (${q})`).bind(...ids).all()).results;
  return new Map(rows.map((r) => [String(r.id), r]));
}

async function findUser(env, text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const up = raw.toUpperCase().replace(/[\s-]/g, '');
  if (CODE_RE.test(up)) {
    const c = await env.DB.prepare('SELECT User_ID FROM Circle_Codes WHERE Code = ?').bind(up).first();
    if (c) return String(c.User_ID);
  }
  const low = raw.toLowerCase().replace(/^@/, '');
  const u = await env.DB.prepare('SELECT User_ID as id FROM Users WHERE LOWER(Username) = ? OR LOWER(Email) = ?').bind(low, low).first();
  return u ? String(u.id) : null;
}

export async function handleCircle(env, body, userId) {
  const err = (message) => ({ status: 'error', message });
  if (!userId) return err('Not signed in.');
  userId = String(userId);
  await ensureCircleSchema(env);

  if (body.action === 'get_circle') {
    const links = (await env.DB.prepare('SELECT * FROM Circle_Links WHERE Requester = ? OR Addressee = ? ORDER BY Created_At DESC LIMIT 300').bind(userId, userId).all()).results;
    const others = [...new Set(links.map((l) => (String(l.Requester) === userId ? String(l.Addressee) : String(l.Requester))))];
    const users = await usersByIds(env, others);
    const out = { friends: [], incoming: [], outgoing: [] };
    for (const l of links) {
      const mine = String(l.Requester) === userId;
      const u = users.get(mine ? String(l.Addressee) : String(l.Requester));
      if (!u) continue;
      const item = { id: l.Link_ID, since: l.Created_At, ...person(u) };
      if (l.Status === 'accepted') out.friends.push(item);
      else if (mine) out.outgoing.push(item);
      else out.incoming.push(item);
    }
    out.friends.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return { status: 'success', code: await myCode(env, userId), ...out };
  }

  if (body.action === 'circle_search') {
    // Find people by name or username as you type (not by email/phone: those only match when typed in full)
    const q = String(body.q || '').trim().toLowerCase().replace(/^@/, '').slice(0, 40);
    if (q.length < 2) return { status: 'success', people: [] };
    const like = '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    const rows = (await env.DB.prepare(`SELECT User_ID as id, Username as username, Name as name, Avatar as avatar FROM Users
      WHERE User_ID != ? AND (LOWER(Name) LIKE ? ESCAPE '\\' OR LOWER(Username) LIKE ? ESCAPE '\\')
      ORDER BY (LOWER(Username) = ?) DESC, (LOWER(Username) LIKE ? ESCAPE '\\') DESC, (LOWER(Name) LIKE ? ESCAPE '\\') DESC, Name LIMIT 10`)
      .bind(userId, like, like, q, like.slice(1), like.slice(1)).all()).results;
    if (!rows.length) return { status: 'success', people: [] };
    const ids = rows.map((r) => String(r.id));
    const ph = ids.map(() => '?').join(',');
    const links = (await env.DB.prepare(`SELECT * FROM Circle_Links WHERE (Requester = ? AND Addressee IN (${ph})) OR (Addressee = ? AND Requester IN (${ph}))`).bind(userId, ...ids, userId, ...ids).all()).results;
    const rel = new Map();
    for (const l of links) {
      const mine = String(l.Requester) === userId;
      rel.set(mine ? String(l.Addressee) : String(l.Requester), l.Status === 'accepted' ? 'friend' : mine ? 'sent' : 'incoming');
    }
    return { status: 'success', people: rows.map((r) => ({ ...person(r), relation: rel.get(String(r.id)) || 'none' })) };
  }

  if (body.action === 'circle_request') {
    const target = await findUser(env, body.to);
    if (!target) return err('No user found. Check the username, email or code.');
    if (target === userId) return err("That's you.");
    const existing = await env.DB.prepare('SELECT * FROM Circle_Links WHERE (Requester = ? AND Addressee = ?) OR (Requester = ? AND Addressee = ?)').bind(userId, target, target, userId).first();
    const u = (await usersByIds(env, [target])).get(target);
    const name = u ? (u.name || u.username) : 'this user';
    if (existing) {
      if (existing.Status === 'accepted') return err(`${name} is already in your circle.`);
      if (String(existing.Requester) === userId) return err(`You already sent ${name} a request.`);
      // They already asked me: adding them back is the same as accepting
      await env.DB.prepare("UPDATE Circle_Links SET Status = 'accepted' WHERE Link_ID = ?").bind(existing.Link_ID).run();
      return { status: 'success', accepted: true, message: `${name} had already asked to add you. You are now connected.` };
    }
    await env.DB.prepare("INSERT INTO Circle_Links (Requester, Addressee, Status) VALUES (?, ?, 'pending')").bind(userId, target).run();
    return { status: 'success', accepted: false, message: `Request sent to ${name}. They need to accept it.` };
  }

  if (body.action === 'circle_respond') {
    const link = await env.DB.prepare('SELECT * FROM Circle_Links WHERE Link_ID = ?').bind(Number(body.id) || 0).first();
    if (!link || String(link.Addressee) !== userId || link.Status !== 'pending') return err('That request is no longer there.');
    if (body.accept) await env.DB.prepare("UPDATE Circle_Links SET Status = 'accepted' WHERE Link_ID = ?").bind(link.Link_ID).run();
    else await env.DB.prepare('DELETE FROM Circle_Links WHERE Link_ID = ?').bind(link.Link_ID).run();
    return { status: 'success' };
  }

  if (body.action === 'circle_remove') {
    // Either side can remove a friend, take back a request they sent, or the other side can decline it
    const link = await env.DB.prepare('SELECT * FROM Circle_Links WHERE Link_ID = ?').bind(Number(body.id) || 0).first();
    if (!link || (String(link.Requester) !== userId && String(link.Addressee) !== userId)) return err('Not found.');
    await env.DB.prepare('DELETE FROM Circle_Links WHERE Link_ID = ?').bind(link.Link_ID).run();
    return { status: 'success' };
  }

  return err('Unknown action.');
}
