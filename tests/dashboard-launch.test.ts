import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The lead dashboard, the CMF Launch API and the Launch forms with storage, database and Telegram faked.
const blobs = new Map<string, unknown>();
vi.mock("@netlify/blobs", () => ({
  getStore: ({ name }: { name: string }) => ({
    get: async (k: string) => blobs.get(`${name}/${k}`) ?? null,
    setJSON: async (k: string, v: unknown) => void blobs.set(`${name}/${k}`, v),
    delete: async (k: string) => void blobs.delete(`${name}/${k}`),
  }),
}));

const rows = [{ id: "1", name: 'Ann "A", Test', payload: { a: 1 } }];
const inserted: any[] = [];
const updated: any[] = [];
function table() {
  const q: any = {};
  for (const m of ["select", "order", "limit", "eq", "gte", "lte"]) q[m] = () => q;
  q.insert = async (row: any) => (inserted.push(row), { error: null });
  q.update = (row: any) => (updated.push(row), q);
  q.single = async () => ({ data: { id: "1", created_at: new Date().toISOString() }, error: null });
  q.then = (ok: any, no: any) => Promise.resolve({ data: rows, error: null }).then(ok, no);
  return q;
}
vi.mock("../netlify/functions/lib/supabase.mjs", () => ({ getSupabase: () => ({ from: table }) }));

let sent: string[] = [];
beforeEach(() => {
  blobs.clear();
  inserted.length = updated.length = 0;
  sent = [];
  vi.resetModules();
  vi.stubEnv("DASHBOARD_PIN", "right-test-pin");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "t");
  vi.stubEnv("TELEGRAM_GROUP_CHAT_ID", "1");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => (sent.push(String(url)), Response.json({ ok: true })));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const load = {
  // @ts-expect-error plain .mjs without types
  "dashboard-api": () => import("../netlify/functions/dashboard-api.mjs"),
  // @ts-expect-error plain .mjs without types
  "launch-api": () => import("../netlify/functions/launch-api.mjs"),
  // @ts-expect-error plain .mjs without types
  "launch-forms": () => import("../netlify/functions/launch-forms.mjs"),
};
async function call(fn: keyof typeof load, { query = "", method = "GET", ip = "198.51.100.1", headers = {}, body }: { query?: string; method?: string; ip?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const mod: any = await load[fn]();
  // Netlify gives Blobs storage (the lockout and the limit) only to the default-export format.
  expect(mod.handler).toBeUndefined();
  const res: Response = await mod.default(new Request(`https://x.test/.netlify/functions/${fn}${query}`, {
    method, headers: { "x-nf-client-connection-ip": ip, ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  }));
  expect(res.headers.get("access-control-allow-origin")).toBe("*");
  return res;
}
const pin = (p: string) => ({ "x-dashboard-pin": p });

describe.each([
  ["dashboard-api", "?action=agents"],
  ["launch-api", "?action=export&type=submissions"],
] as const)("wrong-PIN lockout on %s", (fn, query) => {
  it("locks an address out after ten wrong PINs, even with the right one, and only that address", async () => {
    for (let i = 0; i < 10; i++) expect((await call(fn, { query, headers: pin("wrong") })).status).toBe(401);
    const locked = await call(fn, { query, headers: { ...pin("right-test-pin"), "x-forwarded-for": "203.0.113.5" } });
    expect(locked.status).toBe(429);
    expect((await locked.json()).error).toMatch(/Try again in 15 minutes/);
    expect((await call(fn, { query, ip: "198.51.100.2", headers: pin("right-test-pin") })).status).toBe(200);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 16 * 60 * 1000);
    expect((await call(fn, { query, headers: pin("right-test-pin") })).status).toBe(200);
  });

  it("switching addresses within one connection doesn't get around it", async () => {
    for (let i = 0; i < 10; i++) expect((await call(fn, { query, ip: `2001:db8:1:2::${i + 1}`, headers: pin("wrong") })).status).toBe(401);
    expect((await call(fn, { query, ip: "2001:db8:1:2:aaaa::1", headers: pin("wrong") })).status).toBe(429);
    expect((await call(fn, { query, ip: "2001:db8:1:3::1", headers: pin("right-test-pin") })).status).toBe(200);
  });

  it("the right PIN clears earlier mistakes", async () => {
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < 9; i++) expect((await call(fn, { query, headers: pin("wrong") })).status).toBe(401);
      expect((await call(fn, { query, headers: pin("right-test-pin") })).status).toBe(200);
    }
  });
});

describe("what the pages rely on", () => {
  it("dashboard: lists, stats, claiming, and refusals", async () => {
    const headers = pin("right-test-pin");
    expect(await (await call("dashboard-api", { query: "?action=leads&status=unclaimed", headers })).json()).toEqual(rows);
    expect((await (await call("dashboard-api", { query: "?action=stats&period=month", headers })).json()).period).toBe("month");
    const claim = await call("dashboard-api", { query: "?action=claim", method: "POST", headers, body: { lead_id: "1", agent_id: "2" } });
    expect((await claim.json()).ok).toBe(true);
    expect(updated[0]).toMatchObject({ status: "claimed", claimed_by: "2", claim_source: "dashboard" });
    expect((await call("dashboard-api", { query: "?action=claim", method: "POST", headers, body: {} })).status).toBe(400);
    expect((await call("dashboard-api", { query: "?action=zzz", headers })).status).toBe(400);
    expect((await call("dashboard-api", { method: "PUT", headers })).status).toBe(405);
    expect((await call("dashboard-api", { method: "OPTIONS" })).status).toBe(200);
  });

  it("Launch: the CSV export downloads as before", async () => {
    const res = await call("launch-api", { query: "?action=export&type=submissions", headers: pin("right-test-pin") });
    expect(res.headers.get("content-type")).toBe("text/csv");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="launch-submissions.csv"');
    expect(await res.text()).toBe('id,form_type,name,email,phone,payload,ip,created_at\n1,,"Ann ""A"", Test",,,"{""a"":1}",,');
  });

  it("Launch: sign in, load the dashboard, update a lead", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../netlify/functions/launch-api.mjs", import.meta.url), "utf8"));
    const demo = (k: string) => new RegExp(`const ${k} = "([^"]+)"`).exec(src)![1];
    const login = await call("launch-api", { query: "?action=login", method: "POST", body: { email: demo("DEMO_EMAIL"), password: demo("DEMO_PASSWORD") } });
    expect(login.status).toBe(200);
    const headers = { authorization: `Bearer ${(await login.json()).token}` };
    const boot = await (await call("launch-api", { query: "?action=bootstrap", headers })).json();
    expect(boot.leads.length).toBeGreaterThan(0);
    const up = await call("launch-api", { query: "?action=update-lead", method: "POST", headers, body: { id: boot.leads[0].id, status: "sold" } });
    expect((await up.json()).lead.status).toBe("sold");
    expect((await call("launch-api", { query: "?action=bootstrap" })).status).toBe(401);
  });
});

describe("Launch forms limit", () => {
  const body = { formType: "iul_optin", name: "Test Agent", email: "agent@agency.test", formElapsedMs: 9000 };
  const post = (over = {}, ip?: string, headers = {}) => call("launch-forms", { method: "POST", body: { ...body, ...over }, ip, headers });

  it("takes five an hour from one connection, then stops without saving or alerting", async () => {
    for (let i = 0; i < 5; i++) expect((await post()).status).toBe(200);
    expect([inserted.length, sent.length]).toEqual([5, 5]);
    expect((await post({}, undefined, { "x-forwarded-for": "203.0.113.5" })).status).toBe(400);
    expect([inserted.length, sent.length]).toEqual([5, 5]);
    expect((await post({}, "198.51.100.2")).status).toBe(200);
  });

  it("counts one connection's addresses together", async () => {
    for (let i = 0; i < 5; i++) expect((await post({}, `2001:db8:1:2::${i + 1}`)).status).toBe(200);
    expect((await post({}, "2001:db8:1:2:aaaa::1")).status).toBe(400);
  });

  it("mistakes don't use up the limit", async () => {
    for (let i = 0; i < 7; i++) expect(await (await post({ email: "nope" })).json()).toEqual({ ok: false, errors: ["email"] });
    expect((await post()).status).toBe(200);
  });
});
