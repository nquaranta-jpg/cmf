# crownmerchantfinancial.com: notes for Claude

## Publish all new content to Insights & News (standing rule from Nick, Nov 2026)

Any time content is created by Nick or for Nick that belongs on the CMF site
(a guide, an explainer, a tool, a workshop, a case study, a press item, an
announcement, a report or white paper), publish it on the site the way
apollo.com publishes its Insights & News:

1. If it needs a page, build it in the site's design system (shared masthead and
   footer, `css/society.css` page system or `css/strategy.css`, Cormorant
   Garamond headings, Inter text, navy and blue palette).
2. Add a row to the Google Sheet "CMF Website: Insights & News", tab
   "Insights" (https://docs.google.com/spreadsheets/d/1oQ734CY_Grh1pPM08VTEqC0q6J6QCt5wOnBni60PiM0/edit),
   using the Google Sheets connector: Show (tick), Date (YYYY-MM-DD), Type
   (Insight | Guide | Tool | Workshop | News), Category, Title, Summary
   (one or two plain-English sentences), Link (a site path like /products/iul
   or a full https link), Featured (tick at most one; if several are ticked,
   the newest wins).
3. The site reads the sheet through `netlify/functions/insights.mjs` and shows
   the row on `/insights` (with type filters) and in the homepage Insights &
   News section (latest three items that are not guides, since guides have
   their own homepage section) within about 5 minutes. Also add the same item
   to `data/insights.json`, the fallback snapshot used if the sheet can't be read.
   Then run `node scripts/build-static-insights.mjs`: it writes the snapshot into the static HTML of `/insights`
   and the Insights & News section of `llms.txt`, so AI crawlers that don't run JavaScript see every article
   (`tests/insights-static.test.ts` fails if they are out of sync; the Netlify build also runs it).

Do NOT add posts from Nick's personal blog (nicholasquaranta.com). The blog stays
separate from the CMF site.

## Shipping

- Work on a branch and open a pull request; merging to `main` deploys to
  production on Netlify. Nick approves each merge.
- GitHub runs the type check and tests on every pull request
  (`.github/workflows/tests.yml`). Never merge while the Tests check is red.
- Never state facts about licensing, carriers, compensation or programs that
  Nick has not confirmed. Nick is individually licensed in all 50 states.
- No em dashes in outreach copy.

## Search for agents (Nov 28 2026)

- `GET /.well-known/search?q=` (also `QUERY`/`POST` with a text or `{"q"}` body) returns the site's own pages that match,
  in Markdown, the same contract as Cloudflare's "Search for Agents" (the site is on Netlify, not Cloudflare). Function
  `netlify/functions/agent-search.mjs`, logic in `netlify/functions/lib/agentsearch.mjs` (HTML to Markdown, sections, BM25;
  CMF Launch and careers pages weigh 0.6), index built at deploy by `scripts/build-search-index.mjs` from `sitemap.xml`, the
  VGLI calculator and `data/insights.json` into `lib/search-index.mjs` (gitignored). Every indexed page carries the
  `agent:instructions`, `agent:endpoint`, `agent:method` and `agent:documentation` meta tags; a new page added to the sitemap
  needs them too (the test fails otherwise). Listed in `llms.txt`. Test: `tests/agentsearch.test.ts`.

## MCP Registry listing (Nov 28 2026)

- The public connector at `/mcp` is listed in the official MCP Registry as `com.crownmerchantfinancial/life-insurance`
  (`server.json` at the repo root, not served). Ownership of the domain is proved by `/.well-known/mcp-registry-auth`
  (an Ed25519 public key); keep that file, or the listing can't be updated. To publish a new version: bump `version`,
  sign a fresh RFC 3339 UTC timestamp with the matching private key (not stored in the repo; a new key pair can replace
  the file), POST `{domain, timestamp, signed_timestamp (hex)}` to `https://registry.modelcontextprotocol.io/v0/auth/http`,
  then POST `server.json` to `/v0/publish` with the returned token.

## CMF Media (Dec 13 2026)

- `/media`: Conrad Farinola interviews Chicago business owners on video. To add an interview, add one entry at the top of
  `js/media-interviews.js` (the fields are explained there; YouTube and Vimeo play on the page, other links open in a new
  tab) and run `npx vitest run tests/media.test.ts`. With the list empty the page shows "First interviews coming soon".
- Interview requests go to `netlify/functions/media-request.mjs`: saved in the `media-requests` Netlify Blobs store, posted to
  the Telegram group and emailed to Conrad. The page promises owners their details are only used to set up the interview, so
  never send them to `lead.mjs`, the CMF app or any lead list.

## Quote requests into the CMF app, guide pages, public files (Dec 15 2026)

- `netlify/functions/lib/siteleads.mjs` decides what `lead.mjs` (and the no-JavaScript fallback) posts to the app's
  `/api/site-leads`. Video leads always go, unchanged. Every other quote request goes only with `ALL_LEADS_TO_APP=on`, with
  `channel` and `page`; turn it on after the app takes those fields. Text sign-ups, workshops, careers, media, investors and
  Launch never go. `js/masthead.js` remembers how a visit began (this tab only) and the forms send it.
- A lead the app missed is kept in the private `app-retry` Blobs store and retried every 10 minutes for up to 3 days
  (`netlify/functions/app-retry.mjs`, logic in `lib/appretry.mjs`). The app tells a repeat by its note, which starts with the
  Chicago day it arrived, so a try that may have landed is only repeated that same day. Never return or log what is stored.
- A page with its own quote form: give the form an id ending in `LeadForm`, load `js/form.js`, and put the page's name in
  `data-default` on the hidden `utm_source` so Telegram and the dashboard show it. See `/sba-life-insurance`, `/policy-review`.
- `/sba-life-insurance` quotes SBA SOP 50 10 8.1 (effective Oct 1 2026). When SBA issues a new version, recheck Section A,
  Ch. 5, "Life Insurance" and the date on the page. CMF is not a lender: never offer or promise a loan there.
- The whole repo is published. A new top-level file or folder must be blocked in `netlify.toml` or added to the public list
  in `tests/public-files.test.ts`, which fails until it is one or the other.
