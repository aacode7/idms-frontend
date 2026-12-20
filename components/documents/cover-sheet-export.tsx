"use client";

import { useEffect, useRef, useState } from "react";
import {
  exportPdfWithCover,
  getExportJob,
  getProjectCoverSheet,
  withCoverDocxUrl,
} from "../../lib/api/cover-sheets";
import type { ProjectCoverSheet } from "../../types/contracts";
import { errorText } from "../admin/page-frame";

type Pdf = "idle" | "download" | "preview";

/** FRS 3.4: download or preview a version with the project's cover sheet in front, filled
 * from the project's details. The document itself is not changed. */
export function CoverSheetExport({
  documentId,
  projectId,
  version,
  onClose,
}: {
  documentId: string;
  projectId: string;
  version: { id: string; number: number | null };
  onClose: () => void;
}) {
  const [info, setInfo] = useState<ProjectCoverSheet | null>(null);
  const [error, setError] = useState("");
  const [pdf, setPdf] = useState<Pdf>("idle");
  const [preview, setPreview] = useState<string | null>(null);
  const timer = useRef(0);

  useEffect(() => {
    let cancelled = false;
    getProjectCoverSheet(projectId)
      .then((value) => !cancelled && setInfo(value))
      .catch((failure) => !cancelled && setError(errorText(failure, "The cover sheet could not be loaded.")));
    return () => {
      cancelled = true;
      window.clearTimeout(timer.current);
    };
  }, [projectId]);

  const sheet = info?.applies === "project" ? info.own : info?.applies === "generic" ? info.generic : null;

  async function makePdf(purpose: Exclude<Pdf, "idle">) {
    setPdf(purpose);
    setError("");
    setPreview(null);
    try {
      const job = await exportPdfWithCover(version.id);
      const poll = async () => {
        try {
          const status = await getExportJob(job.id);
          if (status.status === "completed" && status.download_url) {
            setPdf("idle");
            if (purpose === "preview") setPreview(`${status.download_url}?inline=true`);
            else window.location.assign(status.download_url);
            return;
          }
          if (status.status === "failed") {
            setPdf("idle");
            setError("The PDF could not be made. Please try again.");
            return;
          }
          timer.current = window.setTimeout(() => void poll(), 2000);
        } catch (failure) {
          setPdf("idle");
          setError(errorText(failure, "The PDF status could not be checked."));
        }
      };
      void poll();
    } catch (failure) {
      setPdf("idle");
      setError(errorText(failure, "The PDF could not be started."));
    }
  }

  const unavailable =
    info?.applies === "skip"
      ? "This project skips the cover sheet (Project details → Options)."
      : info?.applies === "none"
        ? "No cover sheet has been uploaded yet. An Admin uploads one in Admin → Cover sheets."
        : "";

  return (
    <div className="delete-backdrop" role="presentation">
      <div
        className={`delete-dialog admin-dialog cover-export${preview ? " cover-export-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cover-export-title"
        onKeyDown={(event) => event.key === "Escape" && onClose()}
      >
        <h2 id="cover-export-title">With cover sheet</h2>
        <p>
          Version {version.number ?? ""} with the cover sheet in front, filled from the project's current details.
          The document itself is not changed.
        </p>
        {info === null && !error && <p className="admin-muted">Loading…</p>}
        {unavailable && <p className="admin-notice">{unavailable}</p>}
        {sheet && (
          <p className="admin-muted">
            Cover sheet: <strong>{sheet.filename}</strong> ({info?.applies === "project" ? "this project's own" : "generic"})
          </p>
        )}
        {sheet && (
          <div className="cover-export-actions">
            <a className="button secondary" href={withCoverDocxUrl(documentId, version.id)}>
              Download Word
            </a>
            <button type="button" className="secondary" disabled={pdf !== "idle"} onClick={() => void makePdf("download")}>
              {pdf === "download" ? "Preparing PDF…" : "Download PDF"}
            </button>
            <button type="button" className="secondary" disabled={pdf !== "idle"} onClick={() => void makePdf("preview")}>
              {pdf === "preview" ? "Preparing preview…" : "Preview PDF"}
            </button>
          </div>
        )}
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        {preview && <iframe className="cover-preview" title="Preview with cover sheet" src={preview} />}
        <div>
          <button type="button" className="secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
