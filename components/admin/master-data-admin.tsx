"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  deleteMaster,
  exportMasterUrl,
  listMaster,
  masterKinds,
  updateMaster,
  type Company,
  type MasterKind,
  type MasterRow,
  type RevisionPattern,
  type SimpleEntry,
} from "../../lib/api/master-data";
import { useAuth } from "../../lib/auth/session";
import { DataTable, type Column } from "../data-table";
import { dayText } from "../documents/doc-ui";
import { MasterDataForm, nameOf, statusBody } from "./master-data-form";
import { MasterDataImport } from "./master-data-import";
import { ConfirmDialog, PageFrame } from "./page-frame";

type Status = "all" | "active" | "inactive";
const statusLabels: Record<Status, string> = { all: "All", active: "Active", inactive: "Inactive" };
/** More revisions than this are counted instead of shown. */
const SHOWN_LABELS = 12;

/** One master list (FRS 3.3): Location, Scope, Customer Type, Yokogawa Affiliate or Revision Pattern. */
export function MasterDataAdmin({ kind }: { kind: MasterKind }) {
  const meta = masterKinds[kind];
  const { mode, can } = useAuth();
  const canCreate = can("master_data", "create");
  const canEdit = can("master_data", "edit");
  const canDelete = can("master_data", "delete");

  const [rows, setRows] = useState<MasterRow[] | null>(null);
  const [locations, setLocations] = useState<SimpleEntry[]>([]);
  const [status, setStatus] = useState<Status>("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<MasterRow | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<MasterRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  /** Why the entry cannot be deleted; it can be made inactive instead. */
  const [inUse, setInUse] = useState("");

  const load = useCallback(async () => {
    try {
      const [list, places] = await Promise.all([
        listMaster(kind),
        kind === "companies" ? listMaster("locations") : Promise.resolve([]),
      ]);
      setLocations(places);
      setRows(list);
      setError("");
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 403
          ? "Your role cannot see master data."
          : errorText(failure, `The ${meta.title} list could not be loaded.`),
      );
    }
  }, [kind, meta.title]);

  useEffect(() => {
    if (mode !== "checking") void load();
  }, [mode, load]);

  const say = (text: string) => {
    setNotice(text);
    setError("");
  };
  const replace = (saved: MasterRow) =>
    setRows((list) =>
      (list ?? []).some((row) => row.id === saved.id)
        ? (list ?? []).map((row) => (row.id === saved.id ? saved : row))
        : [...(list ?? []), saved],
    );

  async function setActive(row: MasterRow, isActive: boolean) {
    setToggling(row.id);
    try {
      replace((await updateMaster(kind, row.id, statusBody(kind, row, isActive) as never)) as MasterRow);
      say(`${nameOf(kind, row)} is now ${isActive ? "active" : "inactive"}.`);
      return true;
    } catch (failure) {
      setNotice("");
      setError(errorText(failure, `${nameOf(kind, row)} could not be changed.`));
      return false;
    } finally {
      setToggling(null);
    }
  }

  async function remove() {
    if (!toDelete) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      if (inUse) {
        if (await setActive(toDelete, false)) setToDelete(null);
        else setDeleteError("It could not be made inactive. Try again.");
        return;
      }
      await deleteMaster(kind, toDelete.id);
      setRows((list) => (list ?? []).filter((row) => row.id !== toDelete.id));
      say(`${nameOf(kind, toDelete)} was deleted.`);
      setToDelete(null);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) setInUse(failure.message);
      else setDeleteError(errorText(failure, "Could not delete. Try again."));
    } finally {
      setDeleteBusy(false);
    }
  }

  const locationOf = (row: MasterRow) =>
    locations.find((location) => location.id === (row as Company).location_id)?.name ?? "";
  const textColumn = (key: string, label: string, value: (row: MasterRow) => string, className?: string) => ({
    key,
    label,
    className,
    sortValue: value,
    searchText: value,
    render: (row: MasterRow) => value(row) || <span className="md-none">—</span>,
  });

  const columns: Column<MasterRow>[] = [
    ...(kind === "companies" ? [textColumn("code", "Company Code", (row) => (row as Company).code)] : []),
    {
      key: "name",
      label: kind === "revision-patterns" ? "Pattern Name" : meta.title,
      required: true,
      sortValue: (row) => nameOf(kind, row),
      searchText: (row) => nameOf(kind, row),
      render: (row) => <strong className="md-name">{nameOf(kind, row)}</strong>,
    },
    ...(kind === "scopes" || kind === "customer-types"
      ? [textColumn("description", `${meta.title} Description`, (row) => (row as SimpleEntry).description ?? "", "md-long")]
      : []),
    ...(kind === "companies"
      ? [
          textColumn("location", "Location", locationOf),
          textColumn("address", "Company Address", (row) => (row as Company).address ?? "", "md-long"),
        ]
      : []),
    ...(kind === "revision-patterns"
      ? [
          {
            key: "labels",
            label: "Revisions, in order",
            searchText: (row: MasterRow) =>
              (row as RevisionPattern).labels.map((item) => `${item.label} ${item.description}`).join(" "),
            render: (row: MasterRow) => {
              const { labels } = row as RevisionPattern;
              return (
                <ol className="md-revisions">
                  {labels.slice(0, SHOWN_LABELS).map((item) => (
                    <li key={item.position} title={item.description}>
                      {item.label}
                    </li>
                  ))}
                  {labels.length > SHOWN_LABELS && <li className="is-more">+{labels.length - SHOWN_LABELS} more</li>}
                </ol>
              );
            },
          },
        ]
      : []),
    {
      key: "updated",
      label: "Last changed",
      defaultHidden: true,
      firstOrder: "desc",
      sortValue: (row) => row.updated_at,
      render: (row) => dayText(row.updated_at),
    },
    {
      key: "status",
      label: "Status",
      sortValue: (row) => (row.is_active ? "Active" : "Inactive"),
      render: (row) => (
        <button
          type="button"
          role="switch"
          aria-checked={row.is_active}
          aria-label={`${nameOf(kind, row)} is ${row.is_active ? "active" : "inactive"}`}
          title={canEdit ? `Click to make it ${row.is_active ? "inactive" : "active"}` : undefined}
          className={`loc-switch${row.is_active ? " is-on" : ""}`}
          disabled={!canEdit || toggling === row.id}
          onClick={() => void setActive(row, !row.is_active)}
        >
          <span className="loc-switch-track" aria-hidden="true">
            <span className="loc-switch-thumb" />
          </span>
          <span className="loc-switch-label">{row.is_active ? "Active" : "Inactive"}</span>
        </button>
      ),
    },
    ...(canEdit || canDelete
      ? [
          {
            key: "actions",
            label: "Actions",
            required: true,
            srOnlyLabel: true,
            className: "admin-actions-cell",
            render: (row: MasterRow) => (
              <div className="admin-row-actions">
                {canEdit && (
                  <button
                    type="button"
                    className="secondary"
                    aria-label={`Edit ${nameOf(kind, row)}`}
                    onClick={() => setEditing(row)}
                  >
                    Edit
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    className="danger-link"
                    aria-label={`Delete ${nameOf(kind, row)}`}
                    onClick={() => {
                      setInUse("");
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
        ]
      : []),
  ];

  const count = (value: Status) =>
    (rows ?? []).filter((row) => value === "all" || row.is_active === (value === "active")).length;
  const visible = (rows ?? []).filter((row) => status === "all" || row.is_active === (status === "active"));

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="MASTER DATA"
      title={meta.title}
      lead={meta.lead}
      actions={
        rows ? (
          <>
            <a className="button secondary" href={exportMasterUrl(kind)}>
              Export to Excel
            </a>
            {canCreate && (
              <>
                <button type="button" className="secondary" onClick={() => setImporting(true)}>
                  Import from Excel
                </button>
                <button type="button" className="admin-primary" onClick={() => setEditing("new")}>
                  ＋ Add {meta.title}
                </button>
              </>
            )}
          </>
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
      {!rows && !error && <p className="admin-muted">Loading…</p>}
      {rows && (
        <section className="admin-card" aria-label={`${meta.title} list`}>
          <DataTable
            id={`master.${kind}`}
            label={meta.title}
            columns={columns}
            rows={visible}
            rowKey={(row) => row.id}
            defaultSort={{ key: "name", order: "asc" }}
            emptyText={
              status !== "all" && rows.length
                ? `Nothing here is ${status}.`
                : canCreate
                  ? "Nothing here yet. Add the first entry, or import a list from Excel."
                  : "Nothing here yet."
            }
            searchLabel={`Search ${meta.title}`}
            searchPlaceholder="Search this list"
            toolbar={
              <div className="admin-filters" role="group" aria-label="Status">
                {(Object.keys(statusLabels) as Status[]).map((value) => (
                  <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>
                    {statusLabels[value]} <span>{count(value)}</span>
                  </button>
                ))}
              </div>
            }
          />
        </section>
      )}

      {editing && (
        <MasterDataForm
          kind={kind}
          row={editing === "new" ? null : editing}
          rows={rows ?? []}
          locations={locations}
          onClose={() => setEditing(null)}
          onSaved={(saved, done) => {
            replace(saved);
            if (!done) setEditing(saved);
            else {
              say(`${nameOf(kind, saved)} was ${editing === "new" ? "added" : "saved"}.`);
              setEditing(null);
            }
          }}
        />
      )}
      {importing && (
        <MasterDataImport
          kind={kind}
          onClose={() => setImporting(false)}
          onImported={() => {
            setNotice("");
            void load();
          }}
        />
      )}
      {toDelete && (
        <ConfirmDialog
          title={inUse ? `${nameOf(kind, toDelete)} is still in use` : `Delete ${nameOf(kind, toDelete)}?`}
          confirmLabel={inUse ? "Make it inactive" : "Delete"}
          busyLabel={inUse ? "Saving…" : "Deleting…"}
          danger={!inUse}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={() => void remove()}
        >
          <p>
            {!inUse
              ? "It is removed from the list for good."
              : toDelete.is_active
                ? `${inUse} It is then no longer offered for new work, and whatever uses it already keeps it.`
                : inUse}
          </p>
        </ConfirmDialog>
      )}
    </PageFrame>
  );
}
