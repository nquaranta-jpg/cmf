// Quote requests from Nick's videos (/nick, js/nick.js) also go into the CMF app as his lead, with the video noted.
// Telegram and the website's own lead list get every lead either way. A lead the app missed is tried again (appretry.mjs).
// Needs CMF_SITE_KEY (the same value in both Netlify sites); the app's side is POST /api/site-leads.

/** True for a lead whose visit started at /nick. */
export const isVideoLead = (d) => d?.utm_medium === "video";

const AGE = /^[0-9+ -]{2,12}$/;

/** What the app needs, from the checked form data. `productLabel` is the product in plain words. */
export function videoLeadPayload(d, productLabel) {
  const amount = Number(d.coverageAmount);
  const about = [
    productLabel,
    AGE.test(d.ageRange || "") ? `age ${d.ageRange}` : "",
    amount > 0 ? `$${amount.toLocaleString("en-US")}` : "",
  ].filter(Boolean).join(", ");
  return {
    name: d.name,
    email: d.email,
    phone: d.phone,
    video: d.utm_campaign && d.utm_campaign !== "bio-link" ? d.utm_campaign : "",
    platform: d.utm_source || "",
    about: about ? `${about}.` : "",
    sms_consent: d.smsConsent === true,
  };
}

// Nothing reached the app when the request could not even connect.
const NO_CONNECTION = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED"]);
// Answers that come before the app saves anything: wrong key, not found, busy, switched off.
const TURNED_AWAY = new Set([403, 404, 429, 503]);

/** Posts a video lead or a website quote to the app. Never throws. Answers one of:
 *  "taken"; "refused" (400: the app will always say no); "not-taken" (it surely saved nothing);
 *  "unsure" (it may have saved it and the answer got lost). */
export async function postLead(payload, { key, base, fetchImpl = fetch } = {}) {
  const what = payload.channel ? "website quote" : "video lead";
  if (!key) {
    console.error(`${what}: CMF_SITE_KEY is not set`);
    return "not-taken";
  }
  const root = (base || "https://app.crownmerchantfinancial.com").replace(/\/+$/, "");
  try {
    const res = await fetchImpl(`${root}/api/site-leads`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Site-Key": key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error(`${what}: the app answered`, res.status);
      return res.status === 400 ? "refused" : TURNED_AWAY.has(res.status) ? "not-taken" : "unsure";
    }
    // The app says ok: false, having saved nothing, when it has no owner to give the lead to.
    if ((await res.json())?.ok !== false) return "taken";
    console.error(`${what}: the app did not take it`);
    return "not-taken";
  } catch (err) {
    console.error(`${what}: app unreachable:`, err?.name || err);
    return NO_CONNECTION.has(err?.cause?.code) ? "not-taken" : "unsure";
  }
}
