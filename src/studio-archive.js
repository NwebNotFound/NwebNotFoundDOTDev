// Optional external delivery. Only the owner's versioned, public studio-files
// releases can be attached. Neither client-supplied URLs nor tokens are used.
import { PART } from "../public/design/studio-format.js";
import { archivePlan } from "./studio-zip.js";

const repository = "NwebNotFound/studio-files";
const prefix = "https://github.com/" + repository + "/releases/download/";
export const locationFor = (tag, name) => prefix + tag + "/" + name;
export const validTag = (id, tag) => typeof tag === "string" && tag.startsWith(id + "-v") &&
  /^[1-9]\d{0,5}$/.test(tag.slice(id.length + 2));
export const previewSeconds = 20;

export function planArchive(item, tag) {
  if (item.kind !== "track" || item.state !== "live" || item.files.length < 2 ||
      item.meta.archive || !validTag(item.id, tag)) return null;
  const files = item.files.map((file, index) => {
    if (!index) return file;
    const length = file.offset + Math.min(file.frames, previewSeconds * file.rate) * file.frame;
    const parts = file.parts.slice(0, Math.ceil(length / PART));
    return { ...file, parts, kept: Math.min(file.bytes, parts.length * PART) };
  });
  const retained = files.reduce((a,f) => a + (f.kept ?? f.bytes), 0);
  return { files, retained, savings: item.bytes - retained };
}

export function matchAssets(release, item, tag, hashes) {
  if (!validTag(item.id, tag) || !release || release.draft !== false || release.prerelease !== false ||
      !release.published_at || release.tag_name !== tag || !Array.isArray(release.assets)) return false;
  const required = item.files.slice(1).map(f => [f.filename, f.bytes]);
  required.push([item.id + "-Stems.zip", archivePlan(item).bytes]);
  return required.every(([name, bytes], index) => {
    const file = release.assets.find(f => f.name === name);
    return file && file.state === "uploaded" && file.size === bytes &&
      file.browser_download_url === locationFor(tag, name) &&
      /^sha256:[a-f0-9]{64}$/.test(file.digest) && (!hashes || file.digest === hashes[index]);
  });
}

export async function verifyRelease(item, tag, object, request = fetch) {
  if (!validTag(item.id, tag)) return false;
  const response = await request("https://api.github.com/repos/" + repository + "/releases/tags/" + tag, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "NwebNotFound-Studio" },
    redirect: "manual", signal: AbortSignal.timeout(10000)
  });
  if (!response.ok || Number(response.headers.get("Content-Length")) > 512000) return false;
  const release = await response.json();
  if (!matchAssets(release, item, tag)) return false;
  // Hash both the individual WAVs and the exact ZIP (including terms) using the
  // original stored streams. An equal filename or byte count alone is insufficient.
  const hashes = item.meta.archive?.hashes ?? await object.digests(item);
  return Array.isArray(hashes) && matchAssets(release, item, tag, hashes) ? hashes : false;
}
