"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import type { DocumentDetail, FieldReport, Revision } from "../../lib/api/documents";
import { listSections, type Section } from "../../lib/api/sections";
import { projectRole } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { CommentsPanel } from "./comments-panel";
import { SectionFrame, WholeDocument } from "./document-frames";
import { FieldsPanel } from "./fields-panel";
import { FindReplace } from "./find-replace";
import { sectionName, SectionOutline } from "./section-outline";

type Side = "comments" | "find" | "fields" | null;

/** Changes when any section was edited, added, moved or removed. */
const signature = (sections: Section[] | null) => (sections ?? []).map((section) => `${section.id}:${section.edit_count}`).join();

/** `?section=` and `?revision=` keep the place when the page is reloaded or the link is shared. */
export function keepInAddress(change: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(change)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state, "", url);
}

/** The edits ONLYOFFICE still has to hand over after a section was closed. */
export type Saves = {
  closed: (sectionId: string) => void;
  /** Resolves when the text of this section, or of all of them, has arrived. */
  settled: (sectionId?: string) => Promise<void>;
};

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** The server gives the lock of an edited section back when its text has arrived. */
export function useSaves(revisionId: string | null): Saves {
  const { user } = useAuth();
  const me = user?.id;
  const waiting = useRef(new Map<string, Promise<void>>());
  return useMemo(() => {
    const arrived = async (sectionId: string) => {
      for (let tries = 0; revisionId && tries < 25; tries += 1) {
        await pause(1500);
        const rows = await listSections(revisionId).catch(() => null);
        if (rows && !rows.some((row) => row.id === sectionId && row.locked_by_id === me)) return;
      }
    };
    return {
      closed: (sectionId) => {
        const promise = arrived(sectionId).finally(() => {
          if (waiting.current.get(sectionId) === promise) waiting.current.delete(sectionId);
        });
        waiting.current.set(sectionId, promise);
      },
      settled: async (sectionId) => {
        await (sectionId ? waiting.current.get(sectionId) : Promise.all(waiting.current.values()));
      },
    };
  }, [revisionId, me]);
}

/** The document in ONLYOFFICE, its sections beside it and the tools above it (FRS 3.7-3.9). */
/** What the final output is filled from; when it changes, the open text is out of date. */
const filledFrom = (row: DocumentDetail) =>
  JSON.stringify([row.name, row.yokogawa_number, row.purchaser_number, row.workflow_stage, row.section_replacement, row.placeholder_replacement]);

export function DocumentView({
  document,
  revision,
  onRevision,
  projectClosed,
  editing,
  onEditing,
  saves,
  onNumbers,
  onReload,
}: {
  document: DocumentDetail;
  revision: Revision;
  onRevision: (revisionId: string) => void;
  projectClosed: boolean;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  saves: Saves;
  /** Opens the window for the document numbers, which are needed before editing. */
  onNumbers: () => void;
  onReload: () => void;
}) {
  const { user, can } = useAuth();
  const role = projectRole(user, document.project_id);
  const isCurrent = revision.id === document.revision_id;
  const canEdit = isCurrent && Boolean(document.can_edit_content) && !projectClosed;
  const reads = role === "reviewer" || role === "approver";

  const [sections, setSections] = useState<Section[] | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [side, setSide] = useState<Side>(document.open_comments > 0 || (reads && document.assigned_to_id === user?.id) ? "comments" : null);
  const [changes, setChanges] = useState(reads && revision.sequence > 1);
  const [full, setFull] = useState(false);
  const [report, setReport] = useState<FieldReport | null>(null);
  const [opened, setOpened] = useState<{ editing: boolean; reason: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  /** Raised by this person's own changes: the open text is read again. */
  const [version, setVersion] = useState(0);
  /** What the whole document showed when it was opened, to notice changes by someone else. */
  const [seen, setSeen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await listSections(revision.id);
      setSections(rows);
      return rows;
    } catch (failure) {
      setError(errorText(failure, "The sections could not be loaded."));
      return null;
    }
  }, [revision.id]);

  // The first time, and again when another revision is chosen.
  useEffect(() => {
    setSections(null);
    setReport(null);
    void load().then((rows) => {
      const asked = new URLSearchParams(window.location.search).get("section");
      setCurrent(rows?.some((row) => row.id === asked) ? asked : null);
    });
  }, [load]);
  // Locks and texts change while the page is open.
  useEffect(() => {
    const again = () => void load();
    const timer = window.setInterval(again, 60_000);
    window.addEventListener("focus", again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", again);
    };
  }, [load]);

  const open = useCallback((sectionId: string | null) => {
    setCurrent(sectionId);
    setOpened(null);
    setNotice("");
    keepInAddress({ section: sectionId });
  }, []);

  // Editing happens one section at a time; without an open one it starts at the first.
  useEffect(() => {
    if (!editing || !sections || current) return;
    const first = sections.find((section) => !section.is_front_matter) ?? sections[0];
    if (first) open(first.id);
  }, [editing, sections, current, open]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing) box.current?.scrollIntoView({ block: "start" });
  }, [editing]);
  useEffect(() => {
    if (editing && !canEdit) onEditing(false);
  }, [editing, canEdit, onEditing]);
  useEffect(() => {
    if (current && sections && !sections.some((section) => section.id === current)) open(null);
  }, [current, sections, open]);

  useEffect(() => {
    if (!full) return;
    const leave = (event: KeyboardEvent) => event.key === "Escape" && !window.document.querySelector(".delete-backdrop") && setFull(false);
    window.document.body.classList.add("ws-full-open");
    window.addEventListener("keydown", leave);
    return () => {
      window.document.body.classList.remove("ws-full-open");
      window.removeEventListener("keydown", leave);
    };
  }, [full]);

  const index = sections?.findIndex((section) => section.id === current) ?? -1;
  const section = index >= 0 ? sections![index] : null;
  const isWhole = current === null;
  const outdated = isWhole && seen !== null && seen !== signature(sections);

  /** Shows the whole document; edits that are still on their way are waited for. */
  const openWhole = () => {
    onEditing(false);
    open(null);
  };
  const refresh = useCallback(async () => {
    await saves.settled();
    const rows = await load();
    setSeen(signature(rows));
    setVersion((value) => value + 1);
  }, [saves, load]);

  const toggle = (name: Exclude<Side, null>, label: ReactNode) => (
    <button type="button" className="secondary" aria-pressed={side === name} onClick={() => setSide(side === name ? null : name)}>
      {label}
    </button>
  );

  const reason = opened?.reason
    ? opened.reason
    : projectClosed || canEdit
      ? ""
      : !isCurrent
        ? `Rev ${revision.label} is kept as it was. Only the current revision can change.`
        : document.workflow_stage === "editing"
          ? document.assigned_to
            ? `Only ${document.assigned_to} can edit now.${document.allowed_actions.includes("reassign") ? " Choose another Editor with More › Reassign." : ""}`
            : "Nobody can edit until an Editor is chosen."
          : document.workflow_stage === "finalized"
            ? "This revision is finalized."
            : document.workflow_stage === "closed"
              ? ""
              : reads
                ? ""
                : "The text can only change while the document is in editing.";

  const readyToEdit = canEdit && !document.needs_numbers;

  return (
    <div ref={box} className={`ws${full ? " ws-full" : ""}`}>
      <div className="ws-bar" role="toolbar" aria-label="Document tools">
        {document.revisions.length > 1 && (
          <select aria-label="Revision" value={revision.id} onChange={(event) => onRevision(event.target.value)}>
            {[...document.revisions]
              .sort((a, b) => b.sequence - a.sequence)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  Rev {item.label}
                  {item.id === document.revision_id ? " (current)" : ""}
                </option>
              ))}
          </select>
        )}
        <span className="ws-now">
          <strong>{section ? (section.is_front_matter ? "Front matter" : sectionName(section)) : "Whole document"}</strong>
          <small className={opened?.editing ? "is-editing" : undefined} role="status">
            {section && opened?.editing ? "Editing, saved by itself" : `Read only. ${reason}`}
            {section && report?.filling && report.fields.some((field) => field.in.includes("document")) && " Names in < > are filled in the whole document."}
          </small>
        </span>
        {readyToEdit && section && !editing && (
          <button type="button" className="admin-primary" onClick={() => onEditing(true)}>
            Edit this section
          </button>
        )}
        {editing && (
          <button type="button" className="admin-primary" onClick={openWhole}>
            Done editing
          </button>
        )}
        <span className="ws-tools">
          {isWhole && revision.sequence > 1 && (
            <button type="button" className="secondary" aria-pressed={changes} onClick={() => setChanges(!changes)}>
              Changes since Rev {document.revisions.find((item) => item.sequence === revision.sequence - 1)?.label}
            </button>
          )}
          {toggle("find", readyToEdit ? "Find and replace" : "Find")}
          {toggle("fields", "Filled values")}
          {toggle("comments", `Comments${isCurrent && document.open_comments ? ` ${document.open_comments}` : ""}`)}
          <button type="button" className="secondary" aria-pressed={full} onClick={() => setFull(!full)}>
            {full ? "Leave full screen" : "Full screen"}
          </button>
        </span>
      </div>
      {canEdit && document.needs_numbers && (
        <p className="ws-line ws-line-warn">
          The document numbers are needed before editing.
          <button type="button" className="cm-link" onClick={onNumbers}>
            Enter numbers
          </button>
        </p>
      )}
      {outdated && (
        <p className="ws-line ws-line-warn" role="status">
          The text has changed since you opened it.
          <button type="button" className="cm-link" onClick={() => void refresh()}>
            Show the newest text
          </button>
        </p>
      )}
      {changes && isWhole && revision.sequence > 1 && (
        <p className="ws-line">
          <mark>Green</mark> marks what is new or different.
        </p>
      )}
      {error && (
        <p className="ws-line ws-line-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="ws-line ws-line-ok" role="status">
          {notice}
        </p>
      )}

      <div className={`ws-body${side ? " ws-with-side" : ""}`}>
        {sections ? (
          <SectionOutline
            revision={revision}
            sections={sections}
            current={current}
            canEdit={readyToEdit}
            onOpen={(id) => (id ? open(id) : openWhole())}
            onChanged={(rows, message) => {
              if (rows) setSections(rows);
              setNotice(message);
              void refresh();
            }}
          />
        ) : (
          <p className="ws-outline admin-muted">Loading sections…</p>
        )}

        <div className="ws-page">
          {sections?.length === 0 ? (
            <div className="office-viewer-message">
              <p>
                <strong>This document is empty.</strong>
              </p>
              <p>{readyToEdit ? "Use ＋ Add on the left for a new section or a Word file." : "Its Editor adds the first section."}</p>
            </div>
          ) : (
            sections &&
            (section ? (
              <SectionFrame
                key={`${section.id}-${version}`}
                sectionId={section.id}
                edit={editing && canEdit}
                before={() => saves.settled(section.id)}
                onClosed={() => saves.closed(section.id)}
                onOpened={(isEditing, why) => {
                  setOpened({ editing: isEditing, reason: why });
                  void load();
                }}
              />
            ) : (
              <WholeDocument
                documentId={document.id}
                revisionId={revision.id}
                changes={changes && revision.sequence > 1}
                version={`${version}|${filledFrom(document)}`}
                before={saves.settled}
                onOpened={(value) => {
                  setOpened(null);
                  setReport(value);
                  void load().then((rows) => setSeen(signature(rows)));
                }}
              />
            ))
          )}
        </div>

        {side && (
          <aside className="ws-side" aria-labelledby="ws-side-title">
            <div className="ws-side-head">
              <h3 id="ws-side-title">{side === "find" ? (readyToEdit ? "Find and replace" : "Find in the text") : side === "fields" ? "Filled values" : "Comments"}</h3>
              <button type="button" className="ws-close" aria-label="Close" onClick={() => setSide(null)}>
                ✕
              </button>
            </div>
            {side === "comments" && (
              <CommentsPanel key={revision.id} document={document} revisionId={revision.id} sections={sections ?? []} sectionId={current} onOpenSection={open} onChanged={onReload} />
            )}
            {side === "find" && (
              <FindReplace
                revisionId={revision.id}
                canReplace={readyToEdit}
                onOpen={open}
                beforeReplace={async () => {
                  openWhole();
                  await pause(50); // the open section closes first
                  await saves.settled();
                }}
                onReplaced={() => void refresh()}
              />
            )}
            {side === "fields" && (
              <FieldsPanel report={report} projectHref={can("projects", "view", document.project_id) ? `/projects/${document.project_id}?tab=details` : null} />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
