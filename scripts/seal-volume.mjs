#!/usr/bin/env node
// Pipe one private JSON record via stdin. Never put passwords in arguments.
import { fileURLToPath } from "node:url";
import { derive, encode, resolve } from "../public/design/volume/drive.js";

export async function seal({ file, password, payload }) {
  if (!password?.trim() || !file?.path?.startsWith("/") || resolve("/", file.path) !== file.path ||
      !["text", "archive"].includes(file.kind) || !file.modified ||
      Object.keys(file).some(key => !["path", "created", "modified", "kind", "hidden"].includes(key)) ||
      !(file.kind === "archive" ? Array.isArray(payload) : typeof payload === "string")) {
    throw new Error("Expected file metadata, password and matching payload");
  }
  if (file.kind === "archive") {
    const seen = new Set();
    for (const member of payload) {
      if (!member.path || resolve("/", member.path) !== "/" + member.path || seen.has(member.path)) {
        throw new Error("Archive paths must be unique and relative to the pack");
      }
      seen.add(member.path);
    }
  }
  const salt = encode(crypto.getRandomValues(new Uint8Array(16)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const secret = await derive(password, salt);
  const bytes = Uint8Array.from(atob(secret), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
    new TextEncoder().encode(JSON.stringify(payload)));
  return { file, salt, iv: encode(iv), data: encode(new Uint8Array(data)) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) input += chunk;
  console.log(JSON.stringify(await seal(JSON.parse(input)), null, 2));
}
