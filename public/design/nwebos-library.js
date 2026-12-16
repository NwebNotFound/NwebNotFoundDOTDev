// Release catalog, single player and producer tools, mounted only while Music is open.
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
  const glyphs = {
    "c-play": "M3 1h2v1h2v1h2v1h2v1h2v1h2v4h-2v1h-2v1H9v1H7v1H5v1H3z",
    "c-pause": "M2 2h5v12H2zM9 2h5v12H9z",
    music: "M5 2h10v11h-1v1h-4v-1H9v-2h1v-1h3V6H7v8H6v1H2v-1H1v-3h1v-1h3z"
  };
  const icon = (k, n=18) => `<svg width="${n}" height="${n}" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="${glyphs[k]}"/></svg>`;
  const $ = sel => root.querySelector(sel);
  const $$ = sel => [...root.querySelectorAll(sel)];
  const size = bytes => sizeLabel(bytes, lang);
  const info = item => label(item.bpm && item.bpm+" BPM", item.key || T("Keine Tonart","No key"), item.instrument, clock(item.files[0].duration));
  const when = item => new Date(item.released).toLocaleDateString(en ? "en-GB" : "de-DE",{ day:"numeric",month:"short",year:"numeric" });
  const button = (cmd, text, extras="") => `<button type="button" class="xpbtn" data-ml="${cmd}" ${extras}>${text}</button>`;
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
  let offline = root.hasAttribute("data-offline"), repeat = false, previous = "", volume = .85;
  const params = () => new URLSearchParams(/\/music$/.test(location.pathname) ? location.search : document.getElementById("app-music")?.dataset.q);
  const chosen = () => {
    const p = params();
    return items.find(i => p.get(i.kind) === i.id);
  };
  const idOf = id => items.find(i => i.id === id);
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
  const play = (item, stems=false) => `<button type="button" class="xpbtn ml-play" data-listen="${item.id}" ${stems ? "data-mix" : ""}
      aria-label="${playLabel} · ${esc(stems ? "Stems" : item.title)}">${icon("c-play",18)}</button>`;
  const wave = (file, id, duration, mix=false) => {
    const bins = file.peaks, count = Math.min(140,bins.length);
    // Each bar takes the average of its bins. The stored values are per-bin maxima, and on a loud master nearly
    // every bin touches the ceiling, so a second maximum drew one solid block. A loud track is then stretched
    // between its own quiet and loud parts, so its shape stays readable. Quiet tracks are drawn as stored.
    const levels = Array.from({length:count}, (_,i) => {
      const part = bins.slice(Math.floor(bins.length*i/count), Math.max(Math.floor(bins.length*i/count)+1, Math.floor(bins.length*(i+1)/count)));
      return part.reduce((a,b) => a+b, 0) / part.length;
    });
    const sorted = [...levels].sort((a,b) => a-b), median = sorted[sorted.length>>1] || 0;
    const floor = median > 70 ? sorted[Math.floor(sorted.length*.05)] * .8 : 0, top = sorted[sorted.length-1] || 1;
    const bars = levels.map(n => {
      const h = floor ? 14 + 86 * Math.pow(Math.max(0, n-floor) / Math.max(1, top-floor), 1.6) : n;
      return `<i style="height:${Math.round(Math.max(h,4))}%"></i>`;
    }).join("");
    return `<div class="ml-wave" data-wave="${id}" ${mix ? "data-mix" : ""}>
      <div class="ml-bars" aria-hidden="true">${bars}</div><span class="ml-fill" aria-hidden="true">${bars}</span>
      <input type="range" min="0" max="${duration}" step=".01" value="0" aria-label="${T("Position","Seek")} · ${esc(file.name)}">
    </div>`;
  };
  const download = (item, slot, text) => button("download", text, `data-id="${item.id}" data-file="${slot}"`);
  function update(p) {
    if (signal.aborted) return;
    state = p;
    const mode = !p ? "idle" : p.error ? "error" : p.waiting ? "wait" : p.running ? "play" : "paused";
    const signature = (p?.item.id || "") + mode + p?.stems + !!p?.hardwareVolume + !!p?.interrupted;
    if (signature !== previous) {
      previous = signature;
      const volumeSlider = $("[data-master]");
      if (volumeSlider) {
        volumeSlider.closest("label").hidden=!!p?.hardwareVolume;
        $("[data-device-volume]").hidden=!p?.hardwareVolume;
      }
      for (const b of $$("[data-listen]")) {
        const on = p && b.dataset.listen === p.item.id && b.hasAttribute("data-mix") === p.stems;
        const text = on && p.error ? retry : on && p.waiting ? stopLabel : on && p.running ? pauseLabel : playLabel;
        const name = on && p.stems ? "Stems" : idOf(b.dataset.listen)?.title;
        b.setAttribute("aria-label", text + " · " + name);
        b.title = text;
        b.innerHTML = on && p.waiting ? "×" : on && p.error ? "↻" : icon(on && p.running ? "c-pause" : "c-play",18);
        b.classList.toggle("running", !!on && !!p.running);
        b.closest(".ml-row,.ml-player")?.classList.toggle("ml-active", !!on);
      }
      for (const el of $$("[data-play-status]")) {
        const on = p && p.item.id === el.dataset.playStatus && p.stems === el.hasAttribute("data-mix");
        const format = on && p.item.files[0].ext;
        const compressed = format && format !== "wav";
        const failure = compressed ? T(
          `${format.toUpperCase()} konnte nicht geladen werden. Versuche es erneut oder öffne den Link in einem anderen Browser.`,
          `Couldn’t load ${format.toUpperCase()}. Retry or open the link in another browser.`) :
          T("Wiedergabe fehlgeschlagen. Zum Wiederholen auf ↻ drücken.", "Playback failed. Press ↻ to retry.");
        el.textContent = !on ? "" : p.error ? failure : p.waiting ? waiting :
          p.interrupted ? T("Pausiert. Zum Fortsetzen auf Play tippen.", "Paused. Tap Play to continue.") : "";
      }
    }
    for (const w of $$("[data-wave]")) {
      const on = p && p.item.id === w.dataset.wave && w.hasAttribute("data-mix") === p.stems;
      const slider = w.querySelector("input");
      const elapsed = on ? p.elapsed : pendingSeek[w.dataset.wave + w.hasAttribute("data-mix")] || 0;
      const fraction = Math.min(1,elapsed/Number(slider.max));
      w.style.setProperty("--played", (100*fraction).toFixed(2)+"%");
      w.style.setProperty("--buffer", on ? Math.round(100*p.buffered/p.duration)+"%" : "0%");
      if (!slider.matches(":active")) slider.value = elapsed;
      const display = w.nextElementSibling;
      const time = clock(elapsed)+" / "+clock(+slider.max);
      if (display && display.textContent !== time) {
        display.textContent = time;
        slider.setAttribute("aria-valuetext", time);
      }
    }
  }

  function go(p, replace=false, redraw=true) {
    document.dispatchEvent(new CustomEvent("nwebos:query", { detail:{ key:"music", params:p, replace } }));
    if (redraw) show();
  }
  function browse(tab) {
    const entries = items.filter(i => i.kind === tab);
    if (!entries.length) return `<p class="ml-note">${tab === "loop" ? T("Noch keine Loops veröffentlicht.", "No loops released yet.") : T("Noch keine Tracks veröffentlicht.", "No tracks released yet.")}</p>`;
    const facet = (name,title,options) => `<label>${title}<select name="${name}"><option value="">${T("Alle","All")}</option>
      ${[...new Set(options)].filter(Boolean).sort().map(v => `<option value="${esc(v)}">${v === "-" ? T("Keine Tonart","No key") : esc(v)}</option>`).join("")}</select></label>`;
    return `<div class="ml-browse">
      <form class="ml-filters" role="search">
        <label>${T("Suche","Search")}<input type="search" name="q" maxlength="80" placeholder="${T("Titel oder Tag …","Title or tag …")}"></label>
        ${tab === "loop" ? `${entries.some(i=>i.instrument) ? facet("instrument", "Instrument", entries.map(i=>i.instrument)) : ""}
          <div class="ml-tempo"><label>${T("BPM von","BPM from")}<input type="number" name="min" min="0" max="999"></label>
          <label>${T("bis","to")}<input type="number" name="max" min="0" max="999"></label></div>
          ${facet("key", T("Tonart","Key"), entries.map(i => i.key || "-"))}` : ""}
        ${button("clear", T("Zurücksetzen","Reset filters"), "hidden")}
      </form>
      <div class="ml-results">
        <p data-result-count role="status"></p>
        ${entries.map(i=> `<article class="ml-row" data-row="${i.id}">
          ${unavailable(i) ? icon("music",24) : play(i)}
          <div class="ml-title"><a data-show="${i.id}" href="${href(i)}">${esc(i.title)}</a>
            <small>${esc(info(i))}</small><small>${esc(i.tags.map(t=>"#"+t).join(" "))}</small></div>
          <div class="ml-position">${unavailable(i) ? `<small>${esc(unavailable(i))}</small>` :
            `${wave(i.files[0],i.id,i.files[0].duration)}<time></time><small role="status" data-play-status="${i.id}"></small>`}</div>
          ${i.kind === "loop" ? download(i,0,"WAV ↓ " + size(i.files[0].bytes)) :
            `<a class="xpbtn" data-show="${i.id}" href="${href(i)}">${i.files.length > 1 ? T("Kostenlose Stems","Free stems") : T("Details","Details")} ›</a>`}
        </article>`).join("")}
      </div>
    </div>`;
  }
  function filter(save) {
    const f = $(".ml-filters");
    if (!f) return;
    const qs = params(), values = new FormData(f);
    let using = false;
    for (const [k,v] of values) {
      if (v.trim()) { qs.set(k,v.trim()); using = true; }
      else qs.delete(k);
    }
    const search = (values.get("q") || "").trim().toLowerCase();
    let count = 0;
    for (const r of $$("[data-row]")) {
      const i = idOf(r.dataset.row);
      r.hidden = ![i.title, i.key, i.instrument, ...i.tags].join(" ").toLowerCase().includes(search.replace(/^#/,"")) ||
        (!!values.get("instrument") && values.get("instrument") !== i.instrument) ||
        (!!values.get("key") && values.get("key") !== (i.key || "-")) ||
        (!!values.get("min") && +values.get("min") > i.bpm) || (!!values.get("max") && +values.get("max") < i.bpm);
      if (r.hidden && state?.item.id === i.id) player.stop();
      if (!r.hidden) count++;
    }
    $("[data-result-count]").textContent = count ? count+" "+(count === 1 ? T("Treffer","result") : T("Treffer","results")) :
      T("Keine Treffer. Passe die Filter an.", "No matches. Try changing the filters.");
    $('[data-ml="clear"]').hidden = !using;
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
    const duration = stemDuration(i);
    rows = stems.map(() => ({ volume:1, mute:false, solo:false }));
    repeat = i.kind === "loop";
    return `<article class="ml-detail">
      <div class="ml-details-head">${button("back","‹ "+T("Bibliothek","Library"))}${button("copy",T("Link kopieren","Copy link"))}</div>
      <h2 tabindex="-1">${esc(i.title)}</h2>
      <p class="ml-by">NwebNotFound · ${when(i)} · ${esc(info(i))}</p>
      ${i.info ? `<p class="ml-copy">${esc(i.info)}</p>` : ""}
      ${unavailable(i) ? `<p class="ml-note">${esc(unavailable(i))} ${T("Kopiere den Link und öffne ihn in einem anderen Browser.",
        "Copy the link and open it in another browser.")}</p>` : `<div class="ml-player">
        ${play(i)}
        <div class="ml-position">${wave(mix,i.id,mix.duration)}<time></time><small role="status" data-play-status="${i.id}"></small></div>
        ${button("repeat",T("Wiederholen","Repeat"),`aria-pressed="${repeat}"`)}
      </div>
      <div class="ml-details-head">
        <label class="ml-volume">${T("Lautstärke","Volume")}<input type="range" min="0" max="1" value="${volume}" step=".01" data-master></label>
        <div data-device-volume hidden>${T("Lautstärke am Gerät ändern", "Use your device’s volume buttons")}
          ${button("device-mute",T("Stumm","Mute"),`aria-pressed="${volume===0}"`)}</div>
        ${i.download ? download(i,0,(i.kind === "track" ? "Mix " : "Loop ")+"WAV ↓ " + size(mix.bytes)) : ""}
      </div>`}
      ${i.download || stems.length ? `<details class="ml-terms" open>
        <summary>${T("Nutzungsbedingungen","Usage terms")}</summary><p class="ml-copy">${esc(i.terms)}</p>
      </details>` : ""}
      ${stems.length ? `<section class="ml-mixer">
        <div class="ml-details-head"><h3>${T("Kostenlose Stems","Free stems")}</h3>
        ${download(i,"stems.zip",T("Alle als ZIP ↓ ","All stems ZIP ↓ ") + size(i.zipBytes))}</div>
        <div class="ml-player">
          ${play(i,true)}
          <div class="ml-position">${wave({...mix, name:"Stems", peaks:mix.peaks.slice(0,Math.ceil(duration/mix.duration*mix.peaks.length))},i.id,duration,true)}
          <time></time><small role="status" data-play-status="${i.id}" data-mix></small></div>
          <small>${T("Stems anhören","Preview stems")} · ${size(stems.reduce((n,f)=>n+Math.floor(f.rate*duration)*f.frame+f.offset,0))}</small>
        </div>
        ${i.archive ? `<p data-archive-status role="status"></p>` : ""}
        ${stems.map((f,n)=>`<div class="ml-lane" data-stem="${n}" style="--lane:hsl(${(210+n*105)%360} 65% 58%)">
          <b>${esc(f.name)}</b>
          ${button("mute","M",`aria-pressed="false" aria-label="${T("Stumm","Mute")} · ${esc(f.name)}"`)}
          ${button("solo","S",`aria-pressed="false" aria-label="Solo · ${esc(f.name)}"`)}
          <input type="range" min="0" max="1" step=".01" value="1" aria-label="${T("Lautstärke","Volume")} · ${esc(f.name)}">
          ${download(i,n+1,"WAV ↓ " + size(f.bytes))}
        </div>`).join("")}
        <small>${T("M schaltet die Spur stumm. S spielt sie solo. Die WAVs sind in voller Länge.", "M mutes a stem. S solos it. The WAVs are full length.")}</small>
      </section>` : ""}
      ${related.length ? `<h3>${i.kind === "loop" ? "Track" : T("Loops aus diesem Track","Loops on this track")}</h3>
      ${related.map(t=>`<a class="ml-related" data-show="${t.id}" href="${href(t)}">${esc(t.title)} ›</a>`).join("")}` : ""}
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
    const buttons = $$(".ml-mixer [data-ml=download]");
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
  function show() {
    const initial = !viewLife;
    viewLife?.abort();
    viewLife = new AbortController();
    player.stop();
    pendingSeek = {};
    previous = "";
    current = chosen();
    const qs = params(), tab = ["track", "loop", "beat"].includes(qs.get("tab")) ?
      qs.get("tab") : current?.kind || (items.some(i=>i.kind==="track") ? "track" : "loop");
    if (!items.length) {
      // Preserve the server-rendered heading, links, focus and status while enhancing the folder.
      if (!initial || !$(".empty")) root.innerHTML = fallback;
      const warning = $(".empty");
      if (warning) warning.textContent = offline ? T("Die Bibliothek konnte nicht geladen werden.", "The library could not be loaded.") :
        qs.has("track") || qs.has("loop") ? T("Release nicht verfügbar.", "Release unavailable.") : emptyLabel;
      if (offline) root.insertAdjacentHTML("beforeend", button("refresh", retry));
    } else {
      const tabs = [["track","Tracks"], ["loop","Loops"], ["beat",T("Beats bauen","Beat maker")]];
      root.innerHTML = `<header class="ml-nav">
        ${icon("music",30)}<nav aria-label="${T("Musik","Music")}">
        ${tabs.map(([k,name])=>button("tab",name,`data-tab="${k}" aria-pressed="${k===(current?.kind || tab)}"`)).join("")}
        </nav>${studio}</header>
        <div class="ml-content">${current ? detail(current) : tab === "beat" ? "" :
          (qs.has("track") || qs.has("loop") ? `<p role="status">${T("Release nicht verfügbar.", "Release unavailable.")}</p>` : "") + browse(tab === "loop" ? "loop" : "track")}</div>`;
      const fields = $(".ml-filters");
      if (fields) {
        fields.onsubmit = e => e.preventDefault();
        for (const control of fields.elements) if (control.name) control.value = qs.get(control.name) || "";
        filter(false);
      }
    }
    if (!current && (!items.length || tab === "beat")) {
      const el = document.createElement("section"), session = viewLife;
      el.className = "beatmaker";
      ($(".ml-content") || root).append(el);
      import("/design/studio-beat.js"+stamp).then(module=>{
        if (!session.signal.aborted) module.mountBeat(el,{lang,store,signal:session.signal,root,pcmWave});
      }).catch(()=>{el.textContent=T("Beat-Maker nicht verfügbar.", "Beat maker unavailable.");});
    }
    if (current?.archive) checkArchive(current, viewLife);
    root.scrollTop=0;
    update(null);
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
      offline = true;
      items = [];
    }
    show();
  }
  function listen(b) {
    const i = idOf(b.dataset.listen), stems = b.hasAttribute("data-mix");
    if (!i) return;
    player.toggle(i, { stems, rows, duration: stems ? stemDuration(i) : i.files[0].duration,
      offset:pendingSeek[i.id+stems], repeat:current ? repeat : i.kind === "loop" });
  }
  root.addEventListener("click", async e=>{
    const jump = e.target.closest("[data-show]");
    if (jump && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault(); e.stopPropagation();
      const p = params(), target = idOf(jump.dataset.show);
      if (!p.has("tab")) p.set("tab",current?.kind || target.kind);
      p.delete("track"); p.delete("loop");
      p.set(target.kind,target.id);
      go(p);
      $(".ml-detail h2")?.focus({preventScroll:true});
      return;
    }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.listen) return listen(b);
    const cmd = b.dataset.ml;
    if (cmd === "tab") go({ tab:b.dataset.tab });
    if (cmd === "refresh") reload();
    if (cmd === "device-mute") {
      volume = volume === 0 ? .85 : 0;
      player.volume(volume);
      $("[data-master]").value = volume;
      b.setAttribute("aria-pressed", String(volume === 0));
    }
    if (cmd === "check_archive" && current?.archive) checkArchive(current, viewLife);
    if (cmd === "back") {
      const p = params();
      p.delete("track"); p.delete("loop");
      if (!p.has("tab")) p.set("tab",current.kind);
      go(p);
    }
    if (cmd === "clear") { $(".ml-filters").reset(); filter(true); }
    if (cmd === "repeat") {
      repeat = !repeat;
      b.setAttribute("aria-pressed", String(repeat));
      player.repeat(repeat);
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
    if (input.closest(".ml-filters")) filter(true);
    if (input.hasAttribute("data-master")) {
      volume=+input.value; player.volume(volume);
      $('[data-ml="device-mute"]').setAttribute("aria-pressed", String(volume===0));
    }
    if (w) {
      const stems=w.hasAttribute("data-mix");
      pendingSeek[w.dataset.wave+stems]=+input.value;
      if (state && state.item.id===w.dataset.wave && stems===state.stems) player.seek(+input.value);
      else update(state);
    }
    if (lane) { rows[+lane.dataset.stem].volume=+input.value; player.mix(rows); }
  },{signal});
  root.addEventListener("keydown",e=>{
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input,button[data-step],textarea,select,summary,dialog,.beatmaker")) return;
    if (e.key==="/" && $(".ml-filters input")) { e.preventDefault(); $(".ml-filters input").focus(); }
    const row=e.target.closest("[data-stem]");
    if (row && ["m","s"].includes(e.key.toLowerCase())) row.querySelector(e.key.toLowerCase()==="m" ? '[data-ml="mute"]' : '[data-ml="solo"]').click();
    if (state && ["ArrowRight","ArrowLeft"].includes(e.key)) { e.preventDefault(); player.seek(state.elapsed+(e.key==="ArrowRight"?5:-5)); }
    if (e.code==="Space" && current && !unavailable(current) && !e.target.closest("button,a")) { e.preventDefault(); listen(state?.stems ? $("[data-listen][data-mix]") : $("[data-listen]")); }
  },{signal});
  window.addEventListener("popstate",()=>{ if (/\/music$/.test(location.pathname)) show(); },{signal});
  document.addEventListener("nwebos:catalog",reload,{signal});
  signal.addEventListener("abort",()=>viewLife?.abort(),{once:true});
  if (document.getElementById("app-music")?.dataset.catalogChanged) reload();
  else show();
}
