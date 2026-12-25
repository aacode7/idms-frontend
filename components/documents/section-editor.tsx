"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import { getDocument, type DocumentDetail } from "../../lib/api/documents";
import {
  editorConfig,
  listSections,
  lockRenewMs,
  lockSection,
  unlockOnExit,
  unlockSection,
  type EditorConfig,
  type Section,
} from "../../lib/api/sections";
import { closedReason, closedText, getProject } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { loadEditorApi } from "../editor/loading";
import { timeText } from "./doc-ui";

let mounts = 0;

/** Why the section opened read-only, from the lock answer. */
function lockReason(failure: unknown) {
  if (failure instanceof ApiError) {
    if (failure.status === 409) return failure.message || "Someone else is editing this section.";
    if (failure.status === 403 || failure.status === 422) return failure.message;
  }
  return errorText(failure, "The section could not be locked for editing.");
}

/**
 * One section in ONLYOFFICE (FRS 3.7). ONLYOFFICE saves to IDMS by itself;
 * this page takes the lock, renews it every 10 minutes and releases it on
 * close.
 */
export function SectionEditor({ documentId, sectionId }: { documentId: string; sectionId: string }) {
  const { mode } = useAuth();
  const holder = useRef<HTMLDivElement>(null);
  const [document, setDocument] = useState<DocumentDetail | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [config, setConfig] = useState<EditorConfig | null>(null);
  const [readOnlyReason, setReadOnlyReason] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [lockUntil, setLockUntil] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const locked = useRef(false);

  const section = sections.find((row) => row.id === sectionId) ?? null;
  const index = sections.findIndex((row) => row.id === sectionId);
  const back = `/documents/${documentId}`;

  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    (async () => {
      try {
        const doc = await getDocument(documentId);
        if (cancelled) return;
        setDocument(doc);
        if (doc.revision_id) listSections(doc.revision_id).then((rows) => !cancelled && setSections(rows)).catch(() => undefined);
        // A project that is not active opens read-only; say why.
        getProject(doc.project_id)
          .then((project) => {
            const reason = closedReason(project);
            if (!cancelled && reason) setReadOnlyReason(closedText(reason));
          })
          .catch(() => undefined);
        if (doc.can_edit_content) {
          try {
            const lock = await lockSection(sectionId);
            locked.current = true;
            setLockUntil(lock.expires_at);
          } catch (failure) {
            setReadOnlyReason(lockReason(failure));
          }
        }
        const value = await editorConfig(sectionId);
        await loadEditorApi(value.document_server_url);
        if (!cancelled) setConfig(value);
      } catch (failure) {
        if (!cancelled) setError(errorText(failure, "The section could not be opened."));
      }
    })();
    return () => {
      cancelled = true;
      if (locked.current) {
        locked.current = false;
        void unlockOnExit(sectionId);
      }
    };
  }, [mode, documentId, sectionId]);

  // Keep the lock while the editor is open.
  useEffect(() => {
    if (!config?.editing) return;
    const timer = window.setInterval(() => {
      lockSection(sectionId)
        .then((lock) => setLockUntil(lock.expires_at))
        .catch((failure) => setReadOnlyReason(`${lockReason(failure)} Your last autosave is kept; reopen the section to go on.`));
    }, lockRenewMs);
    return () => window.clearInterval(timer);
  }, [config, sectionId]);

  // Closing the tab releases the lock too.
  useEffect(() => {
    const leave = () => {
      if (locked.current) void unlockOnExit(sectionId);
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [sectionId]);

  useEffect(() => {
    if (!config || !holder.current || !window.DocsAPI) return;
    let disposed = false;
    const mount = window.document.createElement("div");
    mount.id = `section-editor-${++mounts}`;
    holder.current.replaceChildren(mount);
    const editor = new window.DocsAPI.DocEditor(mount.id, {
      ...config.config,
      width: "100%",
      height: "100%",
      events: {
        onDocumentReady: () => !disposed && setReady(true),
        onError: () => !disposed && setError("ONLYOFFICE could not open this section."),
      },
    });
    return () => {
      disposed = true;
      editor.destroyEditor?.();
    };
  }, [config]);

  const close = useCallback(
    async (href: string) => {
      setClosing(true);
      if (locked.current) {
        locked.current = false;
        await unlockSection(sectionId).catch(() => undefined);
      }
      window.location.assign(href);
    },
    [sectionId],
  );

  const neighbour = (offset: number) => sections[index + offset];

  return (
    <main className="sec-editor">
      <header className="sec-editor-head">
        <button type="button" className="secondary" disabled={closing} onClick={() => void close(back)}>
          ← {closing ? "Closing…" : "Done"}
        </button>
        <div className="sec-editor-title">
          <small>
            {document ? `${document.name} · Rev ${document.revision}` : "Loading…"}
          </small>
          <strong>
            {section?.number ? `${section.number} ` : ""}
            {section?.title ?? "Section"}
          </strong>
        </div>
        <span className={`sec-editor-mode${config?.editing ? " sec-editor-mode-edit" : ""}`}>
          {!config ? "Opening…" : config.editing ? `Editing · saved automatically${lockUntil ? ` · locked until ${timeText(lockUntil)}` : ""}` : "Read only"}
        </span>
        <nav className="admin-row-actions" aria-label="Other sections">
          {neighbour(-1) && (
            <button type="button" className="secondary" disabled={closing} onClick={() => void close(`${back}/sections/${neighbour(-1).id}`)}>
              ↑ Previous
            </button>
          )}
          {neighbour(1) && (
            <button type="button" className="secondary" disabled={closing} onClick={() => void close(`${back}/sections/${neighbour(1).id}`)}>
              Next ↓
            </button>
          )}
        </nav>
      </header>
      {readOnlyReason && (
        <p className="admin-notice sec-editor-note" role="status">
          {readOnlyReason}
        </p>
      )}
      <div className="sec-editor-body">
        {error ? (
          <div className="office-viewer-message" role="alert">
            <p>{error}</p>
            <a className="button secondary" href={back}>
              Back to the document
            </a>
          </div>
        ) : (
          !ready && <p className="office-viewer-message">Opening the section…</p>
        )}
        <div ref={holder} className="office-viewer-frame" hidden={Boolean(error)} />
      </div>
    </main>
  );
}
