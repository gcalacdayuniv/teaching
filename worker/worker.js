import { LOTTO_ACTIONS, handleLotto, lottoCron } from './lotto.js';
import { CIRCLE_ACTIONS, handleCircle } from './circle.js';
import { GROUP_ACTIONS, handleGroups } from './groups.js';
import { allowedOrigin, nullSafeDb, makeReply } from './http.js';
import { SCHEMA_GUARDS, ensureResourcesSchema } from './schema.js';
import { sendScheduledPushes, handlePushPublic, handlePush } from './push.js';
import { handleAccount } from './account.js';
import { handleTeaching } from './teaching.js';
import { handleFinance } from './finance.js';
import { handleRecurring } from './recurring.js';
import { handleBackup } from './backup.js';

// Entry point: CORS, the read endpoint, and the router for POST /api/action. The actions themselves live in
// account.js, teaching.js, finance.js, recurring.js, push.js (this app) and lotto.js, circle.js, groups.js.
// To add an action: put it in the module it belongs to; add its ensureXSchema to SCHEMA_GUARDS (schema.js) if it needs a table.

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
        const reply = makeReply(corsHeaders);
        const ctx = { env, body, userId, reply };

        // Create whatever this route needs on first use. Never allowed to block the request: if it
        // fails, the action reports its own clear error and the ledger still loads.
        const ensureSchema = SCHEMA_GUARDS[body.action];
        if (ensureSchema) {
          try { await ensureSchema(env); } catch (e) { console.error('Schema setup failed for', body.action, e); }
        }

        // Actions that identify the person by name/password or by push endpoint, not by userId
        for (const handle of [handleAccount, handlePushPublic]) {
          const res = await handle(ctx);
          if (res) return res;
        }

        if (!userId) {
          return reply({ status: "error", message: "Unauthorized: Missing User ID" });
        }

        for (const handle of [handleTeaching, handleFinance, handleRecurring, handleBackup]) {
          const res = await handle(ctx);
          if (res) return res;
        }

        if (CIRCLE_ACTIONS.has(body.action)) return reply(await handleCircle(env, body, userId));
        if (GROUP_ACTIONS.has(body.action)) return reply(await handleGroups(env, body, userId));
        if (LOTTO_ACTIONS.has(body.action)) return reply(await handleLotto(env, body, userId));

        const pushed = await handlePush(ctx);
        if (pushed) return pushed;

        return reply({ status: "error", message: "Unknown action" });

      } catch (error) {
        return makeReply(corsHeaders)({ status: "error", message: error.message }, 500);
      }
    }

    return makeReply(corsHeaders)({ error: "Endpoint not found" }, 404);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendScheduledPushes(env).catch((e) => console.error('scheduled push failed', e)));
    ctx.waitUntil(lottoCron(env).catch((e) => console.error('lotto fetch failed', e)));
  },
};
