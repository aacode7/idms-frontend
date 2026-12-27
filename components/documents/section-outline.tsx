"use client";

import { FormEvent, useRef, useState } from "react";
import { errorText } from "../../lib/api/client";
import type { Revision } from "../../lib/api/documents";
import {
  addSection,
  deleteSection,
  importWord,
  reorderSections,
  sectionFile,
  type Section,
} from "../../lib/api/sections";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog } from "../admin/page-frame";
import { RowMenu } from "../row-menu";
import { Dialog, timeText } from "./doc-ui";

export const sectionName = (section: Pick<Section, "number" | "title">) =>
  `${section.number ? `${section.number} ` : ""}${section.title}`;

/** The place after a section and everything under it. */
const endOf = (sections: Section[], index: number) => {
  let end = index + 1;
  while (end < sections.length && sections[end].level > sections[index].level) end += 1;
  return end;
};

/** The order with this section, and everything under it, before or after its neighbour; null when it has none. */
export function movedOrder(sections: Section[], index: number, direction: -1 | 1): string[] | null {
  const ids = sections.map((section) => section.id);
  const { level, is_front_matter: front } = sections[index];
  const end = endOf(sections, index);
  if (front) return null;
  if (direction === 1) {
    if (end >= sections.length || sections[end].level < level) return null;
    const next = endOf(sections, end);
    return [...ids.slice(0, index), ...ids.slice(end, next), ...ids.slice(index, end), ...ids.slice(next)];
  }
  let before = index - 1;
  while (before >= 0 && sections[before].level > level) before -= 1;
  if (before < 0 || sections[before].level < level || sections[before].is_front_matter) return null;
  return [...ids.slice(0, before), ...ids.slice(index, end), ...ids.slice(before, index), ...ids.slice(end)];
}

type WordFile = { file: File; after: Section | null };

/** The document's sections beside the text (FRS 3.7). The Editor also adds, moves and deletes them here. */
export function SectionOutline({
  revision,
  sections,
  current,
  canEdit,
  onOpen,
  onChanged,
}: {
  revision: Revision;
  sections: Section[];
  /** The open section; null shows the whole document. */
  current: string | null;
  canEdit: boolean;
  onOpen: (sectionId: string | null) => void;
  onChanged: (sections: Section[] | null, notice: string) => void;
}) {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState<{ after: string; level: number } | null>(null);
  const [toDelete, setToDelete] = useState<Section | null>(null);
  const [word, setWord] = useState<WordFile | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileAfter = useRef<Section | null>(null);

  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure, fallback));
    } finally {
      setBusy(false);
    }
  };
  const start = (open: () => void) => () => {
    setError("");
    open();
  };
  const pickFile = (after: Section | null) =>
    start(() => {
      fileAfter.current = after;
      fileInput.current?.click();
    });
  const readFile = (file: File, after: Section | null) =>
    run(async () => {
      const before = new Set(sections.map((section) => section.id));
      const rows = await importWord(revision.id, file, after?.id);
      const count = after ? rows.filter((row) => !before.has(row.id)).length : rows.length;
      setWord(null);
      onChanged(rows, `${count} ${count === 1 ? "section" : "sections"} came from ${file.name}.`);
    }, "The Word file could not be added.");

  const wanted = query.trim().toLowerCase();
  const shown = wanted ? sections.filter((section) => sectionName(section).toLowerCase().includes(wanted)) : sections;
  const last = sections.at(-1) ?? null;

  return (
    <nav className="ws-outline" aria-label="Sections">
      <div className="ws-outline-head">
        <strong>Sections</strong>
        {canEdit && (
          <RowMenu label="Add to the document" text="＋ Add">
            <button type="button" onClick={start(() => setAdding({ after: last?.id ?? "", level: 1 }))}>
              New section
            </button>
            {last && (
              <button type="button" onClick={pickFile(last)}>
                Sections from a Word file
              </button>
            )}
            <button type="button" onClick={pickFile(null)}>
              {last ? "Replace all with a Word file" : "Sections from a Word file"}
            </button>
          </RowMenu>
        )}
      </div>
      {sections.length > 12 && (
        <input
          type="search"
          aria-label="Find a section"
          placeholder="Find a section"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {error && !adding && !toDelete && !word && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      <ol>
        <li className={current === null ? "is-open" : undefined}>
          <button type="button" className="ws-open" aria-current={current === null || undefined} onClick={() => onOpen(null)}>
            Whole document
          </button>
        </li>
        {shown.map((section) => {
          const index = sections.indexOf(section);
          const other = section.locked_by_id && section.locked_by_id !== user?.id;
          const up = movedOrder(sections, index, -1);
          const down = movedOrder(sections, index, 1);
          const move = (order: string[]) => () =>
            void run(async () => onChanged(await reorderSections(revision.id, order), ""), "The order could not be changed.");
          return (
            <li key={section.id} className={current === section.id ? "is-open" : undefined}>
              <button
                type="button"
                className="ws-open"
                aria-current={current === section.id || undefined}
                style={{ paddingLeft: `${Math.max(0, section.level - 1) * 14 + 10}px` }}
                title={
                  section.edit_count > 0
                    ? `${sectionName(section)}\nLast edited by ${section.updated_by ?? "someone"}, ${timeText(section.updated_at)}`
                    : sectionName(section)
                }
                onClick={() => onOpen(section.id)}
              >
                {section.number && <b>{section.number}</b>}
                <span>
                  {section.is_front_matter ? "Front matter" : section.title}
                  {revision.sequence > 1 && section.edit_count > 0 && <em>Edited in Rev {revision.label}</em>}
                  {section.locked_by && <small>🔒 {other ? `${section.locked_by} is editing` : "You are editing"}</small>}
                </span>
              </button>
              <RowMenu label={`More for ${section.title}`} text="⋯">
                {canEdit && (
                  <>
                    <button type="button" onClick={start(() => setAdding({ after: section.id, level: Math.max(1, section.level) }))}>
                      Add a section after it
                    </button>
                    <button type="button" onClick={pickFile(section)}>
                      Add a Word file after it
                    </button>
                    <button type="button" disabled={busy || !up} onClick={up ? move(up) : undefined}>
                      Move up
                    </button>
                    <button type="button" disabled={busy || !down} onClick={down ? move(down) : undefined}>
                      Move down
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => window.location.assign((await sectionFile(section.id)).url), "The file could not be downloaded.")
                  }
                >
                  Download as Word
                </button>
                {canEdit && (
                  <button type="button" className="row-menu-danger" disabled={Boolean(other)} onClick={start(() => setToDelete(section))}>
                    Delete
                  </button>
                )}
              </RowMenu>
            </li>
          );
        })}
      </ol>
      {wanted && shown.length === 0 && <p className="admin-muted">No section has this in its title.</p>}
      <input
        ref={fileInput}
        type="file"
        accept=".docx"
        hidden
        aria-label="Word file with sections"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          // Into an empty document there is nothing to choose or to lose.
          if (sections.length === 0) void readFile(file, null);
          else setWord({ file, after: fileAfter.current });
        }}
      />

      {adding && (
        <AddSectionDialog
          sections={sections}
          initial={adding}
          busy={busy}
          error={error}
          onClose={() => setAdding(null)}
          onAdd={(body) =>
            void run(async () => {
              const rows = await addSection(revision.id, body);
              setAdding(null);
              onChanged(rows, `“${body.title}” was added.`);
            }, "The section could not be added.")
          }
        />
      )}
      {toDelete && (
        <ConfirmDialog
          title={`Delete “${toDelete.title}”?`}
          confirmLabel="Delete section"
          busyLabel="Deleting…"
          danger
          busy={busy}
          error={error}
          onCancel={() => setToDelete(null)}
          onConfirm={() =>
            void run(async () => {
              await deleteSection(toDelete.id);
              setToDelete(null);
              onChanged(null, `“${toDelete.title}” was deleted.`);
            }, "The section could not be deleted.")
          }
        >
          <p>Its text is removed from this revision. Earlier revisions keep their copy.</p>
        </ConfirmDialog>
      )}
      {word && (
        <ConfirmDialog
          title={word.after ? "Add the sections of this file?" : "Replace every section?"}
          confirmLabel={word.after ? "Add sections" : "Replace all"}
          busyLabel="Reading the file…"
          danger={!word.after}
          busy={busy}
          error={error}
          onCancel={() => setWord(null)}
          onConfirm={() => void readFile(word.file, word.after)}
        >
          {word.after ? (
            <p>
              Every heading of <strong>{word.file.name}</strong> becomes a section after “{sectionName(word.after)}”. Text before its first heading is
              left out.
            </p>
          ) : (
            <p>
              The sections of revision {revision.label} are replaced by those of <strong>{word.file.name}</strong>. This cannot be undone.
            </p>
          )}
        </ConfirmDialog>
      )}
    </nav>
  );
}

function AddSectionDialog({
  sections,
  initial,
  busy,
  error,
  onClose,
  onAdd,
}: {
  sections: Section[];
  initial: { after: string; level: number };
  busy: boolean;
  error: string;
  onClose: () => void;
  onAdd: (body: { title: string; level: number; after_section_id: string | null }) => void;
}) {
  const [title, setTitle] = useState("");
  const [after, setAfter] = useState(initial.after);
  const [level, setLevel] = useState(initial.level);
  const above = sections.find((section) => section.id === after);
  const maxLevel = Math.min(9, (above?.level ?? 0) + 1);
  return (
    <Dialog title="Add a section" onClose={onClose}>
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          onAdd({ title: title.trim(), level: Math.min(level, maxLevel), after_section_id: after || null });
        }}
      >
        <div className="admin-form">
          <label htmlFor="section-title">Heading</label>
          <input id="section-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={300} required autoFocus />
          {sections.length > 0 && (
            <>
              <label htmlFor="section-after">Place it after</label>
              <select id="section-after" value={after} onChange={(event) => setAfter(event.target.value)}>
                {sections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {"\u00a0\u00a0".repeat(Math.max(0, section.level - 1))}
                    {sectionName(section)}
                  </option>
                ))}
              </select>
            </>
          )}
          {maxLevel > 1 && (
            <>
              <label htmlFor="section-level">Level</label>
              <select id="section-level" value={Math.min(level, maxLevel)} onChange={(event) => setLevel(Number(event.target.value))}>
                {Array.from({ length: maxLevel }, (_, index) => index + 1).map((value) => (
                  <option key={value} value={value}>
                    {value === 1 ? "1, a chapter" : `${value}, under the section above`}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        {error && (
          <p className="delete-error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="secondary" type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="admin-primary" disabled={busy}>
            {busy ? "Adding…" : "Add section"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
