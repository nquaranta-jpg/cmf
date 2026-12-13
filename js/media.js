// ============================================================
// CMF MEDIA: shows the interviews and sends the request form.
// Depends on /js/media-interviews.js (window.MEDIA_INTERVIEWS).
// ============================================================
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---------------- Interviews ----------------

  // Works out how to play a link: { embed, cover, tall } for YouTube and Vimeo, {} for anything else.
  function player(link) {
    var m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(link);
    if (m) {
      return {
        embed: "https://www.youtube-nocookie.com/embed/" + m[1] + "?autoplay=1&rel=0&playsinline=1",
        cover: "https://i.ytimg.com/vi/" + m[1] + "/hqdefault.jpg",
        tall: /\/shorts\//.test(link),
      };
    }
    m = /vimeo\.com\/(?:video\/)?(\d+)(?:\/(\w+))?/.exec(link);
    if (m) return { embed: "https://player.vimeo.com/video/" + m[1] + "?autoplay=1" + (m[2] ? "&h=" + m[2] : "") };
    return {};
  }

  // "2027-01-15" -> "January 2027", without the time zone shifting the day.
  function monthYear(date) {
    var p = String(date || "").split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, 1);
    return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  }

  var PLAY = '<span class="med-play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg></span>';

  function card(it, i) {
    var p = player(it.video);
    var cover = it.photo || p.cover;
    var label = "Watch the interview with " + it.owner + " of " + it.business;
    var inner = (cover ? '<img src="' + esc(cover) + '" alt="" loading="lazy" decoding="async" />' : "") + PLAY;
    var video = p.embed
      ? '<button type="button" class="med-video' + (p.tall ? " tall" : "") + '" data-embed="' + esc(p.embed) + '" aria-label="' + esc(label) + '">' + inner + "</button>"
      : '<a class="med-video" href="' + esc(it.video) + '" target="_blank" rel="noopener" aria-label="' + esc(label) + ' (opens in a new tab)">' + inner + "</a>";
    return (
      '<article class="med-card' + (i === 0 ? " featured" : "") + '">' + video +
      '<div><span class="med-place">' + esc([it.neighborhood, monthYear(it.date)].filter(Boolean).join(" · ")) + "</span>" +
      "<h3>" + esc(it.business) + "</h3>" +
      '<p class="med-owner">' + esc(it.owner) + "</p>" +
      '<p class="med-story">' + esc(it.story) + "</p></div></article>"
    );
  }

  // With nothing to show, the "first interviews are coming" block already in the page stays up.
  var list = document.getElementById("interviews-list");
  var interviews = (window.MEDIA_INTERVIEWS || []).filter(function (it) { return it && /^https:\/\//.test(it.video); });
  if (list && interviews.length) {
    list.innerHTML = interviews.map(card).join("");
    // The video site only loads once someone presses play.
    list.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-embed]");
      if (!btn) return;
      var box = document.createElement("div");
      box.className = btn.className + " playing";
      var frame = document.createElement("iframe");
      frame.src = btn.getAttribute("data-embed");
      frame.title = btn.getAttribute("aria-label").replace("Watch the interview", "Interview");
      frame.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
      frame.allowFullscreen = true;
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      box.appendChild(frame);
      btn.replaceWith(box);
      frame.focus();
    });
  }

  // ---------------- Interview request form ----------------
  // Goes to its own function, never to the quote-request one, and never
  // fires an ad "lead" event: these are not insurance leads.
  var form = document.getElementById("mediaRequestForm");
  if (!form) return;

  var startedAt = 0;
  form.addEventListener("input", function () { startedAt = startedAt || Date.now(); });

  var MIN_FILL_MS = 2000;
  var btn = form.querySelector('button[type="submit"]');
  var btnText = btn.textContent;
  var errorBox = document.getElementById("media-form-error");

  function showError(message, field) {
    btn.disabled = false;
    btn.textContent = btnText;
    errorBox.textContent = message;
    errorBox.hidden = false;
    if (field) field.focus();
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (btn.disabled) return;
    errorBox.hidden = true;

    var f = form.elements;
    if (!f.name.value.trim()) return showError("Please add your name.", f.name);
    if (!f.business.value.trim()) return showError("Please add the name of your business.", f.business);
    if (!f.phone.value.trim() && !f.email.value.trim()) return showError("Please add a phone number or an email so Conrad can reach you.", f.phone);
    if (f.phone.value.trim() && f.phone.value.replace(/\D/g, "").length < 10) return showError("That phone number looks short. Please include the area code.", f.phone);
    if (f.email.value.trim() && !f.email.checkValidity()) return showError("Please check your email address.", f.email);

    btn.disabled = true;
    btn.textContent = "Sending...";

    setTimeout(function () {
      fetch("/.netlify/functions/media-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: f.name.value,
          business: f.business.value,
          neighborhood: f.neighborhood.value,
          link: f.link.value,
          phone: f.phone.value,
          email: f.email.value,
          story: f.story.value,
          botField: f["bot-field"].value,
          formElapsedMs: startedAt ? Date.now() - startedAt : 0,
        }),
      })
        .then(function (res) {
          if (!res.ok) throw new Error("Server returned " + res.status);
          var thanks = document.getElementById("media-thanks");
          form.style.display = "none";
          thanks.style.display = "block";
          thanks.focus({ preventScroll: true });
          thanks.scrollIntoView({ behavior: "smooth", block: "center" });
        })
        .catch(function () {
          showError("That didn't go through. Please try again, or call us at (312) 203-8106.");
        });
    }, Math.max(0, MIN_FILL_MS - (startedAt ? Date.now() - startedAt : 0)));
  });
})();
