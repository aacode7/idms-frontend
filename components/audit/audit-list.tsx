"use client";

import { useEffect, useState } from "react";
import { ApiError } from "../../lib/auth/api";
import { listAudit, listDocumentAudit } from "../../lib/api/workflow";
import { auditActionLabels, type AuditPage, type AuditQuery } from "../../types/workflow";
import { errorText } from "../admin/page-frame";
import { formatWhen } from "../workflow/common";

const PAGE_SIZE = 50;

/**
 * Audit events, newest first (FRS 3.2). With documentId: that document's history.
 * Otherwise the filtered audit log (Admin: all projects; Project Manager: projects they manage).
 */
export function AuditList({
  documentId,
  filters,
  showProject = false,
  projectNames = {},
}: {
  documentId?: string;
  filters?: Omit<AuditQuery, "limit" | "offset">;
  showProject?: boolean;
  projectNames?: Record<string, string>;
}) {
  const [page, setPage] = useState<AuditPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const filterKey = JSON.stringify(filters ?? {});

  useEffect(() => setOffset(0), [filterKey, documentId]);

  useEffect(() => {
    let cancelled = false;
    setError("");
    const request = documentId
      ? listDocumentAudit(documentId, { limit: PAGE_SIZE, offset })
      : listAudit({ ...(JSON.parse(filterKey) as AuditQuery), limit: PAGE_SIZE, offset });
    request
      .then((result) => {
        if (!cancelled) setPage(result);
      })
      .catch((failure) => {
        if (!cancelled) {
          setPage(null);
          setError(
            failure instanceof ApiError && failure.status === 403
              ? "Only Admins, and Project Managers for their own projects, can see the audit trail."
              : errorText(failure, "The audit trail could not be loaded."),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [documentId, filterKey, offset]);

  if (error) {
    return (
      <p className="admin-notice admin-notice-error" role="alert">
        {error}
      </p>
    );
  }
  if (!page) return <p className="admin-muted">Loading activity…</p>;
  if (page.total === 0) return <p className="admin-muted">No activity matches.</p>;

  const last = Math.min(page.offset + page.items.length, page.total);
  return (
    <>
      <table className="admin-table wf-audit-table">
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Who</th>
            <th scope="col">What</th>
            <th scope="col">On</th>
            {showProject && <th scope="col">Project</th>}
          </tr>
        </thead>
        <tbody>
          {page.items.map((event) => (
            <tr key={event.id}>
              <td className="wf-nowrap">{formatWhen(event.occurred_at)}</td>
              <td>{event.actor_name}</td>
              <td>{auditActionLabels[event.action] ?? event.action}</td>
              <td>
                {event.document_id ? (
                  <a href={`/documents/${event.document_id}`}>{event.target_label ?? "Document"}</a>
                ) : (
                  (event.target_label ?? "—")
                )}
              </td>
              {showProject && (
                <td>{event.project_id ? (projectNames[event.project_id] ?? "Deleted project") : "—"}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="wf-pager">
        <span className="admin-muted">
          {page.offset + 1}–{last} of {page.total}
        </span>
        <button
          type="button"
          className="secondary"
          disabled={page.offset === 0}
          onClick={() => setOffset(Math.max(0, page.offset - PAGE_SIZE))}
        >
          Newer
        </button>
        <button
          type="button"
          className="secondary"
          disabled={last >= page.total}
          onClick={() => setOffset(page.offset + PAGE_SIZE)}
        >
          Older
        </button>
      </div>
    </>
  );
}
