"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  coverSheetFileUrl,
  getCoverSheets,
  removeGenericCoverSheet,
  removeProjectCoverSheet,
  uploadGenericCoverSheet,
  uploadProjectCoverSheet,
} from "../../lib/api/cover-sheets";
import { listProjects } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { formatDateTime } from "../../lib/dates";
import type { CoverSheetFile, CoverSheetsOverview, Project } from "../../types/contracts";
import { AdminTabs } from "./admin-tabs";
import { ConfirmDialog, errorText, PageFrame } from "./page-frame";

const sourceLabels = {
  project: "Project details",
  document: "The document",
  workflow: "The document's review workflow",
  export: "When exported",
} as const;
const fieldNotes: Record<string, string> = {
  Date: "The export date, in the date format of the person exporting",
  Version: "The document's version number",
  "Prepared By": "The document's Editor",
  "Reviewed By": "The document's Reviewer",
  "Approved By": "The document's Approver",
  Description: "Left blank (no revision text yet)",
};

/** FRS 3.4: the generic cover sheet and each project's own, with the {{Field}} names that are filled. */
export function CoverSheetsAdmin() {
  const { mode, can } = useAuth();
  const allowed = mode === "enabled" && can("users.manage");
  const [overview, setOverview] = useState<CoverSheetsOverview | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const reload = useCallback(
    () =>
      getCoverSheets()
        .then(setOverview)
        .catch((failure) => setError(errorText(failure, "The cover sheets could not be loaded."))),
    [],
  );

  useEffect(() => {
    if (!allowed) return;
    void reload();
    listProjects()
      .then(setProjects)
      .catch(() => setProjects([]));
  }, [allowed, reload]);

  const done = (message: string) => {
    setError("");
    setNotice(message);
    void reload();
  };

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Dashboard" }}
      eyebrow="ADMIN"
      title="Cover sheets"
      lead="Word files put in front of a document when it is downloaded or exported “with cover sheet”. Write fields as <Project Name> or {{Project Name}}: they are filled from the project when the document is exported. A project uses its own cover sheet if it has one, otherwise the generic one."
    >
      <AdminTabs />
      {mode !== "enabled" ? (
        <p className="admin-notice">Cover sheets become available when sign-in is switched on for this server.</p>
      ) : !allowed ? (
        <p className="admin-notice admin-notice-error" role="alert">
          Only Admins can manage cover sheets.
        </p>
      ) : (
        <>
          {error && (
            <p className="admin-notice admin-notice-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="admin-notice admin-notice-ok" role="status">
              {notice}
            </p>
          )}
          {overview === null && !error && <p className="admin-muted">Loading cover sheets…</p>}
          {overview && (
            <div className="cover-sheets">
              <SheetCard
                title="Generic cover sheet"
                hint="Used by every project that has no cover sheet of its own."
                sheet={overview.generic}
                onUpload={async (file) => {
                  const sheet = await uploadGenericCoverSheet(file);
                  done(uploadedMessage(sheet));
                }}
                onRemove={async () => {
                  await removeGenericCoverSheet();
                  done("The generic cover sheet was removed.");
                }}
              />
              <ProjectSheets
                overview={overview}
                projects={projects}
                onUploaded={(sheet, name) => done(`${name}: ${uploadedMessage(sheet)}`)}
                onRemoved={(name) => done(`${name} now uses the generic cover sheet.`)}
              />
              <section className="admin-card" aria-labelledby="cover-fields-title">
                <h2 id="cover-fields-title">Fields that are filled</h2>
                <p className="admin-muted">
                  Write a field as &lt;Name&gt; or {"{{Name}}"}, using the name or one of its other names. Case and
                  spaces do not matter. Any other name stays in the sheet as it was typed. Empty details are left
                  blank.
                </p>
                <table className="cover-fields">
                  <thead>
                    <tr>
                      <th scope="col">Field</th>
                      <th scope="col">Also written as</th>
                      <th scope="col">Filled from</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.supported_fields.map((field) => (
                      <tr key={field.name}>
                        <td>
                          <code>{`<${field.name}>`}</code>
                        </td>
                        <td>
                          {(field.aliases ?? []).map((alias) => (
                            <code key={alias} className="cover-alias">{`<${alias}>`}</code>
                          ))}
                        </td>
                        <td>{fieldNotes[field.name] ?? sourceLabels[field.source]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          )}
        </>
      )}
    </PageFrame>
  );
}

function uploadedMessage(sheet: CoverSheetFile) {
  return sheet.unknown_fields.length
    ? `The cover sheet was saved. These fields are not filled and will stay as typed: ${sheet.unknown_fields.join(", ")}.`
    : "The cover sheet was saved.";
}

function SheetCard({
  title,
  hint,
  sheet,
  onUpload,
  onRemove,
}: {
  title: string;
  hint: string;
  sheet: CoverSheetFile | null;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      await onUpload(file);
    } catch (failure) {
      setError(errorText(failure, "The cover sheet could not be saved."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await onRemove();
      setConfirming(false);
    } catch (failure) {
      setError(errorText(failure, "The cover sheet could not be removed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card" aria-label={title}>
      <h2>{title}</h2>
      <p className="admin-muted">{hint}</p>
      <SheetSummary sheet={sheet} />
      <div className="cover-actions">
        <input
          ref={input}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          aria-label={`Word file for the ${title.toLowerCase()}`}
          hidden
          onChange={(event) => void pick(event.target.files?.[0])}
        />
        <button type="button" className="admin-primary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Saving…" : sheet ? "Replace…" : "Upload Word file…"}
        </button>
        {sheet && (
          <button type="button" className="admin-link admin-link-danger" disabled={busy} onClick={() => setConfirming(true)}>
            Remove
          </button>
        )}
      </div>
      {error && !confirming && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {confirming && (
        <ConfirmDialog
          title={`Remove the ${title.toLowerCase()}?`}
          confirmLabel="Remove"
          busyLabel="Removing…"
          danger
          busy={busy}
          error={error}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void remove()}
        >
          Exports “with cover sheet” will no longer use it. Documents themselves are not changed.
        </ConfirmDialog>
      )}
    </section>
  );
}

function SheetSummary({ sheet }: { sheet: CoverSheetFile | null }) {
  if (!sheet) return <p className="cover-none">None uploaded.</p>;
  return (
    <div className="cover-summary">
      <p>
        <a href={coverSheetFileUrl(sheet.id)}>{sheet.filename}</a>
        <span className="admin-muted">
          {" "}
          · {sheet.uploaded_by_name}, {formatDateTime(sheet.created_at)}
        </span>
      </p>
      <p className="admin-muted">
        {sheet.fields.length ? `Fields: ${sheet.fields.join(", ")}` : "No {{fields}} in this sheet."}
      </p>
      {sheet.unknown_fields.length > 0 && (
        <p className="cover-unknown">Not filled (unknown names): {sheet.unknown_fields.join(", ")}</p>
      )}
    </div>
  );
}

function ProjectSheets({
  overview,
  projects,
  onUploaded,
  onRemoved,
}: {
  overview: CoverSheetsOverview;
  projects: Project[];
  onUploaded: (sheet: CoverSheetFile, projectName: string) => void;
  onRemoved: (projectName: string) => void;
}) {
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const projectName = (id: string) =>
    projects.find((project) => project.id === id)?.name ??
    overview.projects.find((entry) => entry.project_id === id)?.project_name ??
    "The project";

  async function pick(file: File | undefined) {
    if (!file || !projectId) return;
    setBusy(true);
    setError("");
    try {
      const sheet = await uploadProjectCoverSheet(projectId, file);
      onUploaded(sheet, projectName(projectId));
      setProjectId("");
    } catch (failure) {
      setError(errorText(failure, "The cover sheet could not be saved."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setError("");
    try {
      await removeProjectCoverSheet(removing.id);
      onRemoved(removing.name);
      setRemoving(null);
    } catch (failure) {
      setError(errorText(failure, "The cover sheet could not be removed."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card" aria-labelledby="project-sheets-title">
      <h2 id="project-sheets-title">Project cover sheets</h2>
      <p className="admin-muted">
        A project's own sheet replaces the generic one for that project. Projects whose Cover sheet option is “Skip”
        use none (Project details).
      </p>
      {overview.projects.length === 0 ? (
        <p className="cover-none">No project has its own cover sheet.</p>
      ) : (
        <ul className="cover-project-list">
          {overview.projects.map((entry) => (
            <li key={entry.project_id}>
              <strong>{entry.project_name}</strong>
              <SheetSummary sheet={entry.sheet} />
              <button
                type="button"
                className="admin-link admin-link-danger"
                disabled={busy}
                onClick={() => setRemoving({ id: entry.project_id, name: entry.project_name })}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="cover-actions">
        <label htmlFor="cover-project">Project</label>
        <select id="cover-project" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">Choose a project…</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
        <input
          ref={input}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          aria-label="Word file for the project's cover sheet"
          hidden
          onChange={(event) => void pick(event.target.files?.[0])}
        />
        <button
          type="button"
          className="admin-primary"
          disabled={busy || !projectId}
          onClick={() => input.current?.click()}
        >
          {busy && !removing ? "Saving…" : overview.projects.some((p) => p.project_id === projectId) ? "Replace…" : "Upload Word file…"}
        </button>
      </div>
      {error && !removing && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}'s cover sheet?`}
          confirmLabel="Remove"
          busyLabel="Removing…"
          danger
          busy={busy}
          error={error}
          onCancel={() => setRemoving(null)}
          onConfirm={() => void remove()}
        >
          The project will use the generic cover sheet again.
        </ConfirmDialog>
      )}
    </section>
  );
}
