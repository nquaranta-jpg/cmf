// A quote request the CMF app missed (it was down, or its answer got lost) is kept in the private "app-retry" Netlify
// Blobs store and tried again every 10 minutes (app-retry.mjs) until the app takes it, for up to 3 days. Telegram and
// the website's own lead list already have it.
//
// A retry must never make a second lead or note. The app keeps one lead per phone number and skips a note the lead
// already has, but that note starts with the day the app got the request (siteleads.ts in the app). So once a try may
// have reached the app, the same request is only sent again on that same Chicago day. After that the team is told.
//
// The store holds names and phone numbers. Nothing here may return, log or message what is in it.
import { connectLambda, getStore } from "@netlify/blobs";
import { postLead } from "./videolead.mjs";
import { sendingOn } from "./siteleads.mjs";

const STORE = "app-retry";
const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
const KEEP_MS = 3 * DAY;
const ALERT_MS = DAY; // if Telegram is down too, how much longer to keep trying to tell the team
const LANDED_MS = 2 * MINUTE; // longer than the app can still be working on an earlier try
const BUDGET_MS = 18_000; // Netlify stops a scheduled function at 30 seconds

const chicagoDay = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

/** Keeps a lead that sendToApp could not deliver. Never throws. `event` is for functions written as handler(event),
 *  which get their storage from it. */
export async function keepForRetry({ payload, asked, unsure }, { event } = {}) {
  try {
    if (event) connectLambda(event);
    // That older format has no strong reads, and this only writes.
    const store = getStore(event ? { name: STORE } : { name: STORE, consistency: "strong" });
    const entry = { payload, asked, tried: asked, unsure: unsure ? chicagoDay(Date.parse(asked)) : "" };
    await store.setJSON(`${asked}-${Math.random().toString(36).slice(2, 8)}`, entry);
  } catch (err) {
    console.error("app retry: could not keep a lead:", err?.name || err);
  }
}

/** True when the request can't be sent any more: too old, or a try that may have landed was on another day. */
const isOver = (e, now) => now - Date.parse(e.asked) >= KEEP_MS || Boolean(e.unsure && e.unsure !== chicagoDay(now + LANDED_MS));

const storageFailed = (err) => console.error("app retry: storage failed:", err?.name || err);

async function tellTeam(count, env) {
  const token = env.TELEGRAM_BOT_TOKEN, chatId = env.TELEGRAM_GROUP_CHAT_ID || env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("Telegram not configured");
  const text = `${count} website quote request${count === 1 ? "" : "s"} could not be confirmed in the CMF app, and the website has stopped trying. ` +
    "Please check the lead alerts here from the last 3 days and add anyone missing from the app.";
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}`);
}

/** The same for one person however they typed their number. */
const phoneOf = (e) => String(e.payload?.phone ?? "").replace(/\D/g, "").slice(-10);

/** One run over everything kept. Returns counts only. */
export async function retryKept(env = process.env) {
  const started = Date.now();
  const out = { kept: 0, taken: 0, refused: 0, over: 0 };
  const store = getStore({ name: STORE, consistency: "strong" });
  const { blobs } = await store.list();
  const entries = (await Promise.all(blobs.map(async ({ key }) => {
    const e = await store.get(key, { type: "json" }).catch(() => null); // can't read it now: next run
    return e && { key, ...e };
  }))).filter(Boolean);
  out.kept = entries.length;

  const over = entries.filter((e) => isOver(e, started));
  if (over.length) {
    let told = true;
    try { await tellTeam(over.length, env); } catch (err) {
      told = false;
      console.error("app retry: could not tell the team:", err?.message || err);
    }
    for (const e of over) {
      if (!told && started - Date.parse(e.asked) < KEEP_MS + ALERT_MS) continue;
      try { await store.delete(e.key); out.over++; } catch (err) { storageFailed(err); }
    }
  }

  // The one that has waited longest first, one at a time: two requests from one person must not race each other. The app
  // checks for the number, then adds the lead, so both could be added. After a lost answer the app may still be working
  // on that person, so their other requests wait for a later run.
  const busy = new Set(entries.filter((e) => e.unsure && started - Date.parse(e.tried) < LANDED_MS).map(phoneOf));
  const waiting = entries.filter((e) => !over.includes(e) && sendingOn(e.payload, env)).sort((a, b) => a.tried.localeCompare(b.tried));
  for (const { key, ...entry } of waiting) {
    const now = Date.now();
    if (now - started > BUDGET_MS) break;
    if (busy.has(phoneOf(entry)) || isOver(entry, now) || now - Date.parse(entry.tried) < LANDED_MS) continue;
    try {
      // Written before the try: if this function dies halfway, the request counts as one that may have landed.
      const tried = new Date(now).toISOString();
      await store.setJSON(key, { ...entry, tried, unsure: chicagoDay(now) });
      const answer = await postLead(entry.payload, { key: env.CMF_SITE_KEY, base: env.CMF_APP_URL });
      if (answer === "unsure") busy.add(phoneOf(entry));
      if (answer === "not-taken") await store.setJSON(key, { ...entry, tried });
      if (answer === "taken" || answer === "refused") {
        await store.delete(key);
        out[answer]++;
      }
    } catch (err) {
      storageFailed(err);
    }
  }
  return out;
}
