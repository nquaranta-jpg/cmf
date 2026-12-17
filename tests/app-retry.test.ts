import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Quote requests the CMF app missed, end to end: the real form handlers and the real scheduled function, with a pretend
// app that keeps leads and notes the way the real one does (one lead per phone, a note it already has is skipped, and
// every note starts with the Chicago day it arrived).
vi.mock("../netlify/functions/lib/supabase.mjs", () => ({
  getSupabase: () => ({
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: { id: "lead-1" }, error: null }) }) }),
      update: () => ({ eq: async () => ({}) }),
    }),
  }),
}));

const stores = new Map<string, Map<string, string>>();
const opened: any[] = [];
const connected: any[] = [];
let blobsDown = false;
vi.mock("@netlify/blobs", () => ({
  connectLambda: (event: any) => void connected.push(event),
  getStore: (opts: any) => {
    opened.push(opts);
    if (!stores.has(opts.name)) stores.set(opts.name, new Map());
    const m = stores.get(opts.name)!;
    const up = () => { if (blobsDown) throw new Error("blobs down"); };
    return {
      get: async (k: string) => { up(); return m.has(k) ? JSON.parse(m.get(k)!) : null; },
      setJSON: async (k: string, v: unknown) => { up(); m.set(k, JSON.stringify(v)); },
      delete: async (k: string) => { up(); m.delete(k); },
      list: async () => { up(); return { blobs: [...m.keys()].map((key) => ({ key, etag: "" })), directories: [] }; },
    };
  },
}));

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
type Mode = "up" | "down" | "answer-lost" | 400 | 403 | 500 | 503;

describe("a quote request the app missed", () => {
  let mode: Mode;
  let telegramDown: boolean;
  let app: Map<string, string[]>; // phone to notes
  let posts: string[];
  let telegram: string[];
  let logged: string;

  beforeEach(() => {
    mode = "down";
    telegramDown = false;
    app = new Map();
    posts = [];
    telegram = [];
    logged = "";
    stores.clear();
    opened.length = connected.length = 0;
    blobsDown = false;
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T16:03:00Z") }); // 10:03am in Chicago
    vi.stubEnv("CMF_SITE_KEY", "test");
    vi.stubEnv("ALL_LEADS_TO_APP", "on");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "t");
    vi.stubEnv("TELEGRAM_CHAT_ID", "1");
    vi.stubEnv("TELEGRAM_GROUP_CHAT_ID", "2");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation((...a) => void (logged += `${a.join(" ")}\n`));
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      if (String(url).includes("telegram")) {
        if (telegramDown) return new Response("{}", { status: 502 });
        telegram.push(JSON.parse(init.body).text);
        return Response.json({ ok: true, result: { message_id: 1, chat: { id: 1 } } });
      }
      expect(String(url)).toBe("https://app.crownmerchantfinancial.com/api/site-leads");
      posts.push(init.body);
      if (mode === "down") throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
      if (typeof mode === "number") return Response.json({ error: "no" }, { status: mode });
      const b = JSON.parse(init.body);
      const day = new Date().toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });
      const note = `${day}: asked for a quote. ${b.about}`;
      const notes = app.get(b.phone) ?? [];
      if (!notes.includes(note)) app.set(b.phone, [...notes, note]);
      if (mode === "answer-lost") throw new DOMException("timed out", "TimeoutError");
      return Response.json({ ok: true, added: !notes.length });
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const kept = () => [...(stores.get("app-retry") ?? new Map<string, string>()).entries()].map(([key, v]) => ({ key, ...JSON.parse(v) }));
  const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const VIDEO = { utm_source: "tiktok", utm_medium: "video", utm_campaign: "nanny-ai" };

  const ask = async (over: Record<string, unknown> = {}, context?: unknown) => {
    // @ts-expect-error plain .mjs without types
    const { default: lead } = await import("../netlify/functions/lead.mjs");
    const res: Response = await lead(new Request("https://x.test/.netlify/functions/lead", {
      method: "POST",
      headers: { referer: "https://crownmerchantfinancial.com/quote" },
      body: JSON.stringify({ name: "Mia Deli", email: "mia@acme-deli.test", phone: "(312) 555-0391", ageRange: "40-49", productInterest: "term-life", formElapsedMs: 9000, ...over }),
    }), context);
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    telegram = []; // the lead's own alert, covered in lead-video-handler.test.ts
  };
  const run = async () => {
    // @ts-expect-error plain .mjs without types
    const fn = await import("../netlify/functions/app-retry.mjs");
    expect(fn.config).toEqual({ schedule: "*/10 * * * *" });
    expect(fn.handler).toBeUndefined(); // Netlify gives Blobs storage to the default export only
    const res: Response = await fn.default(new Request("https://x.test/"));
    expect([res.status, await res.text()]).toEqual([204, ""]);
  };

  it.each([["a website quote", {}], ["a video lead", VIDEO]])("is kept, sent again unchanged once the app is back, and deleted: %s", async (_what, over) => {
    await ask(over);
    expect(kept()).toHaveLength(1);
    pass(7 * MINUTE);
    await run(); // still down
    expect(kept()).toHaveLength(1);
    mode = "up";
    pass(10 * MINUTE);
    await run();
    expect(kept()).toEqual([]);
    expect(posts).toHaveLength(3);
    expect(new Set(posts).size).toBe(1);
    pass(10 * MINUTE);
    await run();
    expect(posts).toHaveLength(3);
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
    expect(telegram).toEqual([]);
  });

  it("is not kept when the app took it, or refused it for good", async () => {
    mode = "up";
    await ask();
    mode = 400;
    await ask();
    expect(kept()).toEqual([]);
    expect(logged).toBe("website quote: the app answered 400\n");
  });

  it("is dropped when the app refuses a retry for good, without a word about the person", async () => {
    await ask();
    mode = 400;
    pass(10 * MINUTE);
    await run();
    expect(kept()).toEqual([]);
    expect(logged).toContain("website quote: the app answered 400");
    expect(logged).not.toMatch(/mia|deli|555/i);
  });

  it.each([403, 500, 503] as const)("stays when the app answers %i", async (status) => {
    mode = status;
    await ask();
    for (let i = 0; i < 3; i++) { pass(10 * MINUTE); await run(); }
    expect([kept().length, posts.length]).toEqual([1, 4]);
  });

  it("makes one lead and one note when the first try landed and its answer was lost", async () => {
    mode = "answer-lost";
    await ask();
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
    pass(10 * MINUTE);
    await run(); // lost again
    mode = "up";
    pass(10 * MINUTE);
    await run();
    expect([posts.length, kept().length]).toEqual([3, 0]);
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
  });

  it("is never sent again on another day if a try may have landed: the team is told instead", async () => {
    vi.setSystemTime(new Date("2026-12-16T05:50:00Z")); // 11:50pm on Dec 15 in Chicago
    mode = "answer-lost";
    await ask();
    mode = "up";
    pass(8.5 * MINUTE); // 11:58:30pm: too close to midnight, the app could date it the next day
    await run();
    expect(posts).toHaveLength(1);
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
    expect(kept()).toEqual([]);
    expect(telegram).toHaveLength(1);
  });

  it("a retry whose answer is lost counts the same, even if the first try surely failed", async () => {
    await ask();
    pass(DAY); // surely not landed: fine on another day
    mode = "answer-lost";
    await run();
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
    pass(DAY);
    mode = "up";
    await run();
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
    expect([posts.length, kept().length, telegram.length]).toEqual([2, 0, 1]);
  });

  it("a run that dies halfway leaves the request marked as one that may have landed", async () => {
    await ask();
    expect(kept()[0].unsure).toBe("");
    mode = "up";
    pass(10 * MINUTE);
    const real = fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { const r = await real(...a); blobsDown = true; return r; });
    await run(); // the app took it, but the entry could not be deleted
    blobsDown = false;
    vi.stubGlobal("fetch", real);
    expect(kept()[0].unsure).toBe("2026-12-15");
    pass(DAY);
    await run();
    expect([...app.values()].map((n) => n.length)).toEqual([1]);
    expect(posts).toHaveLength(2);
  });

  it("leaves a try alone while the app may still be working on it", async () => {
    mode = 500;
    await ask();
    mode = "up";
    pass(MINUTE);
    await run();
    expect([posts.length, kept().length]).toEqual([1, 1]);
  });

  it("after a lost answer, the same person's other request waits for a later run, and nobody else's does", async () => {
    await ask();
    pass(1000);
    await ask({ phone: "+1 312.555.0391", productInterest: "iul" });
    pass(1000);
    await ask({ name: "Lou Grocer", phone: "(312) 555-0392", email: "lou@grocer.test" });
    posts = [];
    const sent = () => posts.map((p) => { const b = JSON.parse(p); return `${b.phone} ${b.about.includes("IUL") ? "iul" : "term"}`; });
    mode = "answer-lost";
    pass(10 * MINUTE);
    await run();
    expect(sent()).toEqual(["(312) 555-0391 term", "(312) 555-0392 term"]);
    mode = "up";
    posts = [];
    pass(10 * MINUTE);
    await run();
    expect(sent().sort()).toEqual(["(312) 555-0391 term", "(312) 555-0392 term", "+1 312.555.0391 iul"]);
    expect(kept()).toEqual([]);
  });

  it("an older request waits while the same person's new one may still be on its way in", async () => {
    await ask();
    pass(9.5 * MINUTE);
    mode = "answer-lost";
    await ask({ productInterest: "iul" });
    posts = [];
    mode = "up";
    pass(0.5 * MINUTE);
    await run();
    expect([posts.length, kept().length]).toEqual([0, 2]);
    pass(10 * MINUTE);
    await run();
    expect([posts.length, kept().length]).toEqual([2, 0]);
  });

  it("after 3 days deletes them and tells the team one plain line with the count", async () => {
    await ask();
    await ask({ name: "Lou Grocer", phone: "(312) 555-0392", email: "lou@grocer.test" });
    pass(3 * DAY - MINUTE);
    await run();
    expect([kept().length, telegram.length]).toEqual([2, 0]);
    mode = "up";
    pass(MINUTE);
    await run();
    expect(kept()).toEqual([]);
    expect(app.size).toBe(0);
    expect(telegram).toEqual(["2 website quote requests could not be confirmed in the CMF app, and the website has stopped trying. Please check the lead alerts here from the last 3 days and add anyone missing from the app."]);
    pass(10 * MINUTE);
    await run();
    expect(telegram).toHaveLength(1);
  });

  it("keeps trying to tell the team for one more day, then deletes them anyway", async () => {
    await ask();
    telegramDown = true;
    pass(3 * DAY);
    await run();
    expect(kept()).toHaveLength(1);
    pass(DAY);
    await run();
    expect(kept()).toEqual([]);
    expect(logged).toContain("app retry: could not tell the team: Telegram 502");
    expect(logged).not.toMatch(/mia|deli|555/i);
  });

  it("keeps and sends nothing while sending to the app is off", async () => {
    vi.stubEnv("ALL_LEADS_TO_APP", "");
    await ask();
    vi.stubEnv("ALL_LEADS_TO_APP", "on");
    vi.stubEnv("CMF_SITE_KEY", "");
    await ask();
    expect([kept().length, posts.length]).toEqual([0, 0]);
    // Turned off with one waiting: it waits, then goes after 3 days like any other.
    vi.stubEnv("CMF_SITE_KEY", "test");
    await ask();
    mode = "up";
    vi.stubEnv("ALL_LEADS_TO_APP", "");
    pass(10 * MINUTE);
    await run();
    expect([kept().length, posts.length]).toEqual([1, 1]);
    pass(3 * DAY);
    await run();
    expect([kept().length, posts.length, telegram.length]).toEqual([0, 1, 1]);
  });

  it("the visitor doesn't wait for it to be kept", async () => {
    const later: Promise<unknown>[] = [];
    await ask({}, { waitUntil: (p: Promise<unknown>) => void later.push(p) });
    expect(later).toHaveLength(1);
    await later[0];
    expect(kept()).toHaveLength(1);
    mode = "up";
    await ask({}, { waitUntil: (p: Promise<unknown>) => void later.push(p) });
    expect(later).toHaveLength(1); // nothing to keep
  });

  it("storage being down costs the visitor nothing", async () => {
    blobsDown = true;
    await ask();
    expect(logged).toContain("app retry: could not keep a lead");
    expect(logged).not.toMatch(/mia|deli|555/i);
  });

  it("covers the form used without JavaScript", async () => {
    // @ts-expect-error plain .mjs without types
    const { handler } = await import("../netlify/functions/submission-created.mjs");
    const data = { name: "Mia Deli", email: "mia@acme-deli.test", phone: "3125550391", productInterest: "term-life", referrer: "https://crownmerchantfinancial.com/quote" };
    const event = { body: JSON.stringify({ payload: { form_name: "product-lead", data } }) };
    expect((await handler(event)).statusCode).toBe(200);
    expect(connected).toEqual([event]); // how that older format gets its storage
    expect(opened.at(-1)).toEqual({ name: "app-retry" });
    mode = "up";
    pass(10 * MINUTE);
    await run();
    expect([kept().length, app.size]).toEqual([0, 1]);
  });

  it("nothing about the person is in the entry's name, and only the retry code opens the store", async () => {
    await ask();
    expect(kept()[0].key).toMatch(/^2026-12-15T16:03:00\.000Z-[a-z0-9]+$/);
    expect(opened.filter((o) => o.name === "app-retry")).toEqual([{ name: "app-retry", consistency: "strong" }]);
    const dir = join(__dirname, "../netlify/functions");
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.(mjs|ts)$/.test(f) && !f.endsWith("search-index.mjs"));
    expect(files.filter((f) => /["'`]app-retry["'`]/.test(readFileSync(join(dir, f), "utf8")))).toEqual(["lib/appretry.mjs"]);
  });
});
