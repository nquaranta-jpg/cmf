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
vi.mock("@netlify/blobs", () => ({ getStore: () => ({ get: async () => null, setJSON: async () => {}, set: async () => {} }) }));

const form = (over: Record<string, unknown> = {}) => ({
  httpMethod: "POST",
  headers: { "client-ip": "127.0.0.1", "user-agent": "test" },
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

  const run = async (over = {}) => {
    // @ts-expect-error plain .mjs without types
    const { handler } = await import("../netlify/functions/lead.mjs");
    const res = await handler(form(over));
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

  it("a bot never reaches the app", async () => {
    const { app } = await run({ botField: "spam" });
    expect(app).toHaveLength(0);
  });
});
