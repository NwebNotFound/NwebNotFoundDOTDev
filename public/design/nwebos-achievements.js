/* One collection. Discoveries are saved in this browser; signed in, nwebos-sync.js carries them to the
   account's other devices (docs/profile-sync.md). Server awards enter the same
   view through the private profile or an existing game response. No polling,
   extra requests, personal data or copies of account badges in localStorage. */
window.initNwebAchievements = function (os, L) {
  "use strict";
  const names = L.awards;
  const en = L.lang === "en";
  const ids = Object.keys(names);
  const local = new Map(), account = new Map(), progress = new Map(), accountProgress = new Map();
  const prefix = "nwebos.badge.";
  const legacy = "nwebos.five.wordsmith";
  const goals = { pixel: 10, fuenf5: 5 };
  let persistent = true;
  function read(key) {
    try { return localStorage.getItem(key); } catch { persistent = false; return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, String(value)); } catch { persistent = false; }
  }
  function savedDate(id) {
    const n = Number(read(prefix + id));
    if (Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000) return n;
    // Wordsmith predates the album. Preserve it without inventing a date.
    if (id === "wordsmith" && read(legacy) === "1") return -1;
    return 0;
  }
  function restore() {
    for (const id of ids) {
      const date = savedDate(id);
      if (date) local.set(id, date);
    }
    for (const [id, goal] of Object.entries(goals)) {
      const stored = read(prefix + id + ".progress");
      const value = Number(stored);
      if (stored !== null && Number.isInteger(value) && value >= 0 && value <= goal) progress.set(id, value);
    }
  }
  restore();

  // An XP-style status balloon, independent of form errors and confirmations.
  // Coalesce quick discoveries so a burst never queues overlapping pop-ups.
  let notice, timer;
  function notify(id) {
    if (!notice?.isConnected) {
      notice = document.createElement("div");
      notice.setAttribute("role", "status");
      notice.setAttribute("aria-atomic", "true");
      notice.className = "achievement-notice";
      notice.append(document.getElementById("ic-awards").content.cloneNode(true), document.createElement("span"));
    }
    // The phone's otherwise empty taskbar title slot keeps app controls visible.
    if (matchMedia("(max-width:700px)").matches) document.getElementById("mtitle").after(notice);
    else document.body.append(notice);
    notice.classList.toggle("wordsmith-notice", id === "wordsmith");
    notice.dataset.unlocked = id;
    const label = document.createElement("small");
    label.textContent = en ? "Achievement unlocked" : "Abzeichen freigeschaltet";
    notice.lastElementChild.replaceChildren(label, names[id]);
    clearTimeout(timer);
    timer = setTimeout(() => notice.remove(), 3200);
  }

  const formatter = new Intl.DateTimeFormat(en ? "en-GB" : "de-DE", { day: "numeric", month: "short", year: "numeric" });
  function render(root) {
    const earned = [];
    const cards = root.querySelectorAll(".p3-badges [data-badge]");
    if (!cards.length) return;
    if (!persistent) {
      root.querySelector("[data-badge-note]").textContent = en
        ? "Browser storage is unavailable. New local discoveries last until you leave this page."
        : "Der Browserspeicher ist gesperrt. Neue lokale Abzeichen bleiben bis zum Verlassen der Seite.";
    }
    for (const card of cards) {
      const id = card.dataset.badge;
      const at = account.get(id) || local.get(id);
      if (!at) {
        const bar = card.querySelector("progress");
        if (bar) {
          if (!bar.hasAttribute("data-initial")) bar.dataset.initial = bar.value;
          const signed = accountProgress.get(id) ?? Number(bar.dataset.initial);
          bar.value = Math.max(signed, progress.get(id) || 0);
          bar.nextElementSibling.textContent = bar.value + " / " + bar.max;
        }
        continue;
      }
      card.classList.remove("lock");
      card.querySelector("b").textContent = names[id];
      const task = card.querySelector("[data-task]");
      task.textContent = task.dataset.task;
      card.querySelector(".p3-goal")?.remove();
      const date = card.querySelector(".p3-earned");
      date.classList.remove("vh");
      const source = account.has(id) ? (en ? "Account" : "Konto") : (en ? "Local" : "Lokal");
      date.textContent = "✓ " + source + (at > 0 ? " · " + formatter.format(at) : "");
      earned.push({ card, at });
    }
    earned.sort((a, b) => b.at - a.at);
    const count = earned.length;
    root.querySelectorAll("[data-badge-count]").forEach(b => b.textContent = count);
    root.querySelectorAll(".p3-cnt").forEach(span => span.textContent = count + " / " + cards.length);
    root.querySelector('[data-pane="p3-badges"] em').textContent = count + "/" + cards.length;
    root.querySelector(".p3-album progress").value = count;
    const recent = root.querySelector(".p3-strip");
    if (recent && count) {
      recent.replaceChildren(...earned.slice(0, 3).map(({ card }) => {
        const item = document.createElement("div");
        item.className = "p3-bdg";
        item.style.setProperty("--c", card.style.getPropertyValue("--c"));
        item.append(card.querySelector(".st").cloneNode(true), card.querySelector("b").cloneNode(true));
        return item;
      }));
    }
  }
  function refresh() { document.querySelectorAll("#wins [data-p3]").forEach(render); }

  os.profileTab = function (root) {
    const query = document.getElementById("app-profile")?.dataset.q;
    const selected = new URLSearchParams(query).get("tab");
    const page = selected === "badges" ? "badges" : root.hasAttribute("data-guest") ? "over" :
      selected === "settings" ? "set" : selected === "games" ? "games" : "over";
    const tab = root.querySelector('[data-pane="p3-' + page + '"]');
    if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
  };
  os.showAchievements = function (root) {
    for (const card of root.querySelectorAll("[data-account-date]")) {
      account.set(card.dataset.badge, Number(card.dataset.accountDate));
    }
    render(root);
    os.profileTab(root);
  };
  os.progress = function (id, current, total, options = {}) {
    if (!Object.hasOwn(goals, id) || goals[id] !== total || !Number.isInteger(current)) return;
    const value = Math.max(0, Math.min(total, current));
    const values = options.account ? accountProgress : progress;
    if (values.get(id) === value) return;
    values.set(id, value);
    if (!options.account) { save(prefix + id + ".progress", value); window.NwebSync?.touch("badges"); }
    refresh();
  };
  os.unlock = function (id, options = {}) {
    if (!ids.includes(id) || account.has(id)) return;
    if (options.account) {
      account.set(id, Date.now());
      refresh();
      if (!options.quiet && !local.has(id)) notify(id);
      return;
    }
    if (local.has(id)) return;
    const award = () => {
      if (account.has(id) || local.has(id)) return;
      const existing = savedDate(id);
      const at = existing || Date.now();
      local.set(id, at);
      if (!existing) {
        save(prefix + id, at);
        if (id === "wordsmith") save(legacy, 1);
        window.NwebSync?.touch("badges");
      }
      refresh();
      if (!existing && !options.quiet) notify(id);
    };
    // Two tabs may finish the same discovery together. Serialize the read/write
    // where Web Locks are available. Private browsing can still use memory.
    if (navigator.locks) return navigator.locks.request(prefix + id, award).catch(award);
    award();
  };
  // For the sync: what this device found, and what other devices found (earliest date wins, progress takes the larger value).
  os.syncBadges = () => ({ b: Object.fromEntries(local), p: Object.fromEntries(progress) });
  os.adoptBadges = (found = {}, steps = {}) => {
    let changed = false;
    for (const [id, at] of Object.entries(found)) {
      if (!ids.includes(id) || !Number.isSafeInteger(at) || at === 0) continue;
      const have = local.get(id);
      if (at < 0) {
        if (have || id !== "wordsmith") continue;
        local.set(id, -1); save(legacy, 1); changed = true;
      } else if (!have || have < 0 || at < have) {
        local.set(id, at); save(prefix + id, at);
        if (id === "wordsmith") save(legacy, 1);
        changed = true;
      }
    }
    for (const [id, value] of Object.entries(steps)) {
      if (!Object.hasOwn(goals, id) || !Number.isInteger(value) || value <= (progress.get(id) || 0)) continue;
      const v = Math.min(goals[id], value);
      progress.set(id, v); save(prefix + id + ".progress", v); changed = true;
    }
    if (changed) refresh();
    return changed;
  };
  addEventListener("storage", event => {
    if (event.key?.startsWith(prefix) || event.key === legacy) {
      restore();
      refresh();
    }
  });
};
