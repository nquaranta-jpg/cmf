import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CARRIER_NAMES } from "./helpers";
// @ts-expect-error plain .mjs without types
import { PRODUCT_LABELS } from "../netlify/functions/lib/siteleads.mjs";
import { buildSiteIndex } from "../scripts/build-search-index.mjs";
import { search } from "../netlify/functions/lib/agentsearch.mjs";

const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
const ENTITIES: Record<string, string> = { rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', amp: "&", middot: "·", ndash: "-", rarr: "→" };
const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&(\w+);/g, (m, e) => ENTITIES[e] ?? m).replace(/\s+/g, " ").trim();

const PAGES = [
  { path: "/sba-life-insurance", says: [
    "Not every SBA loan needs it", "The lender decides the amount", "A policy you have may count", "What a collateral assignment is", "Ask your lender for this in writing",
    "What to have ready", "Nobody can promise you an approval or a date", "We are not affiliated with the U.S. Small Business Administration or any lender", "does not make or arrange loans",
  ] },
  { path: "/policy-review", says: [
    "Never cancel until the new policy is in force", "The contestability period can start over", "Surrender charges may apply", "Sometimes the answer is keep it",
    "Do not cancel or stop paying for existing coverage until new coverage is in force",
  ] },
];

describe.each(PAGES)("$path", ({ path, says }) => {
  const html = read(`${path.slice(1)}.html`);
  const body = html.slice(html.indexOf("<body"));
  const visible = text(body.replace(/<script[\s\S]*?<\/script>/g, ""));
  const [service, faq] = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!);

  it("says what it has to say", () => {
    for (const s of says) expect(visible).toContain(s);
  });

  it("promises nothing, names no carrier and has no em dash", () => {
    expect(html).not.toMatch(/—|&mdash;/);
    expect(visible).not.toMatch(/guaranteed|best rates?|lowest|instant|same[- ]day|fast approval|pre-?approved|SBA[- ]approved|we can fund|apply for a loan/i);
    expect(CARRIER_NAMES.filter((c) => visible.includes(c))).toEqual([]);
  });

  it("structured data is the text people see", () => {
    expect(service.url).toBe(`https://crownmerchantfinancial.com${path}`);
    const shown = [...body.matchAll(/<summary>([\s\S]*?)<\/summary>\s*<p class="answer">([\s\S]*?)<\/p>/g)].map((m) => [text(m[1]!), text(m[2]!)]);
    expect(shown.length).toBeGreaterThan(5);
    expect(faq.mainEntity.map((q: any) => [q.name, q.acceptedAnswer.text])).toEqual(shown);
  });

  it("has a form the lead function takes, tagged with this page", () => {
    const form = body.match(/<form[\s\S]*?<\/form>/)![0];
    expect(form).toMatch(/id="\w+LeadForm"/); // js/form.js attaches to this
    expect(form).toContain(`name="utm_source" data-default="${path.slice(1)}"`);
    for (const n of ["bot-field", "formStartedAt", "name", "phone", "email", "ageRange", "timeline", "smsConsent", "utm_medium", "gclid"]) expect(form).toContain(`name="${n}"`);
    const select = form.match(/<select[^>]*name="productInterest"[\s\S]*?<\/select>/)?.[0];
    const products = select ? [...select.matchAll(/value="([^"]+)"/g)].map((m) => m[1]!) : [form.match(/name="productInterest" value="([^"]+)"/)![1]!];
    for (const p of products) expect(Object.keys(PRODUCT_LABELS)).toContain(p);
    expect(body).toContain('src="/js/form.js"');
    expect(body.indexOf("js/masthead.js")).toBeGreaterThan(0);
  });

  it("is listed, linked and routed", () => {
    const url = `https://crownmerchantfinancial.com${path}`;
    expect(html).toContain(`<link rel="canonical" href="${url}" />`);
    expect(read("sitemap.xml")).toContain(`<loc>${url}</loc>`);
    expect(read("llms.txt")).toContain(url);
    expect(read("netlify.toml")).toContain(`from = "${path}"\n  to = "${path}.html"\n  status = 200`);
    expect(JSON.parse(read("data/insights.json")).items.map((i: any) => i.url)).toContain(path);
    expect(["index.html", "products/term-life.html"].every((f) => read(f).includes(`href="${path}"`))).toBe(true);
  });
});

it("assistants find them in the site search", () => {
  const index = buildSiteIndex();
  expect(search(index, "SBA loan life insurance collateral assignment")[0]!.url).toMatch(/\/sba-life-insurance$/);
  expect(search(index, "should I replace or keep my policy surrender charge")[0]!.url).toMatch(/\/policy-review$/);
});

// NAIC chart LI-30 (Fall 2023): some states only have a rule for replacements, so "every state" is wrong.
it("the free-look answer says what the state rules say, with its source", () => {
  for (const f of ["policy-review.html", "products/term-life.html"]) {
    const html = read(f);
    expect(html.match(/In most states a new individual life policy comes with a free-look period of at least 10 days/g), f).toHaveLength(2);
    expect(html, f).not.toMatch(/every state gives/i);
    expect(html, f).toContain("content.naic.org/sites/default/files/model-law-chart-li-30-life-insurance-disclosure-provisions.pdf");
  }
});
