// Real SQLite Durable Object + D1. No network is allowed outside this fixture.
// GitHub's release metadata is simulated from the exact locally downloaded package.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, PART } from "../public/design/studio-format.js";
import { locationFor } from "../src/studio-archive.js";

const require = createRequire(import.meta.url);
let cli;
try { cli = require.resolve("wrangler"); }
catch {
  const modules = execSync("npm root -g", { encoding:"utf8" }).trim();
  cli = require.resolve(path.join(modules, "wrangler"));
}
const { Miniflare, convertV4MiniflareOptions = opts => opts } = createRequire(cli)("miniflare");
const { build } = createRequire(cli)("esbuild");
const root = fileURLToPath(new URL("../",import.meta.url));
const { outputFiles } = await build({
  write:false, bundle:true, format:"esm", external:["cloudflare:*"],
  stdin:{resolveDir:root, contents:`
    import {studioApi} from "./src/studio-api.js";
    import {StudioMedia as Storage} from "./src/studio-storage.js";
    export class StudioMedia extends Storage {
      countChunks() { return this.sql.exec("SELECT count(DISTINCT chunk) AS n FROM audio").one().n; }
    }
    export default {fetch: (req,env,ctx) => studioApi(req,env,ctx,new URL(req.url),
      async () => ({user:{id:"100000000000000001"}}))};
  `}
});
const id = "mix-archive", tag = id+"-v2", raw = "https://nwebnotfound.dev", admin = "/api/admin/studio";
let release = {}, outbound = 0;
const mf = new Miniflare(convertV4MiniflareOptions({
  modules:true, compatibilityDate:"2026-10-01", script:outputFiles[0].text,
  bindings:{ PIXELWAND_OWNER_DISCORD_ID:"100000000000000001" },
  d1Databases:["DB"], durableObjects: { STUDIO_AUDIO:{ className:"StudioMedia",useSQLite:true } },
  outboundService: async req => {
    outbound++;
    assert.equal(req.url,"https://api.github.com/repos/NwebNotFound/studio-files/releases/tags/"+tag);
    assert.equal(req.headers.has("cookie"), false);
    assert.equal(req.headers.has("authorization"), false);
    return Response.json(release);
  }
}));
const headers = {origin:raw, "content-type":"application/json"};
const call = (path, body, extra={}) => mf.dispatchFetch(raw+path, {
  method: !body ? "GET" : body instanceof Uint8Array ? "PUT" : "POST", redirect:"manual",
  headers:{...headers,...extra}, body:body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined
});
const check = async (res, code=200) => {
  const data = await res.json();
  assert.equal(res.status,code,JSON.stringify(data).slice(0,200));
  return data;
};
const base=admin+"/"+id, publicMedia="/api/studio/"+id+"/";
const audio = new Uint8Array(20 * 1024 ** 2 + 44);
const data = new DataView(audio.buffer), put = (n,str) => audio.set(new TextEncoder().encode(str),n);
put(0,"RIFF"); data.setUint32(4,audio.byteLength-8,true); put(8,"WAVEfmt "); data.setUint32(16,16,true);
data.setUint16(20,1,true); data.setUint16(22,2,true); data.setUint32(24,44100,true);
data.setUint32(28,176400,true); data.setUint16(32,4,true); data.setUint16(34,16,true);
put(36,"data"); data.setUint32(40,audio.byteLength-44,true);
for (let i=44; i<audio.length; i++) audio[i]=(i*73+Math.floor(i/300))&255;
const details = {id,kind:"track",title:"Archive fixture", bpm:120, key:"F", tags:[], terms:"Test only. No reuse."};
const file = {ext:"wav",duration:119,bytes:audio.length,crc:crc32(audio)};
const files = ["Mix","Drums","Bass"].map(name=>({...file,name}));
const summary = async()=>check(await call(admin));
const getPublic = async()=>check(await call("/api/studio"));
const alter = (version, action, attrs={})=>call(base,{version,action,...attrs});
try {
  const db = await mf.getD1Database("DB");
  const schema=readFileSync(path.join(root,"migrations/0026_studio.sql"),"utf8").replace(/^--.*$/gm,"");
  for (const statement of schema.split(";").filter(s=>s.trim())) await db.prepare(statement).run();
  const cap = (await summary()).quota;
  await db.prepare("INSERT INTO studio_items(id,kind,meta,files,bytes,updated_at) VALUES ('reserved','project','{}','[]',?,0)").bind(cap-1).run();
  assert.equal((await check(await call(admin,{...details,files}),413)).error,"storage_full");
  await db.prepare("DELETE FROM studio_items WHERE id='reserved'").run();
  let {version} = await check(await call(admin,{...details,files}),201);
  assert.equal((await alter(version,"check_archive",{tag})).status,400);
  for (let i=0;i<files.length;i++) {
    for(let n=0; n*PART<audio.length;n++) {
      const chunk=audio.slice(n*PART,(n+1)*PART);
      const h={"content-type":"application/octet-stream","If-Match":String(version)};
      const endpoint=base+"/"+i+"/"+n;
      if (!i && !n) {
        await db.prepare("CREATE TRIGGER pause_upload BEFORE UPDATE OF files ON studio_items BEGIN SELECT RAISE(FAIL, 'lost update'); END").run();
        assert.equal((await call(endpoint,chunk,h)).status,503);
        await db.prepare("DROP TRIGGER pause_upload").run();
      }
      if (!i && (n+1)*PART>=audio.length) {
        const corrupted=chunk.slice(); corrupted[1]^=1;
        assert.equal((await check(await call(endpoint,corrupted,h),400)).error,"checksum");
      }
      version=(await check(await call(endpoint,chunk,h))).version;
    }
  }
  const objectName=JSON.parse((await db.prepare("SELECT files FROM studio_items WHERE id=?").bind(id).first()).files)[0].object;
  const namespace=await mf.getDurableObjectNamespace("STUDIO_AUDIO");
  const count=async()=>namespace.get(namespace.idFromName(objectName)).countChunks();
  assert.equal(await count(),files.length*Math.ceil(audio.length/PART));
  assert.equal((await getPublic()).items.length,0);
  version=(await check(await alter(version,"publish",{...details,cleared:true}))).version;
  const item=(await getPublic()).items[0];
  for (const f of item.files) for(const key of ["parts","crc","partial","object","stores"]) assert(!Object.hasOwn(f,key));
  const stats=await summary();
  assert.equal(stats.used,3*audio.length);
  assert.equal((await alter(version,"check_archive",{tag:"other-v1"})).status,400);
  assert.equal((await alter(version,"check_archive",{tag:id+"-v1/../../outside"})).status,400);
  assert.equal(outbound,0);
  const assets = [];
  for (const slot of [1,2,"stems.zip"]) {
    const r=await call(publicMedia+slot+"?download");
    assert.equal(r.status,200);
    const name=slot==="stems.zip" ? id+"-Stems.zip" : item.files[slot].filename;
    const digest=createHash("sha256");
    let size=0;
    for await (const chunk of r.body) {digest.update(chunk);size+=chunk.length;}
    assert.equal(size,slot==="stems.zip"?item.zipBytes:audio.length);
    assets.push({name,size,state:"uploaded",browser_download_url:locationFor(tag,name),digest:"sha256:"+digest.digest("hex")});
  }
  release={tag_name:tag,published_at:"2026-12-01",draft:false,prerelease:false,assets};
  for(const field of ["draft","prerelease"]) {
    release[field]=true;
    assert.equal((await check(await alter(version,"check_archive",{tag}),400)).error,"release_mismatch");
    release[field]=false;
  }
  for(const [index,key,wrong] of [[0,"digest","sha256:"+"0".repeat(64)],[1,"size",22],[2,"digest","sha256:"+"a".repeat(64)],[0,"browser_download_url","https://example.invalid/x"]]) {
    const before=assets[index][key];
    assets[index][key]=wrong;
    assert.equal((await check(await alter(version,"check_archive",{tag}),400)).error,"release_mismatch");
    assets[index][key]=before;
  }
  const plan=await check(await alter(version,"check_archive",{tag}));
  assert.equal(plan.savings,2*(audio.length-PART));
  assert.equal((await alter(version,"archive",{tag,confirm:id})).status,400);
  assert.equal((await summary()).used,stats.used);
  // Fail only the final quota update after the preview swap has committed.
  await db.prepare("CREATE TRIGGER pause_archive BEFORE UPDATE OF bytes ON studio_items BEGIN SELECT RAISE(FAIL, 'test interruption'); END").run();
  assert.equal((await alter(version,"archive",{tag,confirm:id,backup:true})).status,503);
  await db.prepare("DROP TRIGGER pause_archive").run();
  const interrupted=await summary();
  assert.equal(interrupted.items[0].archive.pending,true);
  assert.equal(interrupted.used,stats.used);
  version=(await check(await alter(interrupted.items[0].version,"withdraw"))).version;
  assert.equal((await getPublic()).items.length,0);
  const done=await check(await alter(version,"archive",{tag,confirm:id,backup:true}));
  assert.equal(done.savings,plan.savings);
  assert.equal(await count(),2+Math.ceil(audio.length/PART));
  const list=await summary();
  assert.equal(list.used,stats.used-plan.savings);
  version=list.items[0].version;
  assert.equal(list.items[0].ready,true);
  release.draft=true;
  assert.equal((await alter(version,"publish",{...details,cleared:true})).status,400);
  release.draft=false;
  version=(await check(await alter(version,"publish",{...details,cleared:true}))).version;
  assert.deepEqual((await getPublic()).items[0].archive,{tag,seconds:20});
  const queries=outbound;
  for(let n=0;n<2;n++) assert.equal((await check(await call(publicMedia+"stems.zip?check"))).available,true);
  assert.equal(outbound,queries+1);
  const sample=await call(publicMedia+"1",null,{range:"bytes=0-2047"});
  assert.equal(sample.status,206);
  assert.deepEqual(new Uint8Array(await sample.arrayBuffer()),audio.subarray(0,2048));
  // A native media element may request the whole preview, or probe a partial WAV header.
  const bytes = 44 + 20 * 176400;
  const preview = await call(publicMedia+"1?preview");
  assert.equal(preview.status, 200);
  assert.equal(Number(preview.headers.get("content-length")), bytes);
  const clipped = new DataView(await preview.arrayBuffer());
  assert.equal(clipped.getUint32(4,true),bytes-8);
  assert.equal(clipped.getUint32(40,true),bytes-44);
  assert.ok(Buffer.from(clipped.buffer,44).equals(audio.subarray(44,bytes)));
  const probe = await call(publicMedia+"1?preview",null,{range:"bytes=6-41"});
  assert.equal(probe.headers.get("content-range"),"bytes 6-41/"+bytes);
  assert.deepEqual(new Uint8Array(await probe.arrayBuffer()),new Uint8Array(clipped.buffer,6,36));
  assert.equal((await call(publicMedia+"1?preview",null,{range:"bytes="+bytes+"-"})).status,416);
  for (const [i,slot] of ["1","2","stems.zip"].entries()) {
    const r=await call(publicMedia+slot+"?download");
    assert.equal(r.status,302);
    assert.equal(r.headers.get("location"),assets[i].browser_download_url);
  }
  version=(await check(await alter(version,"withdraw"))).version;
  assert.equal((await call(publicMedia+"1?download")).status,404);
  assert.equal((await alter(version,"publish",{...details,cleared:true,terms:"different"})).status,400);
  version=(await check(await alter(version,"publish",{...details,cleared:true}))).version;
  version=(await check(await alter(version,"withdraw"))).version;
  await check(await alter(version,"delete",{confirm:id}));
  assert.equal((await summary()).used,0);
  console.log("PASS Studio: 20 MiB WAV mix + two stems, quota, corrupted retry, SHA-256, GitHub match, preview retention, full download redirects, withdrawal and cleanup");
} finally { await mf.dispose(); }
