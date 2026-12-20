"use client";

import { useState } from "react";
import { cloneProject } from "../../lib/api/project-settings";
import type { Project } from "../../types/contracts";
import { ConfirmDialog, errorText } from "../admin/page-frame";

/** FRS 3.5 clone: a new Active project with the same details, options, team and defaults. */
export function CloneProjectDialog({
  project,
  onCancel,
  onCloned,
}: {
  project: Project;
  onCancel: () => void;
  onCloned: (clone: Project) => void;
}) {
  const [name, setName] = useState(`Copy of ${project.name}`.slice(0, 160));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function clone() {
    if (!name.trim()) {
      setError("Enter a name for the new project.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      onCloned(await cloneProject(project.id, name.trim()));
    } catch (failure) {
      setError(errorText(failure, "The project could not be cloned."));
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title={`Clone “${project.name}”?`}
      confirmLabel="Clone project"
      busyLabel="Cloning…"
      busy={busy}
      error={error}
      onCancel={onCancel}
      onConfirm={() => void clone()}
    >
      <p>
        The new project gets the same details, options, team and default Reviewer and Approver. Documents are not
        copied, and it starts as Active.
      </p>
      <div className="admin-form">
        <label htmlFor="clone-name">New project name</label>
        <input
          id="clone-name"
          value={name}
          maxLength={160}
          required
          onChange={(event) => setName(event.target.value)}
        />
      </div>
    </ConfirmDialog>
  );
}
