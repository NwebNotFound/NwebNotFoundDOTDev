// One transport across the catalog. Full mixes stream, loops and aligned stems use Web Audio.
export function studioPlayer({ root, signal, update, excerpt }) {
  const Context = window.AudioContext || window.webkitAudioContext;
  let context, active, animation, timer, gain = 0.85, nativeOnly = false;
  const usable = p => active === p && !p.error && !p.kill.signal.aborted;
  const session = (p, playing) => window.NwebOS?.musicSession?.(p, playing);
  // Some mobile browsers own the hardware volume and ignore or reject writes.
  // Muting must still work when the slider is at zero or another stem is soloed.
  function level(p, track, value) {
    track.muted = value === 0;
    try {
      track.volume = value;
      if (Math.abs(track.volume-value) > .001) p.hardwareVolume = true;
    } catch { p.hardwareVolume = true; }
  }
  const time = () => {
    const p = active;
    if (!p) return 0;
    if (p.media) return p.media.readyState ? p.media.currentTime : p.offset;
    if (!p.running) return p.offset;
    const t = p.offset + Math.max(0, context.currentTime - p.started);
    return p.repeat ? t % p.duration : Math.min(p.duration, t);
  };
  function render() {
    cancelAnimationFrame(animation);
    if (!active) return update(null);
    const p = active;
    const m = p.media;
    const t = time();
    if (p.running && !m) {
      if (context.state !== "running") return interrupt(p);
      if (context.currentTime !== p.lastClock) {
        p.lastClock = context.currentTime;
        p.lastTick = performance.now();
      } else if (performance.now() - p.lastTick > 1800) return interrupt(p);
    }
    if (p.running && !m && !p.repeat && t >= p.duration) {
      pause();
      p.offset = 0;
      return render();
    }
    if (p.running && m && p.stems && !p.waiting && !m.seeking && !m.ended) {
      for (const track of p.tracks.slice(1)) {
        if (!track.seeking && track.readyState >= 3 && Math.abs(track.currentTime - t) > .08) track.currentTime = t;
      }
    }
    const progress = m && m.buffered.length ? m.buffered.end(m.buffered.length - 1) : p.buffers ? p.duration : 0;
    update({ ...p, elapsed: t, buffered: progress });
    if (p.running) animation = requestAnimationFrame(render);
  }
  function stopNodes(p) {
    for (const node of p.nodes) { node.stop(); node.disconnect(); }
    p.nodes = [];
  }
  function pause() {
    if (!active) return;
    const p = active;
    clearTimeout(timer);
    p.offset = time();
    session(p, false);
    p.running = p.waiting = false;
    for (const track of p.tracks) track.pause();
    stopNodes(p);
    render();
  }
  function stop() {
    const p = active;
    active = null;
    clearTimeout(timer);
    if (p) {
      p.kill.abort();
      session(p, false);
      stopNodes(p);
      for (const track of p.tracks) {
        track.pause();
        track.removeAttribute("src");
        track.load();
      }
      for (const node of p.gains) node.disconnect();
      p.master?.disconnect();
      p.buffers = null;
    }
    render();
  }
  const exclusive = () => document.dispatchEvent(new CustomEvent("nwebos:audio", { detail: root }));
  document.addEventListener("nwebos:audio", e => {
    if (e.detail !== root && active) active.waiting ? stop() : pause();
  }, { signal });
  // The inline players in Chirp stop this one through NwebOS.musicStop (and the event above).
  const musicStop = () => { if (active) active.waiting ? stop() : pause(); };
  if (window.NwebOS) window.NwebOS.musicStop = musicStop;
  signal.addEventListener("abort", () => {
    if (window.NwebOS?.musicStop === musicStop) window.NwebOS.musicStop = undefined;
    stop(); context?.close().catch(() => {});
  }, { once: true });

  function interrupt(p) {
    if (!usable(p) || !p.running) return;
    p.interrupted = true;
    pause();
  }
  window.addEventListener("pagehide", () => {
    if (active) active.waiting ? stop() : interrupt(active);
  }, { signal });
  document.addEventListener("visibilitychange", () => {
    const p = active;
    if (document.hidden || !p?.running) return;
    if (p.media ? p.media.paused : context.state !== "running") interrupt(p);
  }, { signal });

  function failed(p) {
    if (!usable(p)) return;
    pause();
    p.kill.abort();
    p.error = true;
    render();
  }
  function wait(p) {
    clearTimeout(timer);
    p.waiting = true;
    timer = setTimeout(() => failed(p), 20000);
    render();
  }
  function playing(p) {
    if (!usable(p)) return;
    p.interrupted = false;
    p.waiting = false;
    p.running = true;
    clearTimeout(timer);
    if (!p.heard && p.item.kind === "loop") {
      p.heard = true;
      window.NwebOS?.unlock?.("crate");
    }
    render();
  }
  function mix(rows) {
    const p = active;
    if (!p?.stems) return;
    p.rows = rows;
    const solo = rows.some(r => r.solo);
    rows.forEach((row, i) => {
      const volume = row.mute || solo && !row.solo ? 0 : row.volume;
      if (p.gains[i]) p.gains[i].gain.setTargetAtTime(volume, context.currentTime, .008);
      if (p.tracks[i]) level(p, p.tracks[i], volume * gain);
    });
  }
  function start(p, rows) {
    if (!usable(p) || !p.buffers) return;
    if (context.state !== "running") return failed(p);
    stopNodes(p);
    if (p.offset >= p.duration) p.offset = 0;
    if (rows) mix(rows);
    p.started = context.currentTime + 0.06;
    for (const [i, buffer] of p.buffers.entries()) {
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(p.gains[i]);
      node.loop = p.repeat;
      node.loopStart = 0;
      node.loopEnd = p.duration;
      node.start(p.started, p.offset);
      p.nodes.push(node);
    }
    playing(p);
  }
  async function wake() {
    if (!context || context.state === "closed") {
      const current = context = new Context();
      current.onstatechange = () => {
        if (context === current && current.state !== "running" && active?.buffers) interrupt(active);
      };
    }
    if (context.state === "running") return;
    let timeout;
    try {
      await Promise.race([context.resume(), new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Audio paused")), 2800);
      })]);
      if (context.state !== "running") throw new Error("Audio paused");
    } finally { clearTimeout(timeout); }
  }
  async function buffers(p, rows) {
    try { await wake(); }
    catch {
      if (!usable(p)) return;
      // After a slow resume the tap may have expired. Keep the next Retry
      // synchronous so a gesture-gated media player can start on that tap.
      nativeOnly = true;
      return stream(p, rows);
    }
    if (!usable(p)) return;
    const files = p.stems ? p.item.files.slice(1) : p.item.files;
    const decoded = await Promise.all(files.map(async (f,i) => {
      const length = f.offset + Math.floor(p.duration * f.rate) * f.frame;
      const response = await fetch(p.url + (p.stems ? i+1 : 0), {
        signal:p.kill.signal, headers:p.stems ? { Range:"bytes=0-" + (length-1) } : {},
      });
      if (!response.ok || p.stems && response.status !== 206) throw new Error("Missing audio");
      const data = await response.arrayBuffer();
      if (p.stems && data.byteLength !== length) throw new Error("Truncated preview");
      return context.decodeAudioData(p.stems ? excerpt(f, data) : data);
    }));
    if (!usable(p)) return;
    if (decoded.some(b => Math.abs(b.duration - p.duration) > .05)) throw new Error("Misaligned audio");
    p.duration = Math.min(p.duration, ...decoded.map(b => b.duration));
    p.master = context.createGain();
    p.master.gain.value = gain;
    p.master.connect(context.destination);
    p.buffers = decoded;
    p.gains = decoded.map(() => {
      const g = context.createGain(); g.connect(p.master); return g;
    });
    start(p, rows);
  }
  // Legacy engines may have native WAV playback but no AudioContext. Keep
  // their media elements on one transport. Standard browsers use sample-accurate
  // AudioBufferSourceNodes for stems, including on iOS.
  function playTracks(p) {
    return Promise.all(p.tracks.map(a => a.play())).then(() => {
      if (active !== p || p.error || p.tracks.some(a => a.paused)) return;
      for (const a of p.tracks) {
        if (Math.abs(a.currentTime - p.offset) > .06) a.currentTime = p.offset;
      }
      playing(p);
    });
  }
  function stream(p, rows) {
    const files = p.stems ? p.item.files.slice(1) : [p.item.files[0]];
    p.tracks = files.map((_, i) => {
      const a = new Audio();
      a.preload = "none";
      const on = (name, fun) => a.addEventListener(name, () => {
        if (p === active && !p.error) fun();
      }, { signal:p.kill.signal });
      on("error", () => failed(p));
      on("loadedmetadata", () => {
        if (!p.stems && Number.isFinite(a.duration) && a.duration > 0) p.duration = a.duration;
        if (p.offset > 0) a.currentTime = p.offset;
        render();
      });
      for (const event of ["waiting","stalled"]) on(event, () => { if (!a.paused && a.readyState < 3) wait(p); });
      on("playing", () => {
        if (p.running && !p.tracks.some(t => t.readyState < 3)) playing(p);
      });
      on("pause", () => { if (p.running && a.paused && !a.ended) interrupt(p); });
      on("progress", render);
      on("ended", () => {
        pause();
        p.offset = 0;
        for (const t of p.tracks) t.currentTime = 0;
        render();
      });
      a.loop = p.repeat;
      level(p, a, gain);
      a.src = p.url + (p.stems ? (i + 1) + "?preview" : "0");
      return a;
    });
    p.media = p.tracks[0];
    if (p.stems) mix(rows);
    return playTracks(p);
  }
  async function toggle(item, options = {}) {
    const stems = !!options.stems;
    const same = active && active.item.id === item.id && active.stems === stems;
    if (same && !active.error) {
      if (active.waiting) return stop();
      if (active.running) return pause();
      exclusive();
      const p = active;
      p.interrupted = false;
      session(p, true);
      wait(p);
      try {
        if (p.media) await playTracks(p);
        else {
          try { await wake(); }
          catch (error) { if (usable(p)) nativeOnly = true; throw error; }
          start(p, options.rows);
        }
      } catch { failed(p); }
      return;
    }
    stop();
    exclusive();
    const p = active = { item, url: "/api/studio/" + item.id + "/", stems, duration: options.duration || item.files[0].duration,
      kill:new AbortController(), offset:options.offset || 0, nodes:[], gains:[], tracks:[], repeat:options.repeat ?? item.kind === "loop" };
    session(p, true);
    wait(p);
    try {
      if (Context && !nativeOnly && (stems || item.kind === "loop")) await buffers(p, options.rows);
      else await stream(p, options.rows);
    } catch { failed(p); }
  }
  return {
    toggle, stop, mix,
    volume(value) {
      gain = value;
      if (active?.media && active.stems) mix(active.rows);
      else if (active?.media) level(active, active.media, gain);
      if (active?.master) active.master.gain.setTargetAtTime(gain, context.currentTime, .01);
    },
    repeat(value) {
      if (!active) return;
      const elapsed = time();
      active.repeat = value;
      if (active.media) for (const track of active.tracks) track.loop = value;
      else if (active.running) { active.offset = elapsed; start(active); }
    },
    seek(seconds) {
      const p = active;
      if (!p || p.error) return;
      p.offset = Math.max(0, Math.min(p.duration - .001, seconds));
      if (p.media) {
        for (const track of p.tracks) if (track.readyState) track.currentTime = p.offset;
      }
      else if (p.running && p.buffers) start(p);
      render();
    },
  };
}
