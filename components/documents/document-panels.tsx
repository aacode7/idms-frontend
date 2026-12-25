"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/api/client";
import {
  compareRevisions,
  createRevision,
  exportDocxUrl,
  exportPdf,
  listSubmissions,
  previewDocument,
  recordSubmission,
  setNumbers,
  updateDocument,
  updateSubmission,
  waitForJob,
  type Comparison,
  type DocumentDetail,
  type DocumentRow,
  type Job,
  type Revision,
  type Submission,
} from "../../lib/api/documents";
import { listScopes, type SimpleEntry } from "../../lib/api/master-data";
import type { ViewerConfig } from "../../lib/api/office";
import { listMembers, type ProjectMember } from "../../lib/api/team";
import { useAuth } from "../../lib/auth/session";
import { OfficeViewer } from "../office/office-viewer";
import { dayText, Dialog, timeText } from "./doc-ui";
import { useProjectClosed } from "./project-closed";

/** Whether a revision can be exported: any older one, or the current one once finalized. */
export const exportable = (document: DocumentDetail, revision: Pick<Revision, "id">) =>
  revision.id !== document.revision_id || document.status === "finalized";

/** FRS 3.7: both numbers are needed before anyone edits the document. */
export function NumbersDialog({
  document,
  onClose,
  onSaved,
}: {
  document: DocumentRow;
  onClose: () => void;
  onSaved: (row: DocumentRow) => void;
}) {
  const [yokogawa, setYokogawa] = useState(document.yokogawa_number ?? "");
  const [purchaser, setPurchaser] = useState(document.purchaser_number ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog title="Document numbers" onClose={onClose}>
      <form
        onSubmit={async (event: FormEvent) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            onSaved(
              await setNumbers(document.id, {
                yokogawa_number: yokogawa.trim(),
                purchaser_number: purchaser.trim(),
              }),
            );
          } catch (failure) {
            setError(errorText(failure, "The numbers could not be saved."));
            setBusy(false);
          }
        }}
      >
        <p className="admin-muted">
          {document.needs_numbers
            ? "Enter both numbers before editing. They appear on the cover sheet and in the file name."
            : "Change the document's numbers."}
        </p>
        <div className="admin-form">
          <label htmlFor="yokogawa-number">Yokogawa document number</label>
          <input
            id="yokogawa-number"
            value={yokogawa}
            onChange={(event) => setYokogawa(event.target.value)}
            maxLength={100}
            required
            autoFocus
          />
          <label htmlFor="purchaser-number">Purchaser document number</label>
          <input
            id="purchaser-number"
            value={purchaser}
            onChange={(event) => setPurchaser(event.target.value)}
            maxLength={100}
            required
          />
          <p className="admin-field-hint">Letters, digits, spaces and . _ / - ; start with a letter or digit.</p>
        </div>
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={busy} onClick={onClose}>
            {document.needs_numbers ? "Later" : "Cancel"}
          </button>
          <button className="admin-primary" disabled={busy}>
            {busy ? "Saving…" : "Save numbers"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/** Starts a PDF job and polls it until the file is ready. */
export function PdfButton({ documentId, revisionId, label = "Export PDF" }: { documentId: string; revisionId?: string; label?: string }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  async function start() {
    setError("");
    stop.current?.abort();
    stop.current = new AbortController();
    try {
      const queued = await exportPdf(documentId, revisionId);
      setJob(queued);
      const finished = await waitForJob(queued, setJob, stop.current.signal);
      if (finished.status === "succeeded" && finished.url) window.location.assign(finished.url);
      if (finished.status === "failed")
        setError(
          finished.error
            ? `The PDF could not be made: ${finished.error}`
            : "The PDF could not be made. Try again or ask an Admin.",
        );
    } catch (failure) {
      setJob(null);
      setError(errorText(failure, "The PDF could not be started."));
    }
  }

  const working = job && (job.status === "queued" || job.status === "running");
  return (
    <span className="doc-pdf">
      <button type="button" className="secondary" disabled={Boolean(working)} onClick={() => void start()}>
        {working ? (job?.stuck ? "Still waiting…" : "Making PDF…") : label}
      </button>
      {job?.status === "succeeded" && job.url && (
        <a className="admin-link" href={job.url}>
          Download PDF{job.revision ? ` (Rev ${job.revision})` : ""}
        </a>
      )}
      {(error || job?.stuck) && (
        <small className="doc-overdue-text" role="alert">
          {error || "This has waited over an hour. Ask an Admin to check the PDF worker."}
        </small>
      )}
    </span>
  );
}

export function PreviewButton({ document, revision, label = "Preview" }: { document: DocumentDetail; revision?: Revision; label?: string }) {
  const [open, setOpen] = useState<{ title: string; load: () => Promise<ViewerConfig> } | null>(null);
  return (
    <>
      <button
        type="button"
        className="secondary"
        onClick={() =>
          setOpen({
            title: `${document.name} Rev ${revision?.label ?? document.revision}`,
            load: () => previewDocument(document.id, revision?.id),
          })
        }
      >
        {label}
      </button>
      {open && <OfficeViewer title={open.title} load={open.load} onClose={() => setOpen(null)} />}
    </>
  );
}

export function RevisionsPanel({
  document,
  onChanged,
}: {
  document: DocumentDetail;
  onChanged: (document: DocumentDetail) => void;
}) {
  const { can } = useAuth();
  const [creating, setCreating] = useState(false);
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ordered = [...document.revisions].sort((a, b) => b.sequence - a.sequence);
  const [from, setFrom] = useState(ordered[1]?.id ?? "");
  const [to, setTo] = useState(ordered[0]?.id ?? "");
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const closed = useProjectClosed();
  const canRevise = !closed && document.status === "finalized" && can("document_content", "edit", document.project_id);

  async function compare() {
    setComparing(true);
    setError("");
    try {
      setComparison(await compareRevisions(document.id, from || undefined, to || undefined));
    } catch (failure) {
      setComparison(null);
      setError(errorText(failure, "The revisions could not be compared."));
    } finally {
      setComparing(false);
    }
  }

  return (
    <div className="doc-panel">
      <div className="doc-head">
        <h3>Revisions</h3>
        {canRevise && (
          <button type="button" className="admin-primary" onClick={() => setCreating(true)}>
            ＋ Start the next revision
          </button>
        )}
      </div>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Revision</th>
            <th scope="col">Created</th>
            <th scope="col">Highlights</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((revision) => (
            <tr key={revision.id}>
              <td>
                <strong>Rev {revision.label}</strong>
                {revision.id === document.revision_id && <span className="admin-you">Current</span>}
              </td>
              <td>{timeText(revision.created_at)}</td>
              <td>{revision.sequence === 1 ? "—" : revision.keep_highlights ? "Kept" : "Cleared"}</td>
              <td className="admin-actions-cell">
                <div className="admin-row-actions">
                  <PreviewButton document={document} revision={revision} />
                  {exportable(document, revision) && (
                    <>
                      <a className="button secondary" href={exportDocxUrl(document.id, revision.id)}>
                        Word
                      </a>
                      <PdfButton documentId={document.id} revisionId={revision.id} label="PDF" />
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {ordered.length > 1 && (
        <div className="doc-compare">
          <h3>Compare</h3>
          <div className="settings-inline">
            <label>
              From
              <select value={from} onChange={(event) => setFrom(event.target.value)}>
                {ordered.map((revision) => (
                  <option key={revision.id} value={revision.id}>
                    Rev {revision.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              To
              <select value={to} onChange={(event) => setTo(event.target.value)}>
                {ordered.map((revision) => (
                  <option key={revision.id} value={revision.id}>
                    Rev {revision.label}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="secondary" disabled={comparing || from === to} onClick={() => void compare()}>
              {comparing ? "Comparing…" : "Compare"}
            </button>
          </div>
          {comparison && <ComparisonView comparison={comparison} />}
        </div>
      )}

      {creating && (
        <Dialog title={`Start revision after ${document.revision}`} onClose={() => setCreating(false)}>
          <form
            onSubmit={async (event: FormEvent) => {
              event.preventDefault();
              setBusy(true);
              setError("");
              try {
                onChanged(await createRevision(document.id, keep));
                setCreating(false);
              } catch (failure) {
                setError(errorText(failure, "The revision could not be started."));
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="admin-muted">
              The sections are copied into the next revision label, and the document goes back to its Editor in editing.
            </p>
            <div className="admin-form" role="radiogroup" aria-label="Highlights">
              <label className="admin-check">
                <input type="radio" name="highlights" checked={!keep} onChange={() => setKeep(false)} />
                Clear the previous highlights
              </label>
              <label className="admin-check">
                <input type="radio" name="highlights" checked={keep} onChange={() => setKeep(true)} />
                Keep the previous highlights
              </label>
            </div>
            <div>
              <button className="secondary" type="button" disabled={busy} onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button className="admin-primary" disabled={busy}>
                {busy ? "Starting…" : "Start revision"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

const shown = (value: unknown) =>
  value === null || value === undefined || value === "" ? "—" : typeof value === "string" ? value : JSON.stringify(value);

export function ComparisonView({ comparison }: { comparison: Comparison }) {
  const [showDiff, setShowDiff] = useState(false);
  if (!comparison.changed)
    return <p className="map-check-ok">Rev {comparison.from_revision} and Rev {comparison.to_revision} have the same content.</p>;
  return (
    <div className="doc-changes">
      <p>
        <strong>
          {comparison.changes.length} {comparison.changes.length === 1 ? "change" : "changes"}
        </strong>{" "}
        from Rev {comparison.from_revision} to Rev {comparison.to_revision}
      </p>
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">Change</th>
            <th scope="col">Where</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {comparison.changes.slice(0, 200).map((change, index) => (
            <tr key={index}>
              <td>
                <span className={`doc-change doc-change-${change.action}`}>{change.action}</span> {change.kind}
              </td>
              <td>{change.location}</td>
              <td className="doc-change-text">{shown(change.before)}</td>
              <td className="doc-change-text">{shown(change.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {comparison.diff.length > 0 && (
        <>
          <button type="button" className="admin-link" onClick={() => setShowDiff(!showDiff)}>
            {showDiff ? "Hide the text diff" : "Show the text diff"}
          </button>
          {showDiff && (
            <pre className="doc-diff">
              {comparison.diff.map((line, index) => (
                <span
                  key={index}
                  className={line.startsWith("+") ? "doc-diff-add" : line.startsWith("-") ? "doc-diff-del" : undefined}
                >
                  {line}
                  {"\n"}
                </span>
              ))}
            </pre>
          )}
        </>
      )}
    </div>
  );
}

export function SubmissionsPanel({ document }: { document: DocumentDetail }) {
  const { can } = useAuth();
  const closed = useProjectClosed();
  const canRecord = !closed && can("document_list", "create", document.project_id);
  const [rows, setRows] = useState<Submission[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const choices = document.revisions.filter((revision) => exportable(document, revision));
  const [draft, setDraft] = useState({
    id: "",
    submitted_on: new Date().toISOString().slice(0, 10),
    customer_return_code: "",
    revision_id: choices.at(-1)?.id ?? "",
  });

  useEffect(() => {
    listSubmissions(document.id)
      .then(setRows)
      .catch((failure) => setError(errorText(failure, "Submissions could not be loaded.")));
  }, [document.id]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = {
        submitted_on: draft.submitted_on,
        customer_return_code: draft.customer_return_code.trim() || null,
      };
      const saved = draft.id
        ? await updateSubmission(draft.id, body)
        : await recordSubmission(document.id, { ...body, revision_id: draft.revision_id || null });
      setRows((list) =>
        (list ?? []).some((row) => row.id === saved.id)
          ? (list ?? []).map((row) => (row.id === saved.id ? saved : row))
          : [saved, ...(list ?? [])],
      );
      setDraft({ ...draft, id: "", customer_return_code: "" });
    } catch (failure) {
      setError(errorText(failure, "The submission could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="doc-panel">
      <h3>Customer submissions</h3>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {canRecord && (choices.length > 0 || draft.id) && (
        <form className="settings-inline" onSubmit={save} aria-label="Record a submission">
          {!draft.id && (
            <label>
              Revision
              <select value={draft.revision_id} onChange={(event) => setDraft({ ...draft, revision_id: event.target.value })}>
                {choices.map((revision) => (
                  <option key={revision.id} value={revision.id}>
                    Rev {revision.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Submitted on
            <input
              type="date"
              value={draft.submitted_on}
              onChange={(event) => setDraft({ ...draft, submitted_on: event.target.value })}
              required
            />
          </label>
          <label>
            Customer return code
            <input
              value={draft.customer_return_code}
              onChange={(event) => setDraft({ ...draft, customer_return_code: event.target.value })}
              maxLength={50}
              placeholder="e.g. Code 1"
            />
          </label>
          <button className="admin-primary" disabled={busy}>
            {draft.id ? "Save" : "Record submission"}
          </button>
          {draft.id && (
            <button type="button" className="secondary" onClick={() => setDraft({ ...draft, id: "", customer_return_code: "" })}>
              Cancel
            </button>
          )}
        </form>
      )}
      {canRecord && choices.length === 0 && (
        <p className="admin-muted">A revision can be recorded as submitted once it is finalized.</p>
      )}
      {!rows ? (
        <p className="admin-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="admin-muted">Not submitted to the customer yet.</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Revision</th>
              <th scope="col">Submitted on</th>
              <th scope="col">Return code</th>
              <th scope="col">Recorded by</th>
              {canRecord && (
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>Rev {row.revision}</td>
                <td>{dayText(row.submitted_on)}</td>
                <td>{row.customer_return_code ?? "—"}</td>
                <td>
                  {row.recorded_by ?? "—"}
                  <small>{timeText(row.recorded_at)}</small>
                </td>
                {canRecord && (
                  <td className="admin-actions-cell">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          id: row.id,
                          submitted_on: row.submitted_on.slice(0, 10),
                          customer_return_code: row.customer_return_code ?? "",
                        })
                      }
                    >
                      Edit
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const followLabels = { follow: "Follow the project", on: "On", off: "Off" };
const toFollow = (value: boolean | null) => (value === null ? "follow" : value ? "on" : "off");
const fromFollow = (value: string) => (value === "follow" ? null : value === "on");

export function DetailsPanel({
  document,
  onSaved,
}: {
  document: DocumentDetail;
  onSaved: (row: DocumentRow) => void;
}) {
  const { can } = useAuth();
  const closed = useProjectClosed();
  const planner = !closed && can("document_list", "create", document.project_id);
  const canEdit = !closed && can("document_list", "edit", document.project_id);
  const [scopes, setScopes] = useState<SimpleEntry[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [draft, setDraft] = useState({
    name: document.name,
    scope_id: document.scope_id ?? "",
    planned_submission_date: document.planned_submission_date?.slice(0, 10) ?? "",
    editor_id: document.editor_id ?? "",
    section_replacement: toFollow(document.section_replacement),
    placeholder_replacement: toFollow(document.placeholder_replacement),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    listScopes().then(setScopes).catch(() => undefined);
    listMembers(document.project_id).then(setMembers).catch(() => undefined);
  }, [document.project_id]);

  const editors = members.filter(
    (member) =>
      member.user_id === document.editor_id ||
      (member.is_active && (member.workflow_role === "editor" || member.workflow_role === "project_manager")),
  );

  return (
    <form
      className="doc-panel project-fields doc-details"
      onSubmit={async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setError("");
        setNotice("");
        try {
          onSaved(
            await updateDocument(document.id, {
              name: draft.name.trim(),
              scope_id: draft.scope_id || null,
              planned_submission_date: draft.planned_submission_date || null,
              editor_id: draft.editor_id || null,
              section_replacement: fromFollow(draft.section_replacement),
              placeholder_replacement: fromFollow(draft.placeholder_replacement),
            }),
          );
          setNotice("The document was saved.");
        } catch (failure) {
          setError(errorText(failure, "The document could not be saved."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Document name
        <input
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          disabled={!planner}
          maxLength={300}
          required
        />
      </label>
      <label>
        Scope
        <select value={draft.scope_id} onChange={(event) => setDraft({ ...draft, scope_id: event.target.value })} disabled={!planner}>
          <option value="">No scope</option>
          {/* Deactivated scopes are not offered, except the one already chosen. */}
          {scopes.filter((scope) => scope.is_active || scope.id === document.scope_id).map((scope) => (
            <option key={scope.id} value={scope.id}>
              {scope.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Planned submission date
        <input
          type="date"
          value={draft.planned_submission_date}
          onChange={(event) => setDraft({ ...draft, planned_submission_date: event.target.value })}
          disabled={!canEdit}
        />
      </label>
      <label>
        Editor
        <select value={draft.editor_id} onChange={(event) => setDraft({ ...draft, editor_id: event.target.value })} disabled={!planner}>
          <option value="">Nobody</option>
          {editors.map((member) => (
            <option key={member.user_id} value={member.user_id}>
              {member.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Section replacement
        <select
          value={draft.section_replacement}
          onChange={(event) => setDraft({ ...draft, section_replacement: event.target.value })}
          disabled={!planner}
        >
          {Object.entries(followLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Placeholders
        <select
          value={draft.placeholder_replacement}
          onChange={(event) => setDraft({ ...draft, placeholder_replacement: event.target.value })}
          disabled={!planner}
        >
          {Object.entries(followLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!planner && canEdit && (
        <p className="admin-field-hint project-wide">You can change the planned submission date. Other details are set by the Project Manager.</p>
      )}
      {error && (
        <p className="delete-error project-wide" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="admin-notice admin-notice-ok project-wide" role="status">
          {notice}
        </p>
      )}
      {canEdit && (
        <div className="project-wide">
          <button className="admin-primary" disabled={busy}>
            {busy ? "Saving…" : "Save details"}
          </button>
        </div>
      )}
    </form>
  );
}
