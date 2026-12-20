"use client";

import { useEffect, useState } from "react";
import { ApiError } from "../../lib/auth/api";
import { listAudit, listDocumentAudit } from "../../lib/api/workflow";
import {
  auditActionLabels,
  type AuditEvent,
  type AuditPage,
  type AuditQuery,
  type AuditSort,
} from "../../types/workflow";
import { errorText } from "../admin/page-frame";
import { DataTable, useTableSort, type Column } from "../data-table";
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
  const tableId = documentId ? "document-audit" : "audit";
  // Paged: the server sorts.
  const { sort, setSort, ready } = useTableSort(tableId);
  const order = sort ? { sort: sort.key as AuditSort, order: sort.order } : {};
  const orderKey = JSON.stringify(order);

  useEffect(() => setOffset(0), [filterKey, documentId, orderKey]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setError("");
    const sorting = JSON.parse(orderKey) as Pick<AuditQuery, "sort" | "order">;
    const request = documentId
      ? listDocumentAudit(documentId, { ...sorting, limit: PAGE_SIZE, offset })
      : listAudit({ ...(JSON.parse(filterKey) as AuditQuery), ...sorting, limit: PAGE_SIZE, offset });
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
  }, [documentId, filterKey, offset, orderKey, ready]);

  if (error) {
    return (
      <p className="admin-notice admin-notice-error" role="alert">
        {error}
      </p>
    );
  }
  if (!page) return <p className="admin-muted">Loading activity…</p>;

  const last = Math.min(page.offset + page.items.length, page.total);
  const columns: Column<AuditEvent>[] = [
    {
      key: "occurred_at",
      label: "When",
      required: true,
      serverSortable: true,
      firstOrder: "desc",
      className: "wf-nowrap",
      render: (event) => formatWhen(event.occurred_at),
    },
    { key: "actor", label: "Who", serverSortable: true, render: (event) => event.actor_name },
    {
      key: "action",
      label: "What",
      serverSortable: true,
      render: (event) => auditActionLabels[event.action] ?? event.action,
    },
    {
      key: "target",
      label: "On",
      render: (event) =>
        event.document_id ? (
          <a href={`/documents/${event.document_id}`}>{event.target_label ?? "Document"}</a>
        ) : (
          (event.target_label ?? "—")
        ),
    },
    ...(showProject
      ? [
          {
            key: "project",
            label: "Project",
            render: (event: AuditEvent) =>
              event.project_id ? (projectNames[event.project_id] ?? "Deleted project") : "—",
          },
        ]
      : []),
  ];
  return (
    <DataTable
      id={tableId}
      label={documentId ? "Document activity" : "Audit events"}
      className="wf-audit-table"
      columns={columns}
      rows={page.items}
      rowKey={(event) => event.id}
      emptyText="No activity matches."
      sort={sort}
      onSort={setSort}
      footer={
        page.total > 0 && (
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
              Previous
            </button>
            <button
              type="button"
              className="secondary"
              disabled={last >= page.total}
              onClick={() => setOffset(page.offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        )
      }
    />
  );
}
