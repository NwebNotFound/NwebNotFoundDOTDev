// One transport across the catalog. Full mixes stream, loops and aligned stems use Web Audio.
export function studioPlayer({ root, signal, update, excerpt }) {
  let context, active, animation, timer, gain = 0.85;
  const time = () => {
    const p = active;
    if (!p) return 0;
    if (p.media) return p.media.currentTime;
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
    if (p.running && !m && !p.repeat && t >= p.duration) {
      pause();
      p.offset = 0;
      return render();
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
    p.running = p.waiting = false;
    p.media?.pause();
    stopNodes(p);
    render();
  }
  function stop() {
    const p = active;
    active = null;
    clearTimeout(timer);
    if (p) {
      p.kill.abort();
      stopNodes(p);
      if (p.media) { p.media.pause(); p.media.removeAttribute("src"); p.media.load(); }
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
  signal.addEventListener("abort", () => { stop(); context?.close().catch(() => {}); }, { once: true });

  function failed(p) {
    if (active !== p || p.error) return;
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
    if (active !== p) return;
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
    const solo = rows.some(r => r.solo);
    p.gains.forEach((g, i) => {
      const row = rows[i];
      g.gain.setTargetAtTime(row.mute || solo && !row.solo ? 0 : row.volume, context.currentTime, .008);
    });
  }
  function start(p, rows) {
    if (p !== active || !p.buffers) return;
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
  async function buffers(p, rows) {
    context ||= new AudioContext();
    await context.resume();
    if (active !== p) return;
    const files = p.stems ? p.item.files.slice(1) : p.item.files;
    const decoded = await Promise.all(files.map(async (f,i) => {
      const length = f.offset + Math.floor(p.duration * f.rate) * f.frame;
      const response = await fetch(p.url + (p.stems ? i+1 : 0), {
        signal:p.kill.signal, headers:p.stems ? { Range:"bytes=0-" + (length-1) } : {},
      });
      if (!response.ok || p.stems && response.status !== 206) throw new Error("Missing audio");
      const data = await response.arrayBuffer();
      return context.decodeAudioData(p.stems ? excerpt(f, data) : data);
    }));
    if (p !== active) return;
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
  function stream(p) {
    const a = p.media = new Audio();
    a.preload = "none";
    const on = (name, fun) => a.addEventListener(name, () => { if (p === active && !p.error) fun(); }, { signal:p.kill.signal });
    on("error", () => failed(p));
    on("loadedmetadata", () => {
      if (Number.isFinite(a.duration) && a.duration > 0) p.duration = a.duration;
      if (p.offset > 0) a.currentTime = p.offset;
      render();
    });
    for (const event of ["waiting","stalled"]) on(event, () => { if (!a.paused && a.readyState < 3) wait(p); });
    on("playing", () => playing(p));
    on("pause", () => { clearTimeout(timer); p.running = p.waiting = false; render(); });
    on("progress", render);
    on("ended", () => { pause(); a.currentTime = 0; render(); });
    a.loop = p.repeat;
    a.volume = gain;
    a.src = p.url + "0";
    return a.play();
  }
  async function toggle(item, options = {}) {
    const stems = !!options.stems;
    const same = active && active.item.id === item.id && active.stems === stems;
    if (same && !active.error) {
      if (active.waiting) return stop();
      if (active.running) return pause();
      exclusive();
      const p = active;
      wait(p);
      try {
        if (p.media) await p.media.play();
        else { await context.resume(); start(p, options.rows); }
      } catch { failed(p); }
      return;
    }
    stop();
    exclusive();
    const p = active = { item, url: "/api/studio/" + item.id + "/", stems, duration: options.duration || item.files[0].duration,
      kill:new AbortController(), offset:options.offset || 0, nodes:[], gains:[], repeat:options.repeat ?? item.kind === "loop" };
    wait(p);
    try {
      if (stems || item.kind === "loop") await buffers(p, options.rows);
      else await stream(p);
    } catch { failed(p); }
  }
  return {
    toggle, stop, mix,
    volume(value) {
      gain = value;
      if (active?.media) active.media.volume = gain;
      if (active?.master) active.master.gain.setTargetAtTime(gain, context.currentTime, .01);
    },
    repeat(value) {
      if (!active) return;
      const elapsed = time();
      active.repeat = value;
      if (active.media) active.media.loop = value;
      else if (active.running) { active.offset = elapsed; start(active); }
    },
    seek(seconds) {
      const p = active;
      if (!p || p.error) return;
      p.offset = Math.max(0, Math.min(p.duration - .001, seconds));
      if (p.media?.readyState) p.media.currentTime = p.offset;
      else if (p.running && p.buffers) start(p);
      render();
    },
  };
}
