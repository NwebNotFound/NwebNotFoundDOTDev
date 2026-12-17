/* Studio B. All sounds, files, pixel art and radio stations are fictional.
   Puzzle state is a few bits on this browser. No microphone or media requests. */
(() => {
  "use strict";
  const de = document.documentElement.lang === "de";
  const T = (german, english) => de ? german : english;
  const drum = 1, bass = 2, radio = 4, dawn = 8, complete = 7;
  const key = "nwebos.studio-b.v1";
  let found = 0;
  try { found = Number(localStorage.getItem(key)) & 15; } catch {}
  const has = bit => (found & bit) === bit;
  function recover(bit) {
    found |= bit;
    // Keep discoveries from another tab, too. Private browsing may have no storage.
    try {
      found |= Number(localStorage.getItem(key)) & 15;
      localStorage.setItem(key, String(found));
    } catch {}
    window.NwebSync?.touch("badges");
    if (has(drum)) {
      for (const b of document.querySelectorAll(".trw .b-recover")) {
        b.textContent=T("Studio B öffnen","Open Studio B");
      }
    }
  }

  const ink = "#161932", wood = "#98534d", oak = "#ca7e53", gold = "#ffc575";
  const pink = "#ff8099", aqua = "#76f4d0", snow = "#fff1d2", lamp = "#ffdc70";
  const digits = ["75557","26227","71747","71717","55711","74717","74757","71111","75757","75717","02020"];
  // A deliberately small pixel grid. Redraw only on a transport tick or a key press.
  function pens(canvas) {
    const g = canvas.getContext("2d");
    g.imageSmoothingEnabled = false;
    function r(x,y,w,h,c) {
      g.fillStyle=c;
      g.fillRect(x,y,w,h);
    }
    function line(x,y,x2,y2,c) {
      const n = Math.max(Math.abs(x2-x),Math.abs(y2-y),1);
      for (let i=0;i<=n;i++) r(x+Math.round((x2-x)*i/n),y+Math.round((y2-y)*i/n),1,1,c);
    }
    function clock(x,y,c,time="04:07") {
      [...time].forEach((ch,j)=>{
        [...digits[ch===":"?10:Number(ch)]].forEach((row,k)=>{
          for(let t=0;t<3;t++) if (+row & (4>>t)) r(x+j*4+t,y+k,1,1,c);
        });
      });
    }
    function disc(x,y,d,c) {
      for(let j=-d;j<=d;j++) {
        const half=Math.floor(Math.sqrt(d*d-j*j));
        r(x-half,y+j,2*half+1,1,c);
      }
    }
    return {r,line,clock,disc};
  }

  function room(canvas, light, step=-1, note=-1) {
    const {r,line,clock,disc}=pens(canvas);
    const on=step>=0, beat=on && step%2===0;
    const record = has(complete), stage=light?"#dda073":"#514968";
    const glow = light?"#ffeca4":"#ffba7d";
    // Timber walls, skirting and pitch roof.
    r(0,0,240,96,stage);
    for(let i=0;i<240;i+=11) {
      r(i,0,1,68,light?"#b5755e":"#403c5c");
      r(i+1,0,1,68,light?"#e9b179":"#5f5572");
    }
    r(0,0,240,4,ink);r(0,4,240,1,wood);
    r(0,61,240,5,"#30233c");r(0,66,240,30,"#623e50");
    for(let y=68;y<97;y+=6) r(0,y,240,1,"#4c3347");
    // The lake from the other side of the glass.
    r(8,7,82,43,ink);r(9,8,80,40,wood);
    const sky=light ? ["#5d97d5","#89c9e6","#e7d5ac","#ffd88c"] : ["#212951","#333a6d","#514f90","#ae7498"];
    sky.forEach((c,i)=>r(11,10+i*8,76,8,c));
    if(!light) {
      for(let i=0;i<16;i++)r(13+(i*29)%73,12+(i*17)%16,1,1,i%3?"#8e97c7":snow);
      for(let x=-6;x<=6;x++)for(let y=-6;y<=6;y++) {
        if(x*x+y*y<=36 && (x+3)**2+(y+2)**2>25)r(67+x,21+y,1,1,snow);
      }
    } else {
      disc(66,30,7,"#ffef9a");
      r(19,17,18,2,snow);r(25,15,7,2,snow);r(66,14,9,1,snow);
    }
    for(let i=0;i<76;i++) {
      const h=7+Math.round(4*Math.sin(i/6)+2*Math.cos(i/3));
      r(11+i,40-h,1,h,light?"#7a8db5":"#37385e");
      const fg=3+Math.round(2*Math.cos(i/5)+2*Math.sin(i/8));
      r(11+i,40-fg,1,fg,light?"#40737e":"#22284a");
    }
    r(11,40,76,6,light?"#82cbd9":"#4f5481");
    r(24,41,12,1,light?snow:"#8473a6");r(63,43,8,1,glow);
    r(47,10,3,36,ink);r(11,28,76,2,ink);r(6,47,86,3,oak);r(6,47,86,1,gold);
    // Lamp on a sprung arm and a sliver of light under the door.
    line(177,4,177,20,ink);r(173,17,9,3,ink);
    for(let i=0;i<7;i++) r(173-i,19+i,9+i*2,1,i===6?ink:wood);
    r(168,25,19,1,glow);r(174,26,7,2,lamp);
    r(198,6,36,66,ink);r(200,8,32,62,wood);r(202,10,28,60,"#633943");
    r(203,10,1,60,oak);r(206,13,20,23,ink);r(207,14,18,21,"#a85e49");
    r(208,15,16,19,wood);r(206,44,20,22,ink);r(207,45,18,20,"#a85e49");
    r(208,46,16,18,wood);r(205,37,5,4,ink);r(206,38,5,2,gold);
    r(211,18,10,9,"#f0c283");r(214,17,4,2,pink);
    r(215,20,2,2,ink);r(213,22,6,3,ink);r(212,20,1,2,ink);r(219,20,1,2,ink);
    if(!has(drum))r(203,69,27,1,lamp);
    if ((has(drum)&&beat&&step%4===0) || note===0) {
      r(202,10,3,60,lamp);
      for(let i=0;i<10;i++)r(202-i,70+i,4+i*2,1,"#ffae6466");
      for(let i=0;i<3;i++)line(194-i*2,41-i*4,190-i*2,41-i*6,gold);
    }
    // A red digital clock, taped photocopies and a shelf of floppies.
    r(99,9,30,12,ink);r(100,10,28,10,"#2b1d3c");clock(105,12,pink,light?"05:31":"04:07");
    for(let i=0;i<2;i++){
      const x=140+i*12;
      r(x,7+i*2,10,15,snow);r(x+3,6+i*2,4,2,"#e3ac6f");
      r(x+1,10+i*2,8,5,i?"#f0976b":"#5476a8");
      for(let j=0;j<2;j++)r(x+2,17+j*2+i*2,6-j,1,"#ab7e7b");
    }
    r(95,29,71,3,ink);r(94,28,72,2,oak);
    for(let i=0;i<8;i++)r(100+i*4,24-(i%3),3,4+i%3,[pink,lamp,"#678adc",aqua][i%4]);
    // Desk and studio carpet.
    r(0,63,196,26,"#382939");r(0,63,196,9,wood);r(0,63,196,2,gold);
    r(0,72,196,3,ink);r(6,75,8,21,wood);r(182,75,8,21,wood);
    r(0,88,240,8,"#a94e55");r(0,90,240,1,gold);r(0,94,240,1,"#683349");
    for(let i=0;i<240;i+=10){r(i,91,5,2,"#7a3d4c");r(i+2,91,1,2,"#f3a978");}
    // Little portable receiver.
    line(20,51,8,25,ink);line(21,51,9,25,"#b5b8ca");
    r(6,43,47,23,ink);r(7,44,45,20,"#c66a3e");r(8,45,43,18,"#f0aa59");
    r(9,47,19,15,"#68414b");
    for(let i=0;i<8;i++)r(11+i*2,48,1,13,ink);
    r(30,47,19,6,ink);r(31,48,17,4,has(radio)?aqua:"#ccc0a5");r(43,48,1,4,wood);
    for(const x of [34,44]){disc(x,58,3,ink);disc(x,58,2,snow);r(x,56,1,2,ink);}
    if (has(radio) && on) {
      const y=31-(step%4);
      r(37,y+5,3,2,pink);r(39,y,1,6,pink);r(40,y,2,2,pink);
    }
    // CRT monitor with three strips of visible audio.
    r(56,34,41,29,ink);r(57,35,39,26,"#bfb5ad");r(58,36,37,24,"#e5d7bf");
    r(60,37,33,19,ink);r(61,38,31,17,"#12353f");r(90,58,2,1,aqua);
    for(let j=0;j<3;j++){
      const tint=[gold,aqua,pink][j];
      for(let i=0;i<29;i++) {
        const amp=has(1<<j)?Math.abs((i*3+j+(on?step:0))%5-2):0;
        r(62+i,41+5*j-amp,1,1+2*amp,amp?tint:"#447581");
      }
    }
    r(61,62,31,3,"#a19899");
    r(61,62,31,1,"#ece4d3");
    // Speakers.
    r(161,36,27,30,ink);r(162,37,25,27,"#31283d");
    for(const [y,h] of [[43,4],[55,7]]){
      disc(174,y,h,ink);disc(174,y,h-1,record?"#daa658":"#675167");
      disc(174,y,beat?3:2,ink);
    }
    // Keys and a cat in the studio scarf. Every paw tap depresses a key.
    r(96,61,63,9,ink);r(97,62,61,7,"#6e7390");
    for(let i=0;i<14;i++){
      const x=100+4*i, active=note===i-4 || (beat&&i===(step%7)+3);
      r(x,63,3,5,active?aqua:snow);
      if(i%4!==2)r(x+3,63,2,3,ink);
    }
    const catX=125+(note>=0?note-2:0), y=39+(beat?1:0);
    const fur=snow;
    r(catX+5,y+18,15,4,ink);r(catX+18,y+12,4,9,ink);
    r(catX+17,y+10,4,4,ink);r(catX+15,y+9,4,4,ink);
    r(catX+5,y+19,15,2,fur);r(catX+19,y+12,2,8,fur);
    r(catX+18,y+11,2,3,fur);r(catX+16,y+10,3,2,fur);
    const rows=[
      "##..............##",
      "#o#............#o#",
      "#op#..........#po#",
      "#opp##########ppo#",
      "#oooooooooooooooo#",
      "#oooooooooooooooo#",
      "#ooo##oooooo##ooo#",
      "#ooo##oooooo##ooo#",
      "#ppoooo##oooooopp#",
      "#oooooooooooooooo#",
      ".#oooooooooooooo#.",
      "..##oooooooooo##..",
      "...#bbbbbbbbbb##..",
      "...#aaaayyaaabbb#.",
      "..#oooooyyooo#bb#.",
      "..#oooooooooo#....",
      ".#oooooooooooo#...",
      ".#oooooooooooo#...",
      ".#ooo#oooo#ooo#...",
      ".#ooo#oooo#ooo#...",
      ".#ooo#oooo#ooo#...",
      ".#####oooo#####...",
      "....#######......."
    ];
    const palette={"#":ink,o:fur,p:pink,b:"#466ed5",a:"#6fccfa",y:lamp};
    rows.forEach((row,j)=>{
      for(let i=0;i<row.length;i++) if(palette[row[i]]) r(catX+i-9,y+j,1,1,palette[row[i]]);
    });
    if (note>=0 || beat) {
      r(catX-4,y+9,8,2,fur);r(catX-2,y+9,3,2,ink);r(catX-1,y+10,2,1,pink);
      const paw=catX+(note%2===0?-8:1);
      r(paw, y+20,6,7,ink);r(paw+1,y+20,4,6,fur);
    }
    // Small tape deck with moving reels underneath the desk.
    r(82,76,62,11,ink);r(83,77,60,9,"#56607d");
    r(87,78,26,7,"#22253b");
    for(const x of [93,106]){
      disc(x,81,3,snow);disc(x,81,2,ink);r(x+(on?step%3-1:0),80,1,2,pink);
    }
    for(let i=0;i<9;i++)r(118+2*i,80,1,3,i<(on?3+step%6:0)?aqua:"#26263f");
    r(138,80,3,3,record?pink:"#3f3345");
  }


  // A torn sleeve, drawn once then indexed as five equal columns.
  function sleeve() {
    const canvas=document.createElement("canvas");
    canvas.width=200;canvas.height=100;
    const {r,line,clock,disc}=pens(canvas);
    r(0,0,200,100,"#342742");
    for(let i=0;i<100;i+=4) r(0,i,200,1,"#49334e");
    r(9,8,182,85,ink);r(10,9,180,83,"#744b56");r(10,9,180,77,"#b5535d");
    r(11,10,178,74,"#fa7f70");r(12,11,176,2,"#ffb383");
    r(15,14,170,54,ink);r(17,16,166,50,"#fbd99d");r(17,16,166,17,snow);
    r(17,30,166,1,wood);clock(91,21,"#a54b47");
    for(let i=0;i<10;i++) {r(24+i*6,22,4,i%2?3:2,oak);r(121+i*6,22,4,i%2?2:3,oak);}
    r(17,39,166,15,"#5ba1a5");r(17,54,166,6,"#337384");
    r(36,33,128,29,ink);r(38,35,124,25,"#664554");
    for(const [x,rad] of [[61,16],[139,11]]){
      disc(x,47,rad,ink);disc(x,47,10,snow);disc(x,47,7,"#94728b");disc(x,47,5,ink);
      for(let j=0;j<4;j++) {const y=j%2===0?-1:1, d=j<2?-1:1;r(x+5*d-1,46+y*5,3,3,snow);}
    }
    r(83,40,34,14,ink);r(85,42,30,10,"#92a7bb");
    for(let i=0;i<7;i++) r(88+4*i,43,1,i%3===0?7:4,ink);
    for(let i=0;i<16;i++)r(44-(i>>1),71+i,112+(i>>1)*2,1,i===0?ink:"#7d464d");
    r(46,73,108,10,"#b9655b");r(91,79,18,4,ink);
    for(const x of [57,143]) {disc(x,78,4,ink);disc(x,78,2,"#716584");}
    for(const x of [21,179]) {disc(x,76,3,ink);r(x-1,76,3,1,gold);}
    // The paw print written over the label is the clue to the other tape.
    disc(34,24,3,"#a54b47");
    for(const x of [30,34,38])disc(x,x===34?18:20,1,"#a54b47");
    line(12,8,185,8,ink);line(13,91,184,91,ink);
    return canvas;
  }

  const stations=[
    [906,T("Wetter am See","Lakeside weather"),T("Morgen früh spielt die Katze C E G E C. Dann geht die Sonne auf.","Sunrise at C E G E C. The cat has the sheet music.")],
    [973,T("Parkuhr FM","Parking Meter FM"),T("Noch drei Minuten Parkzeit. Das reicht für 78 Takte.","Three minutes left on your ticket. You can fit 78 bars in that.")],
    [1047,"Radio 404",T("Die Melodie ist sauber. Schnell auf Band damit!","That’s the missing melody. Get it on tape!")],
    [1073,T("Tee um drei","The 3 a.m. tea show"),T("Eine Stunde Wasserkocher. Heute live und ohne Deckel.","One hour of kettle. Live and unplugged. This may take a while.")]
  ];
  function tuner(canvas, f) {
    const {r,line,disc}=pens(canvas);
    r(0,0,240,64,"#212331");
    r(2,2,236,60,"#283e57");
    const start=f-48;
    for(let n=start; n<=f+48; n++) {
      const x=Math.round(120+(n-f)*2.5);
      if (n<880 || n>1080) continue;
      r(x,46,1,n%10===0?13:n%5===0?9:5,n%10===0?snow:"#88cbd0");
      const sign=Math.min(...stations.map(([freq])=>Math.abs(freq-n)));
      const value=4+Math.floor(Math.abs(6*Math.cos(n*27)))+Math.max(0,26-4*sign);
      r(x,42-value,2,value,sign===0?lamp:sign<5?aqua:"#5995a8");
    }
    r(1,44,238,1,"#bcebd7");
    line(120,4,120,59,pink);
    for(let n=0;n<6;n++)r(115+n,3+n,11-n*2,1,pink);
    disc(9,8,2,stations.some(([hz])=>hz===f)?lamp:"#6786a2");
  }

  const keyNames=["C","D","E","G","A","C′"];
  const keyCodes="ASDFGH";
  const pitches=[60,62,64,67,69,72];
  const tempo=104.7, interval=30/tempo;
  const harmony=[
    [45,57,60,64,76,72,79,76],
    [41,57,60,65,72,69,67,72],
    [48,55,60,64,79,76,72,74],
    [43,55,59,62,74,71,67,69]
  ];
  // Three independent voices on one clock. Schedule a short lookahead so a
  // dropped paint frame doesn't move the downbeat or make two notes overlap.
  function soundEngine(owner,unavailable) {
    let audio, bus, noise;
    function prepare() {
      if (!window.NwebOS?.prefs().sound) return false;
      const Context=window.AudioContext||window.webkitAudioContext;
      if (!Context) { unavailable(); return false; }
      try {
        if (!audio) {
          document.dispatchEvent(new CustomEvent("nwebos:audio", {detail:owner}));
          window.NwebOS?.musicSession?.(owner,true);
          audio = new Context();
          bus=audio.createGain(); bus.gain.value=.5;
          bus.connect(audio.destination);
          noise=audio.createBuffer(1,Math.floor(audio.sampleRate*.2),audio.sampleRate);
          let seed=1047;
          const values=noise.getChannelData(0);
          for(let i=0;i<values.length;i++) {
            seed = (1664525*seed+1013904223)>>>0;
            values[i]=(seed/2147483648)-1;
          }
        }
        if (audio.state==="suspended" || audio.state==="interrupted") audio.resume().catch(unavailable);
        return true;
      } catch { unavailable(); return false; }
    }
    function play(when, note, length, volume, wave, end) {
      const gain=audio.createGain();
      const gen=wave==="noise"?audio.createBufferSource():audio.createOscillator();
      if (wave==="noise") {
        gen.buffer=noise;
        const filter=audio.createBiquadFilter();filter.type="highpass";filter.frequency.value=note;
        gen.connect(filter);filter.connect(gain);
      } else {
        gen.type=wave;
        const frequency=440*Math.pow(2,(note-69)/12);
        gen.frequency.setValueAtTime(frequency,when);
        if(end) gen.frequency.exponentialRampToValueAtTime(end,when+.105);
        gen.connect(gain);
      }
      gain.connect(bus);
      gain.gain.setValueAtTime(0,when);
      gain.gain.linearRampToValueAtTime(volume,when+.006);
      gain.gain.exponentialRampToValueAtTime(.0001,when+length);
      gen.start(when);
      gen.stop(when+length+.02);
    }
    function tick(step, active, when) {
      if (!audio || !bus || !window.NwebOS.prefs().sound) return;
      const j=step%8, chord=harmony[Math.floor(step/8)%4];
      if (active&drum) {
        if ([0,3,4].includes(j)) {
          play(when,53,.42,.80,"sine",46);
          play(when,2600,.025,.11,"noise");
        }
        if (j===2||j===6) {
          play(when,1200,.16,.22,"noise");
          play(when,54,.15,.13,"triangle");
        }
        play(when,6800,j===7?.13:.058,j%2?.13:.055,"noise");
      }
      if (active&bass && (j===0||j===3||j===5||j===7)) {
        const pitch=chord[0]+(j===5?12:j===7?7:0);
        play(when,pitch,.78,.245,"triangle");
        play(when,pitch,.73,.28,"sine");
      }
      if (active&radio) {
        if (j===0||j===4) {
          for (let n=1;n<=3;n++) play(when,chord[n],1.6,.062,"sine");
        }
        if ([0,2,3,5].includes(j)) {
          const note=chord[4+[0,2,3,5].indexOf(j)];
          play(when,note,.85,.138,"triangle");
          play(when+.17,note,.67,.041,"sine");
        }
      }
    }
    function replay(n,when) {
      play(when,pitches[n],.75,.33,"triangle");
      play(when,pitches[n]+12,.35,.08,"sine");
    }
    function improvise(n) {
      if (prepare()) replay(n,audio.currentTime);
    }
    function stop() {
      window.NwebOS?.musicSession?.(owner,false);
      if (!audio) return;
      bus?.disconnect();
      audio.close().catch(()=>{});
      audio=bus=noise=null;
    }
    return {prepare, tick, improvise, replay, stop, now:()=>audio?.currentTime};
  }


  const repaired = T("Tür_04-07.wav","door_04-07.wav");
  const names = [T("Schlagzeug","Drums"),"Bass",T("Melodie","Melody")];
  const parts=[drum,bass,radio];
  const titles={
    deck:T("Studio B · Dienstag, 04:07","Studio B · Tuesday, 04:07"),
    repair:T("Defragmentierung · Band B","Defragmenter · Tape B"),
    dial:T("UKW-Empfänger","FM receiver")
  };
  const bpm=de?"104,7":"104.7";
  function button(action,label) { return `<button type="button" data-b="${action}">${label}</button>`; }
  let current=null, round=0;
  function open(mode, source) {
    if (current?.open) return;
    const dialog=document.createElement("dialog");
    current=dialog;
    dialog.className="studio-b";
    dialog.setAttribute("aria-labelledby","studio-b-title");
    dialog.innerHTML=`<header>
      <svg viewBox="0 0 18 14" width="23" height="18" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="#141931" d="M0 0h18v14H0z"/><path fill="#ff9271" d="M1 1h16v12H1z"/>
        <path fill="#ffefbb" d="M2 2h14v6H2zM4 10h10v2H4z"/><path fill="#141931" d="M3 4h3v3H3zM12 4h3v3h-3zM7 5h4v1H7z"/>
      </svg><b id="studio-b-title"></b>
      <button type="button" data-b="close" aria-label="${T("Schließen","Close")}">×</button></header>
      <div class="b-page"></div>`;
    document.body.append(dialog);

    const $=s=>dialog.querySelector(s), $$=s=>[...dialog.querySelectorAll(s)];
    const page=$(".b-page");
    const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches || window.NwebOS.prefs().reduced_motion;
    let active=found&complete, light=has(dawn), scene, lostAudio=false;
    let beat=-1, recording=false, tune="", freq=906, stopNote, loopTimer;
    let improv=[], voice=-1, playing=false;
    const engine=soundEngine(dialog,()=>{
      lostAudio=true;
      refreshSound();
    });
    function notice(message) { if ($(".b-hint")) $(".b-hint").textContent=message; }
    function refreshSound() {
      const silent=!window.NwebOS.prefs().sound;
      const available=!!(window.AudioContext||window.webkitAudioContext);
      const flag=$(".b-sound");
      if(flag) flag.textContent=silent?T("Ton aus","Sound off"):
        !available||lostAudio?T("Ohne Audio","Visual only"):bpm+" BPM";
    }
    function drawScene() {
      if (mode==="deck") room(scene, light, reduced?-1:beat, voice);
    }
    function titleTime() {
      $("#studio-b-title").textContent=light ? titles.deck.replace("04:07","05:31") : titles.deck;
    }
    function updatePlay() {
      if (mode!=="deck") return;
      const b=$('[data-b="play"]');
      b.disabled=!active;
      b.textContent=playing ? T("Stopp","Stop") : T("Start","Play");
      b.setAttribute("aria-pressed", String(playing));
      for(const pad of $$("[data-b-part]")) {
        const bit=Number(pad.dataset.bPart), isOn=!!(active&bit);
        pad.classList.toggle("b-empty",!has(bit));
        if (has(bit)) pad.setAttribute("aria-pressed",String(isOn));
        else pad.removeAttribute("aria-pressed");
        pad.querySelector("small").textContent=!has(bit) ?
          [T("Reparieren","Repair"),T("Streicheln","Pet the cat"),T("Sendersuche","Tune in")][parts.indexOf(bit)] :
          isOn?T("An","On"):T("Aus","Off");
      }
      const record=$('[data-b="record"]');
      record.hidden=!has(complete);
      record.setAttribute("aria-pressed",String(recording));
      record.textContent=recording?T("Fertig","Finish"):T("Einspielen","Record keys");
      $('[data-b="clear"]').hidden=!improv.some(Number.isInteger);
      const count=parts.filter(has).length;
      $("[data-b-count]").textContent=count+"/3 "+T("Spuren", "tracks");
      refreshSound();
    }
    function stop() {
      clearTimeout(stopNote);
      clearInterval(loopTimer);
      engine.stop();
      playing=recording=false;
      voice=beat=-1;
      for(const b of $$(".b-lit")) b.classList.remove("b-lit");
      if(mode==="deck"&&scene) { drawScene();updatePlay(); }
    }
    function start() {
      if (!active||playing) return;
      const audible=engine.prepare();
      const epoch=performance.now()/1000;
      const from=(audible?engine.now():epoch)+.035;
      const clock=()=>audible && !lostAudio ? engine.now() : performance.now()/1000 - epoch + from - .035;
      let next=0;
      playing=true;
      updatePlay();
      function tick() {
        const now=clock();
        if (audible && !window.NwebOS.prefs().sound) { stop(); return; }
        // Never replay a queue of missed beats after a blocked frame.
        next=Math.max(next,Math.floor((now-from)/interval));
        while (from+next*interval<=now+.095) {
          const time=Math.max(now,from+next*interval), n=improv[next%16];
          if (audible && !lostAudio) {
            engine.tick(next,active,time);
            if (Number.isInteger(n)) engine.replay(n,time);
          }
          next++;
        }
        const nowStep=Math.floor((now-from)/interval);
        if (nowStep<0 || nowStep===beat) return;
        beat=nowStep;
        const recorded=improv[beat%16];
        if (Number.isInteger(recorded)) lightKey(recorded);
        drawScene();
        for (const [i,led] of $$(".b-meter i").entries()) {
          led.classList.toggle("b-lit", i===beat%16);
          led.classList.toggle("b-note", Number.isInteger(improv[i]));
        }
      }
      tick();loopTimer=setInterval(tick,42);
    }
    function lightKey(n) {
      clearTimeout(stopNote);
      voice=n;
      $$(".b-keys button").forEach((b,j)=>b.classList.toggle("b-lit",n===j));
      drawScene();
      stopNote=setTimeout(()=>{
        voice=-1;
        drawScene();
        for (const b of $$(".b-keys .b-lit")) b.classList.remove("b-lit");
      },175);
    }
    function strike(n) {
      if (recording) {
        const pos=Math.max(0,beat)%16;
        improv[pos]=n;
        $$(".b-meter i")[pos].classList.add("b-note");
      }
      engine.improvise(n);
      lightKey(n);
      updatePlay();
      tune=(tune+n).slice(-5);
      if (tune==="02320") {
        light=!light;
        titleTime();
        if(light) recover(dawn);
        notice(light?T("05:31 · Sonnenaufgang. Die Katze spielt die Frühschicht.","05:31 · Sunrise. The cat takes the morning shift."):
          T("04:07 · Noch eine Nachtschicht.","04:07 · Back on the night shift."));
        drawScene();
        tune="";
      }
    }
    function hint() {
      if (!has(bass)) return T("Die Bassspur ist weg. Auf den Tasten sind Pfotenabdrücke.","The bass is missing. There are paw prints on the keys.");
      if (!has(drum)) return T("Die Katze hat den Bass behalten. Die Kick steckt auf einem zerknitterten Band.","The cat kept the bass. The kick is on a crumpled tape.");
      if (!has(radio)) return T("Im Papierkorb liegt eine .flp mit der Radiofrequenz für die Melodie.","The .flp in the Recycle Bin has the melody’s radio frequency.");
      if (light) return T("Sonnenaufgang. C E G E C bringt die Nacht zurück.", "Sunrise. Play C E G E C to bring back the night.");
      return T("Alle Spuren da. Bei C E G E C geht die Sonne auf.","All tracks recovered. C E G E C brings the sunrise.");
    }
    function deck(message) {
      mode="deck";
      titleTime();
      page.innerHTML=`<div class="b-scene">
        <canvas width="240" height="96" aria-hidden="true"></canvas>
        ${[["radio",T("Radio einstellen","Tune the radio")],["cat",T("Katze streicheln","Pet the cat")],["door",T("Band reparieren","Repair tape")]]
          .map(([tag,title])=>`<button type="button" aria-label="${title}" title="${title}" data-b="${tag}"></button>`).join("")}
      </div>
      <div class="b-transport">${button("play",T("Start","Play"))}<div class="b-meter" aria-hidden="true">${"<i></i>".repeat(16)}</div><span class="b-sound"></span></div>
      <div class="b-bank">${parts.map((part,n)=>`<button type="button" data-b-part="${part}"><b>${names[n]}</b><small></small></button>`).join("")}</div>
      <div class="b-keys" role="group" aria-label="${T("Tasten","Keys")}">${keyNames.map((name,n)=>`<button type="button" data-b-key="${n}" aria-keyshortcuts="${keyCodes[n].toLowerCase()}">${name}<kbd>${keyCodes[n]}</kbd></button>`).join("")}</div>
      <div class="b-controls"><span data-b-count></span>${button("record","") + button("clear",T("Tasten löschen","Clear keys"))}</div>
      <p class="b-hint" role="status"></p>`;
      scene=$("canvas");
      drawScene();updatePlay();notice(message||hint());
      focusFirst(active ? '[data-b="play"]' : '[data-b-part="2"]');
    }
    function focusFirst(selector) {
      page.scrollTop=0;
      if (dialog.open) $(selector).focus({preventScroll:true});
      else $(selector).autofocus=true;
    }
    function repair() {
      mode="repair";
      $("#studio-b-title").textContent=titles.repair;
      const cover=sleeve(), cells=[2,3,1,2,3];
      const rotation=round++%5;
      for(let j=0;j<rotation;j++) cells.push(cells.shift());
      page.innerHTML=`<h2>${T("Die Kick ist auf der Rückseite.","The kick is on side B.")}</h2>
        <p>${T("Tippe auf die Streifen, bis das Band wieder zusammenpasst. Der rechte Nachbar bewegt sich mit. Fang links an.",
          "Line up the tape. Each strip moves its right neighbour too. Start on the left.")}</p>
        <div class="b-reels">${cells.map((_,n)=>`<button type="button" data-b-strip="${n}"><canvas width="40" height="100" aria-hidden="true"></canvas><span></span></button>`).join("")}</div>
        <p class="b-hint" role="status"></p>
        <div class="b-return">${button("back",T("Zurück zu Studio B","Back to Studio B"))}</div>`;
      const controls=$$("[data-b-strip]");
      function render() {
        const won=cells.every(v=>v===0);
        controls.forEach((b,n)=>{
          const off=cells[n]*25;
          const g=b.querySelector("canvas").getContext("2d");
          g.drawImage(cover,n*40,0,40,100,0,off,40,100);
          if(off) g.drawImage(cover,n*40,100-off,40,off,0,0,40,off);
          b.classList.toggle("b-fixed",!off);
          b.setAttribute("aria-label",T("Streifen ","Strip ")+(n+1)+" · "+
            (off?(4-cells[n])+T(" Schritte"," steps"):T("passt","aligned")));
          b.querySelector("span").textContent=!off?"✓":"↓";
          b.disabled=won;
        });
        if(!won) {
          notice(cells.filter(v=>v===0).length+T(" von 5 Streifen passen."," of 5 strips aligned."));
          return;
        }
        recover(drum);active|=drum;
        notice(repaired+" · "+T("Die Kick war die Tür im Nebenzimmer. Ich hab drei Stunden danach gesucht.",
          "The kick was a door closing in the next room. I spent three hours looking for it."));
        const b=$('[data-b="back"]');
        b.textContent=T("Schlagzeug laden","Load drums");
        b.focus({preventScroll:true});
      }
      controls.forEach((b,n)=>{
        b.onclick=()=>{
          cells[n]=(cells[n]+1)%4;
          if(n<4) cells[n+1]=(cells[n+1]+1)%4;
          render();
        };
      });
      render();focusFirst("[data-b-strip]");
    }
    function dial() {
      mode="dial";
      $("#studio-b-title").textContent=titles.dial;
      if(has(radio)) freq=1047;
      page.innerHTML=`<div class="b-radio">
          <div class="b-readout"><b></b><small>FM</small></div>
          <canvas width="240" height="64" aria-hidden="true"></canvas>
          <div class="b-tuning">${button("minus","−")}<input type="range" min="880" max="1080" step="1" value="${freq}" aria-label="${T("Frequenz","Frequency")}">${button("plus","+")}</div>
        </div>
        <p class="b-hint" role="status"></p>
        <div class="b-return">${button("back",T("Zurück","Back"))+button("scan",T("Suchlauf","Scan"))+button("capture",T("Aufnehmen","Record"))}</div>`;
      const slider=$("input"), capture=$('[data-b="capture"]');
      function refresh(n) {
        freq=Math.max(880,Math.min(1080,n));
        slider.value=String(freq);
        const mhz=(freq/10).toFixed(1).replace(".",de?",":".")+" MHz";
        slider.setAttribute("aria-valuetext",mhz);
        const station=stations.find(([f])=>f===freq);
        $(".b-readout b").textContent=mhz;
        $(".b-readout small").textContent=station?station[1]:"FM";
        tuner($("canvas"),freq);
        notice(station?station[2]:T("Rauschen. Suchlauf findet den nächsten Sender.","Static. Scan to find the next station."));
        capture.hidden=freq!==1047;
        $('[data-b="minus"]').disabled=freq===880;
        $('[data-b="plus"]').disabled=freq===1080;
      }
      slider.oninput=()=>refresh(Number(slider.value));
      $('[data-b="minus"]').onclick=()=>refresh(freq-1);
      $('[data-b="plus"]').onclick=()=>refresh(freq+1);
      $('[data-b="scan"]').onclick=()=>refresh(stations.find(([f])=>f>freq)?.[0]||stations[0][0]);
      capture.onclick=()=>{
        if(freq!==1047) return;
        recover(radio);active|=radio;deck();
      };
      refresh(freq);focusFirst("input");
    }


    function pet() {
      recover(bass); active|=bass;
      updatePlay();drawScene();
      notice(T("Mrrrp. Bass zurück. Die Katze verlangt 50 % vom Thunfisch.",
        "Mrrrp. Bass returned. The cat wants 50% of the tuna."));
      lightKey(4);
    }
    function close() {
      if(!dialog.isConnected) return;
      stop();
      window.removeEventListener("pagehide",close);
      window.removeEventListener("popstate",close);
      document.removeEventListener("visibilitychange",blur);
      document.removeEventListener("nwebos:audio",exclusive);
      if (dialog.open) dialog.close();
      dialog.remove();
      current=null;
      if(source?.isConnected && !document.hidden) source.focus({preventScroll:true});
    }
    function exclusive(e) { if(e.detail!==dialog) stop(); }
    document.addEventListener("nwebos:audio",exclusive);
    function blur() { if (document.hidden) stop(); }
    document.addEventListener("visibilitychange",blur);
    window.addEventListener("pagehide",close);
    window.addEventListener("popstate",close);
    dialog.oncancel=e=>{e.preventDefault();close();};
    dialog.onclose=close;
    dialog.addEventListener("keydown",event=>{
      event.stopPropagation();
      if (event.key==="Escape") {event.preventDefault(); close(); return;}
      if (event.key==="Tab") {
        const nodes=$$("button:not([disabled]),input").filter(el=>el.offsetWidth);
        if (!event.shiftKey && event.target===nodes.at(-1)) {event.preventDefault();nodes[0].focus();}
        else if(event.shiftKey && event.target===nodes[0]) {event.preventDefault();nodes.at(-1).focus();}
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (mode==="deck" && event.key.length===1 && !event.repeat) {
        const n=keyCodes.indexOf(event.key.toUpperCase());
        if (n>=0) { event.preventDefault(); strike(n); }
      }
      if (event.key==="ArrowLeft" || event.key==="ArrowRight") {
        const row=event.target.closest(".b-reels,.b-keys");
        if(row) {
          const keys=[...row.querySelectorAll("button")], j=keys.indexOf(event.target);
          event.preventDefault();
          keys[(j+keys.length+(event.key==="ArrowLeft"?-1:1))%keys.length].focus();
        }
      }
    });
    dialog.addEventListener("click",event=>{
      event.stopPropagation();
      const b=event.target.closest("button");
      if(!b||b.disabled) return;
      if (b.dataset.bKey!==undefined) {strike(Number(b.dataset.bKey));return;}
      if (b.dataset.bPart!==undefined) {
        const bit=Number(b.dataset.bPart);
        if (!has(bit)) {
          if (bit===bass) pet();
          else {stop(); if(bit===drum)repair();else dial();}
        } else {
          active ^= bit;
          if (!active) stop();
          updatePlay();
          notice(hint());
        }
        return;
      }
      switch (b.dataset.b) {
        case "close":close();break;
        case "back":deck();break;
        case "play":if(playing)stop();else start();notice(hint());break;
        case "door":stop();repair();break;
        case "radio":stop();dial();break;
        case "cat":pet();break;
        case "record":
          if(!active)active=complete;
          if(!playing)start();
          recording=!recording;
          updatePlay();
          notice(recording ? T("Spiele mit den Tasten. Die letzten zwei Takte laufen als Loop. Nur Tastendruck, kein Mikrofon.",
            "Tap the keys to dub a two-bar loop. Keys only, no microphone.") : hint());
          break;
        case "clear":
          improv=[];
          $$(".b-note").forEach(i=>i.classList.remove("b-note"));
          updatePlay();notice(hint());break;
      }
    });
    if (mode==="repair") repair(); else if(mode==="dial") dial(); else deck();
    dialog.showModal();
  }

  // Another device found something (nwebos-sync.js wrote the bits): pick them up.
  document.addEventListener("nwebos:sync", event => {
    if (event.detail?.ns !== "badges") return;
    try { found |= Number(localStorage.getItem(key)) & 15; } catch {}
  });
  window.NwebSecret={
    open,
    foundBass:()=>recover(bass),
    foundRadio:()=>recover(radio),
  };
  // Look at the final selected state after the bin handles click / Enter.
  let pats=0;
  window.addEventListener("click",event=>{
    const target=event.target;
    const portrait=target.closest("[data-studio-cat]");
    if (portrait) { recover(bass);open("deck",portrait);return; }
    const cat=target.closest("[data-hill-cat]");
    if(cat) {
      recover(bass);
      const note=cat.parentElement.querySelector("[data-cat-talk]");
      pats=(pats+1)%4;
      if(pats===3&&note) note.textContent=T("Noch einmal streicheln für Studio B. Oder boop im Terminal.",
        "One more pet for Studio B. Or try boop in Terminal.");
      if(!pats) open("deck",cat);
      return;
    }
    const row=target.closest(".trw .trt tbody tr");
    if (!row) return;
    const note=row.closest(".trw").querySelector(".trnote");
    const file=row.querySelector("[data-trash-file]");
    note?.querySelector(".b-recover")?.remove();
    if(!note || file?.getAttribute("aria-pressed")!=="true" ||
        file.textContent.trim()!=="loop-final-final-2.flp") return;
    const action=document.createElement("button");
    action.className="b-recover";
    action.type="button";
    action.textContent=has(drum)?T("Studio B öffnen","Open Studio B"):T("Band reparieren…","Repair tape…");
    action.onclick=()=>open(has(drum)?"deck":"repair",action);
    note.append(action);
  });
})();
