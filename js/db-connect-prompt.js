// An AI-ready brief that explains how to expose someone's own database as an API this app can read.
// Copied to the clipboard from the Import Databases window.
export const DB_CONNECT_PROMPT = `You are helping me connect my own database to a finance app called "My Finances" so that my records show up inside it. The app reads from my database through one public HTTPS API endpoint. Please build that endpoint for my database and walk me through deploying it.

FIRST, ask me (one short question at a time) which of these I use, so you pick the right approach:
- where my data lives (SQL database such as MySQL/Postgres/SQLite/D1, Google Sheets, Airtable, Notion, Firebase, an existing REST API, or something else)
- where I can host a small API (Cloudflare Workers, Vercel/Netlify functions, my own server, Google Apps Script)
- which column or field holds each value listed in "Fields" below

WHAT THE APP DOES
The app's browser code sends exactly this request to my URL, with no headers other than Content-Type:

  POST <my API URL>
  Content-Type: application/json
  Body: {"action":"ProfessionalFinanceDashboard"}

Because the request is JSON, the browser sends a CORS preflight (OPTIONS) first. My endpoint must answer it.

WHAT MY ENDPOINT MUST RETURN
HTTP 200 with JSON in exactly this shape:

  {
    "success": true,
    "data": {
      "transactions": [
        {
          "id": "unique-id-1",
          "date": "2026-12-05",
          "type": "Expense",
          "description": "Coffee beans",
          "amount": 450.5,
          "project_name": "Cafe",
          "regularity": "Regular",
          "necessity": "Need",
          "exclude": false
        }
      ]
    }
  }

Fields (all required unless noted):
- id: a string or number that is unique and never changes for that record
- date: "YYYY-MM-DD"
- type: exactly "Income" or "Expense" (anything else is treated as Expense)
- description: text
- amount: a positive number (not a string, no currency symbol, no commas). The sign comes from "type".
- project_name: optional text. It becomes a sub-group label in the app.
- regularity: optional. One of "Fixed" (same amount every period), "Regular" (recurs, amount varies), "Occasional" or "One-time". Leave it out or empty if my data has nothing like it; the app then uses the default I set for this database.
- necessity: optional, expenses only. One of "Need", "Want" or "Savings". Same rule: omit or empty is fine.
- exclude: optional true/false. true means the record must NOT count toward my net balance. Omit or null to use the database default.
If my data has a column that clearly maps to one of these three, map it; otherwise leave them out. Never guess.
On a failure return {"success": false, "message": "reason"}. An empty list is fine: "transactions": [].

CORS REQUIREMENTS (the most common reason this fails)
- Respond to OPTIONS with status 204 and these headers, and send the first and last ones on the POST response as well:
  Access-Control-Allow-Origin: *
  Access-Control-Allow-Methods: POST, OPTIONS
  Access-Control-Allow-Headers: Content-Type
- Google Apps Script web apps cannot answer OPTIONS, so they will not work directly. If I use Google Sheets or Apps Script, put a tiny Cloudflare Worker in front that reads the sheet and answers with the headers above.

SECURITY (please do this)
- The app cannot send a password or API key header. Anyone who knows the URL can call it, so make the URL hard to guess by adding a long random token to the path (for example https://my-api.example.workers.dev/v1/9f3c...e1) and reject any request that does not use it.
- The endpoint must be READ-ONLY. Never run writes or deletes from this request, and never build SQL by joining text from the request. Ignore the request body except to check that action equals "ProfessionalFinanceDashboard".
- Only return the fields listed above. Do not expose other columns, users or secrets.
- Limit the result to a sensible size (for example the most recent 5,000 records).

DELIVER
1. The complete code for the endpoint (not fragments), with the field mapping for my database filled in.
2. Step-by-step deployment instructions for my chosen host, written for a non-expert.
3. A curl command I can run to test it, and what correct output looks like:
   curl -i -X OPTIONS "<URL>" -H "Origin: https://example.com" -H "Access-Control-Request-Method: POST"
   curl -s -X POST "<URL>" -H "Content-Type: application/json" -d '{"action":"ProfessionalFinanceDashboard"}'
4. The final URL to paste into the "API URL" box of the Import Databases window in My Finances, plus a project name to type in the "Project Name" box. Leave the project name empty if these records should appear as ordinary income and expenses instead of a separate project.

Keep explanations short and plain. Do not ask me to share passwords or secret keys in this chat; tell me where to paste them myself.`;

export async function copyDbConnectPrompt(btn) {
    const label = btn?.querySelector('span');
    const flash = (text, ok) => {
        if (!label) return;
        const old = label.dataset.old || label.textContent;
        label.dataset.old = old;
        label.textContent = text;
        btn.classList.toggle('text-green-700', ok);
        setTimeout(() => { label.textContent = old; btn.classList.remove('text-green-700'); }, 2200);
    };
    try {
        await navigator.clipboard.writeText(DB_CONNECT_PROMPT);
        flash('Copied. Paste it into your AI chat', true);
    } catch (e) {
        // Older browsers / blocked clipboard: select-and-copy fallback
        const ta = document.createElement('textarea');
        ta.value = DB_CONNECT_PROMPT;
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch (err) { /* ignore */ }
        ta.remove();
        flash(ok ? 'Copied. Paste it into your AI chat' : 'Copy failed. Try again', ok);
    }
}
