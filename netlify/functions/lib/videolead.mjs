// Quote requests from Nick's videos (/nick, js/nick.js) also go into the CMF app as his lead, with the video noted.
// Telegram and the website's own lead list get every lead either way, so a failure here is only logged.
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

/** Posts the lead to the app. True when it took it. Never throws. */
export async function sendVideoLead(payload, { key, base, fetchImpl = fetch } = {}) {
  if (!key) {
    console.error("video lead: CMF_SITE_KEY is not set");
    return false;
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
      console.error("video lead: the app answered", res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error("video lead: app unreachable:", err?.name || err);
    return false;
  }
}
