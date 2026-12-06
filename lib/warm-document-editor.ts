// Fetch versioned, public editor assets while a merge is being generated. The
// redirect supplies the installed ONLYOFFICE build, so upgrades need no new URL.
let warmup: Promise<void> | undefined;

export function warmDocumentEditor(): void {
  if (warmup) return;
  warmup = (async () => {
    const base = new URL(process.env.NEXT_PUBLIC_ONLYOFFICE_URL || "/onlyoffice/", window.location.href);
    if (base.origin !== window.location.origin) return;
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    const response = await fetch(new URL("web-apps/apps/api/documents/preload.html", base), {
      cache: "no-cache",
    });
    if (!response.ok) return;
    const resolved = new URL(response.url);
    const suffix = "web-apps/apps/api/documents/preload.html";
    if (resolved.origin !== base.origin || !resolved.pathname.startsWith(base.pathname) ||
        !resolved.pathname.endsWith(suffix)) return;
    const assetRoot = new URL(resolved.href.slice(0, -suffix.length));
    // Do not cache an unversioned URL: it can change when the server upgrades.
    if (assetRoot.pathname === base.pathname) return;
    await Promise.all([
      "sdkjs/word/sdk-all-min.js",
      "sdkjs/word/sdk-all.js",
      "sdkjs/common/libfont/engine/fonts.wasm",
    ].map(async (path) => {
      const asset = await fetch(new URL(path, assetRoot), { cache: "force-cache" });
      if (asset.ok) await asset.arrayBuffer();
    }));
  })().catch(() => {
    // Warmup is optional; the editor will request its own assets on open.
    warmup = undefined;
  });
}
