"use client";

import { useState, type FormEvent } from "react";
import { errorText } from "../../lib/api/client";
import {
  createMaster,
  masterKinds,
  updateMaster,
  type Company,
  type MasterKind,
  type MasterRow,
  type RevisionPattern,
  type SimpleEntry,
} from "../../lib/api/master-data";
import { NewLabels, PatternLabels, type NewLabel } from "./revision-labels";

export const nameOf = (kind: MasterKind, row: MasterRow) =>
  kind === "companies" ? (row as Company).affiliate : (row as SimpleEntry).name;

const clean = (value: string) => value.trim().replace(/\s+/g, " ");

type Draft = {
  name: string;
  description: string;
  code: string;
  location_id: string;
  address: string;
  /** New patterns only; an existing pattern saves its revisions one by one. */
  labels: NewLabel[];
  is_active: boolean;
};

function draftFor(row: MasterRow | null): Draft {
  const company = row as Company | null;
  const simple = row as SimpleEntry | null;
  return {
    name: simple?.name ?? company?.affiliate ?? "",
    description: simple?.description ?? "",
    code: company?.code ?? "",
    location_id: company?.location_id ?? "",
    address: company?.address ?? "",
    labels: [{ label: "", description: "" }],
    is_active: row?.is_active ?? true,
  };
}

/** The body PUT and POST expect for this list. */
function bodyFor(kind: MasterKind, draft: Draft, isNew: boolean) {
  const { is_active } = draft;
  if (kind === "companies")
    return {
      code: clean(draft.code),
      affiliate: clean(draft.name),
      location_id: draft.location_id || null,
      address: draft.address.trim() || null,
      is_active,
    };
  if (kind === "revision-patterns")
    return {
      name: clean(draft.name),
      is_active,
      ...(isNew && {
        labels: draft.labels
          .map((item) => ({ label: clean(item.label), description: clean(item.description) }))
          .filter((item) => item.label || item.description),
      }),
    };
  return {
    name: clean(draft.name),
    ...(kind !== "locations" && { description: draft.description.trim() || null }),
    is_active,
  };
}

export const statusBody = (kind: MasterKind, row: MasterRow, isActive: boolean) =>
  bodyFor(kind, { ...draftFor(row), is_active: isActive }, false);

/** What is wrong with the form, in one sentence; empty when it can be sent. */
function problemOf(kind: MasterKind, draft: Draft, isNew: boolean, id: string | undefined, rows: MasterRow[]) {
  const { title } = masterKinds[kind];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const others = rows.filter((row) => row.id !== id);
  if (kind === "companies") {
    if (!clean(draft.code)) return "Enter the company code.";
    if (!clean(draft.name)) return "Enter the name of the Yokogawa affiliate.";
    const taken = (others as Company[]).find((row) => same(row.code, clean(draft.code)));
    return taken ? `The company code ${taken.code} already belongs to ${taken.affiliate}.` : "";
  }
  if (!clean(draft.name)) return `Enter the ${title.toLowerCase()}.`;
  if ((others as SimpleEntry[]).some((row) => same(row.name, clean(draft.name))))
    return `${clean(draft.name)} is already in the list.`;
  if (kind !== "revision-patterns" || !isNew) return "";
  const labels = draft.labels.filter((item) => item.label.trim() || item.description.trim());
  if (!labels.length) return "Add at least one revision.";
  if (labels.some((item) => !item.label.trim() || !item.description.trim()))
    return "Every revision needs a name and a description.";
  if (new Set(labels.map((item) => clean(item.label).toLowerCase())).size !== labels.length)
    return "Each revision name can be used only once.";
  return "";
}

/** Add or edit one entry of a master list. */
export function MasterDataForm({
  kind,
  row,
  rows,
  locations,
  onClose,
  onSaved,
}: {
  kind: MasterKind;
  /** null: a new entry. */
  row: MasterRow | null;
  rows: MasterRow[];
  locations: SimpleEntry[];
  onClose: () => void;
  /** `done`: the form is finished; false when only a revision was saved. */
  onSaved: (saved: MasterRow, done: boolean) => void;
}) {
  const meta = masterKinds[kind];
  const [draft, setDraft] = useState(() => draftFor(row));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [labelOpen, setLabelOpen] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (labelOpen) {
      setError("Save or cancel the revision you are editing first.");
      return;
    }
    const problem = problemOf(kind, draft, !row, row?.id, rows);
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      const body = bodyFor(kind, draft, !row) as never;
      onSaved((row ? await updateMaster(kind, row.id, body) : await createMaster(kind, body)) as MasterRow, true);
    } catch (failure) {
      setError(errorText(failure, "Could not save. Try again."));
      setSaving(false);
    }
  }

  return (
    <div className="delete-backdrop" role="presentation">
      <form
        className={`delete-dialog admin-dialog md-dialog${kind === "revision-patterns" ? " md-dialog-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="master-form-title"
        noValidate
        onSubmit={save}
      >
        <h2 id="master-form-title">{row ? `Edit ${nameOf(kind, row)}` : `Add ${meta.title}`}</h2>
        <div className="admin-form">
          {kind === "companies" && (
            <>
              <label htmlFor="master-code">
                <span className="field-required">Company Code</span>
              </label>
              <input
                id="master-code"
                value={draft.code}
                onChange={(event) => set({ code: event.target.value })}
                maxLength={50}
                placeholder="e.g. YIL"
                required
                autoFocus
              />
            </>
          )}
          <label htmlFor="master-name">
            <span className="field-required">{kind === "revision-patterns" ? "Pattern Name" : meta.title}</span>
          </label>
          <input
            id="master-name"
            value={draft.name}
            onChange={(event) => set({ name: event.target.value })}
            maxLength={200}
            placeholder={meta.placeholder}
            required
            autoFocus={kind !== "companies"}
          />
          {(kind === "scopes" || kind === "customer-types") && (
            <>
              <label htmlFor="master-description">{meta.title} Description</label>
              <textarea
                id="master-description"
                value={draft.description}
                onChange={(event) => set({ description: event.target.value })}
                maxLength={2000}
                rows={3}
              />
            </>
          )}
          {kind === "revision-patterns" &&
            (row ? (
              <PatternLabels
                pattern={row as RevisionPattern}
                onSaved={(saved) => onSaved(saved, false)}
                onEditing={(open) => {
                  setLabelOpen(open);
                  setError("");
                }}
              />
            ) : (
              <NewLabels labels={draft.labels} onChange={(labels) => set({ labels })} />
            ))}
          {kind === "companies" && (
            <>
              <label htmlFor="master-location">Location</label>
              <select
                id="master-location"
                value={draft.location_id}
                onChange={(event) => set({ location_id: event.target.value })}
              >
                <option value="">None</option>
                {locations
                  .filter((location) => location.is_active || location.id === draft.location_id)
                  .map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                      {location.is_active ? "" : " (inactive)"}
                    </option>
                  ))}
              </select>
              <p className="admin-field-hint">New projects fill in the affiliate&apos;s location from here.</p>
              <label htmlFor="master-address">Company Address</label>
              <textarea
                id="master-address"
                value={draft.address}
                onChange={(event) => set({ address: event.target.value })}
                maxLength={2000}
                rows={3}
              />
            </>
          )}
          <label className="admin-check">
            <input
              type="checkbox"
              checked={draft.is_active}
              onChange={(event) => set({ is_active: event.target.checked })}
            />
            Active
          </label>
          <p className="md-check-hint">Inactive entries are not offered for new work. Whatever uses them already keeps them.</p>
        </div>
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button className="admin-primary" disabled={saving}>
            {saving ? "Saving…" : row ? "Save" : `Add ${meta.title}`}
          </button>
        </div>
      </form>
    </div>
  );
}
