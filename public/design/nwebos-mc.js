/* NwebOS Block Edition (mc.nwebnotfound.dev), small extras next to the shared core (public/design/nwebos.js):
   - the tray's server dot and the login footer show the live player count (/api/mc-status, the same as the old page)
   - switching OS (the "Hauptseite" icon here, the Minecraft-Server icon on main): a 0.7 s full-screen bar in the
     target OS's colour, then the page loads (0 s with reduced motion; Ctrl/Cmd-click is a normal new tab) */
(function () {
  "use strict";
  var rm = function () { return document.documentElement.classList.contains("rm") || matchMedia("(prefers-reduced-motion: reduce)").matches; };
  function osSwitch(href, target) {
    var mc = target === "mc";
    var bar = document.createElement("div"); bar.id = "switch"; bar.className = "scr"; bar.setAttribute("role", "status");
    bar.style.background = mc ? "#3f8a2a" : "#1f5bd8";
    bar.innerHTML = '<div class="swin"><p>' + (document.documentElement.lang === "en" ? "Opening " : "Wechsle zu ") + (mc ? "NwebOS · Block Edition" : "NwebOS") + '</p><div class="bbar"><i></i><i></i><i></i></div></div>';
    document.body.appendChild(bar);
    setTimeout(function () { location.href = href; }, rm() ? 0 : 700);
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[data-os-switch]");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault(); osSwitch(a.href, a.getAttribute("data-os-switch"));
  }, true);
  window.NwebOSSwitch = osSwitch;
  var dot = document.querySelector("[data-srv]");
  if (!dot) return;
  function updateTray(d) {
    var known = d && !d.error && typeof d.online === "boolean", on = known && d.online;
    var n = on && Number.isFinite(d.players?.online) ? String(d.players.online) + (d.players.max > 0 ? "/" + d.players.max : "") : "";
    dot.hidden = false;
    dot.classList.toggle("off", !on);
    dot.title = !known ? "Status nicht verfügbar" : on ? "Server online" : "Server offline";
    var t = dot.querySelector("[data-srv-n]");
    if (t) t.textContent = !known ? "?" : on ? n || "online" : "offline";
    var line = document.querySelector("[data-srv-line]");
    if (line) line.textContent = dot.title + (n ? " · " + n.replace("/", " / ") + " Spieler" : "");
  }
  // On the status page the panel and tray share one answer, including every refresh.
  if (document.getElementById("hs")) document.addEventListener("nwebos:mc-status", function (e) { updateTray(e.detail); });
  else fetch("/api/mc-status", { credentials: "omit" }).then(function (r) { return r.ok ? r.json() : null; }).then(updateTray).catch(function () { updateTray(null); });
})();
