// Loaded by NwebOS only when the Worker renders an enabled Pixelwand section.
(() => {
  const stamp = new URL(document.currentScript.src).search;
  Promise.all([
    import("/design/nwebos-pixelwand.js" + stamp),
    import("/design/nwebos-pixelwand-source.js" + stamp),
    import("/design/nwebos-pixelwand-controls.js" + stamp),
  ]).then(([{ mountPixelwand }, { pixelwandSource }, controls]) => {
    const cleanups = new WeakMap();
    NwebOS.register("soon", {
      mount(content, { lang, store, keyboardLaunch }) {
        const root = document.createElement("div");
        root.className = "pw pw-app";
        content.append(root);
        cleanups.set(content, mountPixelwand(root, { lang, store, keyboardLaunch, controls, source: pixelwandSource() }));
      },
      unmount(content) {
        cleanups.get(content)?.();
        cleanups.delete(content);
      },
    });
  }).catch(() => {
    NwebOS.register("soon", {
      mount(content, { lang }) {
        const retry = document.createElement("a");
        retry.href = lang === "en" ? "/en/pixelwand" : "/de/pixelwand";
        retry.textContent = lang === "en" ? "Could not load Pixel wall. Reload the app." : "Die Pixelwand lädt nicht. App neu laden.";
        content.append(retry);
      },
    });
  });
})();
