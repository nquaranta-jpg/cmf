import { getStore } from "@netlify/blobs";
import { limitKey } from "./lib/limitkey.mjs";

// "Interview me" requests from /media. Intentionally SEPARATE from lead.mjs:
// these are business owners asking to tell their story, not quote requests,
// so they never enter the leads table, the CMF app or the Telegram "CLAIM"
// flow. Each request is kept in the "media-requests" Netlify Blobs store,
// posted to the Telegram group and emailed to Conrad, who does the interviews.
//
// Keep the `export default (req) => Response` format: Netlify only gives Blobs
// storage to functions written this way, not to `export function handler(event)`.

const CONRAD = "cfarinola@crownmerchantfinancial.com"; // already public on /card/conrad
const FROM = "CMF Media <no-reply@crownmerchantfinancial.com>";

const EMAIL_RE = /^[^\s@<>"'`\\,;]+@[^\s@<>"'`\\,;]+\.[^\s@<>"'`\\,;]+$/;
const MIN_FORM_ELAPSED_MS = 1500; // client enforces 2000; allow skew
const MAX_PER_HOUR = 5; // per IP

const reply = (status, body) => Response.json(body, { status });

/** One line of plain text, capped. */
const line = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, max);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Fails open: a storage hiccup must not stop someone from sending a request.
async function overLimit(ip) {
  if (!ip) return false;
  try {
    const store = getStore({ name: "media-rate-limits", consistency: "strong" });
    const key = limitKey(ip);
    const now = Date.now();
    const seen = await store.get(key, { type: "json" });
    const entry = seen && now - seen.start < 60 * 60 * 1000 ? seen : { count: 0, start: now };
    if (entry.count >= MAX_PER_HOUR) return true;
    await store.setJSON(key, { ...entry, count: entry.count + 1 });
  } catch (err) {
    console.error("media-request rate limit error (failing open):", err);
  }
  return false;
}

async function save(request) {
  const store = getStore({ name: "media-requests", consistency: "strong" });
  await store.setJSON(`${request.received}-${Math.random().toString(36).slice(2, 8)}`, request);
}

async function telegram(rows) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_GROUP_CHAT_ID || process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("Telegram not configured");
  // Plain text, no parse_mode: an underscore in a business name can't break the message.
  const text = ["🎬 CMF MEDIA: interview request", "Not an insurance lead.", "", ...rows.map(([k, v]) => `${k}: ${v}`)].join("\n");
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, link_preview_options: { is_disabled: true } }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}`);
}

async function email(request, rows) {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY not configured");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: FROM,
      to: [CONRAD],
      reply_to: request.email || undefined,
      subject: `Interview request: ${request.business}`,
      html:
        `<p>${esc(request.name)} asked to be interviewed for CMF Media.</p>` +
        `<ul>${rows.map(([k, v]) => `<li><b>${k}:</b> ${esc(v)}</li>`).join("")}</ul>` +
        `<p>They wrote in about an interview only. They did not ask about insurance.</p>`,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}`);
}

export default async (req) => {
  if (req.method !== "POST") return reply(405, { ok: false });

  let data;
  try { data = await req.json(); } catch { data = null; }
  if (!data || typeof data !== "object" || Array.isArray(data)) return reply(400, { ok: false, reason: "invalid" });

  // Bot protection, same as the other forms: honeypot, then a time trap.
  if (line(data.botField, 10) || !(Number(data.formElapsedMs) >= MIN_FORM_ELAPSED_MS)) {
    console.log("MEDIA REQUEST BOT BLOCKED");
    return reply(400, { ok: false, reason: "invalid" });
  }

  const request = {
    name: line(data.name, 120),
    business: line(data.business, 160),
    neighborhood: line(data.neighborhood, 120),
    link: line(data.link, 200),
    phone: line(data.phone, 40),
    email: line(data.email, 160).toLowerCase(),
    story: line(data.story, 1500),
    received: new Date().toISOString(),
  };
  const digits = request.phone.replace(/\D/g, "").length;
  const errors = [];
  if (!request.name) errors.push("name");
  if (!request.business) errors.push("business");
  if (!request.phone && !request.email) errors.push("contact");
  if (request.phone && (digits < 10 || digits > 15)) errors.push("phone");
  if (request.email && !EMAIL_RE.test(request.email)) errors.push("email");
  if (errors.length) return reply(400, { ok: false, reason: "validation", errors });

  const ip = req.headers.get("x-nf-client-connection-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  if (await overLimit(ip)) return reply(429, { ok: false, reason: "limit" });

  const rows = [
    ["Name", request.name],
    ["Business", request.business],
    ["Neighborhood", request.neighborhood],
    ["Phone", request.phone],
    ["Email", request.email],
    ["Website or social", request.link],
    ["Their story", request.story],
  ].filter(([, v]) => v);

  // Only say "got it" if a person was told: Telegram or email has to land. The saved copy is the backup.
  const results = await Promise.allSettled([save(request), telegram(rows), email(request, rows)]);
  results.forEach((r, i) => {
    if (r.status === "rejected") console.error(`media-request ${["save", "telegram", "email"][i]} failed:`, r.reason);
  });
  if (results[1].status === "rejected" && results[2].status === "rejected") return reply(502, { ok: false, reason: "delivery" });
  return reply(200, { ok: true });
};
