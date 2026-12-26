"use client";

import { FormEvent, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import {
  changeStatus,
  cloneProject,
  statusLabels,
  type Project,
  type ProjectStatus,
} from "../../lib/api/projects";

function Dialog({
  title,
  children,
  busy,
  error,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  title: string;
  children: ReactNode;
  busy: boolean;
  error: string;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog project-small"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <h2>{title}</h2>
        <div className="admin-form">{children}</div>
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="admin-primary" disabled={busy}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Every status change needs a reason (FRS 3.5); it is kept in the history. */
export function StatusDialog({
  project,
  onCancel,
  onSaved,
}: {
  project: Project;
  onCancel: () => void;
  onSaved: (project: Project) => void;
}) {
  const choices = (Object.keys(statusLabels) as ProjectStatus[]).filter(
    (status) => status !== project.status,
  );
  const [status, setStatus] = useState<ProjectStatus>(choices[0]);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      title={`Change the status of ${project.name}`}
      busy={busy}
      error={error}
      submitLabel="Change status"
      onCancel={onCancel}
      onSubmit={async () => {
        if (!reason.trim()) {
          setError("Write a reason.");
          return;
        }
        setBusy(true);
        setError("");
        try {
          onSaved(await changeStatus(project.id, status, reason.trim()));
        } catch (failure) {
          setError(errorText(failure, "The status could not be changed."));
          setBusy(false);
        }
      }}
    >
      <p className="admin-muted">
        Now: <strong>{statusLabels[project.status]}</strong>
      </p>
      <label htmlFor="project-status">New status</label>
      <select
        id="project-status"
        value={status}
        onChange={(event) => setStatus(event.target.value as ProjectStatus)}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {statusLabels[choice]}
          </option>
        ))}
      </select>
      {status !== "active" && (
        <p className="admin-field-hint">
          Until the project is active again, people can only view and export it.
        </p>
      )}
      <label htmlFor="status-reason" className="field-required">Reason</label>
      <textarea
        id="status-reason"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        maxLength={2000}
        rows={3}
        required
      />
    </Dialog>
  );
}

/** A clone copies the details, team and scope defaults, not the documents. */
export function CloneDialog({
  project,
  onCancel,
  onSaved,
}: {
  project: Project;
  onCancel: () => void;
  onSaved: (project: Project) => void;
}) {
  const [name, setName] = useState(`${project.name} (copy)`);
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog
      title={`Clone ${project.name}`}
      busy={busy}
      error={error}
      submitLabel="Clone project"
      onCancel={onCancel}
      onSubmit={async () => {
        if (!name.trim() || !number.trim()) {
          setError("Give the new project a name and a number.");
          return;
        }
        setBusy(true);
        setError("");
        try {
          onSaved(
            await cloneProject(project.id, {
              name: name.trim(),
              project_number: number.trim(),
            }),
          );
        } catch (failure) {
          setError(errorText(failure, "The project could not be cloned."));
          setBusy(false);
        }
      }}
    >
      <p className="admin-muted">
        The new project gets the same customer, affiliate, settings, team and
        scope defaults. Documents and uploaded sections are not copied.
        {project.cover_sheet_mode === "project" &&
          " It starts with the generic cover sheet, because this one is made for the first project."}
      </p>
      <label htmlFor="clone-name" className="field-required">Project name</label>
      <input
        id="clone-name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={300}
        required
        autoFocus
      />
      <label htmlFor="clone-number" className="field-required">Project number</label>
      <input
        id="clone-number"
        value={number}
        onChange={(event) => setNumber(event.target.value)}
        maxLength={100}
        required
      />
    </Dialog>
  );
}
