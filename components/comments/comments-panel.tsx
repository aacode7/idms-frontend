"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { listMembers } from "../../lib/auth/api";
import {
  changeCommentStatus,
  createComment,
  getOutline,
  getVersionSections,
  listComments,
  replyToComment,
} from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import type { ProjectMember } from "../../types/auth";
import type { OutlineNode } from "../../types/contracts";
import {
  commentStatusLabels,
  severityLabels,
  type CommentStatusAction,
  type CommentThread,
  type Severity,
} from "../../types/workflow";
import { actionError, formatWhen } from "../workflow/common";
import { mentionedIds, MentionTextarea, type Mentionable } from "./mention-textarea";

type Filter = "unresolved" | "all" | "closed";

const WHOLE_DOCUMENT = "";

/**
 * Comment threads of one document (FRS 3.7-3.9). What the person may do comes
 * from their project permissions: comment.create (start or reply),
 * comment.address (Editor), comment.close (Reviewer / Approver close and reopen).
 * Typing "@" in any comment box offers the project's members; the server emails
 * the people picked (FRS 3.2).
 */
export function CommentsPanel({
  documentId,
  projectId,
  members,
  versionId,
  permissions,
  compact = false,
  onCountsChanged,
}: {
  documentId: string;
  /** Loads the project's members for @mentions when `members` is not given. */
  projectId?: string;
  members?: ProjectMember[];
  /** The version being read; new comments are recorded on it. Defaults to the latest. */
  versionId?: string;
  permissions: string[];
  /** Narrow layout for the side panel next to the document. */
  compact?: boolean;
  onCountsChanged?: (unresolved: number) => void;
}) {
  const [threads, setThreads] = useState<CommentThread[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("unresolved");
  const [sections, setSections] = useState<OutlineNode[]>([]);
  const [loadedMembers, setLoadedMembers] = useState<ProjectMember[]>([]);
  const { user } = useAuth();

  const can = (permission: string) => permissions.includes(permission);

  useEffect(() => {
    if (members || !projectId || !permissions.includes("comment.create")) return;
    let cancelled = false;
    listMembers(projectId)
      .then((found) => !cancelled && setLoadedMembers(found))
      .catch(() => undefined); // No list: comments still work, without the @ picker.
    return () => {
      cancelled = true;
    };
  }, [members, projectId, permissions]);

  // Everyone on the team but the person writing.
  const people = useMemo<Mentionable[]>(
    () => (members ?? loadedMembers).map((member) => member.user).filter((person) => person.id !== user?.id),
    [members, loadedMembers, user?.id],
  );

  const load = useCallback(async () => {
    try {
      setThreads(await listComments(documentId));
      setState("ready");
    } catch (failure) {
      setState("error");
      setError(actionError(failure, "Comments could not be loaded."));
    }
  }, [documentId]);

  useEffect(() => {
    void load();
    // Headings for anchoring (FRS 3.8). Merged documents list the editor's sections for the
    // version being read; others use the analysis outline, which may not be ready yet (409).
    const outline = () => getOutline(documentId);
    (versionId ? getVersionSections(versionId).catch(outline) : outline())
      .then(setSections)
      .catch(() => setSections([]));
  }, [documentId, versionId, load]);

  const unresolved = threads.filter((thread) => thread.status !== "closed").length;
  useEffect(() => {
    if (state === "ready") onCountsChanged?.(unresolved);
  }, [unresolved, state, onCountsChanged]);

  const shown = useMemo(
    () =>
      threads.filter((thread) =>
        filter === "all" ? true : filter === "closed" ? thread.status === "closed" : thread.status !== "closed",
      ),
    [threads, filter],
  );

  const replace = (updated: CommentThread) =>
    setThreads((current) => {
      const exists = current.some((thread) => thread.id === updated.id);
      return exists ? current.map((thread) => (thread.id === updated.id ? updated : thread)) : [...current, updated];
    });

  return (
    <section className={`wf-comments${compact ? " wf-comments-compact" : ""}`} aria-label="Comments">
      {can("comment.create") && (
        <NewComment
          documentId={documentId}
          versionId={versionId}
          sections={sections}
          people={people}
          onCreated={replace}
        />
      )}

      <div className="wf-filter" role="tablist" aria-label="Show comments">
        {(
          [
            ["unresolved", `Unresolved (${unresolved})`],
            ["all", `All (${threads.length})`],
            ["closed", `Closed (${threads.length - unresolved})`],
          ] as [Filter, string][]
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            className={filter === value ? "wf-filter-on" : ""}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {state === "loading" && <p className="admin-muted">Loading comments…</p>}
      {state === "error" && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {state === "ready" && shown.length === 0 && (
        <p className="admin-muted">
          {filter === "unresolved" ? "No open comments." : filter === "closed" ? "No closed comments." : "No comments yet."}
        </p>
      )}
      <ul className="wf-threads">
        {shown.map((thread) => (
          <li key={thread.id}>
            <Thread thread={thread} can={can} people={people} onChanged={replace} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewComment({
  documentId,
  versionId,
  sections,
  people,
  onCreated,
}: {
  documentId: string;
  versionId?: string;
  sections: OutlineNode[];
  people: Mentionable[];
  onCreated: (thread: CommentThread) => void;
}) {
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [severity, setSeverity] = useState<Severity>("info");
  const [sectionKey, setSectionKey] = useState(WHOLE_DOCUMENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim()) return;
    const section = sections.find((node) => node.node_key === sectionKey);
    const mentionIds = mentionedIds(body, picked);
    setBusy(true);
    setError("");
    try {
      onCreated(
        await createComment(documentId, {
          body: body.trim(),
          severity,
          ...(versionId ? { version_id: versionId } : {}),
          ...(section ? { section_key: section.node_key, section_title: sectionTitle(section) } : {}),
          ...(mentionIds.length ? { mention_ids: mentionIds } : {}),
        }),
      );
      setBody("");
      setPicked([]);
      setSeverity("info");
    } catch (failure) {
      setError(actionError(failure, "The comment could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="wf-new-comment" onSubmit={submit}>
      <label className="wf-field">
        <span>New comment</span>
        <MentionTextarea
          value={body}
          onChange={setBody}
          people={people}
          onPick={(person) => setPicked((current) => [...current, person])}
          rows={3}
          placeholder={people.length ? "What should change? Type @ to mention someone." : "What should change?"}
        />
      </label>
      <div className="wf-new-comment-row">
        <label className="wf-field">
          <span>Section</span>
          <select value={sectionKey} onChange={(event) => setSectionKey(event.target.value)}>
            <option value={WHOLE_DOCUMENT}>Whole document</option>
            {sections.map((node) => (
              <option key={node.node_key} value={node.node_key}>
                {"  ".repeat(Math.max(0, node.level - 1))}
                {sectionTitle(node)}
              </option>
            ))}
          </select>
        </label>
        <label className="wf-field">
          <span>Severity</span>
          <select value={severity} onChange={(event) => setSeverity(event.target.value as Severity)}>
            {(["major", "minor", "info"] as Severity[]).map((value) => (
              <option key={value} value={value}>
                {severityLabels[value]}
              </option>
            ))}
          </select>
        </label>
        <button className="admin-primary" type="submit" disabled={busy || !body.trim()}>
          {busy ? "Saving…" : "Add comment"}
        </button>
      </div>
      {error && (
        <p className="delete-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

const sectionTitle = (node: OutlineNode) =>
  [node.automatic_label, node.display_title ?? node.title].filter(Boolean).join(" ").slice(0, 1000);

function Thread({
  thread,
  can,
  people,
  onChanged,
}: {
  thread: CommentThread;
  can: (permission: string) => boolean;
  people: Mentionable[];
  onChanged: (thread: CommentThread) => void;
}) {
  const [mode, setMode] = useState<"idle" | "reply" | CommentStatusAction>("idle");
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const options: { action: CommentStatusAction; label: string; allowed: boolean }[] = [
    { action: "address", label: "Mark addressed", allowed: thread.status === "open" && can("comment.address") },
    { action: "close", label: "Close", allowed: thread.status !== "closed" && can("comment.close") },
    { action: "reopen", label: "Reopen", allowed: thread.status !== "open" && can("comment.close") },
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "idle") return;
    if (mode === "reply" && !text.trim()) return;
    const mentionIds = mentionedIds(text, picked);
    setBusy(true);
    setError("");
    try {
      onChanged(
        mode === "reply"
          ? await replyToComment(thread.id, text.trim(), mentionIds)
          : await changeCommentStatus(thread.id, mode, text.trim() || undefined, mentionIds),
      );
      setMode("idle");
      setText("");
      setPicked([]);
    } catch (failure) {
      setError(actionError(failure, "The change could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const statusNote =
    thread.status === "addressed" && thread.addressed_by_name
      ? `Addressed by ${thread.addressed_by_name}`
      : thread.status === "closed" && thread.closed_by_name
        ? `Closed by ${thread.closed_by_name}`
        : null;

  return (
    <article className={`wf-thread wf-thread-${thread.status}`}>
      <header>
        <span className={`wf-severity wf-severity-${thread.severity}`}>{severityLabels[thread.severity]}</span>
        <span className={`wf-comment-status wf-comment-status-${thread.status}`}>
          {commentStatusLabels[thread.status]}
        </span>
        <span className="wf-thread-section">{thread.section_title ?? "Whole document"}</span>
      </header>
      <Entry name={thread.author_name} when={thread.created_at} version={thread.version_number} body={thread.body} />
      {thread.replies.map((reply) => (
        <div className="wf-reply" key={reply.id}>
          <Entry name={reply.author_name} when={reply.created_at} version={reply.version_number} body={reply.body} />
        </div>
      ))}
      {statusNote && <p className="wf-thread-note">{statusNote}</p>}

      {mode === "idle" ? (
        <div className="wf-thread-actions">
          {can("comment.create") && (
            <button type="button" className="admin-link" onClick={() => setMode("reply")}>
              Reply
            </button>
          )}
          {options
            .filter((option) => option.allowed)
            .map((option) => (
              <button key={option.action} type="button" className="admin-link" onClick={() => setMode(option.action)}>
                {option.label}
              </button>
            ))}
        </div>
      ) : (
        <form className="wf-thread-form" onSubmit={submit}>
          <label className="wf-field">
            <span>
              {mode === "reply"
                ? "Reply"
                : mode === "address"
                  ? "What did you change? (optional)"
                  : mode === "close"
                    ? "Closing note (optional)"
                    : "Why reopen? (optional)"}
            </span>
            <MentionTextarea
              value={text}
              onChange={setText}
              people={people}
              onPick={(person) => setPicked((current) => [...current, person])}
              rows={2}
              autoFocus
            />
          </label>
          {error && (
            <p className="delete-error" role="alert">
              {error}
            </p>
          )}
          <div className="wf-thread-actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setMode("idle");
                setText("");
                setPicked([]);
                setError("");
              }}
            >
              Cancel
            </button>
            <button className="admin-primary" type="submit" disabled={busy || (mode === "reply" && !text.trim())}>
              {busy
                ? "Saving…"
                : mode === "reply"
                  ? "Send reply"
                  : options.find((option) => option.action === mode)?.label}
            </button>
          </div>
        </form>
      )}
    </article>
  );
}

function Entry({ name, when, version, body }: { name: string; when: string; version: number | null; body: string }) {
  return (
    <div className="wf-entry">
      <p className="wf-entry-meta">
        <strong>{name}</strong> · {formatWhen(when)}
        {version !== null ? ` · v${version}` : ""}
      </p>
      <p className="wf-entry-body">{body}</p>
    </div>
  );
}
