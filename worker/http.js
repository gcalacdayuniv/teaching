// ---------------------------------------------------------------------------
// CORS allow-list
// ALLOWED_ORIGINS is a comma-separated list. Each entry is an exact origin, or a one-level wildcard
// such as https://*.plv.workers.dev (matches https://teaching.plv.workers.dev but not
// https://a.b.plv.workers.dev or https://evil-plv.workers.dev). Browsers only accept a single origin
// in the response header, so we echo back the request's origin when it matches. Not configured =
// open ("*"), as before. ALLOWED_ORIGIN (singular) is still read for backward compatibility.
// ---------------------------------------------------------------------------
export function allowedOrigin(request, env) {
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
export function once(fn) {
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
export function nullSafeDb(db) {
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

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// One JSON response with this request's CORS headers: reply(data) or reply(data, 500)
export function makeReply(corsHeaders) {
  return (data, status) => new Response(JSON.stringify(data), { ...(status ? { status } : {}), headers: { "content-type": "application/json", ...corsHeaders } });
}
