"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Script from "next/script";
import {
  CommentsSide,
  CommentsToggle,
  useDocumentReview,
} from "../../../../../../../components/comments/document-side";
import { useAuth } from "../../../../../../../lib/auth/session";
import { BackLink } from "../../../../../../../components/back-link";

const api =
  process.env.NEXT_PUBLIC_IDMS_API_URL ?? "http://localhost:8000/api/v1";

type ViewerConfig = {
  documentServerUrl: string;
  document: { title: string };
  editorConfig: { mode: "view" };
  version_number: number;
  token?: string;
};

export default function VersionViewPage() {
  const { documentId, versionId } = useParams<{
    documentId: string;
    versionId: string;
  }>();
  const query = useSearchParams();
  const requestedReturnTo = query.get("returnTo");
  const returnTo =
    requestedReturnTo?.startsWith("/") && !requestedReturnTo.startsWith("//")
      ? requestedReturnTo
      : `/documents/${documentId}/versions`;
  const holder = useRef<HTMLDivElement>(null);
  const [config, setConfig] = useState<ViewerConfig | null>(null);
  const [apiReady, setApiReady] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { user } = useAuth();
  // Reading the document counts as the Reviewer / Approver opening it.
  const review = useDocumentReview(documentId, { markOpen: true });
  const [sideChoice, setSideChoice] = useState<boolean | null>(null);
  const [unresolved, setUnresolved] = useState<number | null>(null);
  const reviewing =
    review !== null &&
    (review.workflow.stage === "review" || review.workflow.stage === "approval") &&
    review.workflow.assignee_id === user?.id;
  const sideOpen = review !== null && (sideChoice ?? reviewing);

  useEffect(() => {
    const controller = new AbortController();
    setConfig(null);
    setReady(false);
    setError("");
    fetch(`${api}/versions/${versionId}/viewer-session`, {
      method: "POST",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Could not open this document version.");
        const result: ViewerConfig = await response.json();
        if (!controller.signal.aborted) setConfig(result);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Could not open this document version. Please retry.");
      });
    return () => controller.abort();
  }, [versionId, attempt]);

  useEffect(() => {
    if (!config || !apiReady || !window.DocsAPI || !holder.current) return;
    let disposed = false;
    const mount = document.createElement("div");
    mount.id = "onlyoffice-version-viewer";
    holder.current.replaceChildren(mount);
    const editor = new window.DocsAPI.DocEditor(mount.id, {
      ...config,
      width: "100%",
      height: "100%",
      events: {
        onDocumentReady: () => {
          if (!disposed) setReady(true);
        },
        onError: () => {
          if (!disposed)
            setError("The document could not be displayed. Please retry.");
        },
      },
    });
    return () => {
      disposed = true;
      editor.destroyEditor?.();
    };
  }, [config, apiReady]);

  return (
    <main className="editor-shell">
      <header className="editor-page-header">
        <BackLink href={returnTo}>
          {returnTo.startsWith("/document-merges/")
            ? "Document merge"
            : /^\/documents\/[^/?#]+$/.test(returnTo)
              ? "Document"
              : "Version history"}
        </BackLink>
        <div className="editor-controls">
          <CommentsToggle
            review={review}
            open={sideOpen}
            unresolved={unresolved}
            onToggle={() => setSideChoice(!sideOpen)}
          />
          <span className="editor-summary">
            {config
              ? `Version ${config.version_number} · ${config.document.title}`
              : "Document view"}
          </span>
          <a
            className="button secondary"
            href={`/api/v1/documents/${documentId}/versions/${versionId}/download-clean`}
          >
            Download clean DOCX
          </a>
        </div>
      </header>
      <p className="editor-info" role="status">
        Read-only · Clean document
      </p>
      {error && (
        <div className="feedback error" role="alert">
          {error}{" "}
          <button
            type="button"
            onClick={() => {
              if (config && !apiReady) window.location.reload();
              else setAttempt((value) => value + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}
      <div className="wf-doc-row">
        <section className="editor-frame" aria-label="Read-only document">
          <div ref={holder} style={{ height: "100%" }} />
          {!ready && !error && (
            <div className="editor-loading">Loading clean document…</div>
          )}
        </section>
        {sideOpen && review && (
          <CommentsSide
            review={review}
            versionId={versionId}
            onClose={() => setSideChoice(false)}
            onCountsChanged={setUnresolved}
          />
        )}
      </div>
      {config && (
        <Script
          src={`${config.documentServerUrl.replace(/\/$/, "")}/web-apps/apps/api/documents/api.js`}
          onReady={() => setApiReady(true)}
          onError={() =>
            setError("The document viewer could not load. Please retry.")
          }
        />
      )}
    </main>
  );
}
