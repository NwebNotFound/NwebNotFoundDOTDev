// "After the last take" — the little studio on the hillside.
// Original pixel art for NwebOS. Run node scripts/desktop-art.mjs to re-render.
// Coordinates are on an integer grid. Portrait has its own composition so a
// phone doesn't just get the empty middle of the landscape.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { crc32 } from "../public/design/studio-format.js";

function png(width, height, rgb) {
  function u32(i) {
    const n = Buffer.alloc(4);
    n.writeUInt32BE(i);
    return n;
  }
  function chunk(name, data) {
    const bytes = Buffer.concat([Buffer.from(name), data]);
    return Buffer.concat([u32(data.length), bytes, u32(crc32(bytes))]);
  }
  const header = Buffer.concat([u32(width), u32(height), Buffer.from([8,2,0,0,0])]);
  const rows = Buffer.alloc(height*(1+3*width));
  for (let i=0; i<height; i++) rows.set(rgb.subarray(3*width*i,3*width*(i+1)), i*(3*width+1)+1);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"), chunk("IHDR",header),
    chunk("IDAT",deflateSync(rows,{level:9})), chunk("IEND",Buffer.alloc(0))]);
}
const target = new URL("../public/design/desktop/",import.meta.url);
mkdirSync(target,{recursive:true});

function horizon(night, phone) {
  let seed = 0xaced;
  function rand(n) {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(n*seed/4294967296);
  }
  const w = phone ? 224 : 512, h = phone ? 432 : 288, b = h-288;
  const pic = new Uint8Array(3*w*h);
  const c = (day,dark) => parseInt(night?dark:day,16);
  const mix = (a,b,f) => {
    const ch = s => Math.round((1-f)*((a>>s)&255)+f*((b>>s)&255));
    return (ch(16)<<16)|(ch(8)<<8)|ch(0);
  };
  function dot(x,y,k) {
    x=Math.round(x); y=Math.round(y);
    if(x<0||y<0||x>=w||y>=h) return;
    const i=3*(Math.floor(y)*w+x);
    pic[i]=k>>16; pic[i+1]=k>>8; pic[i+2]=k;
  }
  function rect(x,y,dx,dy,k) {
    for(let i=0;i<dy;i++) for(let j=0;j<dx;j++) dot(x+j,y+i,k);
  }
  function line(x,y,xx,yy,k) {
    const n=Math.max(Math.abs(x-xx),Math.abs(y-yy));
    if(!n) return dot(x,y,k);
    for(let i=0;i<=n;i++) dot(x+(xx-x)*i/n,y+(yy-y)*i/n,k);
  }
  function oval(x,y,rx,ry,k) {
    for(let j=-ry;j<=ry;j++) {
      const n=Math.round(rx*Math.sqrt(1-j*j/(ry*ry)));
      rect(x-n,y+j,2*n+1,1,k);
    }
  }
  function poly(points,k) {
    const ys=points.map(a=>a[1]);
    for(let y=Math.min(...ys);y<=Math.max(...ys);y++) {
      const edges=[];
      for(let j=0;j<points.length;j++) {
        const [ax,ay]=points[j], [bx,by]=points[(j+1)%points.length];
        if ((ay<=y && by>y)||(by<=y && ay>y)) edges.push(Math.round(ax+(y-ay)*(bx-ax)/(by-ay)));
      }
      edges.sort((a,b)=>a-b);
      for(let i=0;i<edges.length;i+=2) rect(edges[i],y,edges[i+1]-edges[i]+1,1,k);
    }
  }
  // The field of icons sits against a low-contrast stretch of sky.
  const sunX=phone?131:383, sunY=phone?b+91:54, skyline=b+173;
  const sky0=c("3373cc","091332"), sky1=c("73b9ee","223572"), sky2=c("c3eaf9","6f68a8");
  function sky(y) {
    const t=Math.floor(Math.min(1,y/skyline)*46)/46;
    return t<.69?mix(sky0,sky1,t/.69):mix(sky1,sky2,(t-.69)/.31);
  }
  for(let y=0;y<=skyline;y++) rect(0,y,w,1,sky(y));
  if(night) {
    for(let i=0;i<w*.53;i++) {
      const x=rand(w), y=rand(skyline-12);
      if (x<w*.42 && rand(3)) continue;
      const star=rand(16);
      dot(x,y,star<10?0x475f98:star<14?0x8eabd9:0xe6ecff);
      if (star===15 && rand(2)) {
        for(const [a,d] of [[1,0],[0,1],[-1,0],[0,-1]]) dot(x+a,y+d,0x7187c2);
        dot(x,y,0xfff2ae);
      }
    }
  }
  const r=phone?11:16, disc=c("fff394","fff5c3");
  for(let y=-r*3;y<=r*3;y++) for(let x=-r*3;x<=r*3;x++) {
    const dist=Math.sqrt(x*x+y*y), phase=Math.sqrt((x-6)**2+(y+5)**2);
    if(dist<=r) {
      if(!night || phase>r-2) dot(sunX+x,sunY+y,dist>r-1?disc:c("fff9ce","ffefbd"));
    } else if (dist<r*2.7 && (x+y)%2===0) {
      const alpha=dist<r*1.25?.24:dist<r*1.75?.13:.055;
      dot(sunX+x,sunY+y,mix(sky(sunY+y),disc,night?alpha/2:alpha));
    }
  }
  // Cumulus clusters, long wisps and blue undersides.
  function cloud(x,y,scale) {
    const light=c("fffef1","4d5386"), white=c("f3fbff","3b487e"), shade=c("cbe5fb","2b3c70");
    const a=([dx,dy,rx,ry],k)=>oval(x+Math.round(dx*scale),y+Math.round(dy*scale),Math.round(rx*scale),Math.max(1,Math.round(ry*scale)),k);
    const shapes=scale>.8
      ? [[-32,-2,13,3],[-24,-6,9,7],[-13,-6,9,6],[1,-10,12,12],[12,-15,11,14],[25,-7,11,10],[34,0,13,3]]
      : scale>.6 ? [[-32,-2,13,3],[-16,-4,11,7],[-8,-10,9,10],[2,-9,8,7],[11,-6,11,8],[24,-2,7,5],[34,0,13,2]]
      : [[-32,-2,13,3],[-21,-4,9,6],[-13,-6,8,6],[0,-5,12,7],[12,-8,10,10],[23,-2,10,5],[34,0,13,2]];
    for(const shape of shapes) a(shape,light);
    for(const [dx,dy,rx,ry] of shapes) a([dx+1,dy+2,rx,ry],white);
    for(const shape of [[-13,1,20,3],[8,-1,10,5],[20,1,12,4],[32,2,12,2]]) a(shape,shade);
    rect(x-Math.round(46*scale),y+2,Math.round(93*scale),9,sky(y+2));
    rect(x-Math.round(50*scale),y+2,Math.round(90*scale),2,shade);
    for(let i=0;i<7;i++) rect(x+Math.round((rand(103)-56)*scale),y+5+rand(3),rand(15)+3,1,shade);
    rect(x-Math.round(23*scale),y+2,Math.round(19*scale),1,white);
  }
  if(phone) {
    cloud(185,b+102,.78);cloud(8,b+112,.63);
  } else {
    cloud(190,72,.72); cloud(337,90,.52); cloud(479,61,1.26);
    cloud(109,120,.5); cloud(285,117,.37);
  }
  for (const [x,y] of (phone?[[96,b+101],[107,b+96]]:[[277,85],[291,80],[302,88]])) {
    const wing=c("366798","9da7d7");
    line(x-3,y-1,x,y+1,wing);line(x,y+1,x+3,y-1,wing);
  }
  // Several separate planes, from blue mountain ridges to near pine forest.
  function ridge(points, roughness, k, bottom=h) {
    const heights=[];
    let i=0, noise=0;
    for(let x=0;x<w;x++){
      const u=x/w;
      if(u>points[i+1][0]) i++;
      const [x0,y0]=points[i], [x1,y1]=points[i+1];
      noise=noise*.8+(rand(3)-1)*roughness;
      const y=Math.round(b+y0+(y1-y0)*(u-x0)/(x1-x0)+noise);
      heights.push(y);rect(x,y,1,bottom-y,k);
    }
    return heights;
  }
  const far=c("97cadf","494c85"), shadow=c("80b5d7","394278");
  const peaks=ridge([[0,143],[.10,131],[.2,148],[.31,118],[.342,125],[.41,104],[.49,139],[.56,133],[.6,147],[.72,117],[.81,138],[.86,114],[.89,121],[.96,100],[1,117]],.9,far);
  // Trace the shadow down the side of each peak in solid facets.
  for(let x=0;x<w;x++){
    const y=peaks[x], slope=peaks[Math.min(w-1,x+4)]-peaks[Math.max(0,x-3)];
    if (slope<2) continue;
    for(let i=0;i<42;i++){
      const dx=x-Math.floor(i*.38);
      if (dx>=0 && peaks[dx]<=y+i) rect(dx,y+i,2,1,shadow);
    }
  }
  for(let x=0;x<w;x++) {
    const y=peaks[x];
    if(y>b+113) continue;
    const k=peaks[Math.min(w-1,x+5)]>=y+3 ? c("c9e6f4","65639a") : c("e3f2f4","8180b5");
    const n=rand(5)+Math.max(0,b+112-y);
    for(let i=0;i<n;i++) {
      const dx=x-Math.floor(.32*i);
      if(y+i>=peaks[dx]) dot(dx,y+i,k);
    }
  }
  ridge([[0,150],[.12,137],[.18,146],[.27,134],[.4,158],[.52,141],[.58,151],[.67,129],[.76,151],[.88,141],[1,118]],.5,c("6dacc7","31396d"));
  ridge([[0,139],[.11,150],[.25,145],[.41,164],[.56,160],[.7,142],[.77,156],[.93,130],[1,138]],.4,c("5398a7","253362"));
  const treeline=c("40868e","1d2b58");
  const slopes=ridge([[0,151],[.18,158],[.26,151],[.4,168],[.57,165],[.69,154],[.74,159],[.91,143],[1,136]],.32,treeline);
  for(let x=0;x<w;x+=1+rand(3)) rect(x,slopes[x]-rand(5),1+rand(2),6,treeline);
  // One stretch of water with reflected light and the lights of the far bank.
  const lake=c("62b9dc","345791"), glint=c("cff5ff","8390cf");
  for(let y=0;y<50;y++) {
    rect(0,skyline+y,w,1,mix(lake,c("b8e4ed","283568"),Math.floor(y/5)/12));
    for(let n=0;n<rand(12);n++) rect(rand(w),skyline+y,rand(12)+1,1,mix(lake,glint,.5));
  }
  for(let i=0;i<34;i++) {
    const x=rand(w), y=skyline-2-rand(6);
    rect(x,y,4+rand(5),2+rand(2),c("bad7cb","3e4672"));
    if(night) {
      dot(x+1,y+1,0xfddd8d);
      rect(x+1,skyline+rand(5),1,rand(2)+1,0xae94a3);
    }
  }
  // A single little dinghy crossing the water.
  if (!phone) {
    const mast=c("497393","161e45");
    line(230,skyline+1,230,skyline+11,mast);
    poly([[229,skyline+2],[224,skyline+10],[229,skyline+10]],c("fff9d6","bebad7"));
    poly([[231,skyline+4],[231,skyline+10],[235,skyline+10]],c("f98351","e28b6b"));
    rect(223,skyline+11,14,1,mast);rect(225,skyline+12,10,1,mast);
    rect(220,skyline+13,8,1,glint);rect(229,skyline+14,4,1,glint);
  }
  function pine(x,y,height,light,shade) {
    rect(x,y-height,1+(height>24),height,shade);
    const layers=height<20?3:height<36?4:5;
    for(let i=0;i<layers;i++) {
      const top=y-height+Math.round(.68*height*i/layers);
      const n=Math.max(3,Math.floor(height*(.33+.10*i/layers)));
      const width=Math.max(2,Math.round(height*(.095+.165*i/layers)));
      for(let j=1;j<=n;j++){
        const d=Math.round(width*j/n);
        const left=d-(width>5 && rand(5)===0?1:0);
        const right=d-(width>5 && rand(4)===0?1:0);
        rect(x-left,top+j,left+right+1,1,shade);
        if (j<n) rect(x-left,top+j,Math.ceil(left*.74),1,light);
        if (d>=5 && !rand(4)) rect(x+1,top+j,2,1,light);
      }
    }
  }
  const shade=c("215d61","17214b"), pineLight=c("327e6b","202c56");
  const peninsula=ridge([[0,161],[.18,169],[.37,182],[.54,198],[.75,186],[.91,164],[1,156]],.17,c("327b73","1a2851"));
  for(let x=0;x<w;x+=rand(4)+1){
    const t=Math.abs(x/w-.51);
    if(t<.2) continue;
    const high=6+rand(Math.ceil(32*t));
    pine(x,peninsula[x]+3,high,pineLight,c("286a68","1d2b52"));
  }
  // Sunlit hill with separate banks of clover casting soft-edged shadows.
  const grass=[c("b4d95e","468188"),c("8dc750","2b656f"),c("62a948","215160"),c("378448","1a4050"),c("236744","132f42")];
  // A wider footprint on the phone needs its own hillside. Keep a level
  // patch of turf under the entire foundation, including the front steps.
  const lawn=ridge(phone
    ? [[0,170],[.16,178],[.25,189],[.38,199],[.47,196],[.55,192],[.68,191],[.84,189],[.93,194],[1,199]]
    : [[0,170],[.16,178],[.25,189],[.4,214],[.51,217],[.63,200],[.72,190],[.82,188],[.93,194],[1,204]],.15,grass[1]);
  for(let x=0;x<w;x++) {
    rect(x,lawn[x],1,6+Math.round(4*Math.sin(x/23)),grass[0]);
    const y=lawn[x]+26+Math.round(6*Math.cos(x/31));
    rect(x,y,1,h-y,grass[2]);
    for(let i=0;i<5;i++){
      const d=rand(49);
      rect(x,lawn[x]+d,1+rand(5),1,grass[d<12?rand(2):1+rand(2)]);
    }
  }
  const cx=phone?155:398, cy=b+(phone?199:197);
  for(const [x,ht] of [[-60,26],[-52,42],[-41,31],[-34,36],[40,24],[47,51],[56,36],[72,57],[80,41],[90,30],[99,60],[111,63]]) {
    pine(cx+x,cy+3,ht,pineLight,shade);
  }
  // The path disappears behind the near bank. A little handrail marks the edge.
  const path=c("e0c378","50537a"), pebble=c("ba995b","393e63");
  const lawnShadow=grass[3];
  oval(cx+12,cy-1,52,5,lawnShadow);
  const curve = [[-14,0,3],[-13,3,5],[-25,8,7],[-42,12,9],[-52,18,8],[-46,23,11],[-20,31,16],[-13,39,20],[-37,50,24]];
  for(let i=1;i<curve.length;i++) {
    const [x0,y0,r0]=curve[i-1], [x1,y1,r1]=curve[i];
    for(let y=y0;y<y1;y++) {
      const f=(y-y0)/(y1-y0), x=Math.round(x0+(x1-x0)*f), r=Math.round(r0+(r1-r0)*f);
      rect(cx+x-r,cy+y,2*r,1,path);
      rect(cx+x-r+rand(r*2),cy+y,1+rand(4),1,pebble);
      if(!rand(3)) rect(cx+x+r,cy+y,rand(5)+1,1,path);
    }
  }
  const ink=c("363451","111932"), wood=c("884535","483352"), beam=c("bd693a","784758");
  const wall=c("f2bb69","9a6163"), cream=c("ffe6a4","c6816e"), roof=c("c15137","592e55");
  const bright=c("f48045","b45858"), ridgeTile=c("8f3442","372849"), glass=c("417695","ffb744");
  const trim=c("fff0b0","fff798"), pane=c("85ccda","ffde69");
  const post=(x,y,n=9)=>{
    rect(x,y-n,3,n,wood);rect(x,y-n,1,n,beam);
    rect(x,y-n,3,1,cream);rect(x,y-1,4,1,lawnShadow);
  };
  function fence(x,y,n) {
    rect(x,y-6,12*n,2,wood);rect(x,y-6,12*n,1,beam);
    rect(x,y-3,12*n,1,wood);
    for(let i=0;i<=n;i++) post(x+12*i,y);
  }
  function hillsideFence(left,count) {
    // Set each foot into the grass, then join the rails from post to post.
    const bottom=x=>Math.max(cy+2, (lawn[Math.min(w-1,x)] || cy)+6);
    for(let i=0;i<count;i++) {
      const x=left+12*i, a=bottom(x), d=bottom(x+12);
      line(x,a-6,x+12,d-6,beam);
      line(x,a-5,x+12,d-5,wood);
      line(x,a-3,x+12,d-3,wood);
    }
    for(let i=0;i<=count;i++) {
      const x=left+12*i, at=bottom(x);
      rect(x-1,at,7,1,grass[2]);
      post(x,at);
      dot(x-1,at-2,grass[2]);
    }
  }
  hillsideFence(cx-96,5);hillsideFence(cx+36,5);
  // Timber studio, with a loft, a chimney, a rooftop aerial and two monitors.
  function studio(x,y) {
    const r=(a,d,m,n,k)=>rect(x+a,y+d,m,n,k);
    const l=(a,d,e,g,k)=>line(x+a,y+d,x+e,y+g,k);
    const shape=(pts,k)=>poly(pts.map(([a,d])=>[x+a,y+d]),k);
    r(-27,-24,60,24,ink);r(-26,-23,27,22,wall);r(0,-22,32,21,wood);
    r(-26,-23,24,19,cream);r(1,-20,30,17,beam);
    for(let j=0;j<6;j++)r(1,-20+j*3,30,1,wood);
    for(const a of [-26,-20,-7,-2,1,29]) r(a,-21,2,21,wood);
    r(-30,-1,65,2,ink);r(-29,-2,60,2,wood);
    r(-27,-22,59,3,ridgeTile);
    shape([[-30,-20],[-14,-39],[3,-20]],ink);
    shape([[-28,-20],[-14,-37],[1,-20]],wall);
    shape([[-15,-37],[-2,-21],[-15,-21]],beam);
    // Warm second-storey window.
    r(-18,-29,8,8,wood);r(-17,-28,6,6,pane);r(-15,-28,1,6,wood);r(-17,-26,6,1,wood);
    r(-19,-22,10,2,beam);
    r(-19,-16,11,16,ink);r(-18,-15,9,15,wood);
    r(-17,-14,7,5,glass);r(-17,-14,7,2,pane);r(-16,-7,4,6,beam);
    r(-12,-7,1,2,trim);r(-19,0,12,1,wall);
    r(-22,-16,2,3,ink);r(-22,-15,2,1,trim);
    for(const a of [4,17]){
      r(a-1,-17,13,12,ink);r(a,-16,11,10,glass);r(a,-15,11,6,pane);
      r(a+3,-16,1,10,wood);r(a+7,-16,1,10,wood);r(a,-13,11,1,wood);
      r(a-1,-6,13,1,wall);r(a+1,-9,4,3,ink);r(a+8,-10,2,4,ink);
    }
    r(22,-41,6,15,ink);r(22,-40,4,10,wood);r(22,-38,3,1,beam);
    r(21,-42,8,3,ink);r(21,-42,8,1,bright);
    // A tiny roof antenna and a weathered metal ridge.
    l(11,-38,11,-52,ink);l(6,-51,16,-51,ink);l(7,-48,15,-48,ink);
    r(10,-53,3,2,night?0xff5657:beam);
    shape([[-15,-40],[21,-40],[37,-20],[-1,-20]],ink);
    shape([[-13,-39],[20,-39],[34,-22],[0,-22]],roof);
    for(let j=0;j<5;j++) {
      const a=-11+j*3, d=-37+j*3;
      r(a,d,31,1,ridgeTile);
      for(let t=0;t<5;t++) r(a+rand(28),d-1,1+rand(4),1,bright);
    }
    for(let j=0;j<3;j++){
      l(-32,-21+j,-15,-40+j,ink);
      l(-15,-40+j,2,-21+j,ink);
    }
    l(-31,-21,-15,-39,bright);l(-15,-39,1,-21,bright);
    r(-15,-40,36,1,bright);r(0,-22,36,1,ridgeTile);
    // Flower box, steps, and the glowing little music sign.
    r(5,-5,8,2,ridgeTile);r(5,-6,8,1,grass[3]);r(6,-7,2,1,bright);r(11,-7,1,1,trim);
    r(-21,1,15,1,beam);r(-22,2,17,1,wood);
    r(-7,-16,8,11,ink);r(-4,-14,4,1,trim);r(-4,-14,1,6,trim);r(-6,-10,3,2,trim);
    if(night) {
      for(let j=0;j<5;j++) rect(x+1+3*j,y+1+j,8,1,mix(grass[1],0xffde69,.32-j*.045));
    }
  }
  for(let dx=-30;dx<=34;dx++) {
    if (lawn[cx+dx]>=cy) throw new Error("Unseated foundation at "+dx);
  }
  rect(cx-30,cy+1,67,2,grass[3]);
  rect(cx-26,cy+3,50,1,grass[2]);
  studio(cx,cy);
  // Grass in front of the footpath. The cat sits just above the taskbar.
  const bank=ridge([[0,199],[.1,212],[.25,218],[.33,229],[.46,238],[.63,234],[.73,240],[.88,222],[1,205]],.42,grass[3]);
  const edge=ridge([[0,220],[.11,229],[.2,243],[.38,251],[.59,249],[.71,263],[.86,245],[1,230]],.65,grass[4]);
  for(let i=0;i<w*3;i++){
    const x=rand(w), y=bank[x]+rand(51), a=y>edge[x]?3:2;
    const k=grass[rand(4)?a:a+1];
    if(rand(4)) rect(x,y,1+rand(4),1,k);
    else {rect(x,y-2,1,2,k);rect(x+1,y-1,2,1,k);}
    if(!rand(night?90:47)) {
      const petal=night?0xc1eb9f:[0xffdf74,0xfffcdd,0xffa2a3][rand(3)];
      rect(x,y-3,1+rand(2),1,petal);
      if(!night) dot(x,y-2,0xe68851);
    }
  }
  // Old fence with a very familiar face on the end post.
  const sx=phone?65:319, sy=b+245;
  fence(sx-43,sy+6,3);
  post(sx,sy+7,12);rect(sx-4,sy-6,11,3,wood);rect(sx-4,sy-6,11,1,cream);
  const fur=c("fff8e4","d9d3e3");
  const legend={"#":ink,"o":fur,"p":0xfa9b94,"b":0x6daee4};
  const cat=[
    "..##......##...",
    "..#o#....#o#...",
    "..#oo####oo#...",
    ".#oooooooooo#..",
    ".#oo#oooo#oo#..",
    ".#pooo##ooop#..",
    "..#oooooooo#...",
    "...##bbbb##..#.",
    "...#oooooo#..#.",
    "...#o#oo#o###..",
    "...###..###....",
  ];
  cat.forEach((row,j)=>[...row].forEach((a,i)=>{if(legend[a])dot(sx-6+i,sy-17+j,legend[a]);}));
  for(let i=0;i<w*.14;i++) {
    const x=rand(w),y=bank[x]+rand(17)-12;
    if(Math.abs(x-sx)<13 || Math.abs(x-cx)<44 || y<b+206) continue;
    if(night) {
      oval(x,y,1,1,0x446d63);dot(x,y,0xffeb78);
    } else {
      const k=grass[1+rand(2)];
      line(x,y,x-2,y-2,k);rect(x+1,y-4,1,4,k);
    }
  }
  const pathName = (night?"night":"day")+(phone?"-portrait":"")+".png";
  writeFileSync(new URL(pathName,target),png(w,h,pic));
  if (!night && !phone) {
    // Use the little recording studio as a permanent, non-personal link preview.
    const glyphs=["10001 11001 11001 10101 10011 10011 10001",
      "00000 00000 10001 10101 10101 10101 01010",
      "00000 00000 01110 10001 11111 10000 01111",
      "10000 10000 10110 11001 10001 10001 11110",
      "01110 10001 10001 10001 10001 10001 01110",
      "01111 10000 10000 01110 00001 00001 11110"];
    for(const [offset,color] of [[2,0x18477f],[0,0xfffcf0]]) {
      glyphs.forEach((g,i)=>g.split(" ").forEach((row,y)=>[...row].forEach((v,x)=>{
        if(v==="1")rect(37+offset+(i*6+x)*5,29+offset+y*5,5,5,color);
      })));
    }
    const large=Buffer.alloc(3*1200*630);
    for(let y=0;y<630;y++) for(let x=0;x<1200;x++) {
      const i=3*((10+Math.floor(y*w/1200))*w+Math.floor(x*w/1200));
      large.set(pic.subarray(i,i+3),3*(y*1200+x));
    }
    writeFileSync(new URL("preview.png",target),png(1200,630,large));
  }
}
for(const night of [false,true]) for(const phone of [false,true]) horizon(night,phone);

// The same little face for browser tabs, bookmarks and the home screen.
const {P,ICONS}=JSON.parse(readFileSync(new URL("nwebos-icons.json",import.meta.url),"utf8"));
function catBadge(n) {
  const scale=Math.floor(n/16), offset=(n-16*scale)/2;
  const pic=Buffer.alloc(3*n*n);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const row=ICONS.cat[Math.floor((y-offset)/scale)];
    const swatch=P[row?.[Math.floor((x-offset)/scale)]];
    const sky=y<n*.45 ? 0x448cea : y<n*.78 ? 0x2466cb : 0x174c97;
    const c=swatch?parseInt(swatch.slice(1),16):sky;
    pic.set([c>>16,(c>>8)&255,c&255],3*(y*n+x));
  }
  return png(n,n,pic);
}
writeFileSync(new URL("cat-180.png",target),catBadge(180));
const sizes=[16,32,48,64];
const header=Buffer.alloc(6+16*sizes.length);
header.writeUInt16LE(1,2);
header.writeUInt16LE(sizes.length,4);
let offset=header.length;
const badges=sizes.map((n,i)=>{
  const data=catBadge(n), base=6+16*i;
  header[base]=header[base+1]=n;
  header.writeUInt16LE(1,base+4);
  header.writeUInt16LE(24,base+6);
  header.writeUInt32LE(data.length,base+8);
  header.writeUInt32LE(offset,base+12);
  offset+=data.length;
  return data;
});
writeFileSync(new URL("../../favicon.ico",target),Buffer.concat([header,...badges]));
