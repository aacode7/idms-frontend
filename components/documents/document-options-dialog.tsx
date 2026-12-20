"use client";

import { useEffect, useState, type FormEvent } from "react";
import { getDocumentOptions, setDocumentOptions } from "../../lib/api/project-settings";
import type { DocumentOptions } from "../../types/contracts";
import { errorText } from "../admin/page-frame";

type Choice = "project" | "on" | "off";
const toChoice = (value: boolean | null): Choice => (value === null ? "project" : value ? "on" : "off");
const fromChoice = (choice: Choice): boolean | null => (choice === "project" ? null : choice === "on");

/** FRS 3.5: override the project's section and placeholder replacement for one document. */
export function DocumentOptionsDialog({
  document,
  canEdit,
  onClose,
}: {
  document: { id: string; filename: string };
  canEdit: boolean;
  onClose: () => void;
}) {
  const [options, setOptions] = useState<DocumentOptions | null>(null);
  const [section, setSection] = useState<Choice>("project");
  const [placeholder, setPlaceholder] = useState<Choice>("project");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    getDocumentOptions(document.id)
      .then((value) => {
        if (cancelled) return;
        setOptions(value);
        setSection(toChoice(value.section_replacement));
        setPlaceholder(toChoice(value.placeholder_replacement));
      })
      .catch((failure) => !cancelled && setError(errorText(failure, "The options could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [document.id]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await setDocumentOptions(document.id, {
        section_replacement: fromChoice(section),
        placeholder_replacement: fromChoice(placeholder),
      });
      onClose();
    } catch (failure) {
      setError(errorText(failure, "The options could not be saved."));
      setSaving(false);
    }
  }

  // What "Same as the project" means now: the project's value (the effective one when not overridden).
  const projectValue = (own: boolean | null, effective: boolean) => (own === null ? effective : null);
  const projectLabel = (own: boolean | null | undefined, effective: boolean | undefined) => {
    if (own === undefined || effective === undefined) return "Same as the project";
    const value = projectValue(own, effective);
    return value === null ? "Same as the project" : `Same as the project (${value ? "on" : "off"})`;
  };

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-options-title"
        onSubmit={save}
        onKeyDown={(event) => event.key === "Escape" && !saving && onClose()}
      >
        <h2 id="document-options-title">Document options</h2>
        <p>{document.filename}</p>
        {options === null && !error ? (
          <p className="admin-muted">Loading…</p>
        ) : (
          <fieldset className="admin-form" disabled={!canEdit || saving || options === null}>
            <label htmlFor="document-section-replacement">Section replacement</label>
            <select
              id="document-section-replacement"
              value={section}
              onChange={(event) => setSection(event.target.value as Choice)}
            >
              <option value="project">
                {projectLabel(options?.section_replacement, options?.effective_section_replacement)}
              </option>
              <option value="on">On for this document</option>
              <option value="off">Off for this document</option>
            </select>
            <p className="admin-field-hint">Off: sections cannot be merged into this document when it is the master.</p>
            <label htmlFor="document-placeholder-replacement">Placeholder replacement</label>
            <select
              id="document-placeholder-replacement"
              value={placeholder}
              onChange={(event) => setPlaceholder(event.target.value as Choice)}
            >
              <option value="project">
                {projectLabel(options?.placeholder_replacement, options?.effective_placeholder_replacement)}
              </option>
              <option value="on">On for this document</option>
              <option value="off">Off for this document</option>
            </select>
            <p className="admin-field-hint">Off: the &lt;…&gt; fields are shown locked in the editor.</p>
          </fieldset>
        )}
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button type="button" className="secondary" disabled={saving} onClick={onClose}>
            {canEdit ? "Cancel" : "Close"}
          </button>
          {canEdit && (
            <button type="submit" className="admin-primary" disabled={saving || options === null}>
              {saving ? "Saving…" : "Save options"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
