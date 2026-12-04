// Installed by Playwright only, on the real local NwebOS placeholder window.
const style = document.createElement("link");
style.rel = "stylesheet";
style.href = "/design/nwebos-pixelwand.css";
document.head.append(style);

import("/design/nwebos-pixelwand.js").then(({ mountPixelwand }) => {
  const endpoint = "/__pixelwand_fixture__/";
  const cleanups = new WeakMap();
  NwebOS.register("soon", {
    mount(content, { lang }) {
      const root = document.createElement("div");
      root.className = "pw";
      content.append(root);
      let dispose, poll, view;
      const lifetime = new AbortController();
      const source = {
        async load(signal) {
          const response = await fetch(endpoint + "snapshot", { signal });
          if (!response.ok) throw new Error("Snapshot failed");
          view = await response.json();
          return view;
        },
        async place(pixel, signal) {
          const response = await fetch(endpoint + "place", {
            method: "POST", signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...pixel, requestId: crypto.randomUUID(), turnstile: sessionStorage.getItem("pixelwand-fixture-token") }),
          });
          if (!response.ok && response.status !== 429) throw new Error("Placement failed");
          const result = await response.json();
          return { ...result, placed: result.status === "placed" || result.status === "replayed" };
        },
      };
      function mount() {
        dispose?.();
        view = null;
        dispose = mountPixelwand(root, { lang, source, preview: true });
      }
      async function checkGeneration() {
        const { signal } = lifetime;
        try {
          if (view && sessionStorage.getItem("pixelwand-fixture-watch") === "1") {
            const query = new URLSearchParams({ generation: view.generation, after: view.cursor });
            const response = await fetch(endpoint + "diff?" + query, { signal });
            if (response.status === 409 && !signal.aborted) mount();
          }
        } catch {
          // A temporary test transport failure must not block a later generation check.
        } finally {
          if (!signal.aborted) poll = setTimeout(checkGeneration, 350);
        }
      }
      mount();
      poll = setTimeout(checkGeneration, 350);
      cleanups.set(content, () => {
        lifetime.abort();
        clearTimeout(poll);
        dispose();
      });
    },
    unmount(content) {
      cleanups.get(content)?.();
      cleanups.delete(content);
    },
  });
});
