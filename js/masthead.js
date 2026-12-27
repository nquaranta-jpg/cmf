// Masthead top-tier menus ("I'm looking for", "Log In"): open on click or
// hover, close on outside click or Escape. Keyboard and touch friendly.
(function () {
  var menus = Array.prototype.slice.call(document.querySelectorAll(".mast-menu"));
  if (!menus.length) return;

  function setOpen(menu, open) {
    menu.classList.toggle("open", open);
    var trigger = menu.querySelector(".mast-trigger");
    if (trigger) trigger.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function closeAll(except) {
    menus.forEach(function (m) {
      if (m !== except) setOpen(m, false);
    });
  }

  var canHover = window.matchMedia && window.matchMedia("(hover: hover)").matches;

  menus.forEach(function (menu) {
    var trigger = menu.querySelector(".mast-trigger");
    trigger.addEventListener("click", function (e) {
      e.stopPropagation();
      // With a mouse, hover has already opened it: a click keeps it open
      // rather than toggling it shut. On touch, tap toggles.
      var open = canHover ? true : !menu.classList.contains("open");
      closeAll(menu);
      setOpen(menu, open);
    });
    if (canHover) {
      menu.addEventListener("mouseenter", function () {
        closeAll(menu);
        setOpen(menu, true);
      });
      menu.addEventListener("mouseleave", function () {
        setOpen(menu, false);
      });
    }
    menu.addEventListener("focusout", function (e) {
      if (!menu.contains(e.relatedTarget)) setOpen(menu, false);
    });
  });

  document.addEventListener("click", function () {
    closeAll(null);
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeAll(null);
  });
})();

// How this visit began, for the quote forms (js/form.js, js/quote.js). The forms only see tags on their own address, so
// someone who lands on another page first would look like they came from nowhere. Kept in this tab only, and sent only
// when the visitor submits a quote form. Lives here because this file is on every public page.
(function () {
  var KEY = "cmf_arrival";
  function sameSite(url) {
    try { var u = new URL(url); return u.host === location.host ? u : null; } catch (e) { return null; }
  }
  try {
    var q = new URLSearchParams(location.search);
    var now = {
      utm_source: (q.get("utm_source") || "").slice(0, 100),
      utm_medium: (q.get("utm_medium") || "").slice(0, 100),
      gclid: q.get("gclid") || q.get("gbraid") || q.get("wbraid") || q.get("msclkid") ? "yes" : "",
      referrer: "",
    };
    if (document.referrer && !sameSite(document.referrer)) now.referrer = new URL(document.referrer).hostname;
    // The first page of the visit counts, until they come back through a tagged link.
    if (now.utm_source || now.utm_medium || now.gclid || !sessionStorage.getItem(KEY)) sessionStorage.setItem(KEY, JSON.stringify(now));
  } catch (e) {}

  window.cmfArrival = function () {
    var arrival = null;
    try { arrival = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {}
    // /quote is where other pages send people, so the page that sent them says more.
    var from = /^\/(quote|pick-your-policy)(\.html)?\/?$/.test(location.pathname) && sameSite(document.referrer);
    return { page: from ? from.pathname : location.pathname, arrival: arrival };
  };
})();
