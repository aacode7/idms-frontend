"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import {
  addComment,
  addressComment,
  closeComment,
  commentStatusLabels,
  deleteComment,
  editComment,
  listComments,
  reopenComment,
  severityLabels,
  type Comment,
  type CommentStatus,
  type Severity,
} from "../../lib/api/comments";
import type { DocumentDetail } from "../../lib/api/documents";
import type { Section } from "../../lib/api/sections";
import { listMembers, type ProjectMember } from "../../lib/api/team";
import { projectRole } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { timeText } from "./doc-ui";
import { useProjectClosed } from "./project-closed";
import { sectionName } from "./section-outline";

type Draft = { body: string; severity: Severity | ""; section_id: string; mention_ids: string[] };
const emptyDraft: Draft = { body: "", severity: "", section_id: "", mention_ids: [] };

/** Review comments of one revision in threads, beside the text (FRS 3.8). */
export function CommentsPanel({
  document,
  revisionId,
  sections,
  sectionId,
  onOpenSection,
  onChanged,
}: {
  document: DocumentDetail;
  revisionId: string;
  sections: Section[];
  /** The open section: a new comment starts on it. */
  sectionId: string | null;
  onOpenSection: (sectionId: string) => void;
  onChanged?: () => void;
}) {
  const { user, can } = useAuth();
  const closed = useProjectClosed();
  const canComment = !closed && can("comments", "create", document.project_id);
  const [status, setStatus] = useState<CommentStatus | "">("");
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [onlySection, setOnlySection] = useState(false);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    listComments(document.id, { revision_id: revisionId })
      .then(setComments)
      .catch((failure) => setError(errorText(failure, "The comments could not be loaded.")));
  }, [document.id, revisionId]);

  useEffect(load, [load]);
  useEffect(() => {
    listMembers(document.project_id).then(setMembers).catch(() => setMembers([]));
  }, [document.project_id]);

  const here = onlySection ? sectionId : null;
  const threads = useMemo(() => {
    const roots = (comments ?? []).filter((comment) => !comment.parent_id && (!here || comment.section_id === here));
    return roots
      .filter((root) => !status || root.status === status)
      .map((root) => ({ root, replies: (comments ?? []).filter((comment) => comment.parent_id === root.id) }));
  }, [comments, status, here]);

  const counts = useMemo(() => {
    const roots = (comments ?? []).filter((comment) => !comment.parent_id && (!here || comment.section_id === here));
    return {
      open: roots.filter((root) => root.status === "open").length,
      addressed: roots.filter((root) => root.status === "addressed").length,
      closed: roots.filter((root) => root.status === "closed").length,
    };
  }, [comments, here]);

  const isCurrent = revisionId === document.revision_id;
  const canAddress = Boolean(user && !closed && document.editor_id === user.id);
  // The Editor answers and marks as addressed; the Reviewer checks and closes (FRS 3.8).
  const isEditor = projectRole(user, document.project_id) === "editor";

  // The page shows how many comments are open, so it hears about every change.
  const change = (update: (current: Comment[]) => Comment[]) => {
    setComments((current) => update(current ?? []));
    onChanged?.();
  };
  const replace = (row: Comment) => change((current) => current.map((comment) => (comment.id === row.id ? row : comment)));

  return (
    <div className="cm-panel">
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {canComment && isCurrent && (
        <CommentForm
          key={sectionId ?? "whole"}
          sections={sections}
          members={members}
          initial={{ ...emptyDraft, section_id: sectionId ?? "" }}
          submitLabel="Add comment"
          onSubmit={async (draft) => {
            const row = await addComment(document.id, {
              body: draft.body,
              severity: draft.severity || null,
              section_id: draft.section_id || null,
              mention_ids: draft.mention_ids,
            });
            change((current) => [...current, row]);
          }}
        />
      )}
      {Boolean(comments?.length) && (
        <div className="cm-show">
          <div className="admin-filters cm-status-filter" role="group" aria-label="Show">
            {(["", "open", "addressed", "closed"] as const).map((value) => (
              <button key={value || "all"} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>
                {value ? `${commentStatusLabels[value]} ${counts[value]}` : "All"}
              </button>
            ))}
          </div>
          {sectionId && (
            <label className="admin-check">
              <input type="checkbox" checked={onlySection} onChange={(event) => setOnlySection(event.target.checked)} />
              Only on this section
            </label>
          )}
        </div>
      )}
      {!comments && !error && <p className="admin-muted">Loading comments…</p>}
      {comments && threads.length === 0 && (
        <p className="loc-empty">{status ? `No ${commentStatusLabels[status].toLowerCase()} comments.` : here ? "No comments on this section yet." : "No comments on this revision yet."}</p>
      )}
      <ul className="cm-threads" aria-label="Comment threads">
        {threads.map(({ root, replies }) => (
          <Thread
            key={root.id}
            root={root}
            replies={replies}
            sections={sections}
            onOpenSection={onOpenSection}
            members={members}
            userId={user?.id ?? ""}
            canComment={canComment && isCurrent}
            canAddress={canAddress}
            canClose={canComment && isCurrent && (!isEditor || root.author_id === user?.id)}
            onChanged={replace}
            onReplied={(row) => change((current) => [...current, row])}
            onDeleted={(id) => change((current) => current.filter((comment) => comment.id !== id))}
            reply={(body, mentions) => addComment(document.id, { body, parent_id: root.id, mention_ids: mentions })}
          />
        ))}
      </ul>
    </div>
  );
}

function Thread({
  root,
  replies,
  sections,
  onOpenSection,
  members,
  userId,
  canComment,
  canAddress,
  canClose,
  onChanged,
  onReplied,
  onDeleted,
  reply,
}: {
  root: Comment;
  replies: Comment[];
  sections: Section[];
  onOpenSection: (sectionId: string) => void;
  members: ProjectMember[];
  userId: string;
  canComment: boolean;
  canAddress: boolean;
  canClose: boolean;
  onChanged: (row: Comment) => void;
  onReplied: (row: Comment) => void;
  onDeleted: (id: string) => void;
  reply: (body: string, mentions: string[]) => Promise<Comment>;
}) {
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const section = sections.find((item) => item.id === root.section_id);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure, "That did not work."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`cm-thread cm-${root.status}`}>
      <div className="cm-thread-head">
        <span className={`cm-status cm-status-${root.status}`}>{commentStatusLabels[root.status]}</span>
        {root.severity && <span className={`cm-severity cm-severity-${root.severity}`}>{severityLabels[root.severity]}</span>}
        {section ? (
          <button type="button" className="cm-link cm-place" onClick={() => onOpenSection(section.id)}>
            {section.is_front_matter ? "Front matter" : sectionName(section)}
          </button>
        ) : (
          <span className="admin-muted">{root.section_id ? "A deleted section" : "Whole document"}</span>
        )}
      </div>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      <CommentItem comment={root} members={members} mine={root.author_id === userId} hasReplies={replies.length > 0} onChanged={onChanged} onDeleted={onDeleted}>
        {canComment && !replying && (
          <button type="button" className="cm-link cm-reply" onClick={() => setReplying(true)}>
            Reply
          </button>
        )}
        <span className="cm-thread-actions">
          {canAddress && root.status === "open" && (
            <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => onChanged(await addressComment(root.id)))}>
              Mark addressed
            </button>
          )}
          {canComment && root.status !== "open" && (
            <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => onChanged(await reopenComment(root.id)))}>
              Reopen
            </button>
          )}
          {canClose && root.status !== "closed" && (
            <button type="button" className="secondary" disabled={busy} onClick={() => run(async () => onChanged(await closeComment(root.id)))}>
              Close
            </button>
          )}
        </span>
      </CommentItem>
      {(root.addressed_by || root.closed_by) && (
        <p className="cm-trail admin-muted">
          {root.addressed_by && `Addressed by ${root.addressed_by} ${timeText(root.addressed_at)}`}
          {root.addressed_by && root.closed_by && " · "}
          {root.closed_by && `Closed by ${root.closed_by} ${timeText(root.closed_at)}`}
        </p>
      )}
      {replies.length > 0 && (
        <ul className="cm-replies">
          {replies.map((item) => (
            <li key={item.id}>
              <CommentItem comment={item} members={members} mine={item.author_id === userId} hasReplies={false} onChanged={onChanged} onDeleted={onDeleted} />
            </li>
          ))}
        </ul>
      )}
      {canComment && replying && (
          <CommentForm
            members={members}
            submitLabel="Reply"
            compact
            onCancel={() => setReplying(false)}
            onSubmit={async (draft) => {
              onReplied(await reply(draft.body, draft.mention_ids));
              setReplying(false);
            }}
          />
      )}
    </li>
  );
}

function CommentItem({
  comment,
  members,
  mine,
  hasReplies,
  onChanged,
  onDeleted,
  children,
}: {
  comment: Comment;
  members: ProjectMember[];
  mine: boolean;
  hasReplies: boolean;
  onChanged: (row: Comment) => void;
  onDeleted: (id: string) => void;
  /** What else can be done with it, on the line under the text. */
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const edited = comment.updated_at !== comment.created_at;

  if (editing)
    return (
      <CommentForm
        members={members}
        submitLabel="Save"
        compact
        withSeverity={!comment.parent_id}
        initial={{
          body: comment.body,
          severity: comment.severity ?? "",
          section_id: comment.section_id ?? "",
          mention_ids: comment.mentions.map((mention) => mention.user_id),
        }}
        onCancel={() => setEditing(false)}
        onSubmit={async (draft) => {
          onChanged(await editComment(comment.id, { body: draft.body, severity: draft.severity || null, mention_ids: draft.mention_ids }));
          setEditing(false);
        }}
      />
    );

  return (
    <article className="cm-item">
      <header>
        <strong>{comment.author ?? "Someone"}</strong>
        <span className="admin-muted">
          {timeText(comment.created_at)}
          {edited && " · edited"}
        </span>
      </header>
      <p className="cm-body">{comment.body}</p>
      {comment.mentions.length > 0 && (
        <p className="cm-mentions">
          {comment.mentions.map((mention) => (
            <span key={mention.user_id}>@{mention.name}</span>
          ))}
        </p>
      )}
      {(children || mine) && (
      <footer className="cm-item-foot">
        {children}
        {mine && (
          <span className="cm-own">
            {comment.status !== "closed" && (
              <button type="button" className="cm-link" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            {!hasReplies &&
              (confirming ? (
                <>
                  <button
                    type="button"
                    className="cm-link cm-delete"
                    onClick={() =>
                      deleteComment(comment.id)
                        .then(() => onDeleted(comment.id))
                        .catch((failure) => setError(errorText(failure, "The comment could not be deleted.")))
                    }
                  >
                    Delete it
                  </button>
                  <button type="button" className="cm-link" onClick={() => setConfirming(false)}>
                    Keep
                  </button>
                </>
              ) : (
                <button type="button" className="cm-link" aria-label={`Delete comment by ${comment.author ?? "you"}`} onClick={() => setConfirming(true)}>
                  Delete
                </button>
              ))}
          </span>
        )}
      </footer>
      )}
      {error && (
        <p className="delete-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function CommentForm({
  sections,
  members,
  submitLabel,
  compact,
  withSeverity = !compact,
  initial = emptyDraft,
  onCancel,
  onSubmit,
}: {
  sections?: Section[];
  members: ProjectMember[];
  submitLabel: string;
  compact?: boolean;
  withSeverity?: boolean;
  initial?: Draft;
  onCancel?: () => void;
  onSubmit: (draft: Draft) => Promise<void>;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mentioning, setMentioning] = useState("");
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.body.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onSubmit({ ...draft, body: draft.body.trim() });
      setDraft({ ...emptyDraft, section_id: draft.section_id });
    } catch (failure) {
      setError(errorText(failure, "The comment could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  const mentioned = members.filter((member) => draft.mention_ids.includes(member.user_id));
  const others = members.filter((member) => member.is_active && !draft.mention_ids.includes(member.user_id));

  return (
    <form className={`cm-form${compact ? " cm-form-compact" : ""}`} onSubmit={submit}>
      <textarea
        aria-label={compact ? submitLabel : "New comment"}
        placeholder={compact ? "" : "Write a comment…"}
        rows={compact ? 2 : 3}
        maxLength={10000}
        value={draft.body}
        onChange={(event) => set({ body: event.target.value })}
        required
      />
      <div className="cm-form-row">
        {withSeverity && (
          <label>
            Severity
            <select aria-label="Severity" value={draft.severity} onChange={(event) => set({ severity: event.target.value as Severity | "" })}>
              <option value="">None</option>
              <option value="major">Major</option>
              <option value="minor">Minor</option>
              <option value="info">Info</option>
            </select>
          </label>
        )}
        {sections && sections.length > 0 && (
          <label>
            On
            <select aria-label="Section" value={draft.section_id} onChange={(event) => set({ section_id: event.target.value })}>
              <option value="">The whole document</option>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {sectionName(section)}
                </option>
              ))}
            </select>
          </label>
        )}
        {members.length > 0 && (
          <label>
            Mention
            <select
              aria-label="Mention someone"
              value={mentioning}
              onChange={(event) => {
                if (event.target.value) set({ mention_ids: [...draft.mention_ids, event.target.value] });
                setMentioning("");
              }}
            >
              <option value="">@ someone</option>
              {others.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="cm-chips">
          {mentioned.map((member) => (
            <button
              key={member.user_id}
              type="button"
              className="cm-chip"
              aria-label={`Remove mention of ${member.name}`}
              onClick={() => set({ mention_ids: draft.mention_ids.filter((id) => id !== member.user_id) })}
            >
              @{member.name} ✕
            </button>
          ))}
        </span>
        <span className="cm-form-buttons">
          {onCancel && (
            <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
              Cancel
            </button>
          )}
          <button className="admin-primary" disabled={busy || !draft.body.trim()}>
            {busy ? "Saving…" : submitLabel}
          </button>
        </span>
      </div>
      {error && (
        <p className="delete-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
