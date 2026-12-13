(()=>{const{E,NM,NF,CP,ICO,PCT,spark,get}=MC;const $=id=>document.getElementById(id);const HOST=document.querySelector('.addr code').textContent;
$('cp').onclick=async()=>{
  try { await navigator.clipboard.writeText(HOST); $('cp').textContent='Kopiert ✓'; }
  catch { $('cp').textContent='Adresse markiert'; window.getSelection()?.selectAllChildren(document.querySelector('.addr code')); }
  setTimeout(()=>$('cp').textContent='Kopieren',1800);
};
const onl=L=>{const el=$('onl');if(!el||!window.MC3D)return;L=L.filter(n=>/^[A-Za-z0-9_]{1,16}$/.test(n)).slice(0,8);const k=L.join(',');if(el.dataset.k===k)return;el.dataset.k=k;el.hidden=!L.length;el.innerHTML=L.map(n=>'<a class="g" href="/spieler/'+encodeURIComponent(n)+'" title="'+E(n)+'">'+MC3D.html(n,'',48)+'<b>'+E(n)+'</b></a>').join('');MC3D.scan(el)};
function showState(d) {
  const unknown=typeof d?.online!=='boolean'||!!d.error;
  const online=!unknown&&d.online;
  $('state').textContent=unknown?'Status nicht verfügbar':online?'Online':'Offline';
  $('dot').className=unknown?'dot':'dot '+(online?'on':'off');
  $('availability').textContent=unknown?'Der Spielserver meldet gerade keinen Status. Ob du beitreten kannst, ist unklar.':
    online?'Der Spielserver ist erreichbar. Zum Beitreten brauchst du eine Freischaltung über Discord.':
    'Der Spielserver pausiert. Du kannst gerade nicht beitreten. Wiki und Bestenlisten bleiben verfügbar.';
  const at=Date.parse(d?.checked_at);
  $('checked').textContent=Number.isFinite(at)?'Zuletzt geprüft am '+new Date(at).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}):'';
  document.querySelectorAll('[data-online-only]').forEach(el=>{el.hidden=!online;});
  $('srv-sec').hidden=true;
  $('srv').replaceChildren();
  $('srvn').textContent='–';
  $('names').textContent='';
  onl([]);
  document.dispatchEvent(new CustomEvent('nwebos:mc-status',{detail:d}));
  return online;
}
const up=t=>{t=+t||0;const d=Math.floor(t/86400),h=Math.floor(t%86400/3600),m=Math.floor(t%3600/60);return d?d+' T '+h+' Std':h?h+' Std '+m+' Min':m+' Min'};
let checkId=0;
async function st() {
  const check=++checkId;
  let d;
  try {
    const res=await fetch('/api/mc-status',{credentials:'omit',signal:AbortSignal.timeout(12000)});
    if(res.ok) d=await res.json();
  } catch {}
  if(check!==checkId||!showState(d)) return;
  const o=d.players?.online,m=d.players?.max;
  $('pl').textContent=Number.isFinite(o)?o+(m>0?' / '+m:''):'–';
  $('bar').style.width=(m>0&&Number.isFinite(o)?Math.min(100,o/m*100):0)+'%';
  const version=d.version||'', match=version.match(/(\d+\.\d+(?:\.\d+)?)\s*$/);
  $('ver').textContent=match&&/velocity|bungee|waterfall/i.test(version)?'Java '+match[1]:version||'–';
  const names=Array.isArray(d.players?.list)?d.players.list:[];
  $('names').textContent=names.length?'Online: '+names.join(', '):'';
  onl(names);
  await srv(check);
}
const NAMES={lobby:'Lobby',survival:'Survival'},MODES={lobby:'Treffpunkt & Spawn',survival:'Survival · Vanilla+'};
// Weltnamen: vip1/vip_1/vip-2 kommen roh aus dem Sync. Rohes "Vip1" ist kein Name fuer Spieler.
const WN=k=>{const m=/^vip[\s_-]*(\d+)$/i.exec(k);return NAMES[k]||(m?'VIP-Welt '+m[1]:NM(k))};
function tile(k,v) {
  const count=v.online_count??v.players_online??(Array.isArray(v.players)?v.players.length:v.players);
  const metrics=[];
  if(v.online) {
    if(Number.isFinite(count)) metrics.push(count+(v.max?' / '+v.max:'')+' Spieler');
    if(v.tps) metrics.push(NF(v.tps,1)+' TPS');
    if(v.uptime_seconds??v.uptime) metrics.push('Läuft seit '+up(v.uptime_seconds??v.uptime));
  }
  const details=[MODES[k],v.mode&&'Modus '+v.mode,v.version&&'Version '+v.version].filter(Boolean).map(E);
  return `<div class="g pad"><p class="status" style="justify-content:flex-start;font-size:1.2rem;margin:0">
    <span class="dot ${v.online?'on':'off'}"></span>${E(WN(k))} · ${v.online?'Online':'Offline'}</p>
    <p class="mut vm">${details.join(' · ')}</p><div class="tnum">${metrics.map(E).join(' · ')}</div></div>`;
}
async function srv(check) {
  try {
    const d=await get('/api/mc-data');
    const worlds=Object.entries(d.servers||{}).filter(([,v])=>typeof v?.online==='boolean');
    if(check!==checkId||!d.servers_fresh||!worlds.length) return;
    $('srvn').textContent=worlds.filter(([,v])=>v.online).length+' / '+worlds.length;
    $('srv').innerHTML=worlds.map(([k,v])=>tile(k,v)).join('');
    $('srv-sec').hidden=false;
  } catch {}
}


async function tops(){try{const d=await get('/api/mc-leaderboards');const L=(d.total&&d.total.lists)||{};const F={money:['Reichste',v=>NF(v)+' CP'],playtime:['Spielzeit',up],blocks_mined:['Blöcke',v=>NF(v)],kills:['Kills',v=>NF(v)]};const ks=Object.keys(F).filter(k=>L[k]&&L[k].length);
$('tops').innerHTML=ks.length?ks.map(k=>{const x=L[k][0];return '<div style="display:flex;align-items:center;gap:.8rem;padding:.6rem 0;border-top:1px solid var(--line)"><img alt="" width="30" height="30" loading="lazy" class="tp-h" src="/mc-head/'+encodeURIComponent(x.name)+'/30?v=5" onerror="this.onerror=null;this.src=\'/mc/heads/steve.png\'"><div style="flex:1"><div style="font-size:.78rem" class="mut">'+F[k][0]+'</div><b>'+E(x.name)+'</b></div><b class="tnum">'+F[k][1](x.value)+'</b></div>'}).join(''):'<p class="mut">Noch keine Daten.</p>';if(ks.length&&ks.every(k=>!L[k][0].value))$('tops').innerHTML+='<p class="mut" style="font-size:.82rem;margin:.6rem 0 0">Noch alle bei 0, das Spiel ist im Testbetrieb.</p>';$('tops').classList.remove('mut')}catch(_){$('tops').textContent='Noch keine Daten.'}}
async function mk(){try{const d=await get('/api/mc-market');const I=(d.items||[]).slice().sort((a,b)=>Math.abs(b.change_24h_pct)-Math.abs(a.change_24h_pct)).slice(0,4);
$('mk').innerHTML=I.length?I.map(x=>'<a href="/markt/'+encodeURIComponent(x.item)+'" style="display:grid;grid-template-columns:28px 1fr auto auto;gap:.8rem;align-items:center;padding:.55rem 0;border-top:1px solid var(--line);color:inherit">'+ICO(x.item)+'<b style="font-size:.92rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+E(NM(x.item))+'</b>'+spark((d.spark||{})[x.item]||[],70,24)+PCT(x.change_24h_pct)+'</a>').join(''):'<p class="mut">Marktdaten kommen bald.</p>';$('mk').classList.remove('mut')}catch(_){$('mk').textContent='Marktdaten kommen bald.'}}
Promise.allSettled([st(),tops(),mk()]).then(()=>{document.documentElement.dataset.mcHome='ready'});
setInterval(st,60000);
})();
