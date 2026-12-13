// Real loopback D1 and SQLite Durable Objects. No credentials or media leave this local Wrangler process.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PART, crc32 } from "../public/design/studio-format.js";
import { QUOTA, byteRange } from "../src/studio-api.js";
const [base,cookie,other] = process.argv.slice(2);
assert.equal(new URL(base).hostname, "127.0.0.1");
assert.equal(new URL(base).protocol, "http:");
assert(cookie && other);
const site = "https://nwebnotfound.dev";
const id = "qa-" + randomUUID();
const path = base + "/api/admin/studio";
for (const route of ["/admin/studio","/de/admin/studio","/en/admin/studio","/en/blog/admin"]) {
  const guest = await fetch(base + route, { headers: { "x-nnf-test-host":"nwebnotfound.dev", host:"mc.nwebnotfound.dev" }, redirect:"manual" });
  assert.equal(guest.status,302);
  const target = new URL(guest.headers.get("Location"),site);
  assert.equal(target.pathname,"/auth/discord/login");
  assert.equal(target.searchParams.get("next"),site + route);
}
const call = (suffix, body, headers = {}, who = cookie) => fetch(path+suffix, {
  method: !body ? "GET" : body instanceof Uint8Array ? "PUT" : "POST", redirect:"manual",
  headers: { "x-nnf-test-host": "nwebnotfound.dev", "host":"mc.nwebnotfound.dev", cookie:who, origin:site,
    "content-type":body instanceof Uint8Array ? "application/octet-stream" : "application/json", ...headers },
  body: !body ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body),
});
const capacity = await (await call("")).json();
assert.equal(capacity.quota, QUOTA);
assert.equal(QUOTA, 4 * 1024 ** 3);
assert.deepEqual(byteRange("bytes=-12", 100), [88,99]);
assert.equal(byteRange("bytes=99-30",100),null);
const sample = new Uint8Array(20 * 1048576 + 17);
for (let i=0; i<sample.length; i++) sample[i] = (i*37 + (i>>16)) % 256;
sample.set(new TextEncoder().encode("FLhd"));
const body = {id, kind:"project", title:"Private archive test", tags:[],
  files:[{ bytes:sample.length, ext:"flp", name:"Project", crc:crc32(sample) }]};
assert.equal((await call("",body,{},other)).status,404);
assert.equal((await call("",body,{ origin:"https://other.invalid" })).status,403);
const created = await call("",body);
assert.equal(created.status,201,await created.clone().text());
let {version} = await created.json();
const originalVersion=version;
for(let i=0; i*PART<sample.length; i++) {
  const part=sample.subarray(i*PART,(i+1)*PART);
  const piece = await call("/"+id+"/0/"+i,part,{ "If-Match":String(version) });
  assert.equal(piece.status,200,await piece.clone().text());
  if (!i) {
    const repeat = await call("/"+id+"/0/0",part,{ "If-Match":String(version) });
    assert.equal(repeat.status,409);
    assert.equal((await call("/"+id+"/0")).status,404);
    const resumed=(await (await call("")).json()).items.find(t=>t.id===id);
    assert(!resumed.ready && resumed.files[0].received===1);
    version = resumed.version;
  } else version=(await piece.json()).version;
}
const file="/"+id+"/0";
const middle=await call(file,null,{range:`bytes=${PART-4}-${PART+4}`});
assert.equal(middle.status,206);
assert.deepEqual(new Uint8Array(await middle.arrayBuffer()),sample.subarray(PART-4,PART+5));
const got=await call(file);
assert.equal(got.status,200);
assert.equal(crc32(new Uint8Array(await got.arrayBuffer())),body.files[0].crc);
assert.equal((await call("/"+id,{action:"delete",confirm:id,version})).status,200);
assert.equal((await call(file)).status,404);
// A stale tab can't delete or publish a replacement which reuses the link.
const replacement=await (await call("",body)).json();
assert.notEqual(replacement.version,originalVersion);
assert.equal((await call("/"+id,{action:"delete",confirm:id,version:originalVersion})).status,409);
assert.equal((await call("/"+id,{action:"delete",confirm:id,version:replacement.version})).status,200);
console.log("PASS Studio 20 MiB archive: free capacity, ownership, restart, duplicate chunk, cross-chunk range, exact checksum and cleanup");
