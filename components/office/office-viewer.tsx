"use client";

import { useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/api/client";
import type { ViewerConfig } from "../../lib/api/office";
import { loadEditorApi } from "../editor/loading";
import { Overlay } from "../overlay";

let mounts = 0;

/** A full-screen, read-only preview of one Word file. */
export function OfficeViewer({
  title,
  load,
  onClose,
}: {
  title: string;
  load: () => Promise<ViewerConfig>;
  onClose: () => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<ViewerConfig | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    let cancelled = false;
    setError("");
    setReady(false);
    setViewer(null);
    loadRef
      .current()
      .then(async (value) => {
        await loadEditorApi(value.document_server_url);
        if (!cancelled) setViewer(value);
      })
      .catch((failure) => {
        if (!cancelled) setError(errorText(failure, "The preview could not be opened."));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    if (!viewer || !holder.current || !window.DocsAPI) return;
    let disposed = false;
    const mount = document.createElement("div");
    mount.id = `office-viewer-${++mounts}`;
    holder.current.replaceChildren(mount);
    const editor = new window.DocsAPI.DocEditor(mount.id, {
      ...viewer.config,
      width: "100%",
      height: "100%",
      events: {
        onDocumentReady: () => !disposed && setReady(true),
        onError: () => !disposed && setError("The document could not be displayed."),
      },
    });
    return () => {
      disposed = true;
      editor.destroyEditor?.();
    };
  }, [viewer]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  return (
    <Overlay className="office-backdrop">
      <section className="office-viewer" role="dialog" aria-modal="true" aria-label={`Preview of ${title}`}>
        <header className="office-viewer-head">
          <h2>{title}</h2>
          <div className="admin-row-actions">
            {viewer && (
              <a className="button secondary" href={viewer.download_url}>
                Download
              </a>
            )}
            <button type="button" className="secondary" onClick={onClose}>
              Close
            </button>
          </div>
        </header>
        <div className="office-viewer-body">
          {error ? (
            <div className="office-viewer-message" role="alert">
              <p>{error}</p>
              <button type="button" className="secondary" onClick={() => setAttempt((n) => n + 1)}>
                Try again
              </button>
            </div>
          ) : (
            !ready && <p className="office-viewer-message">Opening the preview…</p>
          )}
          <div ref={holder} className="office-viewer-frame" hidden={Boolean(error)} />
        </div>
      </section>
    </Overlay>
  );
}
