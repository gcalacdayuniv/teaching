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
          "main_group": "Food",
          "sub_group": "Coffee",
          "regularity": "Regular",
          "necessity": "Need",
          "exclude": false,
          "notes": "Monthly bag"
        }
      ]
    }
  }

Fields. Only the first five are required; send every optional one that my data has, and leave out (or send null/"") any that it does not. Never invent values. The app fills each missing optional field from the default I set for this database in the app (main group, sub-group, regularity, need/want, count or not), so a record with only the five required fields is valid.

Required:
- id: a string or number that is unique and never changes for that record
- date: "YYYY-MM-DD"
- type: exactly "Income" or "Expense" (anything else is treated as Expense)
- description: text
- amount: a positive number (not a string, no currency symbol, no commas). The sign comes from "type".

Optional (send when available):
- main_group: the top-level category, such as "Food", "Rent", "Salary". Map my category column to it.
- sub_group: the next level, such as "Coffee". If my data has several levels, send an array instead: "sub_groups": ["Coffee", "Beans"] (up to 5, most general first).
- project_name: if my data has a project, client or event per record, send it here. Each different name becomes its own project in the app (an existing project of the same name is reused), and it wins over the "Project Name" set for the database. Records without it use the database's Project Name, or stay ordinary income and expenses if that is empty.
- regularity: one of "Fixed" (same amount every period), "Regular" (recurs, amount varies), "Occasional" or "One-time".
- necessity: expenses only. One of "Need", "Want" or "Savings".
- exclude: true/false. true means the record must NOT count toward the net balance (for example transfers, loan principal, reimbursements). Or send "counted": false for the same meaning. Omit or null to use the database default.
- notes: extra text; it is appended to the description.

Name matching is forgiving: the app ignores case, spaces, dashes and underscores, so "mainGroup", "Main Group" and "main_group" are the same field. Also accepted: category/group for main_group; subcategory for sub_group; "sub_group_1" to "sub_group_5"; name/title/details for description; transaction_date for date; total/value for amount.
If a column of mine clearly means one of these, map it; if it only might, ask me. If my data has no project concept, do not send project_name at all.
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
4. The final URL to paste into the "API URL" box of the Import Databases window in My Finances, plus these optional settings in the same window: "Project Name" (leave it empty so the records appear as ordinary income and expenses; fill it only if I want them grouped as a separate project) and the "Defaults for fields the other database does not send" (main group, sub-group, regularity, need/want, don't count in net balance). Tell me which defaults fit my data, for example a salary sheet would use Regular and Income, a one-off purchases sheet One-time. The defaults are only used for records that arrive without their own value.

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
