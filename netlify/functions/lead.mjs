import { getStore } from "@netlify/blobs";
import { limitKey } from "./lib/limitkey.mjs";
import { getSupabase } from "./lib/supabase.mjs";
import { isVideoLead, sendVideoLead, videoLeadPayload } from "./lib/videolead.mjs";

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_GROUP_CHAT_ID = process.env.TELEGRAM_GROUP_CHAT_ID;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID; // fallback

const PRODUCT_LABELS = {
  "final-expense": "Final Expense",
  "term-life": "Term Life",
  "annuity": "Annuity",
  "iul": "Indexed Universal Life (IUL)",
  "not-sure": "General Inquiry",
  // Homepage forms send human-readable values
  "Final Expense": "Final Expense",
  "Term Life": "Term Life",
  "Annuity": "Annuity",
  "IUL": "Indexed Universal Life (IUL)",
  "Not sure": "General Inquiry",
};

// Bot protection thresholds + format checks
const MIN_FORM_ELAPSED_MS = 1500; // client enforces 2000; allow some skew
const EMAIL_RE = /^[^\s@<>"'`\\]+@[^\s@<>"'`\\]+\.[^\s@<>"'`\\]+$/;

// Lead fields end up in the /dashboard page and the Telegram alert. Strip
// markup characters and cap length before anything uses them, so a crafted
// submission can't plant script in the dashboard (stored XSS).
function cleanText(v, max) {
  if (v == null || v === "") return v;
  const s = String(v).replace(/[<>"`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}
function cleanPhone(v) {
  if (v == null) return v;
  return String(v).replace(/[^0-9+().\- x]/gi, "").trim().slice(0, 25);
}
const URL_IN_NAME_RE = /https?:\/\/|www\.|\.(com|net|org|biz|info|ru|cn|io|xyz)\b/i;

// Per-IP rate limit. Netlify only gives Blobs storage to functions written as
// `export default async (req) => Response`. With `export function handler(event)`
// the storage call throws and the limit silently lets everyone through.
const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

// Disposable / throwaway email domains. Top ~100 by abuse frequency.
// Real users virtually never use these; bots and spam scripts do.
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "mailinator.net", "mailinator.org",
  "10minutemail.com", "10minutemail.net", "10minutemail.org",
  "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamail.biz", "guerrillamail.de",
  "sharklasers.com", "grr.la", "guerrillamailblock.com",
  "tempmail.com", "tempmail.org", "tempmail.net", "tempmail.us.com", "tempmail.email",
  "temp-mail.org", "temp-mail.com", "temp-mail.io", "temp-mail.ru",
  "tempr.email", "tempinbox.com", "tempmailaddress.com", "tempmailo.com",
  "yopmail.com", "yopmail.fr", "yopmail.net",
  "throwawaymail.com", "throwawaymail.pp.ua", "throwam.com",
  "dispostable.com", "dispomail.eu", "dispomail.com",
  "fakeinbox.com", "fakemailgenerator.com", "fakemail.net",
  "mailnesia.com", "mailnesia.net",
  "getnada.com", "getairmail.com", "nada.email",
  "maildrop.cc", "mailcatch.com",
  "mintemail.com", "mtmdev.com", "mvrht.com", "mvrht.net",
  "trashmail.com", "trashmail.net", "trashmail.de", "trashmail.io", "trashmail.ws",
  "spambox.us", "spamgourmet.com", "spamthis.co.uk", "spamex.com",
  "jetable.org", "sneakemail.com", "emailondeck.com",
  "anonbox.net", "deadaddress.com", "easytrashmail.com",
  "harakirimail.com", "mailtemp.info", "mohmal.com", "moakt.com", "moakt.cc",
  "cs.email", "mail-temp.com", "mail-temporaire.fr", "mail.tm",
  "instaaddr.com", "inboxalias.com", "inboxbear.com",
  "nadamail.com", "mytemp.email",
  "tmpmail.org", "tmpmail.net", "tmpeml.com", "tmpmail.email", "tmpbox.net",
  "33mail.com", "altmails.com", "6paq.com",
  "temporary-mail.net", "crazymailing.com",
  "emailfake.com", "emailtemporanee.com",
  "dropjar.com", "zoemail.org",
  "byom.de", "smashmail.de", "smellfear.com",
  "burnermail.io", "tempmailgen.com",
  // RFC 2606 reserved test/example domains — bots use these
  "example.com", "example.org", "example.net", "test.com", "test.org",
]);

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { "Access-Control-Allow-Origin": "*" } });
}

function reject(reason, body) {
  return reply(400, body || { ok: false, reason });
}

// Check if the lead claims to come from a paid Google Ads click but
// has no gclid. Real Google Ads clicks always carry gclid via auto-
// tagging; spoofed UTMs from bots almost never do.
function isPaidGoogleWithoutGclid(utm_source, utm_medium, gclid) {
  const src = (utm_source || "").trim().toLowerCase();
  const med = (utm_medium || "").trim().toLowerCase();
  const isGoogleSrc = src === "google" || src === "googleads" || src === "adwords";
  const isPaidMed = med === "cpc" || med === "ppc" || med === "paid" || med === "paidsearch" || med === "paid-search";
  return isGoogleSrc && isPaidMed && !(gclid && String(gclid).trim());
}

function emailDomain(email) {
  if (!email || typeof email !== "string") return "";
  const at = email.lastIndexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).trim().toLowerCase();
}

// Per-IP rate limiter using Netlify Blobs. Fails open on errors so a
// blob outage doesn't break form submission — Turnstile remains the
// primary defense.
async function checkRateLimit(ip) {
  if (!ip || ip === "unknown") return { allowed: true, count: 0 };
  try {
    const store = getStore({ name: "lead-rate-limits", consistency: "strong" });
    const key = `ip:${limitKey(ip)}`;
    const entry = await store.get(key, { type: "json" });
    const now = Date.now();

    if (!entry || (now - entry.windowStart) > RATE_LIMIT_WINDOW_MS) {
      await store.setJSON(key, { count: 1, windowStart: now });
      return { allowed: true, count: 1 };
    }
    if (entry.count >= RATE_LIMIT_MAX) {
      return { allowed: false, count: entry.count };
    }
    await store.setJSON(key, { count: entry.count + 1, windowStart: entry.windowStart });
    return { allowed: true, count: entry.count + 1 };
  } catch (err) {
    console.error("Rate limit error (failing open):", err);
    return { allowed: true, count: 0 };
  }
}

export default async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  let data;
  try {
    data = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  // Netlify's own header first: a caller can make up x-forwarded-for to dodge the limit.
  const ip = req.headers.get("x-nf-client-connection-ip")
    || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim()
    || req.headers.get("client-ip")
    || "unknown";
  const ua = req.headers.get("user-agent") || "unknown";

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return new Response("Invalid JSON", { status: 400 });
  }
  data.name = cleanText(data.name, 120);
  data.phone = cleanPhone(data.phone);
  data.ageRange = cleanText(data.ageRange, 40);
  data.timeline = cleanText(data.timeline, 40);
  data.productInterest = cleanText(data.productInterest, 60);
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid"]) {
    data[k] = cleanText(data[k], 200);
  }

  const { name, email, phone, ageRange, coverageAmount, timeline, productInterest, utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, quote } = data;
  const smsConsent = data.smsConsent === true;

  // ── Bot protection: honeypot ──
  // If the hidden bot-field has any value, it was filled by a bot.
  if (data.botField && String(data.botField).trim() !== "") {
    console.log("BOT BLOCKED (honeypot):", JSON.stringify({ ip, ua, botField: data.botField, name, email, phone }));
    return reject("invalid");
  }

  // ── Bot protection: time-trap ──
  // Real users take >= 1.5s between first interaction and submit. Bots
  // fire instantly. Missing/zero formElapsedMs also fails (no focus
  // events were ever triggered).
  const formElapsedMs = Number(data.formElapsedMs) || 0;
  if (formElapsedMs < MIN_FORM_ELAPSED_MS) {
    console.log("BOT BLOCKED (time-trap):", JSON.stringify({ ip, ua, formElapsedMs, name, email, phone }));
    return reject("invalid");
  }

  // ── Format validation ──
  // Run before Turnstile so real users with typos get a useful error
  // instead of a generic "security check" message, and we don't burn
  // a Turnstile siteverify call on garbage data.
  const errors = [];
  if (!name || typeof name !== "string" || !/[a-zA-Z]{2,}/.test(name) || URL_IN_NAME_RE.test(name)) {
    errors.push("name");
  }
  if (!email || typeof email !== "string" || !EMAIL_RE.test(email)) {
    errors.push("email");
  }
  const phoneDigits = (phone || "").replace(/\D/g, "");
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    errors.push("phone");
  }
  if (errors.length) {
    console.log("VALIDATION FAILED:", JSON.stringify({ ip, ua, errors, name, email, phone }));
    return reject("validation", { ok: false, errors });
  }

  // ── Bot protection: paid Google traffic must carry gclid ──
  // Real Google Ads clicks auto-tag a gclid. Bots that fake
  // utm_source=google&utm_medium=cpc almost never have one because
  // they didn't actually click an ad — they just spoofed the UTMs.
  if (isPaidGoogleWithoutGclid(utm_source, utm_medium, gclid)) {
    console.log("BOT BLOCKED (paid Google no gclid):", JSON.stringify({ ip, ua, utm_source, utm_medium, name, email, phone }));
    return reject("invalid");
  }

  // ── Bot protection: disposable email domain ──
  const domain = emailDomain(email);
  if (domain && DISPOSABLE_DOMAINS.has(domain)) {
    console.log("BOT BLOCKED (disposable email):", JSON.stringify({ ip, ua, domain, name, email, phone }));
    return reject("invalid");
  }

  // ── Bot protection: per-IP rate limit ──
  // Caps at 3 submissions per IP per hour. Even if a bot solves
  // Turnstile once, they can't carpet-bomb. Real households share IPs
  // but rarely submit 4+ insurance leads in an hour from one address.
  const rateLimit = await checkRateLimit(ip);
  if (!rateLimit.allowed) {
    console.log("BOT BLOCKED (rate limit):", JSON.stringify({ ip, ua, count: rateLimit.count, name, email, phone }));
    return reply(429, { ok: false, reason: "limit" }); // the forms show "please call us" for this
  }

  // ── Bot protection: Cloudflare Turnstile ──
  // Active when TURNSTILE_SECRET_KEY is set in Netlify env. Verifies
  // the token the client got from the Turnstile widget. Fails closed
  // — if Cloudflare API is unreachable, we reject (better to lose a
  // few real submissions than let bots through).
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    if (!data.turnstileToken) {
      console.log("BOT BLOCKED (turnstile missing):", JSON.stringify({ ip, ua, name, email }));
      return reject("invalid");
    }
    try {
      const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: turnstileSecret,
          response: data.turnstileToken,
          remoteip: ip,
        }),
      });
      const verifyJson = await verifyRes.json();
      if (!verifyJson.success) {
        console.log("BOT BLOCKED (turnstile failed):", JSON.stringify({ ip, ua, errors: verifyJson["error-codes"], name, email }));
        return reject("invalid");
      }
    } catch (err) {
      console.error("Turnstile verify error:", err);
      return reject("invalid");
    }
  }

  const timestamp = new Date().toLocaleString("en-US", { timeZone: "America/Chicago" });
  const productLabel = PRODUCT_LABELS[productInterest] || "Final Expense";

  console.log("=== NEW CMF LEAD ===", JSON.stringify({ ip, name, email, phone, ageRange, coverageAmount, timeline, productInterest, smsConsent, utm_source, utm_medium, utm_campaign, timestamp }));

  const timelineLabels = { asap: "ASAP", "30days": "Within 30 days", "just-looking": "Just looking" };
  const timelineLabel = timelineLabels[timeline] || timeline || "—";

  // Pick Your Policy wizard context (optional; sent by /quote page)
  const quoteInfo = quote && typeof quote === "object" ? quote : null;

  // ── 1. Insert lead into Supabase ──
  let leadId = null;
  const supabase = getSupabase();
  try {
    const insertData = {
      name,
      email,
      phone,
      age_range: ageRange,
      coverage_amount: coverageAmount ? Number(coverageAmount) : null,
      timeline,
      product_interest: productInterest || "final-expense",
      utm_source,
      utm_medium,
      utm_campaign,
      utm_content,
      utm_term,
      gclid,
      status: "unclaimed",
      escalation_deadline: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    };

    let { data: lead, error } = await supabase
      .from("leads")
      .insert(quoteInfo ? { ...insertData, quote_details: quoteInfo } : insertData)
      .select("id")
      .single();

    // If the leads table doesn't have a quote_details column yet, don't
    // lose the lead — retry without it (details still reach Telegram).
    if (error && quoteInfo) {
      console.warn("Insert with quote_details failed, retrying without it:", error.message);
      ({ data: lead, error } = await supabase.from("leads").insert(insertData).select("id").single());
    }

    if (error) {
      console.error("Supabase insert error:", error);
    } else {
      leadId = lead.id;
      console.log("Lead saved to Supabase:", leadId);
    }
  } catch (err) {
    console.error("Supabase error:", err);
  }

  // ── From one of Nick's videos: into the CMF app too (runs alongside Telegram) ──
  const toApp = isVideoLead(data)
    ? sendVideoLead(videoLeadPayload(data, productLabel), { key: process.env.CMF_SITE_KEY, base: process.env.CMF_APP_URL })
    : null;

  // ── 2. Telegram message with CLAIM button ──
  const chatId = TELEGRAM_GROUP_CHAT_ID || TELEGRAM_CHAT_ID;

  // Extra context for leads that came through the Pick Your Policy tool
  const goalLabels = {
    "final-expense": "Cover funeral & final costs",
    "term-life": "Protect family income",
    "iul": "Build wealth with protection",
    "annuity": "Grow savings safely",
    "not-sure": "Wasn't sure — guided to match",
  };
  let quoteLines = "";
  if (quoteInfo) {
    quoteLines = `🧭 *Via:* Pick Your Policy tool\n`;
    if (quoteInfo.goal) quoteLines += `🎯 *Goal:* ${goalLabels[quoteInfo.goal] || quoteInfo.goal}\n`;
    if (quoteInfo.estimateLabel) quoteLines += `💵 *Estimate Shown:* ${quoteInfo.estimateLabel}\n`;
    if (quoteInfo.termLength) quoteLines += `📆 *Term:* ${quoteInfo.termLength} years\n`;
    if (quoteInfo.gender) quoteLines += `⚧ *Gender:* ${quoteInfo.gender === "male" ? "Male" : "Female"}\n`;
    if (quoteInfo.tobacco) quoteLines += `🚬 *Tobacco:* ${quoteInfo.tobacco === "yes" ? "Yes" : "No"}\n`;
  }

  const telegramMessage =
    `🔔 *New CMF ${productLabel} Lead*\n` +
    `━━━━━━━━━━━━━━━━━━\n` +
    `📋 *Product:* ${productLabel}\n` +
    `👤 *Name:* ${name || "—"}\n` +
    `📧 *Email:* ${email || "—"}\n` +
    `📱 *Phone:* ${phone || "—"}\n` +
    `💬 *SMS consent:* ${smsConsent ? "Yes (web form checkbox, " + timestamp + ")" : "No"}\n` +
    `🎂 *Age Range:* ${ageRange || "—"}\n` +
    (coverageAmount ? `💰 *Coverage:* $${Number(coverageAmount).toLocaleString()}\n` : "") +
    `⏱️ *Timeline:* ${timelineLabel}\n` +
    quoteLines +
    `━━━━━━━━━━━━━━━━━━\n` +
    `📍 *Source:* ${utm_source || "direct"} / ${utm_medium || "none"}\n` +
    `📢 *Campaign:* ${utm_campaign || "—"}\n` +
    `⏰ *Time:* ${timestamp}`;

  const telegramPayload = {
    chat_id: chatId,
    text: telegramMessage,
    parse_mode: "Markdown",
  };

  if (leadId) {
    telegramPayload.reply_markup = {
      inline_keyboard: [[
        { text: "🔥 CLAIM THIS LEAD", callback_data: `claim:${leadId}` }
      ]]
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(telegramPayload),
    });
    const result = await res.json();
    if (!result.ok) {
      console.error("Telegram API error:", result);
    } else if (leadId && result.result) {
      const msgId = result.result.message_id;
      const msgChatId = result.result.chat.id;
      await supabase.from("leads").update({
        telegram_message_id: msgId,
        telegram_chat_id: msgChatId,
      }).eq("id", leadId);
      console.log("Stored telegram message_id:", msgId);
    }
  } catch (err) {
    console.error("Telegram send failed:", err);
  }
  if (toApp) await toApp; // unawaited, Netlify would freeze it mid-request

  return reply(200, { ok: true });
};
