// The Studio publishing brief defines a public, same-origin asset index.
// The absence of that optional bundle is the normal empty state.
export async function studioCatalog(assets, origin) {
  const empty = { loops: [], unavailable: false };
  if (!assets) return empty;
  try {
    const response = await assets.fetch(new Request(new URL("/studio/index.json", origin)));
    if (response.status === 404) return empty;
    if (!response.ok) throw new Error("Studio index unavailable");
    const index = await response.json();
    if (index?.v !== 1 || !Array.isArray(index.items)) throw new Error("Invalid Studio index");

    const loops = new Map();
    for (const item of index.items) {
      if (item?.type !== "loop") continue;
      const { id, title, bpm, key, tags } = item;
      if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,79}$/.test(id) ||
          typeof title !== "string" || !title.trim() || loops.has(id)) continue;
      loops.set(id, {
        id,
        title,
        bpm: Number.isFinite(bpm) && bpm > 0 ? bpm : 0,
        key: typeof key === "string" ? key : "",
        tags: Array.isArray(tags) ? [...new Set(tags.filter((tag) => typeof tag === "string" && tag))] : [],
      });
    }
    return { loops: [...loops.values()], unavailable: false };
  } catch {
    return { loops: [], unavailable: true };
  }
}
