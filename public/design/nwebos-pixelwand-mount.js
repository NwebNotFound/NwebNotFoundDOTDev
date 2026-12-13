// Loaded by NwebOS only when the Worker renders an enabled Pixelwand section.
(() => {
  const stamp = new URL(document.currentScript.src).search;
  Promise.all([
    import("/design/nwebos-pixelwand.js" + stamp),
    import("/design/nwebos-pixelwand-source.js" + stamp),
  ]).then(([{ mountPixelwand }, { pixelwandSource }]) => {
    const cleanups = new WeakMap();
    NwebOS.register("soon", {
      mount(content, { lang }) {
        const root = document.createElement("div");
        root.className = "pw";
        content.append(root);
        cleanups.set(content, mountPixelwand(root, { lang, source: pixelwandSource() }));
      },
      unmount(content) {
        cleanups.get(content)?.();
        cleanups.delete(content);
      },
    });
  });
})();
