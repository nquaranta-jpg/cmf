import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
// @ts-expect-error plain .mjs without types
import { isVideoLead, postLead, videoLeadPayload } from "../netlify/functions/lib/videolead.mjs";

const SCRIPT = readFileSync(join(__dirname, "../js/nick.js"), "utf8");

/** Runs js/nick.js as the page would and returns what it stored and the links it tagged. */
function visit(path: string, { ua = "Mozilla/5.0 Safari", ref = "", old = {} as Record<string, string> } = {}) {
  const store = new Map(Object.entries(old));
  const links = ["/quote", "/for/founders", "https://calendly.com/x/30min"].map((h) => ({ href: h, getAttribute: () => h }));
  vm.runInNewContext(SCRIPT, {
    navigator: { userAgent: ua },
    document: { referrer: ref, querySelectorAll: () => links },
    location: { pathname: path, origin: "https://crownmerchantfinancial.com" },
    sessionStorage: { setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    URL, Object, String,
  });
  return { tags: Object.fromEntries(store), links: links.map((l) => l.href) };
}

describe("/nick remembers the video and the app", () => {
  it("reads the video from the address", () => {
    expect(visit("/nick/kalshi-microinsurance").tags).toEqual({ utm_source: "nick-link", utm_medium: "video", utm_campaign: "kalshi-microinsurance" });
    expect(visit("/nick/Nanny-AI/").tags.utm_campaign).toBe("nanny-ai");
    for (const p of ["/nick", "/nick/", "/nick/index.html", "/nick/a%3Cb", "/nick/a/b"]) expect(visit(p).tags.utm_campaign).toBe("bio-link");
  });

  it("reads the app from its browser, else the referrer", () => {
    expect(visit("/nick", { ua: "iPhone musical_ly_2023 BytedanceWebview" }).tags.utm_source).toBe("tiktok");
    expect(visit("/nick", { ua: "iPhone Instagram 300" }).tags.utm_source).toBe("instagram");
    expect(visit("/nick", { ua: "iPhone [FBAN/FBIOS]" }).tags.utm_source).toBe("facebook");
    expect(visit("/nick", { ua: "LinkedInApp" }).tags.utm_source).toBe("linkedin");
    expect(visit("/nick", { ref: "https://l.facebook.com/l.php" }).tags.utm_source).toBe("facebook");
    expect(visit("/nick", { ref: "https://t.co/abc" }).tags.utm_source).toBe("x");
    expect(visit("/nick", { ref: "https://nott.co/abc" }).tags.utm_source).toBe("nick-link");
  });

  it("tags every choice and drops an older ad click", () => {
    const v = visit("/nick/nanny-ai", { old: { gclid: "old", utm_source: "google", utm_term: "x" } });
    expect(v.tags).toEqual({ utm_source: "nick-link", utm_medium: "video", utm_campaign: "nanny-ai" });
    expect(v.links[0]).toBe("https://crownmerchantfinancial.com/quote?utm_source=nick-link&utm_medium=video&utm_campaign=nanny-ai");
    expect(v.links[2]).toMatch(/^https:\/\/calendly\.com\/x\/30min\?utm_source=/);
  });
});

describe("video leads go to the app", () => {
  const lead = { name: "Mia Deli", email: "mia@example.com", phone: "3125550391", ageRange: "45-49", coverageAmount: "250000", smsConsent: true, utm_source: "linkedin", utm_medium: "video", utm_campaign: "kalshi-microinsurance" };

  it("only leads that started at /nick", () => {
    expect(isVideoLead(lead)).toBe(true);
    expect(isVideoLead({ utm_medium: "cpc" })).toBe(false);
    expect(isVideoLead({})).toBe(false);
  });

  it("says what they asked for and the video", () => {
    expect(videoLeadPayload(lead, "Term Life")).toEqual({
      name: "Mia Deli", email: "mia@example.com", phone: "3125550391", video: "kalshi-microinsurance", platform: "linkedin",
      about: "Term Life, age 45-49, $250,000.", sms_consent: true,
    });
    const bare = videoLeadPayload({ name: "A B", phone: "1", utm_campaign: "bio-link", smsConsent: "yes" }, "General Inquiry");
    expect([bare.video, bare.about, bare.sms_consent]).toEqual(["", "General Inquiry.", false]);
  });

  it("posts with the key and never throws", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = vi.fn(async () => new Response("{}"));
    expect(await postLead({ name: "x" }, { key: "k", base: "https://app.test/", fetchImpl: ok })).toBe("taken");
    const [url, init] = ok.mock.calls[0] as unknown as [string, any];
    expect(url).toBe("https://app.test/api/site-leads");
    expect(init.headers["X-Site-Key"]).toBe("k");
    expect(await postLead({}, { key: "", fetchImpl: ok })).toBe("not-taken");
    expect(ok).toHaveBeenCalledTimes(1);
    const fails = (code?: string) => async () => { throw Object.assign(new TypeError("fetch failed"), code ? { cause: { code } } : {}); };
    const answers = (status: number, text = "{}") => async () => new Response(text, { status });
    const cases: [string, () => Promise<Response>][] = [
      ["refused", answers(400)],
      ["not-taken", answers(403)], ["not-taken", answers(404)], ["not-taken", answers(429)], ["not-taken", answers(503)],
      ["not-taken", answers(200, '{"ok":false,"added":false,"why":"no owner"}')],
      ["not-taken", fails("ECONNREFUSED")], ["not-taken", fails("ENOTFOUND")],
      // It may have saved the lead before any of these.
      ["unsure", answers(500)], ["unsure", answers(502)], ["unsure", answers(504)], ["unsure", answers(200, '{"ok":tr')],
      ["unsure", fails()], ["unsure", fails("ECONNRESET")], ["unsure", async () => { throw new DOMException("", "TimeoutError"); }],
    ];
    for (const [want, fetchImpl] of cases) expect(await postLead({}, { key: "k", fetchImpl })).toBe(want);
    said.mockRestore();
  });

  it("the log says which kind of lead it was, and nothing about the person", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const opts = { key: "k", fetchImpl: async () => new Response("", { status: 400 }) };
    await postLead({ name: "Mia Deli", phone: "3125550391", video: "nanny-ai" }, opts);
    await postLead({ name: "Mia Deli", phone: "3125550391", video: "", channel: "website", page: "/quote" }, opts);
    expect(said.mock.calls).toEqual([["video lead: the app answered", 400], ["website quote: the app answered", 400]]);
    said.mockRestore();
  });
});
