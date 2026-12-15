import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The real lead handler with the outside world faked: a quote request that started at /nick reaches the app once,
// one that didn't never does, and the app being down never costs the lead or the visitor's thank-you.
vi.mock("../netlify/functions/lib/supabase.mjs", () => ({
  getSupabase: () => ({
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: "lead-1" }, error: null }) }) }),
      update: () => ({ eq: async () => ({}) }),
    }),
  }),
}));
const blobs = new Map<string, unknown>();
vi.mock("@netlify/blobs", () => ({
  getStore: () => ({ get: async (k: string) => blobs.get(k) ?? null, setJSON: async (k: string, v: unknown) => void blobs.set(k, v) }),
}));

const form = (over: Record<string, unknown> = {}, headers: Record<string, string> = {}) => new Request("https://x.test/.netlify/functions/lead", {
  method: "POST",
  headers: { "x-nf-client-connection-ip": "127.0.0.1", "user-agent": "test", ...headers },
  body: JSON.stringify({
    name: "Mia Deli", email: "mia@acme-deli.test", phone: "(312) 555-0391", ageRange: "40-49", coverageAmount: 250000, productInterest: "term-life",
    timeline: "asap", smsConsent: true, botField: "", formElapsedMs: 9000,
    utm_source: "linkedin", utm_medium: "video", utm_campaign: "kalshi-microinsurance", ...over,
  }),
});

describe("lead handler and the app", () => {
  let calls: { url: string; body: any }[] = [];
  let rawApp: string[] = [];
  let appStatus = 200;

  beforeEach(() => {
    calls = [];
    rawApp = [];
    appStatus = 200;
    blobs.clear();
    vi.stubEnv("CMF_SITE_KEY", "test");
    vi.stubEnv("ALL_LEADS_TO_APP", "");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      if (String(url).includes("/api/site-leads")) rawApp.push(init.body);
      if (String(url).includes("/api/site-leads") && !appStatus) throw new TypeError("fetch failed");
      return String(url).includes("/api/site-leads")
        ? new Response("{}", { status: appStatus })
        : Response.json({ ok: true, result: { message_id: 1, chat: { id: 1 } } });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const run = async (over = {}, headers = {}) => {
    // @ts-expect-error plain .mjs without types
    const fn = await import("../netlify/functions/lead.mjs");
    // Netlify gives Blobs storage (the hourly limit) only to the default-export format.
    expect(fn.handler).toBeUndefined();
    const r: Response = await fn.default(form(over, headers));
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    const res = { statusCode: r.status, body: await r.json() };
    return { res, app: calls.filter((c) => c.url.includes("/api/site-leads")), telegram: calls.filter((c) => c.url.includes("telegram")) };
  };

  it("sends a video lead to Telegram and the app", async () => {
    const { res, app, telegram } = await run();
    expect(res.statusCode).toBe(200);
    expect(app).toHaveLength(1);
    expect(app[0]!.body).toEqual({
      name: "Mia Deli", email: "mia@acme-deli.test", phone: "(312) 555-0391", video: "kalshi-microinsurance", platform: "linkedin",
      about: "Term Life, age 40-49, $250,000.", sms_consent: true,
    });
    expect(telegram).toHaveLength(1);
    expect(telegram[0]!.body.text).toContain("kalshi-microinsurance");
  });

  it("leaves every other lead as it was", async () => {
    const { res, app, telegram } = await run({ utm_source: "", utm_medium: "", utm_campaign: "" });
    expect([res.statusCode, app.length, telegram.length]).toEqual([200, 0, 1]);
  });

  // Byte for byte: the app has been taking exactly this since Dec 12, and the new switch must not change it.
  it.each(["", "on"])("a video lead is the same bytes with ALL_LEADS_TO_APP=%j", async (flag) => {
    vi.stubEnv("ALL_LEADS_TO_APP", flag);
    await run({ page: "/quote", arrival: { referrer: "www.google.com" } }, { referer: "https://crownmerchantfinancial.com/quote" });
    expect(rawApp).toEqual(['{"name":"Mia Deli","email":"mia@acme-deli.test","phone":"(312) 555-0391","video":"kalshi-microinsurance","platform":"linkedin","about":"Term Life, age 40-49, $250,000.","sms_consent":true}']);
  });

  describe("every quote request, once it is turned on", () => {
    const direct = { utm_source: "", utm_medium: "", utm_campaign: "" };
    const quotePage = { referer: "https://crownmerchantfinancial.com/quote" };

    it("sends nothing but video leads until the switch says on", async () => {
      for (const v of ["", "off", "true", "1"]) {
        vi.stubEnv("ALL_LEADS_TO_APP", v);
        blobs.clear();
        expect((await run(direct, quotePage)).app, v).toHaveLength(0);
      }
    });

    it("says how they found us and which page, and still tells Telegram", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      const { res, app, telegram } = await run({ ...direct, page: "/for/founders", arrival: { referrer: "www.google.com" } }, quotePage);
      expect([res.statusCode, telegram.length]).toEqual([200, 1]);
      expect(app.map((c) => c.body)).toEqual([{
        name: "Mia Deli", email: "mia@acme-deli.test", phone: "(312) 555-0391", video: "", platform: "",
        about: "Term Life, age 40-49, $250,000.", sms_consent: true, channel: "search", page: "/for/founders",
      }]);
    });

    it("falls back to the page the request came from, and to website", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      for (const page of [undefined, "javascript:alert(1)", "//evil.test", "/society", 7]) {
        blobs.clear();
        calls = [];
        const { app } = await run({ ...direct, page, arrival: "x" }, { referer: "https://crownmerchantfinancial.com/products/term-life?gclid=1" });
        expect([app[0]!.body.page, app[0]!.body.channel]).toEqual(["/products/term-life", "website"]);
      }
    });

    it("never sends a text sign-up, or a form on a page that isn't about a quote", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      // What sms.html posts: no product.
      const sms = await run({ ...direct, productInterest: undefined, ageRange: undefined, coverageAmount: undefined, timeline: undefined }, { referer: "https://crownmerchantfinancial.com/sms" });
      expect([sms.res.statusCode, sms.app.length, sms.telegram.length]).toEqual([200, 0, 1]);
      for (const p of ["/sms", "/society/workshops", "/agents", "/investors", "/media", "/launch/leads", "/onboarding/"]) {
        blobs.clear();
        expect((await run(direct, { referer: `https://crownmerchantfinancial.com${p}` })).app, p).toHaveLength(0);
      }
      expect((await run({ ...direct, productInterest: "constructor" }, quotePage)).app).toHaveLength(0);
    });

    it("never sends one that failed a check", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      for (const bad of [{ botField: "spam" }, { formElapsedMs: 10 }, { phone: "12" }, { email: "x@mailinator.com" }, { utm_source: "google", utm_medium: "cpc" }]) {
        const { res, app } = await run({ ...direct, ...bad }, quotePage);
        expect([res.statusCode, app.length]).toEqual([400, 0]);
      }
    });

    it("never sends the tobacco, sex or other answers from the quote tool", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      const { app, telegram } = await run({ ...direct, quote: { goal: "term-life", tobacco: "yes", gender: "female", termLength: 20, estimateLabel: "$40 - $60" } }, quotePage);
      expect(telegram[0]!.body.text).toContain("Tobacco");
      expect(Object.keys(app[0]!.body).sort()).toEqual(["about", "channel", "email", "name", "page", "phone", "platform", "sms_consent", "video"]);
      expect(rawApp[0]).not.toMatch(/tobacco|smok|female|gender|estimate|\$40/i);
    });

    it("a malformed visit record never costs the lead", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      const unprintable = { toString: 1, valueOf: 1 }; // String() throws on this
      const { res, telegram } = await run({ ...direct, arrival: { utm_source: unprintable, referrer: unprintable } }, quotePage);
      expect([res.statusCode, telegram.length]).toEqual([200, 1]);
    });

    it.each([503, 0])("keeps the lead when the app answers %i", async (status) => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      appStatus = status; // 0: unreachable
      const { res, telegram } = await run(direct, quotePage);
      expect([res.statusCode, telegram.length]).toEqual([200, 1]);
    });

    it("gives the app five seconds, and asks it while Telegram is being told", async () => {
      vi.stubEnv("ALL_LEADS_TO_APP", "on");
      const timeout = vi.spyOn(AbortSignal, "timeout");
      const { app } = await run(direct, quotePage);
      expect(app).toHaveLength(1);
      expect(timeout.mock.calls).toEqual([[5000]]);
      expect(calls.findIndex((c) => c.url.includes("site-leads"))).toBeLessThan(calls.findIndex((c) => c.url.includes("telegram")));
    });
  });

  it("still thanks the visitor and tells Telegram when the app is down", async () => {
    appStatus = 503;
    const { res, telegram } = await run();
    expect([res.statusCode, telegram.length]).toEqual([200, 1]);
  });

  it("takes three requests an hour from one connection, then says so without alerting anyone", async () => {
    for (let i = 0; i < 3; i++) expect((await run()).res).toEqual({ statusCode: 200, body: { ok: true } });
    calls = [];
    // A made-up x-forwarded-for doesn't get around it.
    const { res } = await run({}, { "x-forwarded-for": "203.0.113.9" });
    expect(res).toEqual({ statusCode: 429, body: { ok: false, reason: "limit" } });
    expect(calls).toHaveLength(0);
    expect((await run({}, { "x-nf-client-connection-ip": "203.0.113.9" })).res.statusCode).toBe(200);
    // An hour later the first connection can send again.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61 * 60 * 1000);
    expect((await run()).res.statusCode).toBe(200);
  });

  it("counts one connection's addresses together", async () => {
    const from = (ip: string) => run({}, { "x-nf-client-connection-ip": ip });
    for (let i = 0; i < 3; i++) expect((await from(`2001:db8:1:2::${i + 1}`)).res.statusCode).toBe(200);
    expect((await from("2001:db8:1:2:aaaa::1")).res.statusCode).toBe(429);
  });

  it("mistakes in the form don't use up the limit", async () => {
    for (let i = 0; i < 5; i++) expect((await run({ phone: "12" })).res.statusCode).toBe(400);
    expect((await run()).res.statusCode).toBe(200);
  });

  it("a bot never reaches the app", async () => {
    const { app } = await run({ botField: "spam" });
    expect(app).toHaveLength(0);
  });
});
