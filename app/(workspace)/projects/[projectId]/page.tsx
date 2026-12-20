"use client";

import { ActivityProgress } from "../../../../components/activity-progress";
import { DocumentFileIcon } from "../../../../components/document-file-icon";
import { DashboardIcon } from "../../../../components/dashboard-icon";

import { useUploadGuard } from "../../../../lib/use-upload-guard";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { fileSha256 } from "../../../../lib/file-checksum";
import { extractionApi } from "../../../../lib/api/extractions";
import {
  createUploadIntent,
  convertPdf,
  deleteDocument,
  getProject,
  listDocuments,
  listVersions,
  removeMaster,
  selectMaster,
  uploadDocx,
  getJob,
} from "../../../../lib/api/projects";
import {
  projectCan,
  projectStatusLabels,
  type Document,
  type DocumentVersion,
  type Project,
} from "../../../../types/contracts";
import { DataTable, type Column } from "../../../../components/data-table";
import { DocumentNumbersDialog } from "../../../../components/documents/document-numbers-dialog";
import { DocumentOptionsDialog } from "../../../../components/documents/document-options-dialog";
import { formatDate } from "../../../../lib/dates";
import { useAuth } from "../../../../lib/auth/session";
import { useRoles } from "../../../../lib/roles";
import { AppBar } from "../../../../components/app-bar";
import { BackLink } from "../../../../components/back-link";

const maxDocumentBytes = 25 * 1024 * 1024;

export default function ProjectWorkspacePage() {
  const { mode } = useAuth();
  const { label: roleLabel } = useRoles();
  const { projectId } = useParams<{ projectId: string }>();
  const [search, setSearch] = useState("");
  const [project, setProject] = useState<Project | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [generatedVersions, setGeneratedVersions] = useState<
    Record<string, DocumentVersion[]>
  >({});
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadName, setUploadName] = useState("");
  const [convertingDocumentId, setConvertingDocumentId] = useState<
    string | null
  >(null);
  const [actionError, setActionError] = useState("");
  const [retryingDocumentId, setRetryingDocumentId] = useState<string | null>(
    null,
  );
  const [numbersFor, setNumbersFor] = useState<Document | null>(null);
  const [optionsFor, setOptionsFor] = useState<Document | null>(null);
  const [documentToDelete, setDocumentToDelete] = useState<Document | null>(
    null,
  );
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(
    null,
  );
  const uploadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([getProject(projectId), listDocuments(projectId)])
      .then(async ([loadedProject, loadedDocuments]) => {
        setProject(loadedProject);
        setDocuments(loadedDocuments);
        const histories = await Promise.all(
          loadedDocuments
            .filter((document) => document.role === "generated")
            .map(
              async (document) =>
                [document.id, await listVersions(document.id)] as const,
            ),
        );
        setGeneratedVersions(Object.fromEntries(histories));
      })
      .catch(() => setError("This workspace could not be loaded."));
  }, [projectId]);

  useEffect(() => {
    const hasActiveAnalysis = documents.some(
      (document) =>
        document.analysis_status === "queued" ||
        document.analysis_status === "running" ||
        ["queued", "running", "retry_wait"].includes(
          document.extraction_status ?? "",
        ),
    );
    if (!hasActiveAnalysis) return;
    const timer = window.setInterval(async () => {
      try {
        const refreshed = await listDocuments(projectId);
        setDocuments(refreshed);
        if (
          refreshed.some((document) => document.analysis_status === "failed")
        ) {
          setActionError(
            "Analysis could not be completed for one or more documents. Check the worker, then upload the affected file again.",
          );
        }
      } catch {
        // Keep the last known progress visible and retry on the next interval.
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [documents, projectId]);

  useUploadGuard(uploading);

  async function retryExtraction(document: Document) {
    if (!document.version_id) return;
    setRetryingDocumentId(document.id);
    setActionError("");
    try {
      const revisions = await extractionApi.revisions(document.version_id);
      const latest = revisions.items[0];
      if (!latest) throw new Error("Extraction history is unavailable.");
      await extractionApi.retry(latest.analysisRevisionId);
      setDocuments(await listDocuments(projectId));
    } catch (error) {
      setActionError(
        error instanceof Error
          ? `Could not retry extraction: ${error.message}`
          : "Could not retry extraction. Please try again.",
      );
    } finally {
      setRetryingDocumentId(null);
    }
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length) return;
    if (
      files.some(
        (file) =>
          (!file.name.toLowerCase().endsWith(".docx") &&
            !file.name.toLowerCase().endsWith(".pdf")) ||
          file.size > maxDocumentBytes,
      )
    ) {
      setActionError("Only DOCX or PDF files up to 25 MB can be uploaded.");
      return;
    }
    setUploading(true);
    setActionError("");
    try {
      for (const file of files) {
        setUploadName(file.name);
        const intent = await createUploadIntent(
          projectId,
          file,
          await fileSha256(file),
          "master_candidate",
        );
        const completed = await uploadDocx(file, intent);
        setDocuments((current) => [
          ...current.filter((item) => item.id !== completed.id),
          completed,
        ]);
      }
    } catch {
      listDocuments(projectId)
        .then(setDocuments)
        .catch(() => undefined);
      setActionError(
        "Upload did not finish. Your original local file is unchanged; retry the failed file.",
      );
    } finally {
      setUploading(false);
      setUploadName("");
    }
  }

  async function convertPdfDocument(document: Document) {
    setConvertingDocumentId(document.id);
    setActionError("");
    try {
      const job = await convertPdf(document.id);
      const timer = window.setInterval(async () => {
        const status = await getJob(job.id);
        if (status.status === "completed" || status.status === "failed") {
          window.clearInterval(timer);
          setConvertingDocumentId(null);
          if (status.status === "completed") {
            setActionError(
              "PDF converted to DOCX. Analysis started automatically.",
            );
            setDocuments(await listDocuments(projectId));
          } else
            setActionError(
              "PDF conversion failed. Check the worker logs and try again.",
            );
        }
      }, 2000);
    } catch {
      setConvertingDocumentId(null);
      setActionError("PDF conversion could not be started.");
    }
  }

  async function chooseMaster(documentId: string) {
    setActionError("");
    try {
      setDocuments(await selectMaster(projectId, documentId));
    } catch {
      setActionError("The master document could not be updated. Try again.");
    }
  }
  async function removeCurrentMaster() {
    setActionError("");
    try {
      setDocuments(await removeMaster(projectId));
      setActionError(
        "The master document is now a source document. Choose a new master when ready.",
      );
    } catch {
      setActionError("The master document could not be removed. Try again.");
    }
  }
  async function confirmDocumentDelete() {
    if (!documentToDelete) return;
    setDeletingDocumentId(documentToDelete.id);
    try {
      await deleteDocument(projectId, documentToDelete.id);
      setDocuments((current) =>
        current.filter((document) => document.id !== documentToDelete.id),
      );
      setActionError(
        `${documentToDelete.filename} and its stored versions were permanently deleted.`,
      );
      setDocumentToDelete(null);
    } catch {
      setActionError(
        "This document could not be deleted. Its records were kept so you can retry safely.",
      );
    } finally {
      setDeletingDocumentId(null);
    }
  }
  if (error)
    return (
      <main className="shell">
        <BackLink href="/dashboard">Dashboard</BackLink>
        <p className="empty">{error}</p>
      </main>
    );
  if (!project)
    return (
      <main className="shell">
        <p className="muted">Loading workspace…</p>
      </main>
    );
  const master = documents.find((document) => document.role === "master");
  const sourceDocuments = documents.filter(
    (document) =>
      document.role === "source" || document.role === "master_candidate",
  );
  const generatedDocuments = documents.filter(
    (document) => document.role === "generated",
  );
  // The project's document register (FRS 3.2 lists): every finished upload and merge.
  const registerDocuments = documents.filter(
    (document) => !["upload_pending", "upload_failed", "upload_expired"].includes(document.status),
  );
  const canWrite = mode !== "enabled" || projectCan(project, "content.write");
  const typeLabels: Record<Document["role"], string> = {
    master: "Master",
    source: "Source",
    master_candidate: "Not selected",
    generated: "Merged",
  };
  const documentColumns: Column<Document>[] = [
    {
      key: "name",
      label: "Document",
      required: true,
      sortValue: (document) => document.filename,
      searchText: (document) =>
        `${document.filename} ${document.yokogawa_number ?? ""} ${document.purchaser_number ?? ""}`,
      render: (document) => (
        <a
          className="wf-doc-link"
          href={
            document.role === "generated"
              ? `/documents/${document.id}`
              : `/documents/${document.id}/versions`
          }
        >
          {document.filename}
        </a>
      ),
    },
    {
      key: "type",
      label: "Type",
      sortValue: (document) => typeLabels[document.role],
      filter: {
        value: (document) => document.role,
        options: (["master", "source", "master_candidate", "generated"] as const).map((role) => ({
          value: role,
          label: typeLabels[role],
        })),
      },
      render: (document) => typeLabels[document.role],
    },
    {
      key: "yokogawa",
      label: "Yokogawa no.",
      sortValue: (document) => document.yokogawa_number,
      render: (document) => document.yokogawa_number || "—",
    },
    {
      key: "purchaser",
      label: "Purchaser no.",
      sortValue: (document) => document.purchaser_number,
      render: (document) => document.purchaser_number || "—",
    },
    {
      key: "created",
      label: "Added",
      firstOrder: "desc",
      className: "wf-nowrap",
      sortValue: (document) => new Date(document.created_at).getTime(),
      render: (document) => formatDate(document.created_at),
    },
    {
      key: "size",
      label: "Size",
      defaultHidden: true,
      firstOrder: "desc",
      className: "wf-nowrap",
      sortValue: (document) => document.size_bytes,
      render: (document) => formatSize(document.size_bytes),
    },
    ...(canWrite
      ? [
          {
            key: "actions",
            label: "Actions",
            required: true,
            srOnlyLabel: true,
            className: "admin-actions-cell",
            render: (document: Document) => (
              <span className="document-row-actions">
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Edit numbers of ${document.filename}`}
                  onClick={() => setNumbersFor(document)}
                >
                  Edit numbers
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Options of ${document.filename}`}
                  onClick={() => setOptionsFor(document)}
                >
                  Options
                </button>
              </span>
            ),
          },
        ]
      : []),
  ];
  const uploadInProgress = uploading;
  const workflowBusy = uploadInProgress;
  const analyzingDocuments = documents.filter(
    (document) =>
      document.analysis_status === "queued" ||
      document.analysis_status === "running" ||
      ["queued", "running", "retry_wait"].includes(
        document.extraction_status ?? "",
      ),
  );
  const compositionDocuments = documents.filter(
    (document) => document.role !== "generated",
  );
  const allDocumentsReady =
    !uploading &&
    !convertingDocumentId &&
    !retryingDocumentId &&
    compositionDocuments.length > 0 &&
    compositionDocuments.every(
      (document) =>
        ["uploaded", "completed"].includes(document.status) &&
        document.analysis_status === "completed" &&
        (document.extraction_status === "completed" ||
          (document.outline_ready === true &&
            document.extraction_status === "running")),
    );
  const analysisLabel = (document: Document) => {
    if (document.extraction_status === "queued")
      return "Deep extraction queued…";
    if (document.extraction_status === "retry_wait")
      return "Deep extraction waiting to retry…";
    if (document.extraction_status === "failed") {
      if (document.extraction_error_code === "parser_version_mismatch")
        return "Extraction service versions were out of sync. Retry extraction.";
      if (document.extraction_error_code === "lookup_capacity_exceeded")
        return "Extraction index exceeds server capacity; inspect extraction for details";
      if (document.extraction_error_code === "database_capacity_exceeded")
        return "Extraction could not be saved: database storage capacity reached";
      return document.extraction_error_code === "extraction_limit_exceeded"
        ? "Deep extraction exceeds the supported size or complexity limits"
        : "Deep extraction failed — inspect extraction for details";
    }
    if (
      document.extraction_status === "running" &&
      document.outline_ready === true &&
      document.analysis_status === "completed"
    )
      return "Outline ready — deep extraction finishing in the background";
    if (document.extraction_status === "running") {
      if (
        document.extraction_stage === "validating" &&
        document.extraction_total_records != null &&
        document.extraction_validated_records != null
      ) {
        return document.extraction_validated_records ===
          document.extraction_total_records
          ? "Checking extraction relationships…"
          : `Validating extraction: ${document.extraction_validated_records.toLocaleString()} / ${document.extraction_total_records.toLocaleString()} records`;
      }
      const stages: Record<string, string> = {
        downloading: "Downloading document…",
        indexing: "Parsing document XML…",
        validating: "Validating extraction…",
        building_lookup: "Preparing extraction index…",
        uploading: "Storing and verifying extraction…",
        publishing: "Publishing extraction indexes…",
      };
      return (
        stages[document.extraction_stage ?? ""] ??
        "Deep extraction in progress…"
      );
    }
    if (
      document.extraction_status === "completed" &&
      document.analysis_status === "completed"
    )
      return "Analysis and deep extraction complete";
    if (document.analysis_status === "completed") return "Analysis complete";
    if (document.analysis_status === "running") return "Analyzing…";
    if (document.analysis_status === "queued") return "Analysis queued…";
    if (document.analysis_status === "failed") return "Analysis failed";
    if (
      ["upload_pending", "upload_failed", "upload_expired"].includes(
        document.status,
      )
    )
      return uploading && document.status === "upload_pending"
        ? "Uploading…"
        : "Upload incomplete — choose the same file to retry";
    return document.role === "master"
      ? "Master document"
      : document.status === "upload_pending"
        ? "Upload pending"
        : "Source document";
  };
  return (
    <main className="shell project-studio">
      <AppBar>
          <label className="project-document-search">
            <DashboardIcon name="search" />
            <input
              aria-label="Search workspace documents"
              placeholder="Search workspace documents…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </AppBar>
      <section className="hero compact">
        <BackLink href="/dashboard">Back to all projects</BackLink>
        <p className="eyebrow">DOCUMENT WORKSPACE</p>
        <h1>
          <span className="project-title-icon">
            <DashboardIcon name="folder" />
          </span>
          {project.name}
        </h1>
        <p>
          Original files remain immutable. Every merge and edit will create a
          new version.
        </p>
        <div className="project-head-links">
          {project.status && (
            <span className={`project-status project-status-${project.status}`}>
              {projectStatusLabels[project.status]}
            </span>
          )}
          {project.archived_at && (
            <span className="project-status project-status-archived">Archived</span>
          )}
          <a className="project-team-link" href={`/projects/${project.id}/settings`}>
            Project details
          </a>
          {mode === "enabled" && (
            <a
              className="project-team-link"
              href={`/projects/${project.id}/team`}
            >
              Team and roles
              {project.my_role ? ` · You are ${roleLabel(project.my_role)}` : ""}
            </a>
          )}
        </div>
        {project.read_only_reason && (
          <p className="project-read-only" role="note">
            {project.read_only_reason}
          </p>
        )}
      </section>
      <section className="grid">
        <section className="panel">
          <div className="project-panel-heading">
            <span className="project-panel-icon">
              <DashboardIcon name="file" />
            </span>
            <div>
              <h2>
                {sourceDocuments.length
                  ? "Uploaded documents"
                  : "Add documents"}
              </h2>
              <p>Every completed upload is analyzed automatically.</p>
            </div>
          </div>
          <input
            className="visually-hidden"
            ref={uploadInputRef}
            type="file"
            accept=".docx,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/pdf"
            multiple
            onChange={handleFiles}
          />
          <button
            type="button"
            className="project-upload-button"
            onClick={() => uploadInputRef.current?.click()}
            disabled={workflowBusy}
          >
            <DashboardIcon name="upload" />
            {uploading ? "Uploading…" : "Upload DOCX or PDF files"}
          </button>
          {uploading && (
            <ActivityProgress
              label={`Uploading ${uploadName || "document"}…`}
            />
          )}
          {analyzingDocuments.length > 0 && (
            <p className="analysis-indicator" role="status" aria-live="polite">
              <span className="analysis-spinner" aria-hidden="true" />
              Processing {analyzingDocuments.length} document
              {analyzingDocuments.length === 1 ? "" : "s"} in the background…
            </p>
          )}
          {actionError && (
            <p className="feedback light" role="status">
              {actionError}
            </p>
          )}
          {sourceDocuments.length ? (
            <ul className="documents">
              {sourceDocuments
                .filter((document) =>
                  document.filename
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((document) => (
                  <li key={document.id}>
                    <span className="word-file-icon" aria-hidden="true">
                      <DocumentFileIcon filename={document.filename} />
                    </span>
                    <span className="uploaded-document-info">
                      <strong>{document.filename}</strong>
                      <small className="role-tag">SOURCE DOCUMENT</small>
                      <small>
                        {document.role === "master_candidate"
                          ? "Role not selected"
                          : "Source document"}{" "}
                        · {analysisLabel(document)}
                      </small>
                      {analyzingDocuments.some(
                        (item) => item.id === document.id,
                      ) && (
                        <ActivityProgress
                          compact
                          label={analysisLabel(document)}
                        />
                      )}
                    </span>
                    {[
                      "upload_pending",
                      "upload_failed",
                      "upload_expired",
                    ].includes(document.status) && (
                      <span className="document-actions">
                        <button
                          type="button"
                          className="secondary"
                          disabled={uploading}
                          onClick={() => uploadInputRef.current?.click()}
                        >
                          Retry upload
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={
                            uploading || deletingDocumentId === document.id
                          }
                          onClick={() => setDocumentToDelete(document)}
                        >
                          Delete
                        </button>
                      </span>
                    )}
                    {document.status === "uploaded" && (
                      <span className="document-actions">
                        {document.extraction_status === "failed" && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={retryingDocumentId === document.id}
                            onClick={() => retryExtraction(document)}
                          >
                            {retryingDocumentId === document.id
                              ? "Retrying…"
                              : "Retry extraction"}
                          </button>
                        )}
                        {!document.filename.toLowerCase().endsWith(".pdf") && (
                          <a
                            className="button secondary"
                            href={`/documents/${document.id}/extraction?version=${document.version_id}`}
                          >
                            Inspect extraction
                          </a>
                        )}
                        {document.filename.toLowerCase().endsWith(".pdf") && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={convertingDocumentId === document.id}
                            onClick={() => convertPdfDocument(document)}
                          >
                            {convertingDocumentId === document.id
                              ? "Converting…"
                              : "Convert and replace PDF"}
                          </button>
                        )}
                        {!document.filename.toLowerCase().endsWith(".pdf") && (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => chooseMaster(document.id)}
                          >
                            Set as master
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary delete-document"
                          disabled={deletingDocumentId === document.id}
                          onClick={() => setDocumentToDelete(document)}
                        >
                          {deletingDocumentId === document.id
                            ? "Deleting…"
                            : "Delete"}
                        </button>
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          ) : (
            <p className="muted">
              Upload as many DOCX files as you need. Select the master after
              uploading.
            </p>
          )}
        </section>
        <section className="panel project-master-panel">
          <div className="project-panel-heading">
            <span className="project-panel-icon master-crown">
              <DashboardIcon name="crown" />
            </span>
            <div>
              <h2>{master ? "Master document" : "Choose one master"}</h2>
              <p className="muted">
                {master
                  ? allDocumentsReady
                    ? "All documents are fully processed and ready to compose."
                    : "Finish uploading and processing all documents to open the merge workspace."
                  : "Upload your documents first, then select any one as the master."}
              </p>
            </div>
          </div>
          {master && (
            <div className="master-document">
              <div className="master-file-summary">
                <span className="word-file-icon" aria-hidden="true">
                  <DocumentFileIcon filename={master.filename} />
                </span>
                <div>
                  <strong>{master.filename}</strong>
                  <small>{analysisLabel(master)}</small>
                  {analyzingDocuments.some((item) => item.id === master.id) && (
                    <ActivityProgress compact label={analysisLabel(master)} />
                  )}
                </div>
              </div>
              {master.status === "uploaded" && (
                <span className="document-actions">
                  {master.extraction_status === "failed" && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={retryingDocumentId === master.id}
                      onClick={() => retryExtraction(master)}
                    >
                      {retryingDocumentId === master.id
                        ? "Retrying…"
                        : "Retry extraction"}
                    </button>
                  )}
                  <a
                    className="button secondary"
                    href={`/documents/${master.id}/extraction?version=${master.version_id}`}
                  >
                    Inspect extraction
                  </a>
                  <button
                    type="button"
                    className="secondary"
                    onClick={removeCurrentMaster}
                  >
                    Remove from master
                  </button>
                  <button
                    type="button"
                    className="secondary delete-document"
                    disabled={deletingDocumentId === master.id}
                    onClick={() => setDocumentToDelete(master)}
                  >
                    {deletingDocumentId === master.id ? "Deleting…" : "Delete"}
                  </button>
                </span>
              )}
            </div>
          )}
          {master && allDocumentsReady ? (
            <a
              className="merge-workspace-cta"
              href={`/projects/${projectId}/merge`}
            >
              <DashboardIcon name="layers" />
              <span>
                <small>READY TO COMPOSE</small>
                Open merge workspace
              </span>
              <span aria-hidden="true">→</span>
            </a>
          ) : master ? (
            <button type="button" className="merge-workspace-cta" disabled>
              <span>
                <small>WAITING FOR DOCUMENTS</small>
                Open merge workspace
              </span>
              <span aria-hidden="true">→</span>
            </button>
          ) : null}
        </section>
      </section>
      {generatedDocuments.length > 0 && (
        <section className="generated-versions panel">
          <div className="project-panel-heading">
            <span className="project-panel-icon">
              <DashboardIcon name="layers" />
            </span>
            <div>
              <h2>Version history</h2>
              <p>
                Each merge and editor save is retained as an immutable version.
                Originals above are unchanged.
              </p>
            </div>
          </div>
          {generatedDocuments
            .filter((document) =>
              document.filename.toLowerCase().includes(search.toLowerCase()),
            )
            .map((document) => (
              <article className="generated-document" key={document.id}>
                <div className="version-document-heading">
                  <DashboardIcon name="merge" />
                  <strong>{document.filename}</strong>
                  <a
                    className="version-history-count"
                    href={`/documents/${document.id}/versions`}
                    aria-label={`Full version history for ${document.filename}`}
                  >
                    {generatedVersions[document.id]?.length ?? 0} version(s)
                  </a>
                  <a
                    className="wf-project-link"
                    href={`/documents/${document.id}`}
                    aria-label={`Review, approval and comments for ${document.filename}`}
                  >
                    Review &amp; comments →
                  </a>
                </div>
                <ul>
                  {(generatedVersions[document.id] ?? []).map((version) => (
                    <li
                      key={version.id}
                      className={version.is_latest ? "latest-version" : ""}
                    >
                      <span>
                        <strong>
                          Version {version.version_number}
                          {version.is_latest && (
                            <span className="latest-version-badge">Latest</span>
                          )}
                        </strong>
                        <small>
                          {version.description || version.created_by}
                          {version.is_latest ? " · Latest" : ""}
                        </small>
                      </span>
                      <div className="editor-controls">
                        <a
                          href={`/documents/${document.id}/versions/${version.id}/view`}
                        >
                          <DashboardIcon name="eye" />
                          View
                        </a>
                        <a
                          href={`/documents/${document.id}/versions/${version.id}/edit?mode=edit&returnTo=${encodeURIComponent(`/projects/${projectId}/merge`)}`}
                        >
                          Open in editor →
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
        </section>
      )}
      {registerDocuments.length > 0 && (
        <section className="panel project-register" aria-labelledby="project-register-title">
          <div className="project-panel-heading">
            <span className="project-panel-icon">
              <DashboardIcon name="file" />
            </span>
            <div>
              <h2 id="project-register-title">Documents</h2>
              <p>Every document in this workspace, with its Yokogawa and Purchaser numbers.</p>
            </div>
          </div>
          <DataTable
            id="project-documents"
            label="Documents"
            columns={documentColumns}
            rows={registerDocuments}
            rowKey={(document) => document.id}
            emptyText="No documents yet."
            noMatchText="No documents match."
            searchLabel="Search this workspace's documents"
            searchPlaceholder="Search by name or number"
            defaultSort={{ key: "name", order: "asc" }}
          />
        </section>
      )}
      {optionsFor && (
        <DocumentOptionsDialog
          document={optionsFor}
          canEdit={projectCan(project, "project.edit")}
          onClose={() => setOptionsFor(null)}
        />
      )}
      {numbersFor && (
        <DocumentNumbersDialog
          document={numbersFor}
          onClose={() => setNumbersFor(null)}
          onSaved={(updated) => {
            setDocuments((current) =>
              current.map((document) =>
                document.id === updated.id
                  ? {
                      ...document,
                      yokogawa_number: updated.yokogawa_number,
                      purchaser_number: updated.purchaser_number,
                    }
                  : document,
              ),
            );
            setNumbersFor(null);
          }}
        />
      )}
      {documentToDelete && (
        <div className="delete-backdrop" role="presentation">
          <section
            className="delete-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-document-title"
          >
            <p className="eyebrow">PERMANENT FILE DELETION</p>
            <h2 id="delete-document-title">
              Delete “{documentToDelete.filename}”?
            </h2>
            <p>
              This removes this file, all of its versions and analysis data,
              related merge selections, and its DOCX/PDF objects from storage.
              This cannot be undone.
            </p>
            <div>
              <button
                className="secondary"
                type="button"
                disabled={deletingDocumentId !== null}
                onClick={() => setDocumentToDelete(null)}
              >
                Cancel
              </button>
              <button
                className="danger"
                type="button"
                disabled={deletingDocumentId !== null}
                onClick={confirmDocumentDelete}
              >
                Delete file permanently
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
