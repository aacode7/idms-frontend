"use client";

import { useState, type FormEvent } from "react";
import { updateDocumentNumbers } from "../../lib/api/search";
import type { Document } from "../../types/contracts";
import { errorText } from "../admin/page-frame";

/** Set or clear a document's Yokogawa and Purchaser numbers (FRS 3.2, found by global search). */
export function DocumentNumbersDialog({
  document,
  onSaved,
  onClose,
}: {
  document: Pick<Document, "id" | "filename" | "yokogawa_number" | "purchaser_number">;
  onSaved: (updated: Document) => void;
  onClose: () => void;
}) {
  const [yokogawa, setYokogawa] = useState(document.yokogawa_number ?? "");
  const [purchaser, setPurchaser] = useState(document.purchaser_number ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      onSaved(
        await updateDocumentNumbers(document.id, {
          yokogawa_number: yokogawa.trim(),
          purchaser_number: purchaser.trim(),
        }),
      );
    } catch (failure) {
      setError(errorText(failure, "The numbers could not be saved."));
      setSaving(false);
    }
  }

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className="delete-dialog admin-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-numbers-title"
        onSubmit={save}
        onKeyDown={(event) => event.key === "Escape" && !saving && onClose()}
      >
        <h2 id="document-numbers-title">Document numbers</h2>
        <p>{document.filename}</p>
        <div className="admin-form">
          <label htmlFor="document-yokogawa-number">Yokogawa number</label>
          <input
            id="document-yokogawa-number"
            value={yokogawa}
            maxLength={100}
            autoFocus
            onChange={(event) => setYokogawa(event.target.value)}
          />
          <label htmlFor="document-purchaser-number">Purchaser number</label>
          <input
            id="document-purchaser-number"
            value={purchaser}
            maxLength={100}
            onChange={(event) => setPurchaser(event.target.value)}
          />
          <p className="admin-field-hint">Leave a number empty to clear it. Changes are recorded in the audit trail.</p>
        </div>
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button type="button" className="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="admin-primary" disabled={saving}>
            {saving ? "Saving…" : "Save numbers"}
          </button>
        </div>
      </form>
    </div>
  );
}
