import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
// @ts-expect-error plain .mjs without types
import { cleanPage, deriveChannel, leadChannel, pageOfUrl } from "../netlify/functions/lib/siteleads.mjs";

const root = join(__dirname, "..");

describe("how they found us", () => {
  it.each([
    [{}, "website"],
    [undefined, "website"],
    [{ utm_source: "newsletter", utm_medium: "email" }, "website"],
    [{ utm_source: "sba-life-insurance", utm_medium: "page" }, "website"],
    [{ referrer: "somebodysblog.com" }, "website"],
    [{ referrer: "mail.google.com" }, "website"],
    [{ referrer: "notchatgpt.com" }, "website"],
    [{ referrer: "l.facebook.com" }, "website"],
    [{ utm_source: "google", utm_medium: "cpc" }, "ad"],
    [{ utm_source: "Facebook", utm_medium: " Paid_Social " }, "ad"],
    [{ gclid: "Cj0KC" }, "ad"],
    [{ gclid: "Cj0KC", referrer: "www.google.com" }, "ad"],
    [{ utm_source: "adwords" }, "ad"],
    [{ utm_source: "tiktok", utm_medium: "video", utm_campaign: "nanny-ai" }, "video"],
    [{ utm_source: "smith-cpa", utm_medium: "partner" }, "partner"],
    [{ utm_source: "x", utm_medium: "affiliate" }, "partner"],
    [{ utm_source: "chatgpt.com" }, "assistant"],
    [{ referrer: "www.perplexity.ai" }, "assistant"],
    [{ referrer: "gemini.google.com" }, "assistant"],
    [{ referrer: "copilot.microsoft.com" }, "assistant"],
    [{ referrer: "www.google.com" }, "search"],
    [{ referrer: "google.co.uk" }, "search"],
    [{ referrer: "duckduckgo.com" }, "search"],
    [{ referrer: "search.yahoo.com" }, "search"],
    [{ utm_source: "google", utm_medium: "organic" }, "search"],
    [{ utm_source: 7, utm_medium: {}, gclid: null, referrer: [] }, "website"],
  ])("%j is %s", (tags, channel) => expect(deriveChannel(tags as never)).toBe(channel));

  it("the form's own tags win, then how the visit began", () => {
    expect(leadChannel({ utm_medium: "partner", arrival: { referrer: "www.google.com" } })).toBe("partner");
    expect(leadChannel({ utm_source: "policy-review", utm_medium: "page", arrival: { gclid: "yes" } })).toBe("ad");
    expect(leadChannel({ arrival: "junk" })).toBe("website");
    expect(leadChannel({ arrival: null })).toBe("website");
  });

  it("only takes a path on this site as the page", () => {
    expect(["/", "/quote", "/for/founders/", "/products/Term-Life.html", "/index.html", "/launch/index.html", "/quote?name=Mia#x"].map(cleanPage))
      .toEqual(["/", "/quote", "/for/founders", "/products/term-life", "/", "/launch", "/quote"]);
    expect(["//evil.test", "https://evil.test/a", "quote", "/a b", "/<script>", "/a//b", "/mia@x.test", "", null, 4, {}].map(cleanPage)).toEqual(Array(11).fill(""));
    expect(cleanPage("/" + "a".repeat(500))).toHaveLength(80);
    expect([pageOfUrl("https://crownmerchantfinancial.com/policy-review?x=1"), pageOfUrl("junk"), pageOfUrl(null)]).toEqual(["/policy-review", "", ""]);
  });
});

/** Runs js/masthead.js on a page that has no menus and returns what a form there would send. */
function visit(store: Map<string, string>, path: string, { search = "", ref = "" } = {}) {
  const window: any = {};
  vm.runInNewContext(readFileSync(join(root, "js/masthead.js"), "utf8"), {
    window, URL, URLSearchParams, JSON,
    document: { referrer: ref, querySelectorAll: () => [] },
    location: { pathname: path, search, host: "crownmerchantfinancial.com" },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
  });
  return JSON.parse(JSON.stringify(window.cmfArrival()));
}

describe("the site remembers how a visit began", () => {
  const SITE = "https://crownmerchantfinancial.com";

  it("from the first page to the quote form", () => {
    const tab = new Map<string, string>();
    visit(tab, "/for/founders", { ref: "https://www.google.com/" });
    const sent = visit(tab, "/quote", { ref: `${SITE}/for/founders` });
    expect(sent).toEqual({ page: "/for/founders", arrival: { utm_source: "", utm_medium: "", gclid: "", referrer: "www.google.com" } });
    expect(leadChannel(sent)).toBe("search");
  });

  it("a later ad click replaces it, an untagged page doesn't", () => {
    const tab = new Map<string, string>();
    visit(tab, "/", { ref: "https://www.bing.com/" });
    expect(leadChannel(visit(tab, "/insights", { ref: "https://example.org/" }))).toBe("search");
    expect(leadChannel(visit(tab, "/", { search: "?wbraid=abc", ref: "https://www.google.com/" }))).toBe("ad");
    // The click's own id stays in the browser.
    expect([...tab.values()].join()).not.toContain("abc");
  });

  it("only the quote page hands over the page before it", () => {
    expect(visit(new Map(), "/products/iul", { ref: `${SITE}/insights` }).page).toBe("/products/iul");
    expect(visit(new Map(), "/quote", { ref: "https://www.google.com/" }).page).toBe("/quote");
  });

  it("both quote forms send it", () => {
    for (const f of ["js/form.js", "js/quote.js"]) {
      const src = readFileSync(join(root, f), "utf8");
      expect(src, f).toContain("window.cmfArrival");
      expect(src, f).toMatch(/page: visit\.page,\s+arrival: visit\.arrival,/);
    }
  });
});

it("workshop, media, investor, guide and Launch forms have no way into the app", () => {
  const dir = join(root, "netlify/functions");
  const senders = readdirSync(dir).filter((f) => /\.(mjs|ts)$/.test(f) && /siteleads|videolead|appretry|site-leads|app-retry/.test(readFileSync(join(dir, f), "utf8")));
  expect(senders.sort()).toEqual(["app-retry.mjs", "lead.mjs", "submission-created.mjs"]);
});

describe("the no-JavaScript fallback form", () => {
  let calls: { url: string; body: any }[] = [];
  beforeEach(() => {
    calls = [];
    vi.resetModules();
    vi.stubEnv("CMF_SITE_KEY", "test");
    vi.stubEnv("ALL_LEADS_TO_APP", "on");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "test");
    vi.stubEnv("TELEGRAM_CHAT_ID", "1");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      if (String(url).includes("site-leads")) throw new TypeError("down");
      return Response.json({ ok: true });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const send = async (over = {}, form_name = "product-lead") => {
    // @ts-expect-error plain .mjs without types
    const { handler } = await import("../netlify/functions/submission-created.mjs");
    const data = { name: "Mia <b>Deli", email: "mia@acme-deli.test", phone: "3125550391", ageRange: "40-49", productInterest: "term-life", referrer: "https://crownmerchantfinancial.com/sba-life-insurance", ...over };
    const res = await handler({ body: JSON.stringify({ payload: { form_name, data } }) });
    expect(res.statusCode).toBe(200);
    return { app: calls.filter((c) => c.url.includes("site-leads")), telegram: calls.filter((c) => c.url.includes("telegram")) };
  };

  it("sends the quote request with its page, and Telegram gets it even when the app is down", async () => {
    const { app, telegram } = await send();
    expect(telegram).toHaveLength(1);
    expect(app[0]!.body).toEqual({
      name: "Mia bDeli", email: "mia@acme-deli.test", phone: "3125550391", video: "", platform: "", about: "Term Life, age 40-49.",
      sms_consent: false, channel: "website", page: "/sba-life-insurance",
    });
  });

  it("stays off without the switch, and never sends investors or a form with no product", async () => {
    expect((await send({}, "investor-access")).app).toHaveLength(0);
    expect((await send({ productInterest: "" })).app).toHaveLength(0);
    vi.stubEnv("ALL_LEADS_TO_APP", "");
    expect((await send()).app).toHaveLength(0);
  });
});
