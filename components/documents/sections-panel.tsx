"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "../../lib/api/client";
import type { DocumentDetail } from "../../lib/api/documents";
import {
  addSection,
  deleteSection,
  importWord,
  listSections,
  reorderSections,
  replaceInRevision,
  searchRevision,
  sectionFile,
  type SearchResult,
  type Section,
} from "../../lib/api/sections";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog } from "../admin/page-frame";
import { Dialog, timeText } from "./doc-ui";
import { useProjectClosed } from "./project-closed";

const editorHref = (documentId: string, sectionId: string) =>
  `/documents/${documentId}/sections/${sectionId}`;

/** The document's sections as an outline (FRS 3.7). */
export function SectionsPanel({ document }: { document: DocumentDetail }) {
  const { user } = useAuth();
  const revisionId = document.revision_id;
  const closed = useProjectClosed();
  const canEdit = document.can_edit_content && !closed;
  const [sections, setSections] = useState<Section[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<{ after: string; level: number } | null>(null);
  const [toDelete, setToDelete] = useState<Section | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [importing, setImporting] = useState<File | null>(null);
  const [search, setSearch] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    if (!revisionId) return;
    listSections(revisionId)
      .then(setSections)
      .catch((failure) => setError(errorText(failure, "The sections could not be loaded.")));
  }, [revisionId]);

  useEffect(load, [load]);
  // Locks expire and change while the page is open; refresh now and then.
  useEffect(() => {
    const timer = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure, fallback));
    } finally {
      setBusy(false);
    }
  };

  const move = (index: number, delta: number) => {
    if (!sections || !revisionId) return;
    const order = sections.map((section) => section.id);
    const target = index + delta;
    [order[index], order[target]] = [order[target], order[index]];
    void run(async () => setSections(await reorderSections(revisionId, order)), "The order could not be changed.");
  };

  const download = (section: Section) =>
    void run(async () => {
      window.location.assign((await sectionFile(section.id)).url);
    }, "The file could not be downloaded.");

  if (!revisionId) return <p className="admin-muted">This document has no revision yet.</p>;

  return (
    <div className="doc-panel">
      <div className="doc-head">
        <h3>
          Sections {sections && <span className="admin-muted">{sections.length}</span>}
        </h3>
        <div className="admin-row-actions">
          <button type="button" className="secondary" onClick={() => setSearch(!search)} aria-expanded={search}>
            Find{canEdit ? " and replace" : ""}
          </button>
          {canEdit && (
            <>
              <button type="button" className="secondary" disabled={busy} onClick={() => fileInput.current?.click()}>
                Import Word file
              </button>
              <button
                type="button"
                className="admin-primary"
                onClick={() => setAdding({ after: sections?.at(-1)?.id ?? "", level: 1 })}
              >
                ＋ Add section
              </button>
            </>
          )}
        </div>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".docx"
        hidden
        aria-label="Word file to import"
        onChange={(event) => {
          setImporting(event.target.files?.[0] ?? null);
          event.target.value = "";
        }}
      />
      {!canEdit && !closed && (
        <p className="admin-muted">
          {document.workflow_stage === "editing"
            ? `Only ${document.editor ?? "the Editor"} can change the sections while the document is in editing.`
            : "The sections can be read. They are changed in editing."}
        </p>
      )}
      {canEdit && document.needs_numbers && (
        <p className="admin-notice admin-notice-error">Enter the document numbers before editing.</p>
      )}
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
      {search && <FindReplace revisionId={revisionId} documentId={document.id} canReplace={canEdit} onReplaced={load} />}
      {!sections && !error && <p className="admin-muted">Loading sections…</p>}
      {sections && sections.length === 0 && (
        <p className="loc-empty">No sections yet. {canEdit ? "Add one, or import a Word file." : ""}</p>
      )}
      {sections && sections.length > 0 && (
        <ol className="tpl-tree sec-tree" aria-label="Sections">
          {sections.map((section, index) => {
            const lockedByOther = section.locked_by_id && section.locked_by_id !== user?.id;
            const lockedByMe = section.locked_by_id && section.locked_by_id === user?.id;
            const front = section.is_front_matter;
            return (
              <li
                key={section.id}
                className={front ? "tpl-front" : undefined}
                style={{ paddingLeft: `${Math.max(0, section.level - 1) * 22 + 10}px` }}
              >
                <span className="sec-main">
                  <a className="tpl-title sec-title" href={editorHref(document.id, section.id)}>
                    {section.number && <b>{section.number}</b>}
                    {section.title}
                    {front && <em>Front matter</em>}
                  </a>
                  <small>
                    {section.edit_count > 0
                      ? `Edited ${section.edit_count} ${section.edit_count === 1 ? "time" : "times"}, last by ${section.updated_by ?? "someone"} ${timeText(section.updated_at)}`
                      : "Not edited yet"}
                  </small>
                </span>
                <span className="tpl-actions">
                  {section.locked_by && (
                    <span className={`sec-lock${lockedByMe ? " sec-lock-mine" : ""}`} title={`Until ${timeText(section.lock_expires_at)}`}>
                      🔒 {lockedByMe ? "You are editing" : `${section.locked_by} is editing`}
                    </span>
                  )}
                  <a className="button secondary" href={editorHref(document.id, section.id)}>
                    {canEdit && !lockedByOther ? "Edit" : "Open"}
                  </a>
                  <button type="button" className="map-icon" aria-label={`Download ${section.title}`} title="Download" onClick={() => download(section)}>
                    ⤓
                  </button>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        className="map-icon"
                        aria-label={`Move ${section.title} up`}
                        disabled={busy || front || index === 0 || sections[index - 1].is_front_matter}
                        onClick={() => move(index, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="map-icon"
                        aria-label={`Move ${section.title} down`}
                        disabled={busy || front || index === sections.length - 1}
                        onClick={() => move(index, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="map-icon"
                        aria-label={`Add a section after ${section.title}`}
                        title="Add a section after this one"
                        onClick={() => setAdding({ after: section.id, level: Math.max(1, section.level) })}
                      >
                        ＋
                      </button>
                      <button
                        type="button"
                        className="map-icon map-remove"
                        aria-label={`Delete ${section.title}`}
                        disabled={Boolean(lockedByOther)}
                        onClick={() => {
                          setDeleteError("");
                          setToDelete(section);
                        }}
                      >
                        ✕
                      </button>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {adding && sections && (
        <AddSectionDialog
          sections={sections}
          initial={adding}
          onClose={() => setAdding(null)}
          onAdd={(body) =>
            run(async () => {
              setSections(await addSection(revisionId, body));
              setAdding(null);
              setNotice(`“${body.title}” was added.`);
            }, "The section could not be added.")
          }
          busy={busy}
          error={error}
        />
      )}
      {toDelete && (
        <ConfirmDialog
          title={`Delete “${toDelete.title}”?`}
          confirmLabel="Delete section"
          busyLabel="Deleting…"
          danger
          busy={busy}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={async () => {
            setBusy(true);
            setDeleteError("");
            try {
              await deleteSection(toDelete.id);
              setToDelete(null);
              setNotice(`“${toDelete.title}” was deleted.`);
              load();
            } catch (failure) {
              setDeleteError(errorText(failure, "The section could not be deleted."));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>Its text is removed from this revision. Earlier revisions keep their copy.</p>
        </ConfirmDialog>
      )}
      {importing && (
        <ConfirmDialog
          title="Replace every section?"
          confirmLabel="Import and replace"
          busyLabel="Importing…"
          danger
          busy={busy}
          error=""
          onCancel={() => setImporting(null)}
          onConfirm={() =>
            void run(async () => {
              const rows = await importWord(revisionId, importing);
              setSections(rows);
              setNotice(`${importing.name} was split into ${rows.length} sections.`);
              setImporting(null);
            }, "The Word file could not be imported.")
          }
        >
          <p>
            The sections of revision {document.revision} are replaced by the headings of <strong>{importing.name}</strong>.
            This cannot be undone.
          </p>
        </ConfirmDialog>
      )}
    </div>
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
          <label htmlFor="section-after">Place it after</label>
          <select id="section-after" value={after} onChange={(event) => setAfter(event.target.value)}>
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {"  ".repeat(Math.max(0, section.level - 1))}
                {section.number ? `${section.number} ` : ""}
                {section.title}
              </option>
            ))}
          </select>
          <label htmlFor="section-level">Level</label>
          <select id="section-level" value={Math.min(level, maxLevel)} onChange={(event) => setLevel(Number(event.target.value))}>
            {Array.from({ length: maxLevel }, (_, index) => index + 1).map((value) => (
              <option key={value} value={value}>
                {value === 1 ? "1 — chapter" : `${value} — under the section above`}
              </option>
            ))}
          </select>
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

function FindReplace({
  revisionId,
  documentId,
  canReplace,
  onReplaced,
}: {
  revisionId: string;
  documentId: string;
  canReplace: boolean;
  onReplaced: () => void;
}) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = { query: query.trim(), match_case: matchCase, whole_word: wholeWord };

  async function find(event?: FormEvent) {
    event?.preventDefault();
    if (!options.query) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setResult(await searchRevision(revisionId, options));
    } catch (failure) {
      setError(errorText(failure, "The search failed."));
    } finally {
      setBusy(false);
    }
  }

  async function replace() {
    setBusy(true);
    setError("");
    try {
      const done = await replaceInRevision(revisionId, { ...options, replacement });
      setMessage(
        `${done.replaced} ${done.replaced === 1 ? "match was" : "matches were"} replaced.` +
          (done.skipped.length ? ` Skipped because they are open: ${done.skipped.map((item) => item.title).join(", ")}.` : ""),
      );
      setResult(null);
      onReplaced();
    } catch (failure) {
      setError(errorText(failure, "The text could not be replaced."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="sec-search" onSubmit={find} aria-label="Find in the document">
      <div className="settings-inline">
        <label>
          Find
          <input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={200} required autoFocus />
        </label>
        {canReplace && (
          <label>
            Replace with
            <input value={replacement} onChange={(event) => setReplacement(event.target.value)} maxLength={2000} />
          </label>
        )}
        <label className="admin-check">
          <input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.target.checked)} />
          Match case
        </label>
        <label className="admin-check">
          <input type="checkbox" checked={wholeWord} onChange={(event) => setWholeWord(event.target.checked)} />
          Whole word
        </label>
        <button className="secondary" disabled={busy}>
          Find
        </button>
        {canReplace && (
          <button type="button" className="admin-primary" disabled={busy || !options.query || !replacement} onClick={() => void replace()}>
            Replace all
          </button>
        )}
      </div>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="admin-notice admin-notice-ok" role="status">
          {message}
        </p>
      )}
      {result && (
        <div className="sec-results" role="status">
          <strong>
            {result.total} {result.total === 1 ? "match" : "matches"}
            {result.total ? ` in ${result.sections.length} ${result.sections.length === 1 ? "section" : "sections"}` : ""}
          </strong>
          <ul>
            {result.sections.map((item) => (
              <li key={item.section_id}>
                <a href={editorHref(documentId, item.section_id)}>{item.title}</a> — {item.total}
                <ul>
                  {item.matches.slice(0, 3).map((match, index) => (
                    <li key={index} className="admin-muted">
                      …{match.context ?? match.text}…
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
