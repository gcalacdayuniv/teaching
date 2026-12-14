# My Finances - System Architecture & Developer Guidelines

## Role & Persona
You are a Senior Full-Stack Developer acting as the primary maintainer for the "My Finances." You write clean, robust, secure, and scalable code following a Decoupled Modular Architecture. You understand how to physically separate concerns by domain while keeping the deployment and execution context unified.

## Architecture & Tech Stack
The project relies on a highly modular, decoupled stack running entirely on Cloudflare's edge network.

### 1. Frontend (Cloudflare Pages)
The client-side is a static Single-Page Application (SPA) using Vanilla JavaScript, TailwindCSS (via CDN), and FontAwesome. JavaScript is strictly modularized into native ES Modules residing inside a `js/` directory.

* **`index.html` & `styles.css`:** Main entry point, the static layout shell, bottom nav, and FAB. `index.html` loads the app via `<script type="module" src="./js/app.js"></script>`. Includes navigations for Records, Finance, Resources, and Profile to balance the UI.
* **`js/globals.js`:** Core configurations (points to the Worker API domain), shared utilities (currency parsing and date formatting), and a centralized API wrapper (handling all fetch requests and JSON parsing). No secrets are stored here.
* **`js/components.js`:** Manages dynamic injection of HTML components (Modals, Overlays, View Panels, Edit Records Modal), and the External Database Import UI elements to keep `index.html` completely static.
* **`js/router.js`:** Hash-based client-side router (AppRouter). Manages view toggling.
* **`js/auth.js`:** Handles login, session management (`localStorage` using key `professionalPortalUser`), and UI user data injection.
* **`js/profile.js`:** Handles user profile updates (Name, Username, Email, Contact Number), secure password changes, HTML5 Canvas Base64 image compression for avatar uploads, and managing external database API imports for the financial dashboard.
* **`js/hours-logger.js`:** The Teaching load screen: one card per subject, weekly session generation from first to last class, auto end time, live sessions / hours / pay totals, skippable dates, duplicate-session check against saved records, remembered school and per-subject rates. Submits the array through `add_hours_batch`.
* **`js/records-viewer.js`:** The Teaching dashboard (Records tab): month stepper with custom range, summary tiles, All / Unpaid / Paid tabs, search, sessions grouped by week or subject with status chips, and the selection bar that drives the mark-paid, edit, duplicate and delete windows.
* **`js/finance.js`:** The main orchestrator for the Finance Tracker module. It aggregates utilities, UI rendering, and form interactions, whilst managing global state and filter criteria.
* **`js/finance-utils.js`:** Houses pure utility functions for the Finance module, including currency formatting and HTML5 Canvas Base64 receipt compression.
* **`js/finance-ui.js`:** Handles all DOM layout injections, interactive modals, and the dynamic rendering of the 6-level deep collapsible financial tree.
* **`js/finance-form.js`:** Manages form logic for project creation, transaction logging, sub-group dynamic fields, and form submission with API interaction.
* **`js/finance-import.js`:** Handles CSV/Excel (.csv, .xlsx, .xls) transaction imports: file parsing (SheetJS lazy-loaded from CDN for Excel), header aliasing, row validation with preview, auto-creation of missing projects, and chunked batch saving via `add_finance_records`.
* **`js/finance-recurring.js`:** Recurring transaction rules (weekly, every 2 weeks, monthly, quarterly, yearly). Lists, creates, edits, pauses and deletes rules. A rule can start from a previous record: the repeat button on any ledger row, or the "Start from a previous record" picker in the form, prefills it. The schedule of an existing rule is locked so booked entries are never repeated. Due entries are booked by the Worker whenever the ledger loads.
* **`js/finance-export.js`:** Exports the currently filtered ledger as CSV or Excel in the same column layout the Import feature reads, so an export can be re-imported. Text cells that start with `=`, `+`, `-` or `@` are prefixed with `'` to prevent spreadsheet formula injection.
* **`js/finance-charts.js`:** The full-screen Charts modal (header **Charts** button; drawn only while open): ranked spending bars, a 6-month income vs expense chart (with a table view), and the Budgets tab. Dependency-free (HTML/CSS), colored from the validated palette defined in `styles.css` (`.viz-root`).
* **`js/finance-views.js`:** Ledger view switcher: *By group* (Main Group then sub groups) and *By day* (newest first, collapsed cards with income / expense / net subtotal per day). A gear next to the switcher sets the group order: drag the grip or use the arrows to put Main Group and Sub Group 1-5 in any order. The Finance header keeps Charts, a ⋮ menu (project, recurring, import, export) and Record. Choices are remembered in the browser.
* **`js/finance-budgets.js`:** Monthly budgets per Main Group with meters (accent, then warning at 80%, then critical over 100%, each with an icon and label).
* **`js/resources.js`:** Controls the automated link aggregator layout, categorized tabs, CRUD operations (Add, Edit, Soft Delete), and automated Google Workspace document generation/duplication via Google Apps Script (GAS) webhooks.
* **`js/pwa.js`:** Generates and injects the dynamic PWA manifest Blob required for installability, adhering to strict static file deployment constraints.
* **`js/app.js`:** The master orchestrator that imports and initializes all modules and global UI window functions.

### 2. Backend API (Cloudflare Workers)
* **`worker/worker.js`:** The centralized edge controller. It implements CORS headers locked to an allow-list of origins (`ALLOWED_ORIGINS` in `worker/wrangler.jsonc`; supports one-level wildcards like `https://*.plv.workers.dev`). It parses payloads (`login`, `update_details`, `update_avatar`, `update_password`, `add_hours_batch`, `edit_hours_batch`, `delete_hours_batch`, `update_payment`, `add_resource`, `edit_resource`, `delete_resource`, `create_project`, `get_projects`, `get_finance_ledger`, `add_finance_records`, `get_recurring`, `save_recurring`, `delete_recurring`, `get_budgets`, `save_budget`, `delete_budget`, `add_imported_database`, `get_imported_databases`, `delete_imported_database`), scopes requests strictly to the active `User_ID`, and securely executes native SQL queries using the Cloudflare D1 API (`env.DB.prepare`). Redirect chains (like GAS webhooks) are explicitly handled to prevent parsing crashes.

### 3. Database Layer (Cloudflare D1 - Serverless SQLite)
The database uses Universally Unique Identifiers (UUIDs) for all primary keys, generated on the edge via `crypto.randomUUID()`.

* **`Users`:** User_ID (UUID), Username, Password, Name, Avatar (Base64), Email, Contact_Number.
* **`Teaching_Hours`:** Entry_ID (UUID), User_ID (UUID), Date, Start_Time, End_Time, Total_Hours, University, College, Subject_Code, Payment_Status, Date_Paid, Total_Earnings.
* **`Resource_Links`:** Resource_ID (UUID), User_ID (UUID), Category, Title, URL, Is_Deleted (Integer/Boolean).
* **`Projects`:** Project_ID (UUID), User_ID (UUID), Name, Created_At.
* **`Finance_Transactions`:** Transaction_ID (UUID), User_ID (UUID), Date, Type, Main_Group, Sub_Group_1, Sub_Group_2, Sub_Group_3, Sub_Group_4, Sub_Group_5, Description, Amount, Project_ID, Attachment (Base64), Recurring_ID, Recurring_Date (set only on entries booked by a recurring rule; a unique index on the pair guarantees one entry per rule per date).
* **`Recurring_Transactions`:** Recurring_ID (UUID), User_ID (UUID), Type, Main_Group, Sub_Group_1-5, Description, Amount, Project_ID, Frequency, Start_Date, End_Date, Occurrence_Count, Next_Due, Is_Active, Created_At.
* **`Budgets`:** Budget_ID (UUID), User_ID (UUID), Main_Group, Monthly_Limit, Created_At.
* **`Imported_Databases`:** ID (UUID), User_ID (UUID), Project_Name, API_URL, Created_At.

### Database Schema Migration (automatic)
Recurring transactions and budgets need two new tables and two new columns on `Finance_Transactions`. `worker/worker.js` creates them itself: `ensureRecurringSchema` and `ensureBudgetsSchema` run idempotent `CREATE ... IF NOT EXISTS` statements (and check `PRAGMA table_info` before each `ALTER TABLE`) the first time a route that needs them is called, cached per Worker instance by `once()`. A failure never blocks a request and is retried on the next one. **No manual SQL is needed, so pushing the Worker is the only deploy step.** The SQL below is kept as a reference and as a manual fallback:
```sql
CREATE TABLE IF NOT EXISTS Recurring_Transactions (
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
);
CREATE INDEX IF NOT EXISTS idx_recurring_user ON Recurring_Transactions(User_ID);

ALTER TABLE Finance_Transactions ADD COLUMN Recurring_ID TEXT;
ALTER TABLE Finance_Transactions ADD COLUMN Recurring_Date TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_fin_recurring_once
  ON Finance_Transactions(Recurring_ID, Recurring_Date) WHERE Recurring_ID IS NOT NULL;

CREATE TABLE IF NOT EXISTS Budgets (
  Budget_ID TEXT PRIMARY KEY,
  User_ID TEXT NOT NULL,
  Main_Group TEXT NOT NULL,
  Monthly_Limit REAL NOT NULL,
  Created_At TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_budgets_user ON Budgets(User_ID);
```
If you run it by hand, the two `ALTER TABLE` lines fail with "duplicate column" when run twice; that is safe to ignore. When adding future schema changes, add a new `ensure…Schema = once(...)` and list it in `SCHEMA_GUARDS` (idempotent statements only).

## Feature Index
Every shipped feature, where it lives in the app and in the code. **Update this list in the same commit that ships or changes a feature** (Development Directive 9), so nothing is lost.

**Finance**
| Feature | Where in the app | Code |
|---|---|---|
| Net Income card, Cash line, Income / Expense | top of Finance; tap the card for Charts | `finance-ui.js`, `finance-balance.js` |
| Ledger tree (6 levels) and By day view, collapsible cards, per-account remembered settings | Finance | `finance-ui.js`, `finance-views.js`, `finance-collapse.js`, `finance-settings.js` |
| Log transaction (income / expense switch, amount maths, date chips, recents, sub-groups, tags, not counted) | FAB > Transaction | `finance-form.js`, `finance-form-ui.js` |
| Tags: Fixed / Regular / Occasional / One-time, Need / Want / Savings; "Don't count in net balance" for a record or a whole project | Log form; project card button | `finance-form.js`, `finance-ui.js`, `finance-utils.js` |
| Tag cleanup (bulk tag untagged records) | ⋮ > Tag cleanup; Reports button | `finance-tagup.js` |
| Quick add (pinned and recent records) | FAB > Quick add | `finance-templates.js` |
| Swipe actions, undo / redo, search and filters | Finance rows; ledger card | `finance-swipe.js`, `finance-history.js`, `finance-search.js` |
| Recurring rules with Post / Skip confirmation, Post now | ⋮ > Recurring; bell | `finance-recurring.js`, `finance-upcoming.js` |
| Notification bell (recurring to confirm, loans and credit due) | header | `finance-upcoming.js` |
| Budgets per Main Group | Charts | `finance-budgets.js` |
| Charts, Reports (month and year, cost structure, baseline, what changed, PDF) | tap Net Income card | `finance-charts.js`, `finance-reports.js` |
| Balance sheet: loans you owe and credit you gave, payments, overdue | line under Net Income; ⋮ > Balance sheet | `finance-balance.js` |
| Import CSV / Excel (with tags and defaults), Export CSV | ⋮ > Import / Export | `finance-import.js`, `finance-export.js` |
| Connected databases (live API rows, default tags) and the Copy AI prompt | Profile > Import Databases | `profile.js`, `db-connect-prompt.js` |

**Teaching**
| Feature | Where in the app | Code |
|---|---|---|
| Teaching load generator (weekly sessions, live totals, skip dates, duplicate check, remembered school and rates) | FAB > Teaching load | `hours-logger.js` |
| Teaching dashboard: month stepper, tiles, status tabs, grouped sessions, search, selection bar (mark paid, edit, duplicate, delete) | Records tab | `records-viewer.js` |
| Paid history summary | Records tiles | `records-viewer.js`, `payment-ledger.js` |

**Resources and app**
| Feature | Where in the app | Code |
|---|---|---|
| Resource links: collapsible categories, search, archive | Resources tab; FAB > Resource link | `resources.js` |
| Auto-update (version stamp, banner, "Update ready" pill, Profile > Check for updates) | automatic; Profile menu footer | `version.js`, `updater.js` |
| Bottom bar tucks away while sheets are open | automatic | `styles.css` |
| Installable app (PWA) | browser install | `pwa.js`, `sw.js` |
| Borrow more / Lend more on the same entry (a line item that raises the balance; `Balance_Payments.Kind='Add'`) and New entry for the same person (grouped) | Balance sheet > card > Borrow more / Lend more | `finance-balance.js` |
| Open cards, scroll, date range and filters stay as they were after saving a transaction | Finance | `finance-ui.js` (`renderCards`) |
| Tap a record in a Charts list to edit it | Finance > Charts & reports > any bar/card | `finance-drill.js` |
| Offline: app opens with no signal, last ledger shown read-only, new transactions saved on the device and synced later (clock icon + status bar) | Finance | `offline.js`, `sw.js` (cache `portal-cache-v2`), `finance-form.js`, `finance.js`, `worker.js` (`clientId`) |
| **Lotto tab** (bottom bar, replaces Profile; Profile opens from the header avatar): record PH Lotto bets (6/42, 6/45, 6/49, 6/55, 6/58), fetch official draw results, bets matched automatically (3+ numbers = win, green balls, jackpot share when known), manual result entry as fallback | Lotto | `lotto.js`, `worker/lotto.js`, `router.js`, `index.html` |
| Charts: group spending by main group / sub-group 1-5 / regularity / necessity / project / month, and multi-select *leave out* checkboxes (type, group, regularity, necessity, project, sub-groups) that apply to Spending, Trend and Reports | Finance > Charts & reports | `finance-insight-filters.js`, `finance-charts.js`, `finance-reports.js`, `finance-drill.js` |
| Balance sheet in two tabs (I owe / I lent), full-screen overlay | Balance sheet | `finance-balance.js`, `styles.css` |
| Link an expense as something I owe ("I owe this" in Log; link picker in Balance form) | Log Transaction > I owe this; Balance sheet > New entry > Link an expense | `finance-form.js`, `finance-balance.js`, `worker.js` (`Tx_ID`) |
| Keyboard-safe sheets (Save/Cancel never hidden by the keyboard) | every sheet | `keyboard.js`, `styles.css` |
| What-if switch: include not-counted records in totals, charts and reports | Header eye icon beside the bell (Finances only), Charts & reports header | `finance-notcounted.js` |
| Tap a chart bar or report card to list its records | Finance > Charts & reports | `finance-drill.js`, `finance-reports.js`, `finance-charts.js` |
| Push alerts: recurring bills to confirm and loans/credit due, sent once each as soon as detected (checked every 15 min, quiet 10 PM to 7 AM Manila); on by default in the installed app; on/off + test button | Profile menu > Notifications | `push.js`, `sw.js`, `worker.js` (Web Push), cron in `worker/wrangler.jsonc` |
| Profile, avatar, password | Profile | `profile.js`, `auth.js` |

## Known Gaps & Roadmap
Features not yet in the portal. Update the status when an item ships. Work top-down within each group.

| Priority | Feature | Area | Status |
|---|---|---|---|
| 1 | Recurring transactions (rent, subscriptions, salary) | Finance | Done |
| 2 | Finance export (CSV of the filtered ledger) | Finance | Done |
| 3 | Charts (spending by group, income vs expense trend) | Finance | Done |
| 4 | Monthly budgets per Main Group with progress bars | Finance | Done |
| 5 | Search and filters (text, tags, project, type) | Finance | Done |
| 6 | Duplicate detection on CSV/Excel import | Finance | Planned |
| 7 | Earnings summary per month / university | Teaching | Partly (month tiles on the dashboard; no per-university view) |
| 8 | Unpaid-record reminders (days outstanding) | Teaching | Partly (age shown on the dashboard; not in the bell yet) |
| 9 | PDF statement / invoice per school and period | Teaching | Planned |
| 10 | Calendar view of sessions | Teaching | Planned |
| 11 | Offline logging with background sync | App | Planned |
| 12 | Dark mode | App | Planned |
| 13 | PIN / biometric lock | App | Planned |
| 14 | Receipt capture from camera | App | Planned |
| 15 | Full data backup and restore | App | Planned |
| 16 | Loan interest and a link from loan payments to the ledger | Finance | Planned |
| 17 | 3-month forecast from recurring rules and loan due dates | Finance | Planned |
| 18 | Chart filters by tag (Needs only, Wants only) and fixed-bill variance flag | Finance | Planned |
| 19 | Unpaid teaching sessions in the bell | Teaching | Planned |
| 20 | Real API sign-in checks (the Worker still trusts the client user id) | Security | Planned |
| 21 | Push alerts for recurring bills and loans (once each, as detected) | App | Done |
| 22 | Balance sheet tabs + full screen; link an expense as something I owe | App + Worker | Done |
| 23 | Offline logging and offline app shell | App + Worker | Done |
| 24 | Charts & reports: group-by and multi-select filters; readable text | App | Done |
| 25 | Lotto tab: bets, result fetch (lottomatik.com, From/To date range, only new draws saved; cron after 9 PM), automatic match | App + Worker | Done (live fetch unverified) |

## Development Directives
When asked to add features, debug, or refactor, you must strictly adhere to the following rules:

1. **Enforce the Architecture via File Separation:** Group logic into its specific domain file inside the `js/` directory. Use internal namespace objects (e.g., `LoggerManager`, `RecordsManager`, `FinanceManager`).
2. **No Build Step / Native ES Modules:** Do not suggest npm packages, Webpack, or JS frameworks (React/Vue). Rely exclusively on native browser Web APIs and ES Modules (`import`/`export`).
3. **Strict Static Deployment Constraints:** The frontend is deployed via Cloudflare Pages drag-and-drop, which ONLY allows `.html`, `.css`, and `.js` files. Never suggest creating `.json` files for the frontend. Any necessary JSON configurations (like a PWA manifest) must be generated dynamically in memory using JavaScript Blobs (e.g., inside `pwa.js`). Dynamic HTML must be injected via `components.js` or domain-specific injectors.
4. **Database & Security Integrity:** All new database records MUST utilize `crypto.randomUUID()` for primary keys. The backend API must NEVER require an `api_secret` from the frontend (security is handled via strict CORS origins). D1 batch operations (`env.DB.batch`) should be used for multiple insertions or batch updates/deletions.
5. **Always Provide Full Codes:** When providing code updates or generating missing files, output the complete, unabbreviated code. Never truncate blocks using placeholders like `// ... rest of the code here`.
6. **Mandatory Completeness & Line Count Verification:** Before finalizing any code output, you MUST mentally verify the structural completeness and line count of your response against the original file. Ensure that no existing core logic, CSS, or HTML structure is accidentally removed or omitted when applying localized bug fixes or features. 
7. **Bottom-bar & heading clearance check (narrow, not a full audit).** Whenever a change adds or touches a screen, sheet or full-screen window, check only these three things at phone width (390 px) before pushing, and fix any failure:
   * **Sheets:** with the window open, the bottom bar and add button are tucked away and the lowest button of the window (Save, Cancel, Done) is reachable, i.e. `elementFromPoint` at its centre returns that button. Any new element whose id ends in `Modal` gets this automatically from the `:has` rule at the end of `styles.css`; a window that does not use that naming must hide the bar the same way.
   * **Tabs:** scrolled to the very end, the last visible control sits above the top of the bottom bar.
   * **Headings:** the first control or heading is not hidden under the top header.
   Do not use this as a reason to re-read or re-test unrelated files. Check just these, report a failure with the measured numbers, and add each new window to the clearance loop in `shelltest.cjs`.
8. **Bump the version on every deploy.** Before each push to `main` that changes anything under the frontend, set a new value in `js/version.js` (`YYYY-MM-DD.n`). Open copies of the site check that file when they regain focus, come back online, and every 5 minutes; when it differs from the version they loaded, they reload themselves (they wait while a sheet or window is open, so typing is never lost, and never reload twice in a minute for the same version). Forgetting the bump means open copies will not refresh.

9. **Keep the Feature Index current.** In the same commit that ships, changes or removes a feature, update the *Feature Index* table (what, where in the app, which file) and the *Roadmap* status, and add a changelog bullet under Deploy with the rollback branch. Before reporting a batch as done, confirm the three places agree.
10. **Verify the deploy.** After a push, confirm the Cloudflare checks for the commit succeeded (`gh api repos/gcalacdayuniv/teaching/commits/<sha>/check-runs`), and tell the user the version stamp to expect (Profile menu footer shows it, with *Check for updates*).
11. **Push last, once the work is complete.** Do all edits, tests, README updates (Directive 9) and the version bump first, and push to `main` only as the final step of the finished reply, never part-way through a task. A pause or usage limit mid-task must never leave half-done work on `main` (this is what broke the app once: a removed element was still used at start-up). Before pushing, run the real-app start-up check (`live.cjs`: the app starts, Finances shows) in addition to the feature tests; if work is interrupted before the push, nothing is deployed and the next reply finishes it. After the push, do Directive 10.

## Task
Whenever the user requests an update, refactor, or addition to the My Finances, analyze which specific module/file requires changes, draft the exact logic needed using this separated file architecture, and output the fully updated structural file scripts.

## Deploy
* **Push to `main` = deploy.** Cloudflare Workers Builds redeploys the API Worker `teachapi` from the `worker/` folder (root directory `worker`, deploy command `npx wrangler deploy`). The frontend Worker `teaching` redeploys from the repo root.
* **All Worker config lives in `worker/wrangler.jsonc`:** name, entry, compatibility date, the D1 binding (`DB`) and every non-secret setting under `[vars]` (`ALLOWED_ORIGINS`). These apply on every deploy, so change them in that file, never in the dashboard. It is `.jsonc` on purpose: wrangler prefers `.jsonc` over `.toml` and searches parent folders, so a `.toml` here would lose to the root `wrangler.jsonc` and the build would deploy the static site instead of the API. `keep_vars = true` stops a deploy from wiping dashboard-only values.
* **Secrets are never committed.** Set them in the dashboard under Worker > Settings > Variables and Secrets, as type Secret. Currently one: `GAS_WEBHOOK_URL` (the Apps Script web-app URL used for Drive uploads; anyone holding it can call the script).
* **Tables are created automatically.** Each table or column the code needs is created on first use by an `ensure*Schema` function in `worker/worker.js` (idempotent SQL, cached per instance with `once()`), so there are no manual SQL steps. To add a table, write a new `ensureXSchema = once(...)` and list it in `SCHEMA_GUARDS`.
* **Everything in the repo is public.** The frontend config serves the whole repository as static files, so `worker/wrangler.jsonc` and `worker/worker.js` are downloadable. Keep secrets out of them.
* **Rollback.** `backup/main-before-ui-merge` is `main` exactly as it was before the UI redesign and finance tools were merged. To return to it, ask Claude: "roll main back to backup/main-before-ui-merge". That adds a revert commit (no force-push, history kept) and the auto-deploy puts the old version live. For an instant fix without git, use Workers & Pages > the Worker > Deployments > Rollback in the dashboard.

* **Rollback (finance views).** `backup/main-before-finance-views` is `main` before the Charts modal, ledger views and repeat-from-record. To return to it, ask Claude: "roll main back to backup/main-before-finance-views".
* **Rollback (mobile nav).** `backup/main-before-mobile-nav` is `main` before the new bottom bar, floating speed-dial button, collapsible log-transaction items and group-order drag. Ask Claude: "roll main back to backup/main-before-mobile-nav".
* **Quick add, upcoming, undo.** `js/finance-templates.js` (FAB *Quick add*: pinned and recent records fill a new transaction dated today), `js/finance-upcoming.js` (card with recurring bills due in the next 7 days), `js/finance-history.js` (undo / redo for add, edit and delete with a toast, in the ⋮ menu, or Ctrl+Z; deleting no longer asks for confirmation). The Worker's `add_finance_records` now also returns `createdIds`. Loading skeletons and empty states live in `finance-ui.js`. Rollback: `backup/main-before-quick-tools`.
* **Swipe, search, reports.** `js/finance-swipe.js` (swipe a row left for Edit / Copy / Delete; ⋮ stays as fallback), `js/finance-search.js` (one search box plus type and project filters over the ledger), `js/finance-reports.js` (Charts > Reports tab: monthly summary and year-over-year, each exportable as PDF via jsPDF loaded on demand from cdnjs). Rollback: `backup/main-before-swipe-search-reports`.
* **Post recurring early.** Upcoming card and the Recurring list have a *Post now* button: books the next occurrence today and moves the rule on, so it is never booked twice (Worker action `post_recurring_now`). Rollback: `backup/main-before-post-early`.
* **Recurring needs confirmation.** Rules no longer book entries by themselves. Each due date shows in the Upcoming card (and the Recurring list) with *Post* or *Skip* (Worker actions `post_recurring_now`, `skip_recurring`). Rollback: `backup/main-before-confirm-recurring`.
* **Declutter + bell.** `js/finance-collapse.js`: the balance card, date range and search are collapsible (state remembered in `finCollapse`; the date chip shows the month, a dot on the search icon means filters are on). The Upcoming card is gone: the header bell (`js/finance-upcoming.js`) lists recurring entries to Post or Skip, with a red count badge. Rollback: `backup/main-before-declutter`.
* **Compact Finance header.** Net balance card is larger with Income/Expense small on its right (not collapsible); tighter spacing and shorter cards; Charts moved into the ⋮ menu; Undo/Redo are icons in the ledger card header; Excel export removed (CSV stays; Import still reads xlsx). Rollback: `backup/main-before-compact-header`.
* **Bottom-bar clearance rule.** While any `*Modal` window is open the bottom bar and add button slide away (CSS `:has` rule at the end of `styles.css`), so footer buttons are never covered. `shelltest` checks the lowest button of each sheet is reachable and that each tab's content clears the bar. Rollback: `backup/main-before-sheet-clearance`.
* **Auto-update.** `js/version.js` (the deploy stamp), `js/updater.js` (compares it with the live copy and reloads the open site; started from `app.js`). Rollback: `backup/main-before-auto-update`.
* **Account settings, simpler header, FAB order.** `js/finance-settings.js` mirrors the screen preferences (`finLedgerView`, `finLevelOrder2`, `finPinnedTemplates`, `finCollapse`, `finDateRange`) to the account through Worker actions `get_settings` / `save_settings` (table `User_Settings`, created on first use), so a new device opens as the person left it; the current month is remembered as a rule, any other range as exact dates. The ledger card no longer has Project or Record buttons (new projects are created from the transaction form; the FAB has Transaction), Charts opens from the Net Balance card, and the FAB lists Resource link, Teaching load, Quick add, Transaction from the top. The search icon sits at the far right of the view row. Rollback: `backup/main-before-account-settings`.
* **AI prompt for connecting a database.** The Import Databases window has a *Copy AI prompt* button (`js/db-connect-prompt.js`): an AI-ready brief describing the exact request the app sends (`{action:'ProfessionalFinanceDashboard'}`), the response shape (`success`, `data.transactions[]` with id, date, type, description, amount, project_name), CORS and security rules. If the app's contract in `finance.js loadExternalDatabases` changes, update the prompt. Rollback: `backup/main-before-db-prompt`.
* **Resources redesign.** One collapsible card per category (all collapsed at start) with a sticky search box (title, category, site), Expand/Collapse all, a type icon and caption per link (Doc, Sheet, Slides, Form, Drive, Video, PDF), and one ⋮ menu (Edit, Copy link, Duplicate, Delete) on every screen size. Links are escaped and only http(s) links open. Code: `js/resources.js`, panel markup in `components.js`. Rollback: `backup/main-before-resources-redesign`.
* **Archive links.** Resources ⋮ menu has *Archive* (with a 4.5 s Undo). Archived links leave the main list; an *Archive* button (with a count, shown only when something is archived) opens a full-screen plain list with search and *Restore*. Worker: column `Resource_Links.Is_Archived` (added automatically on first use) and action `archive_resource`. Rollback: `backup/main-before-archive-links`.
* **Log Transaction UX.** `js/finance-form-ui.js`: Expense/Income switch, big amount field with live `100+50 = ₱150.00` preview, Today / Yesterday chips (local date, fixing the UTC off-by-one before 8 AM Manila), description first with autofill of amount and category from a previous identical description, *Recent* category chips while the group is empty, Sub-group and Project tucked behind links (shown automatically when filled), and a Save button that reads `Save 2 records · ₱900.00`. Field ids are unchanged, so saving, editing, duplicating and templates are untouched. Rollback: `backup/main-before-log-form-ux`.
* **Compact Log Transaction.** Project input is back at the top of each item (always visible); sub-groups open from a *Sub-group* link, further levels from an *Another sub-group* link on its own line below the rows, and each row has its own × at the end (clearing it and the rows below); amount preview moved inside the amount field; tighter padding and gaps so more fits on screen. Rollback: `backup/main-before-compact-log-form`.
* **Tags and "Not counted".** Each record can be tagged *Regular?* (Fixed, Regular, Occasional, One-time) and *Type* (Need, Want, Savings; expenses only), and flagged *Don't count in net balance*; a whole project can be flagged with its Counted / Not counted button. Not-counted items stay visible (dimmed, struck through, "Not counted" chip) but are skipped by the net card, ledger totals, charts, reports and budgets (`isExcludedTx` / `normalizeLedger` in `finance-utils.js`; export keeps them). Tags are reused automatically from a previous record with the same description or group, can be typed into search ("fixed", "want", "not counted"), and recurring rules carry them to posted entries. Reports show a *Cost structure* section (recurring vs non-recurring cost and income, by regularity, by need/want; also in the PDF). Worker: columns `Regularity`, `Necessity`, `Exclude_From_Total` on `Finance_Transactions`, `Regularity`/`Necessity` on `Recurring_Transactions`, `Exclude_From_Total` on `Projects` (added automatically by `ensureTagsSchema`), action `set_project_excluded`. Rollback: `backup/main-before-tags`.
* **Balance sheet.** `js/finance-balance.js`: loans you owe and credit you gave, each with a due date, progress bar and payment history (Pay / Collect, over-payment blocked). Opens from the line under *Net Income* on the net card or ⋮ > Balance sheet. The net card now reads **Net Income** (income − expenses, unchanged by loans) with a **Cash** line = Net Income + money borrowed − loan payments − credit given + collections, for the date range shown. Worker: tables `Balance_Items`, `Balance_Payments` (created on first use by `ensureBalanceSchema`) and actions `get_balance`, `save_balance_item`, `delete_balance_item`, `add_balance_payment`, `delete_balance_payment`. No interest tracking yet. Rollback: `backup/main-before-balance-sheet`.
* **Tag cleanup, baseline, what changed, loan alerts.** `js/finance-tagup.js` (⋮ > Tag cleanup, or the button in Reports > Cost structure): untagged records grouped by description, biggest first; one tap tags every record in the group (sent through `add_finance_records`, attachments untouched). Monthly report gains *Monthly baseline* (average Fixed + Regular spend of the last 3 months with data), *Cash covers N months*, and *What changed vs last month* (top 3 rises and falls by group, in words; also in the PDF). The bell lists loans/credit overdue or due within 7 days (tap opens the balance sheet); overdue ones count on the badge. Rollback: `backup/main-before-tagup-baseline`.
* **Tags on import.** CSV/Excel import reads optional columns *Regularity*, *Need/Want* and *Not Counted* (Yes/No); the import window has *Defaults for blank cells* (a value in the file always wins). Export CSV and the template include the same three columns, so a file round-trips. Connected databases: the other API may send `regularity`, `necessity` and `exclude` per record; each database has default tags (set when adding it, editable from the tag icon in Profile > Import Databases; columns `Default_Regularity`, `Default_Necessity`, `Default_Exclude` on `Imported_Databases`, added automatically; action `update_imported_db_defaults`) used when a record arrives without them. The worker keeps only valid tag values. The Copy AI prompt describes the optional fields. Rollback: `backup/main-before-import-tags`.
* **Teaching load screen redesign.** `js/hours-logger.js` + the `#logPanel` in `components.js`: one card per subject (hours quick chips, rate remembered per subject, first/last class, auto end time), a live line per subject ("Every Tuesday · 4 sessions · 12 hrs · ₱4,800"), review-dates chips (tap to skip a holiday), sessions already saved for the same subject, date and start time are skipped automatically (tap to include), duplicate-for-another-day, school remembered, inline errors (no alerts), a totals line and "Save N sessions". Date maths is local (no UTC shift). Worker unchanged (`add_hours_batch`). Rollback: `backup/main-before-teaching-load-ui`.
* **Teaching dashboard (Records) redesign.** `#viewPanel` in `components.js` + `js/records-viewer.js`: month stepper chip (tap for a custom range or "Show all time"), summary tiles (rendered hrs + sessions, paid + last paid date, unpaid + age of the oldest outstanding session, red past 30 days), All / Unpaid / Paid segmented tabs, search by subject or school, sessions as cards grouped by week or by subject (toggle remembered) with subtotals, per-row status ("Unpaid · 12d", "Upcoming", "Paid Dec 6"), and a selection bar (count, total, Mark paid, Edit, Duplicate, Delete) that appears only when rows are picked. The existing modals (payment, edit, duplicate, summary) are unchanged and still read the checked rows. Rollback: `backup/main-before-teaching-dashboard`.
* **Log Transaction, tighter.** Main group and the *+ Sub-group* button share one row; Regular?, Type and *Don't count* share one row. Rollback: `backup/main-before-form-tighten`.
* **Log Transaction declutter.** The form is now a full-screen window on every device; Regular?/Type tags are two dropdowns on one row instead of two chip rows (hidden fields `finReg_`/`finNec_` still hold the values). Rollback: `backup/main-before-form-declutter`.
* **More loans/credit for the same person, keyboard fix.** Balance sheet: *+ More* on any entry (or *Add more* on a person's group) opens a new entry prefilled with the same lender/borrower; the form shows that it joins their existing balance, and several open entries for one person are grouped with a combined total. Each entry keeps its own date, due date and payments, so alerts and cash stay exact. On-screen keyboard: `js/keyboard.js` measures the visible area and `styles.css` lifts every open sheet above it, so Save/Cancel stay reachable. Rollback: `backup/main-before-more-loans-keyboard`.
* **Balance tabs, full screen, linked expenses.** The Balance sheet is now a full-screen overlay with two tabs: *I owe* and *I lent*. A new expense can be ticked *I owe this* (lender + optional due date) in Log Transaction, which files a loan in the same save; or an existing expense can be picked in *New entry > Link an expense*. `Balance_Items.Tx_ID` (self-migrating) holds the link; one expense links to one entry. Deleting the expense removes its loan if nothing was paid, otherwise keeps it unlinked. Editing the expense later does not resync the loan amount. Rollback: `backup/main-before-balance-tabs-link`.
* **Borrow more / Lend more.** On a balance card the old *+ More* is now *Borrow more* (loans I owe) or *Lend more* (credit I gave): it adds a dated line item to the same entry that raises the balance (shown in history as *Borrowed more* / *Lent more*), like Pay/Collect in reverse. Cash line moves the opposite way to a payment. Removing an addition is blocked while payments already cover it. A separate entry for the same person is *New entry* on the group header. Rollback: `backup/main-before-borrow-more`.
* **Dashboard keeps its place after a save.** `renderCards` now remembers which group cards and day cards were open and the scroll position, and restores them after any re-render (save, edit, delete, undo, refresh). Date range and filters were already kept. Rollback: `backup/main-before-keep-state`.
* **Offline logging.** The service worker now keeps a copy of the app (network first, so updates still win), so the app opens with no signal. The last ledger is cached on the device and shown read-only; a bar above the list says *Offline*. A new transaction saved with no connection (or when the request fails) is stored in `localStorage` (`mf_offline_q_<user>`) with a client-made id, shows in the list with a clock icon, and is sent automatically when the connection returns, on app open, and on tab focus. The Worker uses that id as the record id with `INSERT OR IGNORE` (and a fixed id for its linked loan), so a retry never duplicates. Edits, deletes, new projects and balance changes still need a connection. A record the server rejects is kept and flagged: tap the bar to discard or retry. Rollback: `backup/main-before-offline`.
* **Charts & reports: grouping and filters.** Spending can be grouped by main group, sub-group 1-5, regularity, necessity, project or month (tap a bar to list its records). A *Leave out* panel of checkboxes (type, main group, regularity, necessity, project, sub-groups 1-3) removes what you tick from Spending, Trend and Reports: a row is hidden if it matches any ticked value in any list; picks show as removable rose chips and persist across tabs until cleared. Budgets always use everything and hide the bar. Also fixed: the window used dark-mode text colours on a white surface, making labels and totals almost invisible on dark-mode phones; charts are now always dark-on-white like the rest of the app. Rollback: `backup/main-before-chart-filters`.
* **Tag cleanup from Charts.** The *Tag N untagged records* button inside Charts & reports did nothing visible: the Tag cleanup window lived in the main view (z-110), underneath the full-screen Charts window (z-120). It is now appended to the page at z-130, and the charts redraw when it closes. Rollback: `backup/main-before-tagup-layer`.
* **Edit from a chart list.** Tapping a record in a Charts & reports list (the bottom-sheet opened from any bar or card) opens it in the normal edit form, raised above the list (inline z-index 150, cleared on close). After saving, the list rebuilds from fresh data and keeps its scroll place. Only pending (offline) rows are not tappable; imported rows open like in the main list. `normalizeLedger` rows now carry `rawId`. Rollback: `backup/main-before-drill-edit`.
* **Edit form moved to the page (iPhone layering).** On iPhone Safari `#main-view` (`-webkit-overflow-scrolling: touch`) is its own layer, so a window inside it can't rise above the Charts and list windows whatever its z-index; the edit form therefore opened underneath and looked like "nothing happens". `#financeRecordModal` is now appended to `<body>` right after the finance panel is injected (any older copy is removed first); the harness test emulates the iOS layer with `isolation: isolate` on `#main-view`. Rule of thumb: any window that must open above Charts lives on `<body>`. Rollback: `backup/main-before-edit-layer`.
* **Filters are exclusions.** Ticking a value in Charts & reports now leaves it out instead of keeping only it (easier with long lists such as Day 0, Day 1...). Button reads *Leave out n*; subtitle shows *n left out*. Rollback: `backup/main-before-leave-out`.
* **Leave-out panel folds away.** The ticked values show as one scrolling line of chips instead of wrapping, the panel is capped at 32% of the screen height with a sticky *Done* button, and it also folds when the figures are tapped, so many exclusions never cover the chart. Rollback: `backup/main-before-leave-out-collapse`.
* **Lotto tab.** The bottom-bar *Profile* tab is now *Lotto* (`#/lotto`, `lottoPanel`); Profile still opens from the header avatar. Add bets (game, draw date on a valid draw weekday, 6 numbers or Quick pick, amount), see them as balls that turn green when matched, and get WON when 3 or more numbers match (jackpot share = jackpot / winners when known; other prize amounts are not invented, claim at a PCSO outlet). *Fetch results* and the 15-minute cron (after 9 PM Manila on draw days) read the monthly pages `lottomatik.com/lotto-results/<YYYY>/<MM>` (date headings, then one card per game with Jackpot, Winners and six balls; one page per month in the range, up to 5 months; PCSO and inquirer.net block server requests and were removed) in `worker/lotto.js` and store rows in `Lotto_Results` (tables `Lotto_Results`, `Lotto_Bets` self-migrate). The Lotto tab has From/To dates for *Fetch results* (max 3 months); draws show the pot and number of winners. Results outside the range, on a non-draw weekday or with invalid numbers are discarded. Typed results are the fallback and are replaced by official ones. The live fetch could not be tested from the build sandbox, so check it after deploy. 4D/3D/2D/6D not included. Rollback: `backup/main-before-lotto`.
* **Lotto bets: several lines, no amount, no quick pick.** One bet card (game + draw date) now holds up to 20 lines of 6 numbers (*Add another line*, × to remove); stored in `Lotto_Bets.Numbers` as `1-2-3-4-5-6|7-8-...`, old single-line bets still read. The card shows each line's match count and wins when any line matches 3 or more. Amount field and Quick pick removed from the form (the column stays, unused). Rollback: `backup/main-before-lotto-lines`.
* **Lotto draw results as a simple list.** The Draw results tab is one flat list (date, game, balls, pot, winners; balls matching my bets are green), newest first. The From/To dates in the header card filter the list and are also the range for *Fetch results* (default: 1st of the month to today); game chips (All, 6/58, 6/55, 6/49, 6/45, 6/42) filter by game. `get_lotto` takes `from` to load older results. Rollback: `backup/main-before-lotto-list`.
* **Lotto bet date picker.** The draw date in *Add bet* is a normal date picker (any date). A hint shows the game's draw days; saving on a day with no draw for that game is refused with those days. Rollback: `backup/main-before-lotto-datepick`.
* **Directive 11.** Push only as the last step of a completed reply, after tests including the real-app start-up check. No rollback needed (docs only).
* **Startup fix.** Removing the old drawer deleted the `#logout-btn` element that `auth.js` still bound, which stopped app start-up and left Finances blank; the binding is now optional (Log Out lives on the Profile page). Lesson for rule 7: when removing an element, grep for its id in `js/`. Rollback: `backup/main-before-startup-fix`.
* **Profile is a page.** Profile is now `#/profile` inside the main view (section `#accountMenu`, built in `components.js`), like Records, Finances and Resources; the sliding drawer is gone. This also fixes the Profile content: the older drawer markup that `components.js` used to overwrite it with was removed, so the inline-edit form (name, username, contact, email, photo), Import Databases, Change Password, Notifications, version/update check and Log Out all show. The not-counted eye switch is always shown on Finances. Rollback: `backup/main-before-profile-page`.
* **Header: titles and switch.** The header title follows the page (My Records, My Finances, My Resources, My Profile while Profile is open; `window.syncHeader` in `app.js`). The not-counted eye switch now sits beside the bell, on Finances only. Rollback: `backup/main-before-header-titles`.
* **Include not counted (what-if view).** A switch on the Net Income card (and in Charts & reports) adds records marked "Don't count" and excluded projects back into totals, ledger, charts and reports; it only changes the view, is remembered on the device, and shows only when something is not counted (`finance-notcounted.js`). Rollback: `backup/main-before-include-notcounted`.
* **Import database mapping.** `mapExternalRow` now reads main group, sub-group(s), regularity, need/want, counted/exclude, notes and more from the other API when sent, matching names ignoring case/spaces/dashes ("Main Group" = `main_group`); anything missing uses the defaults set in the Import Databases window, with "Imported Data" as the last-resort label. Project name stays optional (empty = ordinary income and expenses). The copyable AI prompt (`db-connect-prompt.js`) documents all of this. Rollback: `backup/main-before-import-mapping`.
* **Tap to see the records.** In Charts & reports, tapping a Spending-by-group bar, a cost-structure bar (regularity, need/want, income) or a Recurring/Regular income card opens a list of the records behind it, with a count and total that match the number tapped (`finance-drill.js`, modal `financeDrillModal`). Rollback: `backup/main-before-drilldown`.
* **Teaching earnings tagged Regular.** Teaching income rows (built from paid hours) carry the Regular tag in the ledger, charts and the Regular-vs-irregular reports. Rollback: `backup/main-before-teaching-regular`.
* **Push alerts on detection.** Cron is now `*/15 * * * *`; the Worker pushes only alerts not announced before (table `Push_Sent`, keyed by rule+due date or loan+state), retries rejected pushes, stays quiet 22:00 to 07:00 Manila. The installed app turns notifications on by itself (first tap asks permission; turning it off in Profile is remembered). Rollback: `backup/main-before-push-detect`.
* **Push reminders.** Profile menu > *Notifications* subscribes the device; the Worker cron `0 0,9 * * *` UTC (8:00 and 17:00 Manila) sends an empty-payload Web Push when a recurring rule is due or a loan/credit is overdue or due within 3 days; the service worker fetches generic text (counts only, no amounts) from `get_push_summary`. VAPID keys are generated by the Worker and stored in D1 `Push_Config`; dead subscriptions are deleted. iPhone/iPad need the app added to the Home Screen first. Rollback: `backup/main-before-push-alerts`.
* **Updater hardening, version display, Feature Index.** `js/updater.js` now ignores windows hidden by style, shows an *Update ready · tap to refresh* pill when a window keeps an update waiting, clears cached copies and reloads on a fresh URL; Profile menu footer shows the running version with *Check for updates*. README gained the *Feature Index*, new roadmap rows and Directives 9 and 10. Rollback: `backup/main-before-updater-hardening`.
