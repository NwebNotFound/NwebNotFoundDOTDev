// One SQLite-backed object per release, including private FLPs. Only the website
// Worker has this binding. The public route checks the current D1 publication state
// before every read. No SQL or object identifier is accepted from a visitor.
import { DurableObject } from "cloudflare:workers";
import { crc32, inspect, PART } from "../public/design/studio-format.js";
import { archivePlan, archiveStream } from "./studio-zip.js";

const BLOCK = 1024 * 1024;
const chunkBytes = (file, i) => Math.min(PART, file.bytes - i * PART);

export class StudioMedia extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS audio (
        chunk TEXT NOT NULL, block INTEGER NOT NULL, content BLOB NOT NULL,
        PRIMARY KEY (chunk, block)
      ) WITHOUT ROWID`);
    });
  }

  async append(body, file, part, mix, loop) {
    // Request size is bounded by the Worker before forwarding the stream.
    const chunk = await new Response(body).arrayBuffer();
    if (chunk.byteLength !== chunkBytes(file, part)) return { error: "invalid_size" };
    const head = part ? {} : inspect(chunk, file.bytes, file.ext);
    if (!head) return { error: "invalid_audio" };
    if (!part && loop && head.duration > 90) return { error: "loop_length" };
    if (!part && mix && (head.frames !== mix.frames || head.rate !== mix.rate)) return { error: "alignment" };
    const checksum = crc32(new Uint8Array(chunk), file.partial || 0);
    if ((part + 1) * PART >= file.bytes && checksum !== file.crc) return { error: "checksum" };
    // Competing uploads never mutate a chunk already referenced by the winning
    // metadata version. Each group of blocks is written or rolled back together.
    const key = crypto.randomUUID();
    this.ctx.storage.transactionSync(() => {
      for (let i = 0; i < chunk.byteLength; i += BLOCK) {
        this.sql.exec("INSERT INTO audio VALUES (?, ?, ?)", key, i / BLOCK, chunk.slice(i, i + BLOCK));
      }
    });
    return { key, head, checksum };
  }

  discard(key) {
    this.sql.exec("DELETE FROM audio WHERE chunk = ?", key);
  }

  async erase() {
    await this.ctx.storage.deleteAll();
  }

  verify(files) {
    return files.every(f => f.partial === f.crc && f.parts.every((key, index) =>
      this.sql.exec("SELECT sum(length(content)) AS bytes FROM audio WHERE chunk = ?", key).one().bytes === chunkBytes(f, index)));
  }

  async *#parts(file, from = 0, to = file.bytes - 1, previewBytes = 0) {
    // Read one block per pull, even for an entire multi-track ZIP.
    for (let at = from; at <= to;) {
      const part = Math.floor(at / PART), block = Math.floor((at % PART) / BLOCK);
      const { content } = this.sql.exec("SELECT content FROM audio WHERE chunk = ? AND block = ?", file.parts[part], block).one();
      const start = at % BLOCK, n = Math.min(content.byteLength - start, to + 1 - at);
      if (n <= 0) throw new Error("Missing audio block");
      const bytes = new Uint8Array(content, start, n);
      if (previewBytes && at < file.offset) {
        // Only patch the returned slice. A range may intersect part of either
        // little-endian length field, including a split across SQL blocks.
        for (const [pos, value] of [[4, previewBytes - 8], [file.offset - 4, previewBytes - file.offset]]) {
          for (let i = 0; i < 4; i++) {
            const index = pos + i - at;
            if (index >= 0 && index < n) bytes[index] = value >>> (i * 8);
          }
        }
      }
      yield bytes;
      at += n;
    }
  }

  async digests(item) {
    const hash = async pieces => {
      const digest = new crypto.DigestStream("SHA-256"), writer = digest.getWriter();
      for await (const piece of pieces) await writer.write(piece);
      await writer.close();
      return "sha256:" + new Uint8Array(await digest.digest).toHex();
    };
    const hashes = [];
    for (const f of item.files.slice(1)) hashes.push(await hash(this.#parts(f)));
    hashes.push(await hash(archiveStream(archivePlan(item), i => this.#parts(item.files[i]))));
    return hashes;
  }

  reconcile(files) {
    // Only called with a committed, complete manifest. This is safe to retry
    // after either an unacknowledged upload or an interrupted archive swap.
    if (!this.verify(files)) return false;
    const retain = new Set(files.flatMap(f => f.parts));
    this.ctx.storage.transactionSync(() => {
      for (const row of this.sql.exec("SELECT DISTINCT chunk FROM audio").toArray()) {
        if (!retain.has(row.chunk)) this.discard(row.chunk);
      }
    });
    return true;
  }

  async open(item, slot, from, to, previewBytes = 0) {
    const pieces = slot === "stems.zip" ? archiveStream(archivePlan(item), i => this.#parts(item.files[i])) :
      this.#parts(item.files[Number(slot)], from, to, previewBytes);
    const first = await pieces.next();
    // Fixed length preserves Safari seeking and native download progress across RPC.
    const stream = new FixedLengthStream(to - from + 1);
    const writer = stream.writable.getWriter();
    this.ctx.waitUntil((async () => {
      try {
        await writer.write(first.value);
        for await (const chunk of pieces) await writer.write(chunk);
        await writer.close();
      } catch (e) {
        // A seek or cancelled download interrupts the old stream.
        await writer.abort(e).catch(() => {});
      }
    })());
    return stream.readable;
  }
}
