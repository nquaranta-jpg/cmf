// /nick and /nick/<video>: the link in Nick's videos. Remembers which video (from the address) and which app (from
// the in-app browser or the referrer) sent the visitor, so a quote request from this visit carries both. Uses the
// same utm_* fields the quote form already reads (js/quote.js, js/form.js). Nothing is sent from this page.
(function () {
  "use strict";
  function platform(ua, ref) {
    if (/musical_ly|Bytedance|TikTok/i.test(ua)) return "tiktok";
    if (/Instagram/i.test(ua)) return "instagram";
    if (/FBAN|FBAV|FB_IAB/i.test(ua)) return "facebook";
    if (/LinkedInApp/i.test(ua)) return "linkedin";
    var host = "";
    try { host = new URL(ref).hostname.toLowerCase(); } catch (e) { return ""; }
    var hosts = [["tiktok.com", "tiktok"], ["instagram.com", "instagram"], ["facebook.com", "facebook"], ["fb.com", "facebook"],
      ["linkedin.com", "linkedin"], ["lnkd.in", "linkedin"], ["t.co", "x"], ["x.com", "x"], ["twitter.com", "x"], ["youtube.com", "youtube"]];
    for (var i = 0; i < hosts.length; i++) {
      if (host === hosts[i][0] || host.slice(-hosts[i][0].length - 1) === "." + hosts[i][0]) return hosts[i][1];
    }
    return "";
  }
  function video(path) {
    var m = String(path).toLowerCase().match(/^\/nick\/([a-z0-9-]{1,60})\/?$/);
    return m && m[1] !== "index" ? m[1] : "";
  }
  var tags = {
    utm_source: platform(navigator.userAgent, document.referrer) || "nick-link",
    utm_medium: "video",
    utm_campaign: video(location.pathname) || "bio-link"
  };
  try {
    ["utm_content", "utm_term", "gclid"].forEach(function (k) { sessionStorage.removeItem(k); });
    Object.keys(tags).forEach(function (k) { sessionStorage.setItem(k, tags[k]); });
  } catch (e) {}
  document.querySelectorAll("a[data-tag]").forEach(function (a) {
    var u = new URL(a.getAttribute("href"), location.origin);
    Object.keys(tags).forEach(function (k) { u.searchParams.set(k, tags[k]); });
    a.href = u.href;
  });
})();
