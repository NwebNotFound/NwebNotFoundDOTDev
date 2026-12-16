// The only address space is this map. Paths never become URLs.
const encoder = new TextEncoder();
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
export const encode = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(""));
export const stateKey = "nwebos.volume.v1";

export function resolve(base, path = "") {
  const parts = [];
  for (const part of (path.startsWith("/") ? path : base + "/" + path).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return "/" + parts.join("/");
}
export const parent = path => resolve(path, "..");

export async function derive(password, salt) {
  const material = encoder.encode(password.normalize("NFKC").toLowerCase().replace(/\s/g, ""));
  const key = await crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt: decode(salt), iterations: 210000, hash: "SHA-256"
  }, key, 256);
  return encode(new Uint8Array(bits));
}

async function decrypt({ iv, data }, secret) {
  const key = await crypto.subtle.importKey("raw", decode(secret), "AES-GCM", false, ["decrypt"]);
  const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv) }, key, decode(data));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export class Drive extends EventTarget {
  #entries = new Map();
  #generation = 0;
  #keys = new Map();
  #read = new Set();

  constructor(chapter, storage) {
    super();
    this.chapter = chapter;
    this.storage = storage;
    this.temporary = !storage;
    this.#index();
  }

  #add(file) {
    const { path, modified, created = modified, kind = "text" } = file;
    const name = path.split("/").pop() || "/";
    const entry = Object.freeze({ ...file, name, created, kind, hidden: file.hidden ?? name.startsWith("."),
      directory: kind === "folder" || kind === "archive",
      size: file.size ?? encoder.encode(file.body || "").length });
    this.#entries.set(path, entry);
  }

  #index() {
    this.#entries.clear();
    for (const file of this.chapter.files) this.#add(file);
    for (const lock of this.chapter.locks) {
      this.#add({ ...lock.file, locked: true, size: decode(lock.data).length });
    }
  }

  get(path) { return this.#entries.get(path); }
  list(path, { all = false, recursive = false, query = "" } = {}) {
    const base = path === "/" ? "/" : path + "/";
    const needle = query.toLowerCase();
    return [...this.#entries.values()].filter(item => {
      if (!item.path.startsWith(base) || item.path === path) return false;
      const relative = item.path.slice(base.length);
      if (!recursive && relative.includes("/")) return false;
      if (!all) {
        for (let cursor = item.path; cursor !== path && cursor !== "/"; cursor = parent(cursor)) {
          if (this.get(cursor)?.hidden) return false;
        }
      }
      return !needle || [item.name, item.body, item.description].some(s => s?.toLowerCase().includes(needle));
    }).sort((a, b) => Number(b.directory) - Number(a.directory) || a.path.localeCompare(b.path, "en"));
  }

  async #open(lock, secret, generation) {
    const payload = await decrypt(lock, secret);
    if (generation !== this.#generation) return false;
    const { file } = lock;
    if (file.kind === "archive") {
      this.#add({ ...file, size: decode(lock.data).length });
      for (const member of payload) this.#add({ ...member, path: file.path + "/" + member.path });
    } else this.#add({ ...file, body: payload });
    this.#keys.set(file.path, secret);
    return true;
  }

  async restore() {
    let saved;
    try { saved = JSON.parse(this.storage?.getItem(stateKey) || "null"); }
    catch { return; }
    if (!saved) return;
    if (Array.isArray(saved.read)) this.#read = new Set(saved.read);
    // A changed archive or corrupt saved key must not hide the other evidence.
    await Promise.allSettled(this.chapter.locks.map(lock => {
      const key = saved.keys?.[lock.file.path];
      if (key) return this.#open(lock, key, this.#generation);
    }));
  }

  #save() {
    try {
      this.storage?.setItem(stateKey, JSON.stringify({ keys: Object.fromEntries(this.#keys), read: [...this.#read] }));
    } catch { this.temporary = true; }
  }

  read(id) { return this.#read.has(id); }
  markRead(id) { this.#read.add(id); this.#save(); }

  async unlock(path, password) {
    const lock = this.chapter.locks.find(l => l.file.path === path);
    if (!lock) return false;
    const generation = this.#generation;
    const key = await derive(password, lock.salt);
    try {
      if (!await this.#open(lock, key, generation)) return false;
    } catch (error) {
      if (error.name === "OperationError") return false;
      throw error;
    }
    this.#save();
    this.dispatchEvent(new Event("unlock"));
    return true;
  }

  reset() {
    this.#generation++;
    this.#keys.clear();
    this.#read.clear();
    this.#index();
    try { this.storage?.removeItem(stateKey); } catch { this.temporary = true; }
    this.dispatchEvent(new Event("reset"));
  }
}

let pending;
export function volume() {
  return pending ??= load().catch(error => { pending = null; throw error; });
}

async function load() {
  const response = await fetch("/design/volume/autumn.json" + new URL(import.meta.url).search);
  if (!response.ok) throw new Error("Cannot read volume");
  let storage;
  try { storage = window.localStorage; } catch { /* private browsing */ }
  const drive = new Drive(await response.json(), storage);
  await drive.restore();
  return drive;
}
