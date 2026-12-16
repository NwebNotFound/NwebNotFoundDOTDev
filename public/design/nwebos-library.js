// Release catalog, one docked player and producer tools, mounted only while Music is open.
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const clock = t => Math.floor(t/60) + ":" + String(Math.floor(t%60)).padStart(2,"0");
const label = (...parts) => parts.filter(Boolean).join(" · ");

export async function mountLibrary(root, { lang, stamp, signal, store }) {
  const [{ studioPlayer }, { sizeLabel, excerpt, pcmWave, TYPES }] = await Promise.all([
    import("/design/studio-player.js"+stamp), import("/design/studio-format.js"+stamp),
  ]);
  if (signal.aborted) return;
  const en = lang === "en", T = (de, english) => en ? english : de;
  const base = en ? "/en/music" : "/music";
  // Inline transport glyphs stay visible in a dynamically replaced window, even offline.
  const speaker = "M8 1h1v14H8v-1H7v-1H6v-1H5v-1H1V5h4V4h1V3h1V2h1z";
  const glyphs = {
    "c-play": "M3 1h2v1h2v1h2v1h2v1h2v1h2v4h-2v1h-2v1H9v1H7v1H5v1H3z",
    "c-pause": "M2 2h5v12H2zM9 2h5v12H9z",
    "c-prev": "M2 2h2v12H2zM11 2h2v12h-2v-1h-1v-1H9v-1H8v-1H7V9H6V7h1V6h1V5h1V4h1V3h1z",
    "c-next": "M12 2h2v12h-2zM3 2h2v1h1v1h1v1h1v1h1v1h1v2H9v1H8v1H7v1H6v1H5v1H3z",
    "c-repeat": "M10 2h1v1h1v3h-1v1h-1V4H3v1H2v3H1V4h1V3h8zM14 8h1v4h-1v1H6v1H5v-1H4v-2h1v-1h1v2h7v-1h1z",
    "c-search": "M4 2h5v1h1v1h1v5h-1v1h3v1h1v1h1v2h-2v-1h-1v-1h-1v-1h-1v-1H4v-1H3V9H2V4h1V3h1zM5 4H4v1H3v3h1v1h5V8h1V5H9V4H8V3H5z",
    "c-down": "M7 1h2v7h3v1h-1v1h-1v1H9v1H7v-1H6v-1H5V9H4V8h3zM2 13h12v2H2z",
    "c-back": "M9 3h2v1h-1v1H9v1H8v1H7v2h1v1h1v1h1v1h1v1H9v-1H8v-1H7v-1H6V9H5V7h1V6h1V5h1V4h1z",
    vol: speaker + "M10 5h1v1h1v4h-1v1h-1v-1h1V6h-1zM12 3h1v1h1v1h1v6h-1v1h-1v1h-1v-1h1v-1h1V5h-1V4h-1z",
    mute: speaker + "M10 5h1v1h1v1h1V6h1V5h1v1h-1v1h-1v2h1v1h1v1h-1v-1h-1V9h-1v1h-1v1h-1v-1h1V9h1V7h-1V6h-1z",
  };
  const icon = (k, n=16) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="${glyphs[k]}"/></svg>`;
  const $ = sel => root.querySelector(sel);
  const $$ = sel => [...root.querySelectorAll(sel)];
  const size = bytes => sizeLabel(bytes, lang);
  // Only facts that exist. Nothing is said about a missing key or tempo.
  const facts = i => label(i.bpm && Math.round(i.bpm)+" BPM", i.key, i.instrument,
    i.files.length > 1 && T("Kostenlose Stems","Free stems"), ...i.tags.map(t => "#"+t));
  const when = item => new Date(item.released).toLocaleDateString(en ? "en-GB" : "de-DE",{ day:"numeric",month:"short",year:"numeric" });
  const button = (cmd, text, extras="") => `<button type="button" class="xpbtn" data-ml="${cmd}" ${extras}>${text}</button>`;
  const tool = (cmd, glyph, name, extras="") => button(cmd, icon(glyph), `aria-label="${name}" title="${name}" ${extras}`);
  const href = item => base + "?" + item.kind + "=" + item.id;
  const studio = $('.music-folder a[href$="/admin/studio"]')?.outerHTML || "";
  const folder = root.querySelector(".mp").cloneNode(true);
  if (!folder.querySelector(".empty")) {
    folder.querySelectorAll("h2,ul").forEach(el => el.remove());
    const empty = document.createElement("p");
    empty.className="empty";
    empty.textContent=T("Noch keine Tracks oder Loops von mir. Bis dahin gehört die Drum Machine dir.", "I haven’t released any tracks or loops yet. The drum machine is yours to play.");
    folder.append(empty);
  }
  if (!folder.querySelector('[data-open="portfolio"]')) {
    const link = document.createElement("a");
    link.className="xpbtn"; link.dataset.open="portfolio";
    link.href=en ? "/en/portfolio" : "/portfolio";
    link.textContent=T("Projekte öffnen","Browse projects");
    folder.append(link);
  }
  const emptyLabel = T("Noch keine Tracks oder Loops von mir. Bis dahin gehört die Drum Machine dir.", "I haven’t released any tracks or loops yet. The drum machine is yours to play.");
  const fallback = folder.outerHTML;
  let items = JSON.parse(root.dataset.library), state = null, rows = [], pendingSeek = {}, viewLife, current;
  let offline = root.hasAttribute("data-offline"), previous = "", volume = .85, audible = .85, deviceVolume = false;
  // The docked release stays while the list, a detail page or another tab is open.
  let docked = null, dockedStems = false, sort = "new", direction = 1, listTop = 0;
  const repeats = { track:false, loop:true };
  const params = () => new URLSearchParams(/\/music$/.test(location.pathname) ? location.search : document.getElementById("app-music")?.dataset.q);
  const chosen = () => {
    const p = params();
    return items.find(i => p.get(i.kind) === i.id);
  };
  const idOf = id => items.find(i => i.id === id);
  const compare = {
    new: (a,b) => b.released - a.released,
    name: (a,b) => a.title.localeCompare(b.title, lang, { numeric:true, sensitivity:"base" }),
    time: (a,b) => a.files[0].duration - b.files[0].duration,
  };
  const ordered = kind => items.filter(i => i.kind === kind).sort((a,b) => direction * compare[sort](a,b));
  // Only rule out a compressed mix when the browser reports no support
  // for its container or common codecs. WAV previews can use Web Audio.
  const probe = document.createElement("audio"), formats = new Map();
  function unavailable(i) {
    const ext = i.files[0].ext;
    if (i.kind !== "track" || !ext || ext === "wav" || !Object.hasOwn(TYPES,ext)) return "";
    if (!formats.has(ext)) {
      const extra = { ogg:['audio/ogg; codecs="vorbis"','audio/ogg; codecs="opus"'],
        m4a:['audio/mp4; codecs="mp4a.40.2"',"audio/x-m4a"], flac:["audio/x-flac"] };
      const supported = [TYPES[ext], ...(extra[ext] || [])].some(type => probe.canPlayType(type));
      formats.set(ext, supported ? "" : T(`Dieser Browser kann ${ext.toUpperCase()} nicht abspielen.`,
        `This browser can’t play ${ext.toUpperCase()}.`));
    }
    return formats.get(ext);
  }
  const player = studioPlayer({ root, signal, update, excerpt });
  const playLabel = T("Abspielen","Play"), pauseLabel = T("Pause","Pause"), retry = T("Nochmal","Retry");
  const stopLabel = T("Abbrechen","Cancel"), waiting = T("Lädt …","Buffering …");

  /* One strip for both kinds of file, drawn to the width it really has.
     WAV: the stored levels. No levels (a compressed mix): a time ruler, one mark per 10 or 30 seconds. Never an invented waveform. */
  const strip = (i, mix=false) => `<span class="ml-strip${i.files[0].peaks.length ? "" : " ruler"}" data-strip="${i.id}" ${mix ? "data-mix" : ""} aria-hidden="true"></span>`;
  function paint(el) {
    const item = idOf(el.dataset.strip), w = Math.floor(el.clientWidth), h = el.clientHeight, big = h > 24;
    if (!item || !w || !h) return;
    const file = item.files[0], mix = el.hasAttribute("data-mix");
    const length = mix ? stemDuration(item) : file.duration;
    const bins = mix ? file.peaks.slice(0, Math.ceil(length/file.duration*file.peaks.length)) : file.peaks;
    let d = "", marks = "";
    if (bins.length) {
      const count = Math.max(1, Math.min(bins.length, Math.floor(w/3))), step = w/count;
      // Each bar takes the average of its bins. The stored values are per-bin maxima, and on a loud master nearly
      // every bin touches the ceiling, so a second maximum drew one solid block. A loud track is then stretched
      // between its own quiet and loud parts, so its shape stays readable. Quiet tracks are drawn as stored.
      const levels = Array.from({length:count}, (_,i) => {
        const from = Math.floor(bins.length*i/count), part = bins.slice(from, Math.max(from+1, Math.floor(bins.length*(i+1)/count)));
        return part.reduce((a,b) => a+b, 0) / part.length;
      });
      const sorted = [...levels].sort((a,b) => a-b), median = sorted[sorted.length>>1] || 0;
      const floor = median > 70 ? sorted[Math.floor(sorted.length*.05)] * .8 : 0, top = sorted[sorted.length-1] || 1;
      levels.forEach((n,i) => {
        const level = floor ? 14 + 86 * Math.pow(Math.max(0, n-floor) / Math.max(1, top-floor), 1.6) : n;
        const half = Math.max(1, Math.round(level/100*h/2));
        d += `M${Math.floor(i*step)} ${Math.round(h/2)-half}h2v${2*half}h-2z`;
      });
    } else {
      const line = big ? 2 : 1, floor = big ? h-8 : Math.round(h*.7), gap = w*10/length < 5 ? 30 : 10;
      d = `M0 ${floor}h${w}v${line}h-${w}z`;
      for (let t=0; t<length; t+=gap) {
        const x = Math.round(t/length*w), tall = t%60 === 0 ? (big ? 16 : 8) : t%30 === 0 ? (big ? 10 : 5) : (big ? 6 : 3);
        d += `M${x} ${floor-tall}h${line}v${tall}h-${line}z`;
        if (big && t && t%60 === 0 && x < w-34) marks += `<small style="left:${x+6}px">${clock(t)}</small>`;
      }
    }
    const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges"><path fill="currentColor" d="${d}"/></svg>`;
    el.innerHTML = `${svg}<span class="ml-done">${svg}</span>${marks}`;
  }
  const repaint = () => $$("[data-strip]").forEach(paint);

  function dock(item, stems=false) {
    const el = $(".ml-dock");
    if (!el) return;
    if (item && unavailable(item)) item = null;
    docked = item || null;
    dockedStems = !!item && stems;
    if (!item) { el.innerHTML = ""; delete el.dataset.key; return; }
    const key = item.id + stems;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    const duration = stems ? stemDuration(item) : item.files[0].duration, name = stems ? item.title+" · Stems" : item.title;
    if (!el.firstElementChild) el.innerHTML = `<div class="ml-keys">
        ${tool("prev","c-prev",T("Vorheriger Titel","Previous"))}
        <button type="button" class="xpbtn ml-big" data-ml="toggle"></button>
        ${tool("next","c-next",T("Nächster Titel","Next"))}</div>
      <div class="ml-lcd"></div>
      <div class="ml-side">${tool("repeat","c-repeat",T("Wiederholen","Repeat"),'aria-pressed="false"')}
        ${tool("device-mute","vol",T("Stumm","Mute"),'aria-pressed="false"')}
        <input type="range" min="0" max="1" step=".01" value="${volume}" data-master aria-label="${T("Lautstärke","Volume")}"></div>`;
    $(".ml-lcd").innerHTML = `<p><a class="ml-now" data-show="${item.id}" href="${href(item)}">${esc(name)}</a>
        <small role="status" data-play-status="${item.id}" ${stems ? "data-mix" : ""}></small><time></time></p>
      <div class="ml-wave" data-wave="${item.id}" ${stems ? "data-mix" : ""}>${strip(item,stems)}
        <input type="range" min="0" max="${duration}" step=".01" value="0" aria-label="${T("Position","Seek")} · ${esc(name)}"></div>`;
    paint($(".ml-lcd .ml-strip"));
    previous = "";
  }
  function levels() {
    const b = $('[data-ml="device-mute"]'), slider = $("[data-master]");
    if (!b) return;
    b.setAttribute("aria-pressed", String(volume === 0));
    b.innerHTML = icon(volume ? "vol" : "mute");
    slider.value = volume;
    // Some phones only follow their own volume keys. Muting still works there.
    slider.hidden = deviceVolume;
  }
  function update(p) {
    if (signal.aborted) return;
    state = p;
    if (p) dock(idOf(p.item.id) || p.item, p.stems);
    if (p?.hardwareVolume && !deviceVolume) { deviceVolume = true; levels(); }
    const mode = !p ? "idle" : p.error ? "error" : p.waiting ? "wait" : p.running ? "play" : "paused";
    const signature = (docked?.id || "") + mode + p?.stems + !!p?.interrupted;
    const face = on => on && p.waiting ? "×" : on && p.error ? "↻" : icon(on && p.running ? "c-pause" : "c-play");
    const verb = on => on && p.error ? retry : on && p.waiting ? stopLabel : on && p.running ? pauseLabel : playLabel;
    if (signature !== previous) {
      previous = signature;
      for (const b of $$("[data-listen]")) {
        const mix = b.hasAttribute("data-mix"), on = !!p && b.dataset.listen === p.item.id && mix === p.stems;
        b.setAttribute("aria-label", verb(on) + " · " + (mix ? "Stems" : idOf(b.dataset.listen)?.title));
        b.querySelector(".ml-pp").innerHTML = face(on);
        b.classList.toggle("running", on && !!p.running);
      }
      for (const row of $$("[data-row]")) {
        const on = !!p && row.dataset.row === docked?.id;
        row.classList.toggle("ml-active", on);
        if (on) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current");
      }
      for (const s of $$("[data-strip]")) s.style.setProperty("--played", "0%");
      const toggle = $('[data-ml="toggle"]'), status = $(".ml-dock [data-play-status]");
      if (toggle) {
        toggle.innerHTML = face(!!p);
        toggle.setAttribute("aria-label", verb(!!p) + " · " + docked.title);
        toggle.title = verb(!!p);
        $('[data-ml="repeat"]').setAttribute("aria-pressed", String(repeats[docked.kind]));
        const format = docked.files[0].ext;
        const failure = format && format !== "wav" ? T(
          `${format.toUpperCase()} konnte nicht geladen werden. Versuche es erneut oder öffne den Link in einem anderen Browser.`,
          `Couldn’t load ${format.toUpperCase()}. Retry or open the link in another browser.`) :
          T("Wiedergabe fehlgeschlagen. Zum Wiederholen auf ↻ drücken.", "Playback failed. Press ↻ to retry.");
        status.classList.toggle("long", !!p?.error || !!p?.interrupted);
        status.textContent = !p ? "" : p.error ? failure : p.waiting ? waiting :
          p.interrupted ? T("Pausiert. Zum Fortsetzen auf Play tippen.", "Paused. Tap Play to continue.") : "";
      }
    }
    const w = $(".ml-dock [data-wave]");
    if (!w) return;
    const slider = w.querySelector("input"), elapsed = p ? p.elapsed : pendingSeek[docked.id + dockedStems] || 0;
    const played = (100*Math.min(1,elapsed/Number(slider.max))).toFixed(2)+"%";
    for (const s of $$(`[data-strip="${CSS.escape(docked.id)}"]`)) if (p || w.contains(s)) s.style.setProperty("--played", played);
    if (!slider.matches(":active")) slider.value = elapsed;
    const time = clock(elapsed)+" / "+clock(+slider.max), display = $(".ml-dock time");
    if (display.textContent !== time) {
      display.textContent = time;
      slider.setAttribute("aria-valuetext", time);
    }
  }

  function go(p, replace=false, redraw=true) {
    document.dispatchEvent(new CustomEvent("nwebos:query", { detail:{ key:"music", params:p, replace } }));
    if (redraw) show();
  }
  const download = (item, slot, text, bytes) => button("download", `${icon("c-down")}<span>${text}</span> <small>${size(bytes)}</small>`,
    `data-id="${item.id}" data-file="${slot}" aria-label="${T("Herunterladen","Download")} · ${esc(slot ? item.files[slot]?.name || item.title : item.title)} · ${text} ${size(bytes)}"`);
  function browse(tab) {
    const entries = ordered(tab);
    if (!entries.length) return `<p class="ml-note">${tab === "loop" ? T("Noch keine Loops veröffentlicht.", "No loops released yet.") : T("Noch keine Tracks veröffentlicht.", "No tracks released yet.")}</p>`;
    const facet = (name,title,options) => `<label>${title}<select name="${name}"><option value="">${T("Alle","All")}</option>
      ${[...new Set(options)].filter(Boolean).sort().map(v => `<option value="${esc(v)}">${v === "-" ? T("Keine Angabe","Not given") : esc(v)}</option>`).join("")}</select></label>`;
    // A filter only appears once a loop has something to filter by.
    const facets = tab !== "loop" ? "" : (entries.some(i => i.instrument) ? facet("instrument", "Instrument", entries.map(i => i.instrument)) : "") +
      (entries.some(i => i.bpm) ? `<label>${T("BPM von","BPM from")}<input type="number" name="min" min="0" max="999"></label>
        <label>${T("bis","to")}<input type="number" name="max" min="0" max="999" aria-label="${T("BPM bis","BPM to")}"></label>` : "") +
      (entries.some(i => i.key) ? facet("key", T("Tonart","Key"), entries.map(i => i.key || "-")) : "");
    const column = (key, text, cls) => `<button type="button" data-sort="${key}" class="${cls}" title="${T("Sortieren nach","Sort by")} ${text}">${text}</button>`;
    return `<div class="ml-browse" data-kind="${tab}">
      ${facets ? `<div class="ml-facets" role="group" aria-label="${T("Filter","Filters")}">${facets}${button("clear", T("Zurücksetzen","Reset"), "hidden")}</div>` : ""}
      <div class="ml-head">${column("name",T("Titel","Title"),"h-name")}<span class="h-strip">${T("Verlauf","Overview")}</span>${column("time",T("Länge","Length"),"h-len")}${column("new",T("Datum","Date"),"h-day")}</div>
      <ul class="ml-list">${entries.map(row).join("")}</ul>
      <div class="ml-none" hidden><p>${T("Hier passt nichts zu deiner Suche.", "Nothing here fits your search.")}</p>${button("clear",T("Suche leeren","Clear search"))}</div>
    </div>`;
  }
  function row(i) {
    const blocked = unavailable(i), known = facts(i), tag = blocked ? "div" : "button";
    return `<li class="ml-row" data-row="${i.id}">
      <${tag} class="ml-go" ${blocked ? "" : `type="button" data-listen="${i.id}"`}><span class="ml-pp"></span>
        <span class="ml-title"><b>${esc(i.title)}</b>${known ? `<small>${esc(known)}</small>` : ""}</span>
        ${blocked ? `<small class="ml-blocked">${esc(blocked)}</small>` : strip(i)}
        <span class="ml-len">${clock(i.files[0].duration)}</span><span class="ml-day">${when(i)}</span></${tag}>
      ${i.kind === "loop" && i.download ? download(i,0,"WAV",i.files[0].bytes) : ""}
      <a class="ml-more" data-show="${i.id}" href="${href(i)}" aria-label="Details · ${esc(i.title)}"><span>Details</span>${icon("c-back")}</a>
    </li>`;
  }
  function arrange(key) {
    if (key) { direction = sort === key ? -direction : 1; sort = key; }
    const list = $(".ml-list");
    if (!list) return;
    const byId = new Map($$("[data-row]").map(r => [r.dataset.row, r]));
    if (key) list.append(...ordered($(".ml-browse").dataset.kind).map(i => byId.get(i.id)));
    for (const b of $$("[data-sort]")) {
      const on = b.dataset.sort === sort;
      b.setAttribute("aria-pressed", String(on));
      // "Newest first" counts down, every other column starts going up.
      if (on) b.dataset.dir = (sort === "new" ? -direction : direction) > 0 ? "up" : "down"; else delete b.dataset.dir;
    }
    $("[data-order]").value = sort;
  }
  const fields = () => $$(".ml-find [name],.ml-facets [name]");
  function filter(save) {
    if (!$(".ml-browse")) { if ($("[data-result-count]")) $("[data-result-count]").textContent = ""; return; }
    const qs = params(), values = Object.fromEntries(fields().map(f => [f.name, f.value.trim()]));
    let using = false;
    for (const [k,v] of Object.entries(values)) {
      if (v) { qs.set(k,v); using = true; }
      else qs.delete(k);
    }
    const search = (values.q || "").toLowerCase().replace(/^#/,"");
    let count = 0, length = 0;
    for (const r of $$("[data-row]")) {
      const i = idOf(r.dataset.row);
      r.hidden = ![i.title, i.key, i.instrument, ...i.tags].join(" ").toLowerCase().includes(search) ||
        (!!values.instrument && values.instrument !== i.instrument) ||
        (!!values.key && values.key !== (i.key || "-")) ||
        ((!!values.min || !!values.max) && !i.bpm) || (!!values.min && +values.min > i.bpm) || (!!values.max && +values.max < i.bpm);
      if (!r.hidden) { count++; length += i.files[0].duration; }
    }
    const loops = $(".ml-browse").dataset.kind === "loop";
    const noun = loops ? (count === 1 ? "Loop" : "Loops") : (count === 1 ? "Track" : "Tracks");
    $("[data-result-count]").textContent = !count ? T("Keine Treffer","No matches") :
      using ? count+" "+(count === 1 ? T("Treffer","result") : T("Treffer","results")) : `${count} ${en ? noun.toLowerCase() : noun}, ${clock(length)} min`;
    $(".ml-none").hidden = !!count;
    $(".ml-head").hidden = !count;
    $(".ml-facets [data-ml=clear]")?.toggleAttribute("hidden", !using);
    if (save) go(qs,true,false);
  }

  function stemDuration(i) {
    // Limit decoded memory for high sample rates, many stems or a mobile device.
    const lanes = i.files.slice(1);
    if (!window.AudioContext && !window.webkitAudioContext) return Math.min(i.files[0].duration,20);
    const perSecond = lanes.reduce((sum,f)=>sum + f.rate * f.channels * 4,0);
    const budget = matchMedia("(pointer:coarse)").matches ? 35 : 72;
    return Math.min(i.files[0].duration,i.archive?.seconds || 45,Math.max(1,Math.floor(budget*1048576/perSecond)));
  }
  function detail(i) {
    const mix = i.files[0], stems = i.files.slice(1);
    const related = items.filter(t => t.id === i.parent || t.parent === i.id);
    const blocked = unavailable(i);
    rows = stems.map(() => ({ volume:1, mute:false, solo:false }));
    const preview = size(stems.reduce((n,f) => n+Math.floor(f.rate*stemDuration(i))*f.frame+f.offset,0));
    return `<article class="ml-detail">
      <div class="ml-bar ml-ends">${button("back",icon("c-back")+(i.kind === "loop" ? "Loops" : "Tracks"))}${button("copy",T("Link kopieren","Copy link"))}</div>
      <header>${blocked ? "" : `<button type="button" class="xpbtn ml-big" data-listen="${i.id}"><span class="ml-pp"></span></button>`}
        <div><h2 tabindex="-1">${esc(i.title)}</h2>
        <p class="ml-by">${esc(label("NwebNotFound", when(i), clock(mix.duration), facts(i)))}</p></div></header>
      ${i.info ? `<p class="ml-copy">${esc(i.info)}</p>` : ""}
      ${blocked ? `<p class="ml-note">${esc(blocked)} ${T("Kopiere den Link und öffne ihn in einem anderen Browser.",
        "Copy the link and open it in another browser.")}</p>` : ""}
      ${i.download || stems.length ? `<section><h3>Downloads</h3><div class="ml-bar">
        ${i.download ? download(i,0,(i.kind === "track" ? "Mix" : "Loop")+" WAV",mix.bytes) : ""}
        ${stems.length ? download(i,"stems.zip",T("Alle Stems als ZIP","All stems as ZIP"),i.zipBytes) : ""}</div>
        ${i.archive ? `<p class="ml-by" data-archive-status role="status"></p>` : ""}
        <details class="ml-terms" open><summary>${T("Nutzungsbedingungen","Usage terms")}</summary><p class="ml-copy">${esc(i.terms)}</p></details></section>` :
        `<p class="ml-by">${T("Für dieses Stück gibt es keinen Download.","There is no download for this one.")}</p>`}
      ${stems.length ? `<section class="ml-mixer"><h3>${T("Kostenlose Stems","Free stems")}</h3>
        <div class="ml-bar"><button type="button" class="xpbtn" data-listen="${i.id}" data-mix><span class="ml-pp"></span>${T("Stems anhören","Preview stems")} <small>${preview}</small></button></div>
        ${stems.map((f,n)=>`<div class="ml-lane" data-stem="${n}" style="--lane:hsl(${(210+n*105)%360} 65% 58%)">
          <b>${esc(f.name)}</b>
          ${button("mute","M",`aria-pressed="false" aria-label="${T("Stumm","Mute")} · ${esc(f.name)}"`)}
          ${button("solo","S",`aria-pressed="false" aria-label="Solo · ${esc(f.name)}"`)}
          <input type="range" min="0" max="1" step=".01" value="1" aria-label="${T("Lautstärke","Volume")} · ${esc(f.name)}">
          ${download(i,n+1,"WAV",f.bytes)}
        </div>`).join("")}
        <p class="ml-by">${T("M schaltet die Spur stumm. S spielt sie solo. Die WAVs sind in voller Länge.", "M mutes a stem. S solos it. The WAVs are full length.")}</p>
      </section>` : ""}
      ${related.length ? `<section><h3>${i.kind === "loop" ? "Track" : T("Loops aus diesem Track","Loops on this track")}</h3>
      <div class="ml-bar">${related.map(t=>`<a class="ml-related" data-show="${t.id}" href="${href(t)}">${esc(t.title)}</a>`).join("")}</div></section>` : ""}
    </article>`;
  }

  function sheet(i,slot) {
    const zip = slot === "stems.zip", f = zip ? null : i.files[Number(slot)];
    const file = zip ? i.id+"-Stems.zip" : f.filename;
    const bytes = zip ? i.zipBytes : f.bytes;
    const format = zip ? "ZIP · "+ (i.files.length-1)+" WAVs + README" : label("WAV",f.bits && f.bits+" bit",f.rate && f.rate/1000+" kHz");
    const external = i.archive && slot !== "0";
    const d = document.createElement("dialog");
    d.className = "ml-download";
    d.setAttribute("aria-label",T("Datei herunterladen","Download file"));
    d.innerHTML = `<h3>${esc(file)}</h3><p>${format} · ${size(bytes)} (${bytes.toLocaleString(lang)} bytes)</p>
      <b>${T("Nutzungsbedingungen","Usage terms")}</b>
      <p class="ml-copy">${esc(i.terms)}</p>
      ${bytes > 100*1048576 ? `<p>${T("Große Datei. Am besten über WLAN laden.", "Large file. Consider using Wi-Fi.")}</p>` : ""}
      <div class="ml-details-head">${button("dismiss", stopLabel)}
        <a download="${esc(file)}" class="xpbtn go" href="/api/studio/${i.id}/${slot}?download" referrerpolicy="no-referrer">${external ? T("Von GitHub laden", "Download from GitHub") : T("Herunterladen","Download")}</a>
      </div>`;
    d.addEventListener("close",()=>d.remove(),{once:true});
    d.addEventListener("keydown",e=>e.stopPropagation());
    d.querySelector("a").addEventListener("click",()=>{
      d.close();
      if (i.kind === "loop") window.NwebOS?.unlock?.("ohrwurm");
    });
    root.append(d);
    d.showModal();
  }
  async function checkArchive(item, life) {
    const status = $("[data-archive-status]");
    const buttons = $$('[data-ml=download]:not([data-file="0"])');
    status.textContent = T("Prüfe GitHub-Downloads …", "Checking GitHub downloads …");
    buttons.forEach(b => b.disabled = true);
    let ok = false;
    try {
      const r = await fetch("/api/studio/" + item.id + "/stems.zip?check", {signal:life.signal});
      ok = r.ok && (await r.json()).available === true;
    } catch { /* Local previews and the mix remain playable. */ }
    if (life.signal.aborted) return;
    if (ok) {
      buttons.forEach(b => b.disabled = false);
      status.textContent = T("WAV und ZIP von GitHub", "WAV and ZIP downloads from GitHub");
    } else {
      status.innerHTML = T("Downloads sind derzeit nicht verfügbar.", "Downloads are temporarily unavailable.") +
        " " + button("check_archive", retry);
    }
  }
  const TABS = [["track","Tracks"], ["loop","Loops"], ["beat",T("Beats bauen","Beat maker")]];
  function shell() {
    if ($(".ml-top")) return;
    root.innerHTML = `<header class="ml-top">
        <nav aria-label="${T("Musik","Music")}">${TABS.map(([k,name]) => `<button type="button" data-ml="tab" data-tab="${k}">${name}</button>`).join("")}</nav>
        <form class="ml-find" role="search"><p data-result-count role="status"></p>
          <label class="ml-q">${icon("c-search")}<input type="search" name="q" maxlength="80" aria-label="${T("Suche","Search")}" placeholder="${T("Titel oder Tag","Title or tag")}"></label>
          <select data-order aria-label="${T("Sortieren","Sort")}"><option value="new">${T("Neueste","Newest")}</option><option value="name">${T("Titel","Title")}</option><option value="time">${T("Länge","Length")}</option></select></form>
        ${studio}</header>
      <div class="ml-content"></div><section class="ml-dock ml-player" aria-label="Player" hidden></section>`;
    $(".ml-find").onsubmit = e => e.preventDefault();
    docked = null;
  }
  function show() {
    const initial = !viewLife;
    if ($(".ml-browse")) listTop = $(".ml-content").scrollTop;
    viewLife?.abort();
    viewLife = new AbortController();
    current = chosen();
    const qs = params(), tab = ["track", "loop", "beat"].includes(qs.get("tab")) ?
      qs.get("tab") : current?.kind || (items.some(i=>i.kind==="track") ? "track" : "loop");
    // Playback survives browsing. Only a withdrawn release, or a stem mix whose faders are gone, ends it.
    if (state && (!idOf(state.item.id) || state.stems && current?.id !== state.item.id)) player.stop();
    if (!items.length) {
      docked = null;
      // Preserve the server-rendered heading, links, focus and status while enhancing the folder.
      if (!initial || !$(".empty")) root.innerHTML = fallback;
      const warning = $(".empty");
      if (warning) warning.textContent = offline ? T("Die Bibliothek konnte nicht geladen werden.", "The library could not be loaded.") :
        qs.has("track") || qs.has("loop") ? T("Release nicht verfügbar.", "Release unavailable.") : emptyLabel;
      if (offline) root.insertAdjacentHTML("beforeend", button("refresh", retry));
    } else {
      shell();
      const content = $(".ml-content");
      for (const b of $$("[data-tab]")) b.setAttribute("aria-pressed", String(b.dataset.tab === (current?.kind || tab)));
      $(".ml-find").hidden = !!current || tab === "beat";
      content.innerHTML = current ? detail(current) : tab === "beat" ? "" :
        (qs.has("track") || qs.has("loop") ? `<p class="ml-note" role="status">${T("Release nicht verfügbar.", "Release unavailable.")}</p>` : "") + browse(tab);
      for (const control of fields()) control.value = qs.get(control.name) || "";
      arrange();
      filter(false);
      content.scrollTop = 0;
      if (state?.stems) player.mix(rows);
      if (!state) dock([current, docked && idOf(docked.id), ...ordered(tab === "loop" ? "loop" : "track"), ...items].find(i => i && !unavailable(i)));
      $(".ml-dock").hidden = !docked || tab === "beat" && !current && !state;
    }
    if (!current && (!items.length || tab === "beat")) {
      const el = document.createElement("section"), session = viewLife;
      el.className = "beatmaker";
      ($(".ml-content") || root).append(el);
      import("/design/studio-beat.js"+stamp).then(module=>{
        if (!session.signal.aborted) module.mountBeat(el,{lang,store,signal:session.signal,root:el,pcmWave});
      }).catch(()=>{el.textContent=T("Beat-Maker nicht verfügbar.", "Beat maker unavailable.");});
    }
    if (current?.archive) checkArchive(current, viewLife);
    root.scrollTop=0;
    repaint();
    levels();
    previous = "";
    update(state);
  }
  let revision = 0;
  async function reload() {
    const requested = ++revision;
    const source = document.getElementById("app-music");
    try {
      const r = await fetch("/api/studio", { signal, cache:"no-store" });
      if (!r.ok) throw new Error();
      const data = await r.json();
      if (signal.aborted || revision !== requested || !Array.isArray(data.items)) return;
      items = data.items;
      delete $(".ml-dock")?.dataset.key;
      offline = false;
      // The window can be closed and reopened without a page navigation.
      const saved = source?.querySelector("[data-library]");
      if (saved && source.isConnected) {
        saved.dataset.library = JSON.stringify(items);
        saved.removeAttribute("data-offline");
        if (!items.length) saved.innerHTML = fallback;
        delete source.dataset.catalogChanged;
      }
    } catch {
      if (signal.aborted || revision !== requested) return;
      // A short network fault must not take away a library that is on screen, or the track that is playing.
      if (items.length) return;
      offline = true;
      items = [];
    }
    show();
  }
  function listen(i, stems=false) {
    if (!i) return;
    const key = i.id+stems, offset = pendingSeek[key];
    delete pendingSeek[key];
    $(".ml-dock").hidden = false;
    player.toggle(i, { stems, rows, duration: stems ? stemDuration(i) : i.files[0].duration, offset, repeat:repeats[i.kind] });
  }
  function hop(step) {
    if (step < 0 && state?.elapsed > 3) return player.seek(0);
    const list = ordered(docked.kind).filter(i => !unavailable(i));
    const seen = new Set($$("[data-row]").filter(r => !r.hidden).map(r => r.dataset.row));
    // While a search is on screen, previous and next stay inside its results.
    const queue = seen.has(docked.id) ? list.filter(i => seen.has(i.id)) : list, at = queue.findIndex(i => i.id === docked.id);
    const next = queue[(at+step+queue.length) % queue.length];
    if (next.id === docked.id && state && !state.stems) return player.seek(0);
    pendingSeek = {};
    listen(next);
  }
  root.addEventListener("click", async e=>{
    const jump = e.target.closest("[data-show]");
    if (jump && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      const p = params(), target = idOf(jump.dataset.show);
      if (!target) return;
      if (current?.id !== target.id) {
        if (!p.has("tab") || jump.closest(".ml-dock")) p.set("tab",target.kind);
        p.delete("track"); p.delete("loop");
        p.set(target.kind,target.id);
        go(p);
      }
      $(".ml-detail h2")?.focus({preventScroll:true});
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.listen) return listen(idOf(b.dataset.listen), b.hasAttribute("data-mix"));
    if (b.dataset.sort) return arrange(b.dataset.sort);
    const cmd = b.dataset.ml;
    if (cmd === "tab") go({ tab:b.dataset.tab });
    if (cmd === "refresh") reload();
    if (cmd === "toggle") listen(docked, dockedStems);
    if (cmd === "prev") hop(-1);
    if (cmd === "next") hop(1);
    if (cmd === "device-mute") {
      if (volume) audible = volume;
      volume = volume ? 0 : audible;
      player.volume(volume);
      levels();
    }
    if (cmd === "check_archive" && current?.archive) checkArchive(current, viewLife);
    if (cmd === "back") {
      const p = params(), id = current.id, top = listTop;
      p.delete("track"); p.delete("loop");
      p.set("tab",current.kind);
      go(p);
      $(".ml-content").scrollTop = top;
      $(`.ml-row [data-show="${CSS.escape(id)}"]`)?.focus();
    }
    if (cmd === "clear") {
      for (const f of fields()) f.value = "";
      filter(true);
      $(".ml-find [name=q]").focus({preventScroll:true});
    }
    if (cmd === "repeat") {
      const on = repeats[docked.kind] = !repeats[docked.kind];
      b.setAttribute("aria-pressed", String(on));
      player.repeat(on);
    }
    if (cmd === "mute" || cmd === "solo") {
      const row = rows[+b.closest("[data-stem]").dataset.stem];
      row[cmd] = !row[cmd]; b.setAttribute("aria-pressed",String(row[cmd]));
      $$(".ml-lane").forEach((el,n)=>el.classList.toggle("quiet",rows[n].mute || rows.some(r=>r.solo) && !rows[n].solo));
      player.mix(rows);
    }
    if (cmd === "copy") {
      const url = location.origin+href(current);
      try {
        await navigator.clipboard.writeText(url);
        b.textContent = T("Kopiert ✓","Copied ✓");
        setTimeout(()=>{b.textContent=T("Link kopieren","Copy link");},1500);
      } catch { window.prompt(T("Link kopieren","Copy link"), url); }
    }
    if (cmd === "download") sheet(idOf(b.dataset.id), b.dataset.file);
    if (cmd === "dismiss") b.closest("dialog").close();
  }, {signal});
  root.addEventListener("input",e=>{
    const input=e.target, w=input.closest("[data-wave]"), lane=input.closest("[data-stem]");
    if (input.matches(".ml-find [name],.ml-facets [name]")) filter(true);
    if (input.hasAttribute("data-order")) { sort = ""; arrange(input.value); }
    if (input.hasAttribute("data-master")) { volume=+input.value; player.volume(volume); levels(); }
    if (w) {
      if (state) player.seek(+input.value);
      else { pendingSeek[docked.id+dockedStems]=+input.value; update(null); }
    }
    if (lane) { rows[+lane.dataset.stem].volume=+input.value; player.mix(rows); }
  },{signal});
  root.addEventListener("keydown",e=>{
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input,button[data-step],textarea,select,summary,dialog,.beatmaker")) return;
    if (e.key==="/" && $(".ml-find:not([hidden])")) { e.preventDefault(); $(".ml-find input").focus(); }
    const row=e.target.closest("[data-stem]");
    if (row && ["m","s"].includes(e.key.toLowerCase())) row.querySelector(e.key.toLowerCase()==="m" ? '[data-ml="mute"]' : '[data-ml="solo"]').click();
    if (state && ["ArrowRight","ArrowLeft"].includes(e.key)) { e.preventDefault(); player.seek(state.elapsed+(e.key==="ArrowRight"?5:-5)); }
    if (e.code==="Space" && docked && !$(".ml-dock").hidden && !e.target.closest("button,a")) { e.preventDefault(); listen(docked, dockedStems); }
  },{signal});
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(repaint);
    observer.observe(root);
    signal.addEventListener("abort",()=>observer.disconnect(),{once:true});
  }
  window.addEventListener("popstate",()=>{ if (/\/music$/.test(location.pathname)) show(); },{signal});
  document.addEventListener("nwebos:catalog",reload,{signal});
  signal.addEventListener("abort",()=>viewLife?.abort(),{once:true});
  if (document.getElementById("app-music")?.dataset.catalogChanged) reload();
  else show();
}
