// Share the SDK download across section handoffs, but allow a failed download
// to be retried. A preload fetches bytes without constructing an editor.
const apiLoads = new Map<string, Promise<void>>();
const apiPath = (base: string) => `${base.replace(/\/$/, "")}/web-apps/apps/api/documents/api.js`;

export function preloadEditorApi(base: string) {
  const url = new URL(apiPath(base), window.location.href);
  if (!['http:', 'https:'].includes(url.protocol)) return;
  if (Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"]')).some(link => link.href === url.href)) return;
  const link = document.createElement('link');
  link.rel = 'preload'; link.as = 'script'; link.href = url.href;
  document.head.appendChild(link);
}

export function loadEditorApi(base: string) {
  const url = apiPath(base);
  const existing = apiLoads.get(url);
  if (existing) return existing;
  const promise = new Promise<void>((resolve, reject) => {
    const current = Array.from(document.scripts).find(script => script.getAttribute('src') === url);
    if (current?.dataset.loaded === 'true' && window.DocsAPI?.DocEditor) { resolve(); return; }
    const script = current ?? document.createElement('script');
    const fail = () => {
      script.remove(); apiLoads.delete(url);
      reject(new Error('ONLYOFFICE API could not be loaded. Retry opening the editor.'));
    };
    script.async = true; script.src = url;
    script.onload = () => {
      if (!window.DocsAPI?.DocEditor) { fail(); return; }
      script.dataset.loaded = 'true'; resolve();
    };
    script.onerror = fail;
    if (!current) document.head.appendChild(script);
  });
  apiLoads.set(url, promise);
  return promise;
}

export function requestEditorTools(root: HTMLElement | null, sessionId: string) {
  if (!root || !sessionId) return;
  const message = {type: 'idms-tools-status-request', sessionId};
  function visit(parent: HTMLElement | Document, depth: number) {
    for (const frame of Array.from(parent.querySelectorAll('iframe'))) {
      frame.contentWindow?.postMessage(message, window.location.origin);
      if (depth >= 4) continue;
      try { if (frame.contentDocument) visit(frame.contentDocument, depth + 1); }
      catch { /* A cross-origin editor continues using its normal ready event. */ }
    }
  }
  visit(root, 0);
}
