// Enhance the server-rendered library and use Web Audio loop points in seconds.
(() => {
  const sessions = new WeakMap();
  const tempoBand = (bpm) => bpm <= 0 ? "" : bpm < 90 ? "1" : bpm < 120 ? "2" : bpm < 140 ? "3" : "4";

  async function fetchAsset(id, name, signal) {
    const response = await fetch("/studio/" + id + "/" + name, { signal, redirect: "error" });
    if (!response.ok) throw new Error("Missing Studio asset");
    return response;
  }

  async function loadPreview(id, manifest, audio, signal) {
    const loop = manifest.loop;
    if (typeof loop?.preview !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.m4a$/.test(loop.preview) ||
        !Number.isInteger(loop.sampleRate) || loop.sampleRate <= 0 || !Number.isInteger(loop.startSample) ||
        !Number.isInteger(loop.endSample) || loop.startSample < 0 || loop.endSample <= loop.startSample) {
      throw new Error("Invalid Studio preview");
    }
    const start = loop.startSample / loop.sampleRate;
    const end = loop.endSample / loop.sampleRate;
    const buffer = await audio.decodeAudioData(await (await fetchAsset(id, loop.preview, signal)).arrayBuffer());
    if (start >= buffer.duration || end > buffer.duration + 1 / buffer.sampleRate) throw new Error("Invalid Studio loop points");
    return { buffer, start, end: Math.min(end, buffer.duration) };
  }

  function waveform(row, length, peakAt) {
    if (!length) return;
    const bars = document.createElement("span");
    const count = Math.min(48, length);
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * length / count);
      const end = Math.floor((i + 1) * length / count);
      const step = Math.max(1, Math.floor((end - start) / 32));
      let peak = 0;
      for (let j = start; j < end; j += step) peak = Math.max(peak, Math.abs(peakAt(j)) || 0);
      const bar = document.createElement("i");
      bar.style.setProperty("--h", Math.max(10, Math.min(1, peak) * 100) + "%");
      bars.append(bar);
    }
    row.wave.replaceChildren(bars, bars.cloneNode(true));
    row.wave.hidden = false;
  }

  function clock(seconds) {
    const whole = Math.floor(seconds);
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
  }

  function enhance(root, ctx) {
    const library = root.querySelector(".studio-library");
    if (!library) return;
    const de = ctx.lang !== "en";
    const filters = library.querySelector(".studio-filters");
    const status = library.querySelector(".studio-status");
    const noResults = library.querySelector(".studio-no-results");
    const search = filters.querySelector("input");
    const transport = library.querySelector(".studio-transport");
    const toggle = transport.querySelector(".studio-transport-play");
    const restart = transport.querySelector(".studio-restart");
    const now = transport.querySelector("strong");
    const time = transport.querySelector(".studio-clock");
    const progress = transport.querySelector("progress");
    const assets = new AbortController();
    const rows = [...library.querySelectorAll("[data-loop]")].map((el) => ({
      el, button: el.querySelector("button"), title: el.querySelector("strong").textContent,
      wave: el.querySelector(".studio-wave"), bars: el.querySelector(".studio-bars"),
      band: tempoBand(Number(el.dataset.bpm)), tags: [...el.querySelectorAll("[data-tag]")].map((tag) => tag.dataset.tag),
    }));
    const rowsByElement = new Map(rows.map((row) => [row.el, row]));
    const selection = { bpm: "", key: "", tag: "" };
    let active, audio, cached, frame;

    function manifestFor(row) {
      const id = row.el.dataset.loop;
      row.manifest ??= fetchAsset(id, "manifest.json", assets.signal)
        .then((response) => response.json())
        .then((manifest) => {
          if (manifest?.v !== 1 || manifest.id !== id || manifest.type !== "loop") {
            throw new Error("Invalid Studio manifest");
          }
          if (Array.isArray(manifest.peaks)) waveform(row, manifest.peaks.length, (i) => manifest.peaks[i]);
          const bars = manifest.loop?.bars;
          if (Number.isInteger(bars) && bars > 0) {
            row.bars.textContent = bars + (de ? (bars === 1 ? " Takt" : " Takte") : (bars === 1 ? " bar" : " bars"));
            row.bars.hidden = false;
          }
          return manifest;
        }).catch((error) => { row.manifest = null; throw error; });
      return row.manifest;
    }

    // Load visual metadata when a card enters view. Audio waits for a gesture.
    const visible = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        visible.unobserve(entry.target);
        manifestFor(rowsByElement.get(entry.target)).catch(() => {});
      }
    });

    function endSource(job) {
      cancelAnimationFrame(frame);
      if (!job.source) return;
      job.source.stop();
      job.source.disconnect();
      job.source = null;
    }

    function stop(returnFocus = true) {
      if (!active) return;
      const { row } = active;
      const hadFocus = transport.contains(document.activeElement);
      active.abort.abort();
      endSource(active);
      row.button.setAttribute("aria-pressed", "false");
      row.el.removeAttribute("data-preview-state");
      row.wave.style.removeProperty("--played");
      active = null;
      transport.hidden = true;
      status.textContent = "";
      if (hadFocus && returnFocus) (row.el.hidden ? search : row.button).focus({ preventScroll: true });
    }

    function elapsed(job) {
      return job.source ? Math.max(0, audio.currentTime - job.startedAt) % job.duration : job.offset;
    }

    function paint(job) {
      const position = elapsed(job);
      const fraction = position / job.duration;
      progress.value = fraction;
      job.row.wave.style.setProperty("--played", fraction * 100 + "%");
      const label = clock(position) + " / " + clock(job.duration);
      if (time.textContent !== label) time.textContent = label;
    }

    function mark(job, playing) {
      job.row.button.setAttribute("aria-pressed", String(playing));
      toggle.setAttribute("aria-pressed", String(playing));
      job.row.el.dataset.previewState = playing ? "playing" : "paused";
    }

    function startSource(job) {
      const { preview } = job;
      const source = audio.createBufferSource();
      source.buffer = preview.buffer;
      source.loop = true;
      source.loopStart = preview.start;
      source.loopEnd = preview.end;
      source.connect(audio.destination);
      source.start(0, preview.start + job.offset);
      job.startedAt = audio.currentTime - job.offset;
      job.source = source;
      now.textContent = job.row.title;
      transport.hidden = false;
      mark(job, true);
      status.textContent = "";
      function tick() {
        paint(job);
        frame = requestAnimationFrame(tick);
      }
      tick();
    }

    function togglePlayback(row) {
      if (active?.row !== row) return play(row);
      if (!active.preview) return stop();
      if (!active.source) return startSource(active);
      active.offset = elapsed(active);
      endSource(active);
      mark(active, false);
      paint(active);
    }

    async function play(row) {
      stop(false);
      const id = row.el.dataset.loop;
      const job = { row, offset: 0, abort: new AbortController() };
      active = job;
      row.button.setAttribute("aria-pressed", "true");
      row.el.dataset.previewState = "loading";
      status.textContent = de ? "Vorschau wird geladen …" : "Loading preview …";
      const timeout = setTimeout(() => job.abort.abort(), 20000);
      try {
        audio ??= new AudioContext();
        await audio.resume();
        if (active !== job) return;
        const manifest = await manifestFor(row);
        if (active !== job) return;
        const preview = cached?.id === id ? cached.preview : await loadPreview(id, manifest, audio, job.abort.signal);
        if (active !== job) return;
        if (job.abort.signal.aborted) throw new Error("Studio preview timed out");
        cached = { id, preview };
        job.preview = preview;
        job.duration = preview.end - preview.start;
        if (row.wave.hidden) {
          const samples = preview.buffer.getChannelData(0);
          const first = Math.round(preview.start * preview.buffer.sampleRate);
          const last = Math.round(preview.end * preview.buffer.sampleRate);
          waveform(row, last - first, (i) => samples[first + i]);
        }
        startSource(job);
      } catch {
        if (active !== job) return;
        stop();
        status.textContent = de ? "Vorschau konnte nicht abgespielt werden. Versuche es erneut."
          : "Could not play the preview. Try again.";
      } finally {
        clearTimeout(timeout);
      }
    }

    function applyFilters() {
      const query = search.value.trim().toLocaleLowerCase(ctx.lang);
      let any = false;
      for (const row of rows) {
        row.el.hidden = (selection.bpm && selection.bpm !== row.band) ||
          (selection.key && selection.key !== row.el.dataset.key) || (selection.tag && !row.tags.includes(selection.tag)) ||
          ![row.title, row.el.dataset.key, ...row.tags].join(" ").toLocaleLowerCase(ctx.lang).includes(query);
        if (row.el.hidden && active?.row === row) stop();
        any ||= !row.el.hidden;
      }
      noResults.hidden = any;
    }
    search.addEventListener("input", applyFilters);
    filters.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-value]");
      if (!chip) return;
      const group = chip.closest("[data-filter]");
      selection[group.dataset.filter] = chip.dataset.value;
      for (const button of group.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button === chip));
      applyFilters();
    });
    toggle.addEventListener("click", () => { if (active) togglePlayback(active.row); });
    restart.addEventListener("click", () => {
      if (!active?.preview) return;
      endSource(active);
      active.offset = 0;
      startSource(active);
    });
    toggle.hidden = false;
    filters.hidden = false;
    if (library.clientWidth > 520) for (const facet of filters.querySelectorAll("details")) facet.open = true;
    for (const row of rows) {
      row.button.addEventListener("click", () => togglePlayback(row));
      row.button.hidden = false;
      visible.observe(row.el);
    }
    sessions.set(root, () => {
      visible.disconnect();
      assets.abort();
      stop(false);
      if (audio) audio.close().catch(() => {});
    });
  }


  NwebOS.register("music", {
    async enhance(root, ctx) {
      const loading = root.querySelector("[data-studio-load]");
      if (!loading) return enhance(root, ctx);

      // Other pages restore an inline Music window immediately. Fetch only
      // its contents so restoring it never takes focus from a deep link.
      const abort = new AbortController();
      sessions.set(root, () => abort.abort());
      loading.setAttribute("role", "status");
      loading.textContent = ctx.lang === "en" ? "Loading the loop library …" : "Loop-Bibliothek wird geladen …";
      try {
        const path = ctx.lang === "en" ? "/en/music" : "/de/music";
        const response = await fetch(path, { signal: abort.signal });
        if (!response.ok) throw new Error("Missing Music page");
        const doc = new DOMParser().parseFromString(await response.text(), "text/html");
        const section = doc.querySelector("#app-music");
        if (!section) throw new Error("Missing Music window");
        if (abort.signal.aborted) return;
        section.querySelector(".nojs-h")?.remove();
        root.replaceChildren(...section.childNodes);
        enhance(root, ctx);
      } catch {
        if (abort.signal.aborted) return;
        loading.textContent = ctx.lang === "en" ? "The loop library could not be loaded. Reopen Music to try again."
          : "Die Loop-Bibliothek konnte nicht geladen werden. Öffne Musik erneut.";
      }
    },
    unmount(root) {
      sessions.get(root)?.();
      sessions.delete(root);
    },
  });
})();
