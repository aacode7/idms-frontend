"use client";

import { useEffect, useRef } from "react";
import type { ViewerConfig } from "../../lib/api/office";
import { loadEditorApi } from "../editor/loading";

let mounts = 0;

/** ONLYOFFICE takes the focus when it has loaded, and the browser then scrolls to it. The page stays where the reader has it. */
function holdScroll() {
  let top = window.scrollY;
  let taken = 0;
  // The window loses the focus at the moment the editor takes it.
  const onBlur = () => (taken = Date.now());
  const byReader = () => (taken = 0);
  const onScroll = () => {
    if (Date.now() - taken > 800) top = window.scrollY;
    else window.scrollTo({ top, behavior: "instant" });
  };
  window.addEventListener("blur", onBlur);
  window.addEventListener("wheel", byReader, { passive: true });
  window.addEventListener("touchmove", byReader, { passive: true });
  window.addEventListener("scroll", onScroll);
  return () => {
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("wheel", byReader);
    window.removeEventListener("touchmove", byReader);
    window.removeEventListener("scroll", onScroll);
  };
}

/** One ONLYOFFICE window that fills its parent. Give it another `key` to show another file. */
export function OfficeFrame({
  viewer,
  onReady,
  onChanged,
  onFailed,
}: {
  viewer: Pick<ViewerConfig, "config" | "document_server_url">;
  onReady: () => void;
  /** Someone typed: ONLYOFFICE has something to save. */
  onChanged?: () => void;
  onFailed: () => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const events = useRef({ onReady, onChanged, onFailed });
  events.current = { onReady, onChanged, onFailed };

  useEffect(() => {
    let disposed = false;
    let editor: { destroyEditor?: () => void } | undefined;
    const release = holdScroll();
    let timer = 0;
    Promise.resolve()
      .then(() => loadEditorApi(viewer.document_server_url))
      .then(() => {
        if (disposed || !holder.current || !window.DocsAPI) return;
        const mount = document.createElement("div");
        mount.id = `office-frame-${++mounts}`;
        holder.current.replaceChildren(mount);
        editor = new window.DocsAPI.DocEditor(mount.id, {
          ...viewer.config,
          width: "100%",
          height: "100%",
          events: {
            onDocumentReady: () => {
              if (disposed) return;
              timer = window.setTimeout(release, 1500);
              events.current.onReady();
            },
            onDocumentStateChange: (event: { data?: boolean }) => !disposed && event?.data && events.current.onChanged?.(),
            onError: () => !disposed && events.current.onFailed(),
          },
        });
      })
      .catch(() => !disposed && events.current.onFailed());
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      release();
      editor?.destroyEditor?.();
    };
  }, [viewer]);

  return <div ref={holder} className="office-viewer-frame" />;
}
