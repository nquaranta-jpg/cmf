// Which quote requests also go into the CMF app (POST /api/site-leads), and what is sent.
//
// A lead from one of Nick's videos always goes, exactly as videolead.mjs builds it. Every other quote request goes
// only when ALL_LEADS_TO_APP=on, with two more fields: "channel" (how they found us) and "page" (where on the site
// they asked). Turn it on after the app understands those fields, or it would call every lead a video lead.
//
// Only real quote requests go: a post to the quote form that names a product. Text sign-ups (/sms), workshops,
// careers, media interviews, investors and CMF Launch have their own forms and are never sent.
import { isVideoLead, postLead, videoLeadPayload } from "./videolead.mjs";

/** The products a quote form can ask about, in plain words. Anything else isn't a quote request. */
export const PRODUCT_LABELS = {
  "final-expense": "Final Expense",
  "term-life": "Term Life",
  "annuity": "Annuity",
  "iul": "Indexed Universal Life (IUL)",
  "not-sure": "General Inquiry",
  // Older homepage forms sent human-readable values
  "Final Expense": "Final Expense",
  "Term Life": "Term Life",
  "Annuity": "Annuity",
  "IUL": "Indexed Universal Life (IUL)",
  "Not sure": "General Inquiry",
};

const NOT_QUOTE_PAGES = /^\/(society|agents|investors|media|launch|onboarding|sms|tasks|dashboard|clients|card)(\/|$)/;

const low = (v) => String(v ?? "").trim().toLowerCase();
const isHost = (host, domain) => host === domain || host.endsWith(`.${domain}`);

const PAID = /^(cpc|ppc|cpm|cpv|paid|display|ads?|(paid[-_ ]?(search|social|media|video)))$/;
const PAID_SOURCES = /^(googleads|google[-_]ads|adwords|bingads)$/;
const PARTNER = /^(partners?|affiliates?)$/;
const ASSISTANTS = ["chatgpt.com", "chat.openai.com", "openai.com", "perplexity.ai", "claude.ai", "gemini.google.com", "copilot.microsoft.com", "meta.ai", "grok.com"];
const ASSISTANT_NAMES = /^(chatgpt|openai|perplexity|claude|gemini|copilot|muse|grok)$/;
const SEARCH_ENGINES = ["bing.com", "duckduckgo.com", "search.yahoo.com", "ecosia.org", "search.brave.com", "startpage.com"];
const SEARCH_NAMES = /^(google|bing|duckduckgo|yahoo|ecosia|brave)$/;
// google.com, www.google.co.uk and so on, but not mail.google.com or news.google.com.
const GOOGLE = /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/;

/** How someone found us: website | search | ad | video | partner | assistant. Unknown is "website". */
export function deriveChannel({ utm_source, utm_medium, gclid, referrer } = {}) {
  const source = low(utm_source), medium = low(utm_medium), host = low(referrer);
  if (medium === "video") return "video";
  if (low(gclid) || PAID.test(medium) || PAID_SOURCES.test(source)) return "ad";
  if (PARTNER.test(medium)) return "partner";
  if (medium === "assistant" || ASSISTANT_NAMES.test(source) || ASSISTANTS.some((d) => isHost(source, d) || isHost(host, d))) return "assistant";
  if (medium === "organic" || (!medium && SEARCH_NAMES.test(source)) || GOOGLE.test(host) || SEARCH_ENGINES.some((d) => isHost(host, d))) return "search";
  return "website";
}

/** The form's own tags first. They miss a visitor who landed on another page, so then how the visit began. */
export function leadChannel(d) {
  const fromForm = deriveChannel({ utm_source: d.utm_source, utm_medium: d.utm_medium, gclid: d.gclid });
  if (fromForm !== "website") return fromForm;
  const a = d.arrival && typeof d.arrival === "object" ? d.arrival : {};
  return deriveChannel({ utm_source: a.utm_source, utm_medium: a.utm_medium, gclid: a.gclid, referrer: a.referrer });
}

/** A path on this site without its query, at most 80 characters. Empty for anything that isn't one. */
export function cleanPage(v) {
  if (typeof v !== "string") return "";
  let p = v.trim().toLowerCase().split(/[?#]/)[0].slice(0, 80).replace(/\/index\.html$/, "/").replace(/\.html$/, "");
  if (p.length > 1) p = p.replace(/\/$/, "");
  return /^\/([a-z0-9-]+(\/[a-z0-9-]+)*\/?)?$/.test(p) ? p : "";
}

/** The path of the page a request came from (the browser's Referer header). */
export function pageOfUrl(url) {
  try { return cleanPage(new URL(url).pathname); } catch { return ""; }
}

/** True for a request for an insurance quote, going by what was sent and the page it was sent from. */
export const isQuoteRequest = (d, formPage = "") =>
  Object.hasOwn(PRODUCT_LABELS, String(d?.productInterest ?? "")) && !NOT_QUOTE_PAGES.test(formPage);

/** What to post to the app for a checked lead, or null when it doesn't go there. `formPage` comes from pageOfUrl. */
export function appLeadPayload(d, productLabel, { formPage = "", env = process.env } = {}) {
  if (isVideoLead(d)) return videoLeadPayload(d, productLabel);
  if (low(env.ALL_LEADS_TO_APP) !== "on" || !isQuoteRequest(d, formPage)) return null;
  const asked = cleanPage(d.page);
  return {
    ...videoLeadPayload(d, productLabel),
    video: "",
    channel: leadChannel(d),
    page: asked && !NOT_QUOTE_PAGES.test(asked) ? asked : formPage,
  };
}

/** Is sending this payload to the app switched on? Video leads (no channel) need only the key. */
export const sendingOn = (payload, env = process.env) =>
  Boolean(env.CMF_SITE_KEY) && (!payload.channel || low(env.ALL_LEADS_TO_APP) === "on");

/** Starts sending the lead to the app when it belongs there. Never throws. Null, or a promise that never rejects and ends
 *  within 5 seconds. Await it before returning: Netlify freezes a function's leftover work. It gives null, or the lead to
 *  hand to keepForRetry (appretry.mjs) when the app should have it and doesn't, or may not. */
export function sendToApp(d, productLabel, { formPage = "", env = process.env } = {}) {
  try {
    const payload = appLeadPayload(d, productLabel, { formPage, env });
    if (!payload) return null;
    const asked = new Date().toISOString();
    return postLead(payload, { key: env.CMF_SITE_KEY, base: env.CMF_APP_URL }).then((answer) =>
      answer === "taken" || answer === "refused" || !sendingOn(payload, env) ? null : { payload, asked, unsure: answer === "unsure" });
  } catch (err) {
    // Junk in the tags (the browser sends them as they are) must not stop Telegram from getting the lead.
    console.error("site lead: not sent to the app:", err?.name || err);
    return null;
  }
}
