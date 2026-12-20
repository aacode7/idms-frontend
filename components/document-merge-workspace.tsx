"use client";

import { useUploadGuard } from "../lib/use-upload-guard";

import { useEffect, useRef, useState } from "react";
import { ActivityProgress } from "./activity-progress";
import { BackLink } from "./back-link";
import { DocumentFileIcon } from "./document-file-icon";
import { DashboardIcon } from "./dashboard-icon";
import {
  createDocumentMerge,
  documentMergeDownloadUrl,
  getDocumentMerge,
  mergeStageLabel,
  startDocumentMerge,
} from "../lib/api/document-merges";
import { createUploadIntent, uploadDocx } from "../lib/api/projects";
import { fileSha256 } from "../lib/file-checksum";
import type { DocumentMerge } from "../types/document-merges";
import { AppBar } from "./app-bar";
import { useAuth } from "../lib/auth/session";

// Progress follows completed worker phases, rather than elapsed time.
function mergePercentage(merge: DocumentMerge) {
  if (merge.status === "completed") return 100;
  return (
    {
      queued: 0,
      parsing: 0,
      merging: 25,
      refreshing_toc: 50,
      persisting: 75,
    } as Record<string, number>
  )[merge.stage];
}

export function DocumentMergeWorkspace({
  initialMergeId,
}: {
  initialMergeId?: string;
}) {
  // Reviewers and Approvers cannot merge (FRS 5); their earlier merges stay view-only.
  const canMerge = useAuth().can("merges.create");
  const [mergeId, setMergeId] = useState(initialMergeId ?? "");
  const [name, setName] = useState("");
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [merge, setMerge] = useState<DocumentMerge | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [coverLogos, setCoverLogos] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const uploadLock = useRef(false);
  const startLock = useRef(false);
  useUploadGuard(uploading);
  useEffect(() => {
    if (!mergeId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const value = await getDocumentMerge(mergeId);
        if (cancelled) return;
        setMerge(value);
        setOrder((current) =>
          current.length
            ? current
            : value.inputs
                .filter((i) => i.status === "uploaded")
                .map((i) => i.version_id),
        );
        setError("");
        if (value.status === "queued" || value.status === "running")
          timer = setTimeout(load, 2000);
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "The merge could not be loaded.",
          );
          timer = setTimeout(load, 5000);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mergeId, busy]);

  async function upload(file: File | undefined) {
    if (!file || uploadLock.current) return;
    if (!file.name.toLowerCase().endsWith(".docx") || file.size === 0) {
      setError("Choose a non-empty DOCX file.");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setError("Choose a DOCX file smaller than 25 MB.");
      return;
    }
    uploadLock.current = true;
    setUploading(true);
    setError("");
    setUploadMessage(`Uploading ${file.name}…`);
    let activeMergeId = mergeId;
    try {
      if (!activeMergeId) {
        const created = await createDocumentMerge(
          name.trim() ||
            `Merged - ${file.name.replace(/\.docx$/i, "")}`.slice(0, 150),
        );
        activeMergeId = created.id;
        setMerge(created);
        setName(created.name);
        setMergeId(created.id);
        window.history.replaceState(
          window.history.state,
          "",
          `/document-merges/${created.id}`,
        );
      }
      const checksum = await fileSha256(file);
      const intent = await createUploadIntent(
        activeMergeId,
        file,
        checksum,
        "source",
      );
      const document = await uploadDocx(file, intent);
      setOrder((current) =>
        [...new Set([...current, document.version_id])].slice(0, 2),
      );
      setMerge(await getDocumentMerge(activeMergeId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed. Please retry.");
    } finally {
      uploadLock.current = false;
      setUploading(false);
      setUploadMessage("");
      if (activeMergeId)
        getDocumentMerge(activeMergeId)
          .then(setMerge)
          .catch(() => undefined);
    }
  }

  async function start() {
    if (startLock.current || order.length !== 2) return;
    startLock.current = true;
    setBusy(true);
    setError("");
    try {
      setMerge(await startDocumentMerge(mergeId, order, coverLogos));
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "The merge could not be started.",
      );
    } finally {
      startLock.current = false;
      setBusy(false);
    }
  }
  const ready = merge?.status === "completed";
  const percentage = merge ? mergePercentage(merge) : undefined;
  const processing = merge?.status === "queued" || merge?.status === "running";
  const inputs = order
    .map((id) => merge?.inputs.find((i) => i.version_id === id))
    .filter((i) => i !== undefined);
  const viewUrl =
    merge?.document_id && merge?.version_id
      ? `/documents/${merge.document_id}/versions/${merge.version_id}/view?returnTo=${encodeURIComponent(`/document-merges/${mergeId}`)}`
      : "";

  return (
    <main className="dashboard-shell document-merge-shell two-document-studio">
      <AppBar />
      <div className="document-merge-nav">
        <BackLink href="/dashboard">Your document studio</BackLink>
        {mergeId && canMerge && <a href="/document-merges/new">New merge</a>}
      </div>
      <header className="two-document-heading">
        <span className="two-document-icon">
          <DashboardIcon name="merge" />
        </span>
        <div>
          <h1>Merge two documents</h1>
          <p>
            Add two complete DOCX documents in the order you want them merged.
            Each existing TOC stays in place and updates using its original
            scope and the final page locations.
          </p>
        </div>
      </header>
      {!canMerge && !ready && (
        <section className="dashboard-card document-merge-card">
          <p className="home-note home-note-info" role="note">
            {mergeId
              ? "This merge is view-only for you. Merging documents is available to Admins, Project Managers and Editors."
              : "Merging documents is available to Admins, Project Managers and Editors. Ask one of them if you need a merged document."}
          </p>
          <div className="document-merge-actions">
            <a className="two-document-cancel" href="/dashboard">
              Back to dashboard
            </a>
          </div>
        </section>
      )}
      {(canMerge || ready) && (
      <section
        className="dashboard-card document-merge-card"
        aria-busy={uploading || busy || processing}
      >
        <div className="two-document-name">
          <label htmlFor="merge-name">
            Merged document name
            {!mergeId && <span>Optional · defaults to the first filename</span>}
          </label>
          <input
            id="merge-name"
            value={merge?.name ?? name}
            onChange={(e) => setName(e.target.value)}
            maxLength={150}
            placeholder="e.g. Combined system design"
            disabled={!!mergeId || uploading || busy}
          />
        </div>
        {merge?.inputs
          .filter((input) => input.status !== "uploaded")
          .map((input) => (
            <p key={input.document_id} role="status">
              {input.filename}: upload incomplete. Choose the same file below to
              retry.
            </p>
          ))}
        {error && (
          <p className="feedback error" role="alert">
            {error}
          </p>
        )}
        <>
          <p className="merge-status" role="status">
            {uploadMessage ||
              (merge ? mergeStageLabel(merge.status, merge.stage) : "")}
          </p>
          {merge?.status === "failed" && (
            <p className="feedback error" role="alert">
              {merge.error_message ||
                "The merge failed. You can retry with the same documents."}
            </p>
          )}
          {uploading && <ActivityProgress label={uploadMessage || "Uploading document…"} />}
          <div className="two-document-slots">
            {[0, 1].map((index) => {
              const input = inputs[index];
              const available =
                !ready && !processing && !input && index === order.length;
              return (
                <section
                  className="two-document-slot"
                  key={index}
                  aria-labelledby={`document-slot-${index}`}
                >
                  <h2 id={`document-slot-${index}`}>
                    <span>{index + 1}</span>
                    {index === 0 ? "First document" : "Second document"}
                  </h2>
                  {input ? (
                    <div className="two-document-file">
                      <span className="word-file-icon" aria-hidden="true">
                        <DocumentFileIcon filename={input.filename} />
                      </span>
                      <div>
                        <strong>{input.filename}</strong>
                        <small>
                          {index === 0
                            ? "First document"
                            : "Appended after the first document"}
                        </small>
                      </div>
                      <span className="two-document-uploaded">✓ Uploaded</span>
                    </div>
                  ) : (
                    <label
                      className={`two-document-drop ${dragOver === index ? "is-drag-over" : ""} ${!available || uploading || busy ? "is-disabled" : ""}`}
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (available && !uploading && !busy)
                          setDragOver(index);
                      }}
                      onDragLeave={() => setDragOver(null)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDragOver(null);
                        if (available && !uploading && !busy)
                          void upload(event.dataTransfer.files?.[0]);
                      }}
                    >
                      <span className="two-document-icon">
                        <DashboardIcon name="upload" />
                      </span>
                      <strong>
                        {uploading && index === order.length
                          ? "Uploading your document…"
                          : "Drag and drop your DOCX file here"}
                      </strong>
                      <span>
                        {index > order.length ? (
                          "Add the first document to continue"
                        ) : (
                          <>
                            or <u>browse</u> to choose a file (up to 25 MB)
                          </>
                        )}
                      </span>
                      <input
                        type="file"
                        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        aria-label={
                          index === 0
                            ? "First DOCX document"
                            : "Second DOCX document"
                        }
                        disabled={!available || uploading || busy}
                        onChange={(event) => {
                          void upload(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                    </label>
                  )}
                </section>
              );
            })}
          </div>
          {!ready && !processing && order.length === 2 && (
            <details className="two-document-options">
              <summary>Merge layout details</summary>
              <p>
                The first document’s pages and layout stay as uploaded, with
                updates only to its revision-history table. When the second
                document starts with cover and revision pages, those first two
                pages and their revision table are removed. Revision details
                remain in the first document’s project revision-history table.{" "}
                The second document uses the cover’s footer with continuous page
                numbering, without extra page-number or revision lines below its
                header table.
              </p>
            </details>
          )}
          {!ready && !processing && order.length === 2 && (
            <label>
              <input
                type="checkbox"
                checked={coverLogos}
                disabled={busy || uploading}
                onChange={(event) => setCoverLogos(event.target.checked)}
              />{" "}
              Use the first document’s complete cover header table on the second
              document’s pages (content may move down or onto later pages)
            </label>
          )}
          {!ready && !processing && (
            <div className="document-merge-actions">
              <a className="two-document-cancel" href="/dashboard">
                Cancel
              </a>
              {order.length === 2 && (
                <button
                  className="secondary"
                  disabled={busy || uploading}
                  onClick={() => setOrder((current) => [...current].reverse())}
                >
                  Swap document order
                </button>
              )}
              <button
                disabled={order.length !== 2 || uploading || busy}
                onClick={() => void start()}
              >
                <DashboardIcon name="merge" />
                {busy
                  ? "Starting…"
                  : merge?.status === "failed"
                    ? "Retry merge"
                    : "Merge documents"}
              </button>
            </div>
          )}
          {(processing || ready) && (
            <div className="document-merge-progress">
              <ActivityProgress label="Merge progress" value={percentage} />
            </div>
          )}
          {ready && (
            <>
              <p>
                Your merged document is ready. {merge?.heading_count ?? 0}{" "}
                numbered headings processed.{" "}
                {merge?.toc_count
                  ? `${merge.toc_count} table${merge.toc_count === 1 ? "" : "s"} of contents refreshed in place.`
                  : "No table of contents was present."}
              </p>
              {merge?.logo_warning && <p role="status">{merge.logo_warning}</p>}
              <div className="document-merge-actions">
                <a className="merge-primary-link" href={viewUrl}>
                  View document
                </a>
                <a href={`/documents/${merge?.document_id}/versions`}>
                  Version history
                </a>
                <a
                  className="merge-download-link"
                  href={documentMergeDownloadUrl(mergeId)}
                >
                  Download clean DOCX
                </a>
              </div>
            </>
          )}
        </>
      </section>
      )}
    </main>
  );
}
