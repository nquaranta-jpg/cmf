// Lead fields end up in the /dashboard page and the Telegram alert. Strip
// markup characters and cap length before anything uses them, so a crafted
// submission can't plant script in the dashboard (stored XSS).
export function cleanText(v, max) {
  if (v == null || v === "") return v;
  const s = String(v).replace(/[<>"`\\]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
  return s || null;
}
export function cleanPhone(v) {
  if (v == null) return v;
  return String(v).replace(/[^0-9+().\- x]/gi, "").trim().slice(0, 25);
}
