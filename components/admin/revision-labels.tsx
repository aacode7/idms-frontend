"use client";

import { useState, type KeyboardEvent } from "react";
import { errorText } from "../../lib/api/client";
import { addPatternLabel, editPatternLabel, type RevisionPattern } from "../../lib/api/master-data";

export type NewLabel = { label: string; description: string };

/** Enter inside a small editor must not send the form around it. */
const onEnter = (action: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  action();
};

/** The revisions of a new pattern, in the order documents will take them. */
export function NewLabels({ labels, onChange }: { labels: NewLabel[]; onChange: (labels: NewLabel[]) => void }) {
  const set = (index: number, patch: Partial<NewLabel>) =>
    onChange(labels.map((item, at) => (at === index ? { ...item, ...patch } : item)));
  const move = (index: number, by: number) => {
    const next = [...labels];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  };
  const add = () => onChange([...labels, { label: "", description: "" }]);
  return (
    <fieldset className="rp-labels">
      <legend className="field-required">Revisions, in order</legend>
      <p className="rp-hint">A new document starts with the first one. Each new revision takes the next.</p>
      <ol>
        {labels.map((item, index) => (
          <li key={index}>
            <span className="rp-position">{index + 1}</span>
            <input
              aria-label={`Revision name ${index + 1}`}
              placeholder="A"
              value={item.label}
              maxLength={50}
              autoFocus={index > 0 && index === labels.length - 1 && !item.label}
              onChange={(event) => set(index, { label: event.target.value })}
              onKeyDown={onEnter(add)}
            />
            <input
              aria-label={`Revision description ${index + 1}`}
              placeholder="Issued for Review"
              value={item.description}
              maxLength={300}
              onChange={(event) => set(index, { description: event.target.value })}
              onKeyDown={onEnter(add)}
            />
            {labels.length > 1 && (
              <span className="rp-tools">
                <button type="button" className="secondary" aria-label={`Move revision ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  ↑
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Move revision ${index + 1} down`}
                  disabled={index === labels.length - 1}
                  onClick={() => move(index, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="secondary"
                  aria-label={`Remove revision ${index + 1}`}
                  onClick={() => onChange(labels.filter((_, at) => at !== index))}
                >
                  ✕
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
      <button type="button" className="secondary rp-add" onClick={add}>
        ＋ Add revision
      </button>
      <p className="rp-hint">
        <strong>Check the order before you add the pattern.</strong> Later you can rename revisions and add new ones at
        the end, but not move or remove them.
      </p>
    </fieldset>
  );
}

/** An existing pattern: fixed order, rename one revision at a time, add at the end. */
export function PatternLabels({
  pattern,
  onSaved,
  onEditing,
}: {
  pattern: RevisionPattern;
  onSaved: (pattern: RevisionPattern) => void;
  /** A revision is being typed and not saved yet. */
  onEditing: (editing: boolean) => void;
}) {
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const edit = (position: number | "new" | null) => {
    const current = pattern.labels.find((item) => item.position === position);
    setEditing(position);
    onEditing(position !== null);
    setLabel(current?.label ?? "");
    setDescription(current?.description ?? "");
    setError("");
  };

  async function save() {
    onEditing(true); // clears an older message of the form around this
    const body = { label: label.trim(), description: description.trim() };
    if (!body.label || !body.description) {
      setError("Give the revision a name and a description.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const saved =
        editing === "new"
          ? await addPatternLabel(pattern.id, body)
          : await editPatternLabel(pattern.id, editing as number, body);
      onSaved(saved);
      setNotice(editing === "new" ? `Revision ${body.label} was added at the end.` : `Revision ${body.label} was saved.`);
      edit(null);
    } catch (failure) {
      setError(errorText(failure, "The revision could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const editor = (
    <span className="rp-edit">
      <input
        aria-label="Revision name"
        placeholder="A"
        value={label}
        maxLength={50}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={onEnter(() => void save())}
        autoFocus
      />
      <input
        aria-label="Revision description"
        placeholder="Issued for Review"
        value={description}
        maxLength={300}
        onChange={(event) => setDescription(event.target.value)}
        onKeyDown={onEnter(() => void save())}
      />
      <button type="button" className="admin-primary" disabled={busy} onClick={() => void save()}>
        {busy ? "Saving…" : "Save revision"}
      </button>
      <button type="button" className="secondary" aria-label="Cancel this revision" disabled={busy} onClick={() => edit(null)}>
        Cancel
      </button>
    </span>
  );

  return (
    <fieldset className="rp-labels">
      <legend>Revisions, in order</legend>
      <p className="rp-hint">
        Changes here are saved at once. A new name also shows on documents that already have this revision.
      </p>
      <ol aria-label="Revisions">
        {pattern.labels.map((item) => (
          <li key={item.position}>
            <span className="rp-position">{item.position}</span>
            {editing === item.position ? (
              editor
            ) : (
              <>
                <strong>{item.label}</strong>
                <span className="rp-description">{item.description}</span>
                <button
                  type="button"
                  className="secondary rp-edit-button"
                  aria-label={`Edit revision ${item.label}`}
                  disabled={editing !== null}
                  onClick={() => {
                    setNotice("");
                    edit(item.position);
                  }}
                >
                  Edit
                </button>
              </>
            )}
          </li>
        ))}
        {editing === "new" && (
          <li>
            <span className="rp-position">{pattern.labels.length + 1}</span>
            {editor}
          </li>
        )}
      </ol>
      {editing === null && (
        <button
          type="button"
          className="secondary rp-add"
          onClick={() => {
            setNotice("");
            edit("new");
          }}
        >
          ＋ Add revision at the end
        </button>
      )}
      {error && (
        <p className="delete-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="rp-saved" role="status">
          ✓ {notice}
        </p>
      )}
    </fieldset>
  );
}
