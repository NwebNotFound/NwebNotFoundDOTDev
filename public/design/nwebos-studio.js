// Enhance the server-rendered library and use Web Audio loop points in seconds.
(() => {
  const sessions = new WeakMap();
  const tempoBand = (bpm) => bpm <= 0 ? "" : bpm < 90 ? "1" : bpm < 120 ? "2" : bpm < 140 ? "3" : "4";

  async function loadPreview(id, audio, signal) {
    const root = `/studio/${id}/`;
    const fetchAsset = async (name) => {
      const response = await fetch(root + name, { signal, redirect: "error" });
      if (!response.ok) throw new Error("Missing Studio asset");
      return response;
    };
    const manifest = await (await fetchAsset("manifest.json")).json();
    const loop = manifest?.loop;
    if (manifest?.v !== 1 || manifest.id !== id || manifest.type !== "loop" ||
        typeof loop?.preview !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.m4a$/.test(loop.preview) ||
        !Number.isInteger(loop.sampleRate) || loop.sampleRate <= 0 || !Number.isInteger(loop.startSample) ||
        !Number.isInteger(loop.endSample) || loop.startSample < 0 || loop.endSample <= loop.startSample) {
      throw new Error("Invalid Studio preview");
    }
    const start = loop.startSample / loop.sampleRate;
    const end = loop.endSample / loop.sampleRate;
    const buffer = await audio.decodeAudioData(await (await fetchAsset(loop.preview)).arrayBuffer());
    if (end > buffer.duration + 1 / buffer.sampleRate) throw new Error("Invalid Studio loop points");
    return { buffer, start, end: Math.min(end, buffer.duration) };
  }

  function enhance(root, ctx) {
    const library = root.querySelector(".studio-library");
    if (!library) return;
    const de = ctx.lang !== "en";
    const filters = library.querySelector(".studio-filters");
    const status = library.querySelector(".studio-status");
    const noResults = library.querySelector(".studio-no-results");
    const rows = [...library.querySelectorAll("[data-loop]")].map((el) => ({
      el, button: el.querySelector("button"), title: el.querySelector("strong").textContent,
      band: tempoBand(Number(el.dataset.bpm)), tags: [...el.querySelectorAll("[data-tag]")].map((tag) => tag.dataset.tag),
    }));
    const bpm = filters.querySelector("[name=bpm]");
    const key = filters.querySelector("[name=key]");
    const tag = filters.querySelector("[name=tag]");
    let active, audio, cached;

    function stop() {
      if (!active) return;
      active.abort.abort();
      if (active.source) {
        active.source.stop();
        active.source.disconnect();
      }
      active.row.button.setAttribute("aria-pressed", "false");
      active.row.el.removeAttribute("data-preview-state");
      active = null;
      status.textContent = "";
    }

    async function play(row) {
      const wasActive = active?.row === row;
      stop();
      if (wasActive) return;
      const id = row.el.dataset.loop;
      const job = { row, abort: new AbortController() };
      active = job;
      row.button.setAttribute("aria-pressed", "true");
      row.el.dataset.previewState = "loading";
      status.textContent = de ? "Vorschau wird geladen …" : "Loading preview …";
      const timeout = setTimeout(() => job.abort.abort(), 20000);
      try {
        audio ??= new AudioContext();
        // Resume from the button gesture, before network or decoding work.
        await audio.resume();
        if (active !== job) return;
        const preview = cached?.id === id ? cached.preview : await loadPreview(id, audio, job.abort.signal);
        if (active !== job) return;
        if (job.abort.signal.aborted) throw new Error("Studio preview timed out");
        cached = { id, preview };
        const source = audio.createBufferSource();
        source.buffer = preview.buffer;
        source.loop = true;
        source.loopStart = preview.start;
        source.loopEnd = preview.end;
        source.connect(audio.destination);
        source.start(0, preview.start);
        job.source = source;
        row.el.dataset.previewState = "playing";
        status.textContent = (de ? "Vorschau läuft: " : "Playing preview: ") + row.title;
      } catch {
        if (active !== job) return;
        stop();
        status.textContent = de ? "Vorschau konnte nicht abgespielt werden. Versuche es erneut."
          : "Could not play the preview. Try again.";
      } finally {
        clearTimeout(timeout);
      }
    }

    filters.addEventListener("change", () => {
      let any = false;
      for (const row of rows) {
        row.el.hidden = (bpm.value && bpm.value !== row.band) ||
          (key.value && key.value !== row.el.dataset.key) || (tag.value && !row.tags.includes(tag.value));
        if (row.el.hidden && active?.row === row) stop();
        any ||= !row.el.hidden;
      }
      noResults.hidden = any;
    });
    for (const row of rows) {
      row.button.addEventListener("click", () => play(row));
      row.button.hidden = false;
    }
    filters.hidden = false;
    sessions.set(root, () => {
      stop();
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
