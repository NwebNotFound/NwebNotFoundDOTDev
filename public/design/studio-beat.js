// A guest instrument, separate from Nils's releases. The samples and WAV are synthesized locally.
const patterns = [
  { title:"Fence Cat",  bpm:108, masks:[0x4141, 0x1010, 0x5555, 0x0909] },
  { title:"Last Train", bpm: 86, masks:[0x0481, 0x1010, 0x4495, 0x0cc1] },
  { title:"After 2am",  bpm:124, masks:[0x1111, 0x1010, 0xc444, 0x4444] },
  { title:"Dial Up",    bpm:148, masks:[0x0841, 0x9010, 0x5d75, 0x8321] },
];
const rate = 44100;
export function pattern({ bpm, masks }) {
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
export function mountBeat(el, {lang,store,signal,root,pcmWave}) {
  const Context = window.AudioContext || window.webkitAudioContext;
  let kit, timer, watchdog, media, nativeAudio, blob, opening=false;
  // A single, locally generated WAV is also a native media session on phones.
  // Never rely on a new audio element getting permission from a later timer.
  let useMedia=!Context || navigator.maxTouchPoints>0 || !!navigator.audioSession;
  let unsupportedBlob=false;
  const T=(d,e)=>lang==="en"?e:d;
  const copy = ({bpm,masks}) => ({bpm,masks:[...masks]});
  let p = copy(patterns[0]);
  const history=[];
  function remember() {
    history.push(copy(p));
    if(history.length>48)history.shift();
  }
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
    <strong>${T("Beat-Maker","Beat maker")}</strong>
    <label class="beat-program"><span>${T("Vorlage","Pattern")}</span>
      <select aria-label="${T("Beat-Vorlage","Beat pattern")}" data-beat="preset">
        <option value="-1" disabled>${T("Eigener Beat","Custom beat")}</option>
        ${patterns.map((pr,i)=>`<option value="${i}">${pr.title} · ${pr.bpm}</option>`).join("")}
      </select>
    </label>
  </div>
  <div class="beat-box">
    <div class="beat-main">
      ${button("play",play)}
      <div class="beat-lcd"><canvas width="380" height="42" aria-hidden="true"></canvas><i></i></div>
      <label>BPM<input type="number" min="60" max="180" step="1" value="${p.bpm}" aria-label="BPM"></label>
    </div>
    <div class="beat-pages"></div>
    <div class="beat-grid"></div>
    <div class="beat-bottom">${button("undo",T("Zurück","Undo"))}${button("clear",T("Leeren","Clear"))}
    ${button("wav",T("WAV speichern","Save WAV"))}</div>
  </div>
  <small role="status">${T("Tippe auf die Pads. Dein Beat bleibt in diesem Browser.", "Tap the pads to edit. Your beat stays in this browser.")}</small>`;
  let audio, source, startTime, duration, raf, page=0, perPage=0, old=-1, data=pattern(p), token=0;
  const grid=$(".beat-grid"), pages=$(".beat-pages"), lcd=$(".beat-lcd"), note=$("[role=status]");
  const key=name=>$('[data-beat="'+name+'"]');
  const tip=note.textContent;
  let padLane=0, padStep=0, pausedAt=0;
  function layout() {
    const next=grid.clientWidth >= 810 ? 16 : grid.clientWidth>=434 ? 8 : 4;
    if (perPage===next) return;
    const focused=grid.contains(document.activeElement);
    perPage=next; page=Math.floor(padStep/perPage); draw();
    if(focused) grid.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  }
  function draw() {
    pages.hidden=perPage===16;
    pages.innerHTML=Array.from({length:16/perPage},(_,n)=>`<button type="button" data-part="${n}" aria-pressed="${page===n}">${n*perPage+1}–${(n+1)*perPage}</button>`).join("");
    grid.style.setProperty("--steps",perPage);
    const numbers=Array.from({length:perPage},(_,j)=>{
      const k=page*perPage+j;
      return `<span aria-hidden="true" data-tick="${k}">${k+1}</span>`;
    });
    grid.innerHTML='<span aria-hidden="true"></span>'+numbers.join("")+names.map((name,n)=>`<strong>${name}</strong>`+
      Array.from({length:perPage},(_,j)=>{
        const k=page*perPage+j;
        return `<button type="button" data-lane="${n}" data-step="${k}" tabindex="${n===padLane && k===padStep?0:-1}" aria-label="${name} · ${step} ${k+1}" aria-pressed="${!!(p.masks[n]&(1<<k))}" class="${Math.floor(k/4)%2?"alt":""}"><span></span></button>`;
      }).join("")).join("");
    old=-1;
    refresh();
  }
  function refresh() {
    $$("[data-step]").forEach(b=>b.setAttribute("aria-pressed",String(!!(p.masks[+b.dataset.lane]&(1<<+b.dataset.step)))));
    const empty=p.masks.every(v=>!v);
    for(const k of ["play","clear","wav"]) key(k).disabled=empty;
    if(empty) { stop();pausedAt=0; }
    key("undo").disabled=!history.length;
    key("preset").value=String(patterns.findIndex(pr=>p.bpm===pr.bpm && pr.masks.every((mask,n)=>mask===p.masks[n])));
    $("input").value=p.bpm;
    const c=$("canvas"), ctx=c.getContext("2d");
    ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle="#a4ffb2";
    for(let i=0;i<c.width;i+=2) {
      let v=.02;
      for(let j=Math.floor(i*data.length/c.width);j<(i+2)*data.length/c.width;j+=6) v=Math.max(v,Math.abs(data[j]||0));
      const h=Math.round(v*20);
      ctx.fillRect(i,21-h,1,1+2*h);
    }
  }
  // The six small one-shots are generated by scripts/studio-kit.mjs from the
  // same synth. Only engines without Web Audio request them. Steps stay local.
  function nativeKit() {
    const names = ["kick","snare","hat","bass-a","bass-e","bass-c"];
    return names.map(name => new Audio("/design/kit/" + name + ".wav"));
  }
  function nativeStart(offset, pending) {
    kit ||= nativeKit();
    duration=data.length/rate;
    startTime=performance.now()/1000-offset*duration;
    source={get currentTime(){ return performance.now()/1000; }};
    let lastStep=Math.floor(offset*16)-1;
    const schedule=()=>{
      if (!source || pending!==token) return;
      const count=Math.floor((source.currentTime-startTime)*16/duration);
      if (count===lastStep) return;
      lastStep=count;
      const i=count%16;
      for(let lane=0;lane<4;lane++) {
        if (!(p.masks[lane] & (1<<i))) continue;
        const voice=kit[lane===3 ? (i<8?3:i<12?4:5) : lane];
        if (voice.readyState) voice.currentTime=0;
        voice.play().catch(e=>{ if (pending===token && e.name!=="AbortError") failed(); });
      }
    };
    schedule();
    timer=setInterval(schedule,12);
  }
  function position() {
    if (!source) return pausedAt;
    if (media) return media.readyState ? media.currentTime/duration % 1 : pausedAt;
    const clock=kit ? source.currentTime : audio.currentTime;
    return Math.max(0,clock-startTime)%duration/duration;
  }
  function failed() {
    stop();
    note.textContent=T("Kein Ton. Tippe auf „Abspielen“, um es erneut zu versuchen.", "Couldn't start audio. Tap Play to try again.");
  }
  function interrupted() {
    pausedAt=position();
    stop();
    note.textContent=T("Pausiert. Mit „Abspielen“ geht’s weiter.", "Paused. Tap Play to continue.");
  }
  function tick() {
    if (!source) return;
    const pos=position(), n=Math.floor(pos*16);
    if(old!==n) {
      old=n;
      $$("[data-step]").forEach(b=>b.classList.toggle("now",Number(b.dataset.step)===n));
      $$("[data-part]").forEach(b=>b.classList.toggle("now",Number(b.dataset.part)===Math.floor(n/perPage)));
      $$("[data-tick]").forEach(b=>b.classList.toggle("now",Number(b.dataset.tick)===n));
    }
    $("i").style.left=(pos*100)+"%";
    raf=requestAnimationFrame(tick);
  }
  function stop(){
    ++token;
    opening=false;
    clearTimeout(watchdog);
    window.NwebOS?.musicSession?.(el,false);
    if (media) {
      media.onpause=media.onerror=media.onloadedmetadata=null;
      media.pause();
      media.removeAttribute("src");
      media.load();
      media=null;
      URL.revokeObjectURL(blob);
    } else if (kit) {
      clearInterval(timer);
      for (const voice of kit) voice.pause();
    } else if (source) {
      source.stop(); source.disconnect();
    }
    source=null;
    cancelAnimationFrame(raf);
    key("play").textContent=play;
    key("play").classList.remove("running");
    lcd.classList.remove("playing");
    $$(".now").forEach(b=>b.classList.remove("now"));
    old=-1;
  }
  async function singleLoop(offset,pending) {
    // Keep the element the listener activated. Changing BPM can arrive from
    // blur/change, when a newly created element has no play permission.
    const track=media=source=(nativeAudio ||= new Audio());
    duration=data.length/rate;
    track.loop=true;
    track.preload="auto";
    track.onloadedmetadata=()=>{
      if(pending===token && offset>0) track.currentTime=offset*duration;
    };
    track.onpause=()=>{ if (pending===token && track.paused) interrupted(); };
    track.src=blob=URL.createObjectURL(pcmWave(data,rate));
    // Call play synchronously in the touch/click handler, before any await.
    await track.play();
    if (pending===token) {
      track.onerror=failed;
      if (track.paused) interrupted();
    }
  }
  async function webLoop(offset,pending) {
    if (!audio || audio.state==="closed") {
      const current=audio=new Context();
      current.onstatechange=()=>{
        if (current===audio && !opening && source && !media && !kit && current.state!=="running") interrupted();
      };
    }
    if (audio.state!=="running") await audio.resume();
    if (pending!==token) return;
    if (audio.state!=="running") throw new Error("Audio paused");
    const buffer=audio.createBuffer(1,data.length,rate);
    buffer.copyToChannel(data,0);
    source=audio.createBufferSource(); source.loop=true; source.buffer=buffer; source.connect(audio.destination);
    duration=buffer.duration;
    startTime=audio.currentTime-offset*duration;
    source.start(0,offset*duration);
  }
  async function start(offset=0) {
    const pending=++token;
    pausedAt=offset;
    document.dispatchEvent(new CustomEvent("nwebos:audio",{detail:root}));
    window.NwebOS?.musicSession?.(el,true);
    opening=true;
    key("play").textContent=T("Stopp","Stop");
    watchdog=setTimeout(()=>{
      if (pending!==token) return;
      useMedia=true;
      failed();
    },4000);
    try {
      if (useMedia && !unsupportedBlob) {
        try { await singleLoop(offset,pending); }
        catch (error) {
          if (pending!==token) return;
          if (error.name!=="NotSupportedError" && media?.error?.code!==4) throw error;
          unsupportedBlob=true;
          stop();
          useMedia=!Context;
          return start(offset);
        }
      } else if (!useMedia) {
        try { await webLoop(offset,pending); }
        catch (error) {
          if (pending!==token || unsupportedBlob) throw error;
          stop();
          useMedia=true;
          return start(offset);
        }
      } else nativeStart(offset,pending);
      if (signal.aborted || pending!==token) return;
      opening=false;
      clearTimeout(watchdog);
      key("play").textContent=pause;
      key("play").classList.add("running");
      lcd.classList.add("playing");
      tick();
    } catch { if (pending===token) failed(); }
  }
  function changed(){
    note.textContent=tip;
    try {
      const value=JSON.stringify(p);
      store.set("beat",value);
      if (store.get("beat")!==value) note.textContent=T("Nur bis zum Schließen. Speichere eine WAV, um den Beat zu behalten.", "Storage unavailable. Save a WAV to keep this beat.");
    } catch { note.textContent=T("Speichern fehlgeschlagen.", "Couldn’t save your pattern."); }
    data=pattern(p); refresh();
    if(source || opening) {
      const phase=position();
      stop();start(phase);
    }
  }
  function undo() {
    if (!history.length) return;
    p=history.pop();
    changed();
  }
  key("preset").onchange=e=>{
    const pr=patterns[Number(e.target.value)];
    if (!pr) return;
    remember(); p=copy(pr); pausedAt=0; changed();
  };
  function choosePad(lane,step,focus) {
    padStep=(step+16)%16;padLane=(lane+4)%4;
    const target=Math.floor(padStep/perPage);
    if(page!==target) {page=target;draw();}
    else $$("[data-step]").forEach(b=>{
      b.tabIndex=Number(b.dataset.lane)===padLane && Number(b.dataset.step)===padStep ? 0 : -1;
    });
    if(focus)grid.querySelector('[tabindex="0"]')?.focus();
  }
  el.addEventListener("keydown", e=>{
    if((e.ctrlKey||e.metaKey) && !e.shiftKey && e.key.toLowerCase()==="z" && !e.target.matches("input,select")){
      e.preventDefault();undo();return;
    }
    const pad=e.target.closest("[data-step]");
    if(!pad || e.altKey || e.ctrlKey || e.metaKey)return;
    const next={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0]}[e.key];
    if(!next)return;
    e.preventDefault();
    choosePad(+pad.dataset.lane+next[0],+pad.dataset.step+next[1],true);
  },{signal});
  el.addEventListener("click",e=>{
    const b=e.target.closest("button"); if(!b)return;
    if(b.dataset.step!==undefined) {
      choosePad(+b.dataset.lane,+b.dataset.step,false);
      remember();p.masks[padLane]^=1<<padStep; changed();
    }
    if(b.dataset.part!==undefined) {
      page=+b.dataset.part;padStep=page*perPage;draw();
      $('[data-part="'+page+'"]').focus({preventScroll:true});
    }
    if(b.dataset.beat==="play") {
      if(source || opening) {pausedAt=position();stop();}
      else {note.textContent=tip;start(pausedAt);}
    }
    if(b.dataset.beat==="undo")undo();
    if(b.dataset.beat==="clear") {remember();p.masks.fill(0);changed();}
    if(b.dataset.beat==="wav") {
      const a=document.createElement("a");
      a.download="NwebOS-"+p.bpm+"bpm.wav"; a.href=URL.createObjectURL(pcmWave(data,rate)); a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      window.NwebOS?.unlock?.("producer");
    }
  },{signal});
  $("input").onchange=e=>{
    const bpm=Math.max(60,Math.min(180,Math.round(Number(e.target.value)||p.bpm)));
    e.target.value=bpm;
    if (p.bpm!==bpm) {remember();p.bpm=bpm;changed();}
  };
  document.addEventListener("nwebos:audio",e=>{ if(e.detail!==root) stop(); },{signal});
  window.addEventListener("pagehide",()=>{ if(source || opening) interrupted(); },{signal});
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden || !source || opening) return;
    if (media ? media.paused : !kit && audio.state!=="running") interrupted();
  },{signal});
  const ro=new ResizeObserver(layout);ro.observe(grid);layout();
  signal.addEventListener("abort",()=>{
    ro.disconnect();
    stop();
    for (const voice of kit || []) { voice.removeAttribute("src"); voice.load(); }
    audio?.close().catch(()=>{});
  },{once:true});
}
