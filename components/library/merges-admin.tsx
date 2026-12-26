"use client";

import { useEffect, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import { deleteMerge, listMerges, type Merge } from "../../lib/api/template-merges";
import { useAuth } from "../../lib/auth/session";
import { ConfirmDialog, PageFrame } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { dayText } from "../documents/doc-ui";
import { sourceText } from "./merge-parts";

/** Merge history (FRS 3.4): which templates were merged, by whom, and what they became. */
export function MergesAdmin() {
  const { mode, can } = useAuth();
  const canMerge = can("templates", "create");
  const [rows, setRows] = useState<Merge[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [toDelete, setToDelete] = useState<Merge | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    if (mode === "checking") return;
    listMerges()
      .then(setRows)
      .catch((failure) =>
        setError(
          failure instanceof ApiError && failure.status === 403
            ? "Your role cannot see document merges."
            : errorText(failure, "The merges could not be loaded."),
        ),
      );
  }, [mode]);

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteMerge(toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      setNotice("The draft was deleted.");
      setToDelete(null);
    } catch (failure) {
      setDeleteError(errorText(failure, "The draft could not be deleted."));
    } finally {
      setDeleting(false);
    }
  }

  const columns: Column<Merge>[] = [
    {
      key: "name",
      label: "Merge",
      required: true,
      sortValue: (row) => row.name,
      searchText: (row) => [row.name, row.created_by, ...row.sources.map(sourceText)].join(" "),
      render: (row) => (
        <a className="projects-name" href={`/admin/merges/${row.id}`}>
          {row.name}
        </a>
      ),
    },
    {
      key: "sources",
      label: "Made from",
      render: (row) => (
        <span className="mrg-made-from">
          {row.sources.map((source) => (
            <span key={source.version_id}>{sourceText(source)}</span>
          ))}
        </span>
      ),
    },
    {
      key: "result",
      label: "New template",
      sortValue: (row) => row.result?.template,
      render: (row) =>
        row.result ? (
          <a href={`/admin/templates/${row.result.template_id}`}>{sourceText(row.result)}</a>
        ) : (
          <span className="admin-muted">{row.status === "saved" ? "Deleted later" : "—"}</span>
        ),
    },
    {
      key: "status",
      label: "Status",
      sortValue: (row) => row.status,
      render: (row) => (
        <span className={`admin-status admin-status-${row.status === "saved" ? "active" : "inactive"}`}>
          {row.status === "saved" ? "Saved" : "Draft"}
        </span>
      ),
    },
    { key: "by", label: "Merged by", sortValue: (row) => row.created_by, render: (row) => row.created_by ?? "—" },
    {
      key: "date",
      label: "Date",
      firstOrder: "desc",
      sortValue: (row) => row.saved_at ?? row.created_at,
      render: (row) => dayText(row.saved_at ?? row.created_at),
    },
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "admin-actions-cell",
      render: (row) => (
        <div className="admin-row-actions">
          <a className="button secondary" href={`/admin/merges/${row.id}`}>
            {row.status === "draft" && canMerge ? "Continue" : "Open"}
          </a>
          {row.status === "draft" && canMerge && (
            <button
              type="button"
              className="danger-link"
              onClick={() => {
                setDeleteError("");
                setToDelete(row);
              }}
            >
              Delete
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="DOCUMENT SETUP"
      title="Document merge"
      lead="Join two or more source templates into one new template. Every saved merge stays here as history."
      actions={
        canMerge ? (
          <a className="button admin-primary" href="/admin/merges/new">
            ＋ New merge
          </a>
        ) : undefined
      }
    >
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
      {!rows && !error && <p className="admin-muted">Loading merges…</p>}
      {rows && (
        <section className="admin-card" aria-label="Merge history">
          <DataTable
            id="merges"
            label="Merge history"
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            emptyText={canMerge ? "Nothing merged yet. Start with “New merge”." : "Nothing merged yet."}
            searchLabel="Search merges"
            searchPlaceholder="Search by name, template or person"
          />
        </section>
      )}
      {toDelete && (
        <ConfirmDialog
          title="Delete this draft?"
          confirmLabel="Delete draft"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          <p>The choices made for {toDelete.name} are lost. The templates themselves stay.</p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
