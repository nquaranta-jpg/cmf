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
  let appStatus = 200;

  beforeEach(() => {
    calls = [];
    appStatus = 200;
    blobs.clear();
    vi.stubEnv("CMF_SITE_KEY", "test");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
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
