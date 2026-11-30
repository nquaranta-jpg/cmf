# Crown Merchant Financial — crownmerchantfinancial.com

Static site on Netlify (publish = repo root, no build step) with Netlify
Functions for lead capture, plus **CMF Launch**, the agent-facing growth
platform under `/launch`.

## Structure

```
index.html, quote.html, products/…     consumer site (final expense, term, IUL, annuity)
launch/                                CMF Launch marketing pages + client platform
css/, js/                              shared plain CSS/JS (variables.css = brand tokens)
netlify/functions/                     backend (Supabase via service role)
supabase/                              SQL to create/seed the CMF Launch tables
dashboard/                             internal agent dashboard (PIN-gated)
```

Local dev: `npx netlify dev` (pulls env vars from the linked Netlify site).

## Lending (retired)

CMF no longer arranges loans of any kind (Oct 2026). The `/lending` pages,
their CSS/JS and the `lending-inquiry` function were removed; `/lending` and
`/lending/*` now return 404 with the noindex `gone.html` page (see
`netlify.toml`). Do not re-add lending, factoring or capital-desk copy.

## Site visitors (tagged email links)

First-party tracking of people we email. A link like
`https://crownmerchantfinancial.com/launch?v=<token>` identifies the person it
was sent to: `js/visit.js` moves the token into a first-party `cmf_v` cookie,
strips it from the address bar, and reports page views and time on page to
`/api/visit` (which re-sets the cookie server-side, because Safari expires
script-set cookies after 7 days). It must stay the first, non-deferred script
in `<head>` so the token is gone before `js/tracking.js` or any ad pixel reads
the URL. Links can only point at pages in `TRACKED_PAGES`
(`lib/visits.mjs`); a test checks that list against the HTML. Add a new page
there and to its `<head>` together. Visitors who never clicked a tagged
link are not tracked. No third party, no database: everything lives in the
`visits` Netlify Blobs store (layout in `netlify/functions/lib/visits.mjs`).

- **Make links:** `/dashboard/visitors.html` (dashboard PIN) → "Make tagged
  links". One email always gets the same token. Bulk: paste a CSV
  (`email`, optional `name`, `lead_id`, `url`) and download it back with a
  `link` column for mail merge.
- **See who's visiting:** same page, "Who's visiting". Hot = 2+ visits in a
  week or 2+ minutes on site. Click a row for the full history and a delete
  button for privacy requests.
- **Alerts:** a new visit (after 30 quiet minutes) posts to Telegram, at most
  once per person per 6 hours. Chat: `VISIT_TELEGRAM_CHAT_ID`, else
  `TELEGRAM_CHAT_ID`.
- **CMF agent app (primer emails):** the app mints each primer's token with
  the lead's ID (`CMF_SITE_KEY` in both Netlify sites). Every event for those
  people is posted to the app's `/api/site-visits` (`CMF_APP_URL`, default
  https://app.crownmerchantfinancial.com), which moves the lead up the dial
  queue and tasks the agent working it. Telegram then fires only for the
  owner's own leads (the app answers `alerted: "owner"`) or when the app
  can't be reached. Details: the app repo's CLAUDE.md, "Website visits from
  the primer".
- **Scripts/other apps:** `POST /api/visit-admin?action=mint` with header
  `X-Track-Key: $CMF_SITE_KEY` (set that env var first; the key can only
  mint, never read or delete) and
  `{ "email", "name", "source", "lead_id", "url" }` or `{ "rows": [...] }`
  (200 max). Returns `link`.
- **Guards:** a view only counts after a scroll/tap/click/keypress (email
  security scanners open links too); bot user agents, Global Privacy Control
  and the opt-out button on `/privacy` are honored; 200 events per token per
  hour and 5,000 stored events per person (Blobs 8 has no conditional writes,
  so simultaneous beacons can slip past the hourly cap; the 5,000 ceiling
  bounds storage).
- **Compliance:** visiting the site is not consent to call or text; the
  agent app's calling rules (consent, DNC, hours) are unchanged. Deleting a
  person on the dashboard also clears the agent app's copy of their visits.
  The `/privacy` section "Links in our emails" describes it (draft for
  counsel).

## CMF Launch

Routes: `/launch` (funnel), `/launch/leads`, `/launch/ads`, `/launch/training`,
`/launch/match`, `/launch/login`, `/launch/app` (client dashboard).

Backend functions:

- `launch-forms.mjs` — all public forms (IUL opt-in, lead inquiry, ads
  application, training consult, Match application) → `launch_submissions`
  table + Telegram notification. Spam protection: honeypot, time-trap,
  disposable-email blocklist, per-IP rate limit, Turnstile (when
  `TURNSTILE_SECRET_KEY` is set).
- `launch-api.mjs` — login (email/password, scrypt hashes, HMAC session
  tokens), dashboard data, lead status updates, CSV export.
- `launch-meta-webhook.mjs` — Meta Lead Ads webhook (stub; see below).

### Setup (one time)

1. In the Supabase SQL editor (same project the consumer `lead.mjs` uses),
   run `supabase/launch_schema.sql`, then `supabase/launch_seed.sql`.
2. That's it — `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` are already set in
   Netlify for the consumer functions.

### Demo mode & demo login

Sign in at `/launch/login` with **demo@cmflaunch.com / LaunchClient2026!**.

- Before the SQL is run, `launch-api.mjs` serves a built-in sample dataset
  (banner shows "Demo mode"); status/note edits don't persist.
- After the seed runs, the same login hits the real seeded rows.
- **Production:** set `LAUNCH_DEMO=false` in Netlify to disable the built-in
  fallback, and delete/deactivate the demo row in `launch_clients`.

### Creating client accounts

No self-signup. Insert a row into `launch_clients`; generate the password hash with:

```bash
node -e "const c=require('crypto');const s=c.randomBytes(16).toString('hex');console.log('scrypt\$16384\$'+s+'\$'+c.scryptSync(process.argv[1],s,64).toString('hex'))" 'TheirPassword'
```

Set `plan` (`leads_starter|leads_pro|leads_elite|ads_managed|training`) and
`monthly_ad_budget` for ads clients. Assign leads by setting
`launch_leads.client_id`; log spend in `launch_spend_entries` (one row per
client per day).

### Exports

CSV of submissions or leads (uses the internal dashboard's `DASHBOARD_PIN`):

```
/.netlify/functions/launch-api?action=export&type=submissions&pin=<DASHBOARD_PIN>
/.netlify/functions/launch-api?action=export&type=leads&pin=<DASHBOARD_PIN>
```

### Plug in real pricing

- `launch/leads.html` — tier cards show `$XXX` placeholders; replace prices
  and bullet lists in the three `.tier-card` blocks, and delete the
  "placeholder pricing" notes.
- `launch/index.html` — FAQ answer under "What do the tiers cost?".

### Plug in payment links

No payments are wired yet (`billing_status` is a placeholder). When ready
(e.g. Stripe Payment Links): point the tier-card "Inquire" buttons on
`launch/leads.html` at your payment links, and swap the ads/training form
success messages to link checkout. Update `launch_clients.billing_status`
from your payment provider's webhooks.

### Plug in Meta Lead Ads webhook credentials

Set in Netlify env vars:

- `META_VERIFY_TOKEN` — any random string; used for the subscription handshake
- `META_APP_SECRET` — from your Meta app (enables signature verification)
- `META_PAGE_ACCESS_TOKEN` — page token with `leads_retrieval`

Then subscribe the page to the `leadgen` field with callback URL
`https://crownmerchantfinancial.com/.netlify/functions/launch-meta-webhook`,
and finish the two `TODO(meta)` items in `launch-meta-webhook.mjs`
(page→client mapping and lead-type mapping). Raw webhook events are already
archived in `launch_submissions` so nothing is lost meanwhile.

### Env vars (all in Netlify)

| Var | Status | Purpose |
| --- | --- | --- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | existing | all DB access |
| `DASHBOARD_PIN` | existing | internal dashboard + Launch CSV exports |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_GROUP_CHAT_ID` | existing | form notifications |
| `TURNSTILE_SECRET_KEY` | optional | bot challenge on forms |
| `LAUNCH_SESSION_SECRET` | optional | dedicated HMAC key for Launch sessions (falls back to `SUPABASE_SERVICE_KEY`) |
| `LAUNCH_DEMO` | optional | set `false` in production to kill the demo fallback |
| `META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_PAGE_ACCESS_TOKEN` | todo | Meta Lead Ads webhook |
| `NYA_MCP_URL` | optional | base URL of Nya's MCP server for the `/mcp` connector's term life tools (`quote_term_life`, `start_application`, `application_status`); defaults to Nya's production URL `https://apply.crownmerchantfinancial.com/api/mcp`. The client name is appended (`/cmf-chatgpt`, `/cmf-muse`, `/cmf-claude` or `/cmf`). |

## Contact cards

`/card/` is Nick's card. Agents' cards live at `/card/<slug>/` and are generated from it:
edit `scripts/card-agents.json`, then run `node scripts/build-cards.mjs` (needs Playwright for
the preview images). Agents without a phone number are skipped, and an agent without an NPN gets no NPN line. Each new agent also
needs a `/card/<slug>` redirect and a vCard header in `netlify.toml`. Each agent opens
`/card/<slug>/#me` once on their phone to show the send buttons.

## Insights & News

`/insights` and the homepage Insights & News section render the Google Sheet
"CMF Website: Insights & News" through `netlify/functions/insights.mjs` (cached
5 minutes at the edge), falling back to `data/insights.json`. To publish new
content, add a row to the sheet. See `CLAUDE.md` for the full rule. The personal blog
(nicholasquaranta.com) is intentionally not included.
