// A guest instrument, separate from Nils's releases. The samples and WAV are synthesized locally.
const preset = [0x4141, 0x1010, 0x5555, 0x0909];
const rate = 44100;
function pattern({ bpm, masks }) {
  const size = Math.round(rate * 240 / bpm);
  const buffer = new Float32Array(size);
  let seed = 7463, last = 0;
  const noise = () => { seed = (Math.imul(seed,1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  const sin = phase => Math.sin(2*Math.PI*phase);
  for (let i=0; i<16; i++) {
    const start=Math.round(i*size/16), mask=1<<i;
    const note = [55,55,82.407,65.406][Math.floor(i/4)];
    for (let n=0; n<rate*.38; n++) {
      const t=n/rate, k=(start+n)%size, r=noise();
      const a = Math.min(1,t*800, (0.38-t)*250);
      let v=0;
      if (masks[0]&mask) v += .82*sin(50*t+2.6*(1-Math.exp(-45*t)))*Math.exp(-14*t);
      if (masks[1]&mask) v += (.41*r+.18*sin(182*t))*Math.exp(-20*t);
      if (masks[2]&mask) v += .19*(r-last)*Math.exp(-56*t);
      if (masks[3]&mask) v += (.42*sin(note*t)+.12*sin(2*note*t)+.04*sin(3*note*t))*Math.exp(-9*t);
      buffer[k] += a*v;
      last=r;
    }
  }
  for (let i=0;i<buffer.length;i++) buffer[i]=Math.tanh(buffer[i]*1.15)*.88;
  return buffer;
}
function wave(samples) {
  const data = new ArrayBuffer(44 + samples.length*2), dv = new DataView(data);
  const tag = (i,s) => [...s].forEach((c,j) => dv.setUint8(i+j,c.charCodeAt(0)));
  const u32 = (i,v) => dv.setUint32(i,v,true), u16 = (i,v) => dv.setUint16(i,v,true);
  tag(0,"RIFF"); u32(4,data.byteLength-8); tag(8,"WAVEfmt "); u32(16,16);
  u16(20,1); u16(22,1); u32(24,rate); u32(28,rate*2); u16(32,2); u16(34,16);
  tag(36,"data"); u32(40,data.byteLength-44);
  samples.forEach((v,i)=>dv.setInt16(44+2*i,Math.round(v*32767),true));
  return new Blob([data],{type:"audio/wav"});
}

export function mountBeat(el, {lang,store,signal,root}) {
  const T=(d,e)=>lang==="en"?e:d;
  let p = {bpm:108,masks:[...preset]};
  try {
    const saved=JSON.parse(store.get("beat"));
    if (Number.isInteger(saved?.bpm) && saved.bpm >= 60 && saved.bpm <= 180 && Array.isArray(saved.masks) &&
        saved.masks.length===4 && saved.masks.every(n=>Number.isInteger(n) && n>=0 && n<=65535)) p=saved;
  } catch {}
  const $=s=>el.querySelector(s), $$=s=>[...el.querySelectorAll(s)];
  const names=["Kick","Snare","Hi-hat","Bass"];
  const play=T("Abspielen","Play"), pause=T("Pause","Pause"), step=T("Schritt","Step");
  const button=(key,t)=>`<button type="button" class="xpbtn" data-beat="${key}">${t}</button>`;
  el.innerHTML=`<div class="beat-head">
    <strong>${T("Beat-Maker","Beat maker")}</strong><small>${T("Dein Pattern · nur auf diesem Gerät","Your pattern · on this device")}</small>
  </div>
  <div class="beat-box">
    <div class="beat-main">
      ${button("play",play)}
      <div class="beat-lcd"><canvas width="380" height="42" aria-hidden="true"></canvas><i></i></div>
      <label>BPM<input type="number" min="60" max="180" step="1" value="${p.bpm}" aria-label="BPM"></label>
    </div>
    <div class="beat-pages"></div>
    <div class="beat-grid"></div>
    <div class="beat-bottom">${button("clear",T("Leeren","Clear"))}${button("preset",T("Vorlage","Preset"))}
    ${button("wav",T("WAV speichern","Save WAV"))}</div>
  </div>
  <small role="status">${T("Tippe auf die Felder, um deinen eigenen Loop zu bauen.", "Tap the pads to build a loop of your own.")}</small>`;
  let audio, source, startTime, duration, raf, page=0, perPage=0, old=-1, data=pattern(p), token=0;
  const grid=$(".beat-grid"), pages=$(".beat-pages"), lcd=$(".beat-lcd"), note=$("[role=status]");
  const key=name=>$('[data-beat="'+name+'"]');
  function layout() {
    const next=grid.clientWidth >= 772 ? 16 : grid.clientWidth>=432 ? 8 : 4;
    if (perPage===next) return;
    perPage=next; page=0; draw();
  }
  function draw() {
    pages.hidden=perPage===16;
    pages.innerHTML=Array.from({length:16/perPage},(_,n)=>`<button type="button" data-part="${n}" aria-pressed="${page===n}">${n*perPage+1}–${(n+1)*perPage}</button>`).join("");
    grid.style.setProperty("--steps",perPage);
    grid.innerHTML=names.map((name,n)=>`<strong>${name}</strong>`+
      Array.from({length:perPage},(_,j)=>{
        const k=page*perPage+j;
        return `<button type="button" data-lane="${n}" data-step="${k}" aria-label="${name} · ${step} ${k+1}" aria-pressed="${!!(p.masks[n]&(1<<k))}" class="${Math.floor(k/4)%2?"alt":""}"><span></span></button>`;
      }).join("")).join("");
    old=-1;
    refresh();
  }
  function refresh() {
    $$("[data-step]").forEach(b=>b.setAttribute("aria-pressed",String(!!(p.masks[+b.dataset.lane]&(1<<+b.dataset.step)))));
    const empty=p.masks.every(v=>!v);
    for(const k of ["play","clear","wav"]) key(k).disabled=empty;
    if(empty) stop();
    const c=$("canvas"), ctx=c.getContext("2d");
    ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle="#a4ffb2";
    for(let i=0;i<c.width;i+=2) {
      let v=.02;
      for(let j=Math.floor(i*data.length/c.width);j<(i+2)*data.length/c.width;j+=6) v=Math.max(v,Math.abs(data[j]||0));
      const h=Math.round(v*20);
      ctx.fillRect(i,21-h,1,1+2*h);
    }
  }
  function tick() {
    if (!source) return;
    const pos=((audio.currentTime-startTime)%duration)/duration, n=Math.floor(pos*16);
    if(old!==n) {
      old=n;
      $$("[data-step]").forEach(b=>b.classList.toggle("now",Number(b.dataset.step)===n));
      $$("[data-part]").forEach(b=>b.classList.toggle("now",Number(b.dataset.part)===Math.floor(n/perPage)));
    }
    $("i").style.left=(pos*100)+"%";
    raf=requestAnimationFrame(tick);
  }
  function stop(){
    ++token;
    source?.stop(); source?.disconnect(); source=null;
    cancelAnimationFrame(raf);
    key("play").textContent=play;
    key("play").classList.remove("running");
    lcd.classList.remove("playing");
    $$(".now").forEach(b=>b.classList.remove("now"));
    old=-1;
  }
  async function start(offset=0) {
    const pending=++token;
    try {
      audio ||= new AudioContext();
      await audio.resume();
      if(signal.aborted || pending!==token) return;
      document.dispatchEvent(new CustomEvent("nwebos:audio",{detail:root}));
      const buffer=audio.createBuffer(1,data.length,rate);
      buffer.copyToChannel(data,0);
      source=audio.createBufferSource(); source.loop=true; source.buffer=buffer; source.connect(audio.destination);
      duration=buffer.duration;
      startTime=audio.currentTime-offset*duration;
      source.start(0,offset*duration);
      key("play").textContent=pause;
      key("play").classList.add("running");
      lcd.classList.add("playing");
      tick();
    } catch {stop();note.textContent=T("Wiedergabe nicht verfügbar.","Playback unavailable.");}
  }
  function changed(){
    try {store.set("beat",JSON.stringify(p));}catch{}
    data=pattern(p); refresh();
    if(source) {
      const phase=((audio.currentTime-startTime)%duration)/duration;
      stop();start(phase);
    }
  }
  el.addEventListener("click",e=>{
    const b=e.target.closest("button"); if(!b)return;
    if(b.dataset.step!==undefined) { p.masks[+b.dataset.lane]^=1<<+b.dataset.step; changed(); }
    if(b.dataset.part!==undefined) { page=+b.dataset.part; draw(); $('[data-part="'+page+'"]').focus({preventScroll:true}); }
    if(b.dataset.beat==="play") source?stop():start();
    if(b.dataset.beat==="preset") {p.masks=[...preset];changed();}
    if(b.dataset.beat==="clear") {p.masks.fill(0);changed();}
    if(b.dataset.beat==="wav") {
      const a=document.createElement("a");
      a.download="NwebOS-"+p.bpm+"bpm.wav"; a.href=URL.createObjectURL(wave(data)); a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      window.NwebOS?.unlock?.("producer");
    }
  },{signal});
  $("input").onchange=e=>{
    p.bpm=Math.max(60,Math.min(180,Math.round(Number(e.target.value)||p.bpm)));e.target.value=p.bpm;changed();
  };
  document.addEventListener("nwebos:audio",e=>{ if(e.detail!==root) stop(); },{signal});
  const ro=new ResizeObserver(layout);ro.observe(grid);layout();
  signal.addEventListener("abort",()=>{ro.disconnect();stop();audio?.close().catch(()=>{});},{once:true});
}
