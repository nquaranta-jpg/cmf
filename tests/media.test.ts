import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8");

// The interview request handler with the outside world faked: no real Telegram message, email or saved request.
const saved: { store: string; value: any }[] = [];
let blobsDown = false;
vi.mock("@netlify/blobs", () => ({
  getStore: ({ name }: { name: string }) => ({
    get: async (key: string) => saved.filter((s) => s.store === name && s.value.key === key).at(-1)?.value.value ?? null,
    setJSON: async (key: string, value: unknown) => {
      if (blobsDown) throw new Error("blobs down");
      saved.push({ store: name, value: { key, value } });
    },
  }),
}));

describe("interview requests", () => {
  let calls: { url: string; body: any }[] = [];
  let down: string[] = [];

  beforeEach(() => {
    calls = [];
    down = [];
    saved.length = 0;
    blobsDown = false;
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "t");
    vi.stubEnv("TELEGRAM_GROUP_CHAT_ID", "1");
    vi.stubEnv("RESEND_API_KEY", "r");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response("{}", { status: down.some((d) => String(url).includes(d)) ? 500 : 200 });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const send = async (over: Record<string, unknown> = {}, method = "POST", ip = "127.0.0.1") => {
    // @ts-expect-error plain .mjs without types
    const fn = await import("../netlify/functions/media-request.mjs");
    // Netlify gives Blobs storage only to the default-export format; with a `handler` export nothing is saved.
    expect(fn.handler).toBeUndefined();
    const res: Response = await fn.default(new Request("https://x.test/.netlify/functions/media-request", {
      method,
      headers: { "x-nf-client-connection-ip": ip },
      body: method === "GET" ? undefined : JSON.stringify({ name: "Test Owner", business: "Test_Shop <b>", phone: "(312) 555-0100", email: "owner@shop.test", story: "Two\nlines", formElapsedMs: 9000, ...over }),
    }));
    return { statusCode: res.status, body: await res.text() };
  };

  it("saves the request, posts to Telegram and emails Conrad, and touches nothing else", async () => {
    expect((await send()).statusCode).toBe(200);
    expect(calls.map((c) => new URL(c.url).host).sort()).toEqual(["api.resend.com", "api.telegram.org"]);
    const tg = calls.find((c) => c.url.includes("telegram"))!.body;
    expect(tg.text).toContain("CMF MEDIA: interview request");
    expect(tg.text).toContain("Not an insurance lead");
    expect(tg.reply_markup).toBeUndefined();
    const mail = calls.find((c) => c.url.includes("resend"))!.body;
    expect(mail.to).toEqual(["cfarinola@crownmerchantfinancial.com"]);
    expect(mail.reply_to).toBe("owner@shop.test");
    expect(mail.html).toContain("Test_Shop &lt;b&gt;");
    expect(saved.filter((s) => s.store === "media-requests")).toHaveLength(1);
  });

  it("takes a phone or an email, but needs one of them", async () => {
    expect((await send({ email: "" })).statusCode).toBe(200);
    expect((await send({ phone: "" })).statusCode).toBe(200);
    const none = await send({ phone: "", email: "" });
    expect(none.statusCode).toBe(400);
    expect(JSON.parse(none.body).errors).toEqual(["contact"]);
    expect(JSON.parse((await send({ phone: "555-0100" })).body).errors).toEqual(["phone"]);
    expect(JSON.parse((await send({ email: "a@b.co, c@d.co" })).body).errors).toEqual(["email"]);
  });

  it("drops bots without telling anyone", async () => {
    expect((await send({ botField: "x" })).statusCode).toBe(400);
    expect((await send({ formElapsedMs: 10 })).statusCode).toBe(400);
    expect((await send({ formElapsedMs: undefined })).statusCode).toBe(400);
    expect((await send({}, "GET")).statusCode).toBe(405);
    expect(calls).toHaveLength(0);
  });

  it("stops one address after five an hour", async () => {
    for (let i = 0; i < 5; i++) expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(429);
    for (let i = 0; i < 5; i++) expect((await send({}, "POST", `2001:db8:1:2::${i + 1}`)).statusCode).toBe(200);
    expect((await send({}, "POST", "2001:db8:1:2:aaaa::1")).statusCode).toBe(429);
  });

  it("says it worked only if Telegram or the email got through", async () => {
    down = ["telegram"];
    expect((await send()).statusCode).toBe(200);
    down = ["telegram", "resend"];
    expect((await send()).statusCode).toBe(502);
    down = [];
    blobsDown = true;
    expect((await send()).statusCode).toBe(200);
  });
});

describe("the interview list", () => {
  const win: { MEDIA_INTERVIEWS?: any[] } = {};
  new Function("window", read("js/media-interviews.js"))(win);

  it("has everything the page needs for each interview", () => {
    expect(Array.isArray(win.MEDIA_INTERVIEWS)).toBe(true);
    for (const it of win.MEDIA_INTERVIEWS!) {
      for (const field of ["owner", "business", "neighborhood", "story"]) expect(it[field], `${it.business}: ${field}`).toMatch(/\S/);
      expect(it.date, it.business).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(it.video, it.business).toMatch(/^https:\/\//);
    }
  });
});
