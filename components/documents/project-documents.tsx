"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import {
  assignEditor,
  deleteDocument,
  documentsExportUrl,
  listAllRevisions,
  listDocuments,
  setPlannedDates,
  stageLabels,
  statusLabels,
  numbersText,
  type DocumentFilters,
  type DocumentRow,
  type DocumentStatus,
  type RevisionListRow,
  type WorkflowStage,
} from "../../lib/api/documents";
import { listScopes, type SimpleEntry } from "../../lib/api/master-data";
import { closedReason, type Project } from "../../lib/api/projects";
import { listMembers, type ProjectMember } from "../../lib/api/team";
import type { WorkflowAction } from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { readerZone } from "../../lib/dates";
import { ConfirmDialog } from "../admin/page-frame";
import { DataTable, type Column } from "../data-table";
import { RowMenu } from "../row-menu";
import { AddDocuments } from "./add-documents";
import { dateText, dayText, Dialog, dueState, StagePill, timeText } from "./doc-ui";
import { ActionDialog, actionButton } from "./workflow-panels";

/** A document, or one of its earlier revisions when those are shown too. */
type Row = DocumentRow & { earlier?: RevisionListRow };
type Panel =
  | { kind: "add" }
  | { kind: "scope" }
  | { kind: "dates" | "editor"; rows: DocumentRow[] }
  | { kind: "action"; row: DocumentRow; action: WorkflowAction }
  | { kind: "delete"; row: DocumentRow };

const stages: WorkflowStage[] = ["editing", "review", "approval", "approved", "finalized", "closed"];
/** Moving a document forward happens on its page, beside its text; these need no reading. */
const listActions: WorkflowAction[] = ["reassign", "remind"];

const many = (count: number) => `${count} ${count === 1 ? "document" : "documents"}`;
const searched = (row: DocumentRow) =>
  [row.name, row.yokogawa_number, row.purchaser_number, row.scope, row.assigned_to].join(" ").toLowerCase();

/** The project's document list (FRS 3.6, 3.7): what there is, who has it, and planning it. */
export function ProjectDocuments({ project }: { project: Project }) {
  const { user, can } = useAuth();
  // A project that is on hold, completed or archived can only be viewed and exported.
  const open = !closedReason(project);
  const canCreate = open && can("document_list", "create", project.id);
  const canEdit = open && can("document_list", "edit", project.id);
  const canDelete = open && can("document_list", "delete", project.id);

  const [all, setAll] = useState<DocumentRow[] | null>(null);
  const [filters, setFilters] = useState<DocumentFilters>({});
  const [latestOnly, setLatestOnly] = useState(true);
  const [revisions, setRevisions] = useState<RevisionListRow[] | null>(null);
  const [scopes, setScopes] = useState<SimpleEntry[]>([]);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const load = useCallback(() => {
    setError("");
    listDocuments(project.id)
      .then(setAll)
      .catch((failure) => {
        setAll((current) => current ?? []);
        setError(errorText(failure, "Documents could not be loaded."));
      });
  }, [project.id]);

  useEffect(load, [load]);
  useEffect(() => {
    if (!latestOnly && !revisions)
      listAllRevisions(project.id)
        .then(setRevisions)
        .catch((failure) => setError(errorText(failure, "Revisions could not be loaded.")));
  }, [latestOnly, revisions, project.id]);
  useEffect(() => {
    listScopes().then(setScopes).catch(() => undefined);
    listMembers(project.id).then(setMembers).catch(() => undefined);
  }, [project.id]);

  const editors = members.filter(
    (member) => member.is_active && (member.workflow_role === "editor" || member.workflow_role === "project_manager"),
  );
  const done = (message: string) => {
    setPanel(null);
    setSelected([]);
    setNotice(message);
    setRevisions(null);
    load();
  };

  /** Everything but the workflow buttons, so their numbers say what a click would show. */
  const found = useMemo(() => {
    const words = (filters.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    return (all ?? []).filter(
      (row) =>
        (!filters.status || row.status === filters.status) &&
        (!filters.scope_id || row.scope_id === filters.scope_id) &&
        (!filters.assigned_to_id || row.assigned_to_id === filters.assigned_to_id) &&
        words.every((word) => searched(row).includes(word)),
    );
  }, [all, filters.q, filters.status, filters.scope_id, filters.assigned_to_id]);
  const documents = found.filter((row) => (!filters.stage || row.workflow_stage === filters.stage) && (!filters.overdue || row.overdue));
  const rows: Row[] = latestOnly
    ? documents
    : documents.flatMap((row) => [
        row,
        ...(revisions ?? [])
          .filter((item) => item.document_id === row.id && !item.is_current)
          .sort((a, b) => b.sequence - a.sequence)
          .map((earlier) => ({ ...row, earlier })),
      ]);
  const shownIds = documents.map((row) => row.id);
  const picked = documents.filter((row) => selected.includes(row.id));
  const filtering = Object.values(filters).some(Boolean);
  const set = (change: DocumentFilters) => setFilters((current) => ({ ...current, ...change }));

  async function confirmDelete(row: DocumentRow) {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteDocument(row.id);
      done(`${row.name} was deleted.`);
    } catch (failure) {
      setDeleteError(errorText(failure, "The document could not be deleted."));
    } finally {
      setDeleting(false);
    }
  }

  /** The columns of FRS 3.7, in its order. */
  const columns: Column<Row>[] = [
    ...(canEdit
      ? [
          {
            key: "select",
            label: "Select",
            required: true,
            className: "doc-select",
            header: (
              <input
                type="checkbox"
                aria-label="Select all documents"
                checked={picked.length > 0 && picked.length === documents.length}
                onChange={(event) => setSelected(event.target.checked ? shownIds : [])}
              />
            ),
            render: (row: Row) =>
              !row.earlier && (
                <input
                  type="checkbox"
                  aria-label={`Select ${row.name}`}
                  checked={selected.includes(row.id)}
                  onChange={(event) => setSelected(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))}
                />
              ),
          },
        ]
      : []),
    {
      key: "name",
      label: "Document Name",
      required: true,
      className: "doc-name",
      sortValue: (row) => row.name,
      render: (row) => (
        <>
          <a className="projects-name" href={row.earlier ? `/documents/${row.id}?revision=${row.earlier.revision_id}` : `/documents/${row.id}`}>
            {row.name}
          </a>
          {row.needs_numbers ? (
            <span className="doc-needs">{numbersText(row)}</span>
          ) : (
            <small className="loc-muted doc-numbers">
              {numbersText(row).split(" / ").map((number, index) => (
                <span key={index}>{index ? `/ ${number}` : `${number} `}</span>
              ))}
            </small>
          )}
        </>
      ),
    },
    { key: "scope", label: "Scope", sortValue: (row) => row.scope, render: (row) => row.scope ?? "—" },
    { key: "revision", label: "Revision", sortValue: (row) => row.earlier?.revision ?? row.revision, render: (row) => `Rev ${row.earlier?.revision ?? row.revision ?? "—"}` },
    { key: "status", label: "Status", sortValue: (row) => (row.earlier ? "" : row.status), render: (row) => (row.earlier ? "Earlier revision" : statusLabels[row.status]) },
    {
      key: "stage",
      label: "Workflow Status",
      sortValue: (row) => (row.earlier ? 9 : stages.indexOf(row.workflow_stage ?? "editing")),
      render: (row) =>
        row.earlier ? (
          "—"
        ) : (
          <>
            <StagePill row={row} />
            {row.due_at && row.workflow_stage !== "closed" && (
              <small className={row.stage_overdue ? "doc-overdue-text" : "loc-muted"} title={`Due ${timeText(row.due_at)}`}>
                {dueState(row)}
              </small>
            )}
          </>
        ),
    },
    { key: "assigned_from", label: "Assigned From", className: "work-person", sortValue: (row) => (row.earlier ? "" : row.assigned_from), render: (row) => (row.earlier ? "—" : (row.assigned_from ?? "—")) },
    {
      key: "assigned_to",
      label: "Assigned To",
      className: "work-person",
      sortValue: (row) => (row.earlier ? "" : row.assigned_to),
      render: (row) => (row.earlier ? "—" : row.needs_holder ? <span className="work-nobody">{row.assigned_to ? `${row.assigned_to} (left)` : "Nobody"}</span> : (row.assigned_to ?? "—")),
    },
    { key: "editor", label: "Editor", defaultHidden: true, className: "work-person", sortValue: (row) => row.editor, render: (row) => row.editor ?? "—" },
    {
      key: "updated_at",
      label: "Updated On",
      firstOrder: "desc",
      sortValue: (row) => row.earlier?.created_at ?? row.updated_at,
      render: (row) => <span title={timeText(row.earlier?.created_at ?? row.updated_at)}>{dateText(row.earlier?.created_at ?? row.updated_at)}</span>,
    },
    {
      key: "planned",
      label: "Planned Submission Date",
      className: "doc-planned",
      sortValue: (row) => (row.earlier ? "" : row.planned_submission_date),
      render: (row) => (row.earlier ? "—" : <span className={row.overdue && !row.stage_overdue ? "doc-overdue-text" : undefined}>{dayText(row.planned_submission_date)}</span>),
    },
    {
      key: "actions",
      label: "Actions",
      required: true,
      srOnlyLabel: true,
      className: "admin-actions-cell",
      render: (row) => {
        if (row.earlier)
          return (
            <a className="button secondary projects-open" href={`/documents/${row.id}?revision=${row.earlier.revision_id}`} aria-label={`Open ${row.name} Rev ${row.earlier.revision}`}>
              Open
            </a>
          );
        const actions = open ? listActions.filter((action) => row.allowed_actions?.includes(action)) : [];
        const mayDelete = canDelete && row.status !== "finalized";
        return (
          <div className="admin-row-actions">
            <a className="button secondary projects-open" href={`/documents/${row.id}`} aria-label={`Open ${row.name}`}>
              Open
            </a>
            {(canEdit || actions.length > 0 || mayDelete) && (
              <RowMenu label={`More for ${row.name}`} text="⋯">
                {canEdit && (
                  <button type="button" onClick={() => setPanel({ kind: "dates", rows: [row] })}>
                    Planned submission date
                  </button>
                )}
                {actions.map((action) => (
                  <button key={action} type="button" onClick={() => setPanel({ kind: "action", row, action })}>
                    {actionButton(action, row)}
                  </button>
                ))}
                {mayDelete && (
                  <button
                    type="button"
                    className="row-menu-danger"
                    onClick={() => {
                      setDeleteError("");
                      setPanel({ kind: "delete", row });
                    }}
                  >
                    Delete
                  </button>
                )}
              </RowMenu>
            )}
          </div>
        );
      },
    },
  ];

  const exportList = () => window.location.assign(documentsExportUrl(project.id, filters, readerZone()));
  const chip = (label: string, count: number, chosen: boolean, change: DocumentFilters) => (
    <button key={label} type="button" aria-pressed={chosen} onClick={() => set({ stage: undefined, overdue: undefined, ...change })}>
      {label} <b>{count}</b>
    </button>
  );
  const late = found.filter((row) => row.overdue).length;
  const holders = [...new Map((all ?? []).filter((row) => row.assigned_to_id).map((row) => [row.assigned_to_id!, row.assigned_to ?? ""]))].sort((a, b) => a[1].localeCompare(b[1]));
  const usedScopes = [...new Map((all ?? []).filter((row) => row.scope_id).map((row) => [row.scope_id!, row.scope ?? ""]))].sort((a, b) => a[1].localeCompare(b[1]));

  return (
    <div className="pdocs">
      <div className="pdocs-head">
        <div className="admin-filters pdocs-stages" role="group" aria-label="Workflow status">
          {chip("All", found.length, !filters.stage && !filters.overdue, {})}
          {stages.map((stage) => {
            const count = found.filter((row) => row.workflow_stage === stage).length;
            // "Closed" is rare, so it only appears when there is one.
            return stage === "closed" && !count ? null : chip(stageLabels[stage], count, filters.stage === stage, { stage });
          })}
          {(late > 0 || filters.overdue) && chip("Overdue", late, Boolean(filters.overdue), { overdue: true })}
        </div>
        <div className="admin-row-actions">
          {Boolean(all?.length) &&
            (canCreate ? (
              <RowMenu label="More for the list">
                <button type="button" onClick={exportList}>
                  Export to Excel
                </button>
                <button type="button" onClick={() => setPanel({ kind: "scope" })}>
                  Assign Editor by scope
                </button>
              </RowMenu>
            ) : (
              <button type="button" onClick={exportList}>
                Export to Excel
              </button>
            ))}
          {canCreate && Boolean(all?.length) && (
            <button type="button" className="admin-primary" onClick={() => setPanel({ kind: "add" })}>
              ＋ Add documents
            </button>
          )}
        </div>
      </div>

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
      {!all && <p className="admin-muted">Loading documents…</p>}
      {all?.length === 0 && !error && (
        <div className="pdocs-empty">
          <strong>No documents yet</strong>
          <p>
            {canCreate
              ? "Upload your own Word files, merge several into one, or start from a mapping."
              : open
                ? `The Project Manager adds the documents.${user?.workflow_role === "admin" ? " As an Admin you can open them and choose who works on them." : ""}`
                : "This project cannot be changed now."}
          </p>
          {canCreate && (
            <button type="button" className="admin-primary" onClick={() => setPanel({ kind: "add" })}>
              ＋ Add documents
            </button>
          )}
        </div>
      )}
      {Boolean(all?.length) && picked.length > 0 && (
        <div className="pdocs-picked" role="region" aria-label="Selected documents">
          <strong>{many(picked.length)} selected</strong>
          <button type="button" className="secondary" onClick={() => setPanel({ kind: "dates", rows: picked })}>
            Set planned date
          </button>
          {canCreate && (
            <button type="button" className="secondary" onClick={() => setPanel({ kind: "editor", rows: picked })}>
              Assign Editor
            </button>
          )}
          <button type="button" className="cm-link" onClick={() => setSelected([])}>
            Clear
          </button>
        </div>
      )}
      {Boolean(all?.length) && (
        <DataTable
          id="project-documents"
          label="Documents"
          tableClassName="loc-table projects-table doc-table"
          columns={columns}
          rows={rows}
          rowKey={(row) => row.earlier?.revision_id ?? row.id}
          rowClassName={(row) => (row.earlier ? "doc-row-earlier" : row.overdue ? "doc-row-overdue" : undefined)}
          emptyText={
            <>
              No document matches these filters.{" "}
              <button type="button" className="data-table-clear" onClick={() => setFilters({})}>
                Clear search and filters
              </button>
            </>
          }
          toolbar={
            <div className="pdocs-filters">
              <input
                type="search"
                aria-label="Search documents"
                placeholder="Search name, number or person"
                value={filters.q ?? ""}
                onChange={(event) => set({ q: event.target.value })}
              />
              <select aria-label="Status" value={filters.status ?? ""} onChange={(event) => set({ status: event.target.value })}>
                <option value="">All statuses</option>
                {(Object.keys(statusLabels) as DocumentStatus[]).map((status) => (
                  <option key={status} value={status}>
                    {statusLabels[status]}
                  </option>
                ))}
              </select>
              <select aria-label="Scope" value={filters.scope_id ?? ""} onChange={(event) => set({ scope_id: event.target.value })}>
                <option value="">All scopes</option>
                {usedScopes.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <select aria-label="Assigned to" value={filters.assigned_to_id ?? ""} onChange={(event) => set({ assigned_to_id: event.target.value })}>
                <option value="">Assigned to anyone</option>
                {holders.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              {filtering && (
                <button type="button" className="cm-link" onClick={() => setFilters({})}>
                  Clear
                </button>
              )}
              <label className="admin-check">
                <input type="checkbox" checked={latestOnly} onChange={(event) => setLatestOnly(event.target.checked)} />
                Latest revisions only
              </label>
            </div>
          }
        />
      )}

      {panel?.kind === "add" && (
        <AddDocuments project={project} scopes={scopes} editors={editors} onClose={() => setPanel(null)} onDone={done} onAdded={load} />
      )}
      {panel?.kind === "dates" && (
        <PlannedDates projectId={project.id} rows={panel.rows} onClose={() => setPanel(null)} onDone={done} />
      )}
      {(panel?.kind === "editor" || panel?.kind === "scope") && (
        <ChooseEditor
          projectId={project.id}
          rows={panel.kind === "editor" ? panel.rows : null}
          scopes={scopes}
          editors={editors}
          onClose={() => setPanel(null)}
          onDone={done}
        />
      )}
      {panel?.kind === "action" && (
        <ActionDialog document={panel.row} action={panel.action} onClose={() => setPanel(null)} onDone={(message) => done(`${panel.row.name}: ${message}`)} />
      )}
      {panel?.kind === "delete" && (
        <ConfirmDialog
          title={`Delete ${panel.row.name}?`}
          confirmLabel="Delete document"
          busyLabel="Deleting…"
          danger
          busy={deleting}
          error={deleteError}
          onCancel={() => setPanel(null)}
          onConfirm={() => void confirmDelete(panel.row)}
        >
          <p>Its sections, revisions, comments and history are deleted. This cannot be undone.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** A small window with one form. */
function SmallForm({
  title,
  label,
  onClose,
  submit,
  children,
}: {
  title: string;
  label: string;
  onClose: () => void;
  submit: () => Promise<void>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={async (event: FormEvent) => {
          event.preventDefault();
          setBusy(true);
          setError("");
          try {
            await submit();
          } catch (failure) {
            setError(errorText(failure, "That could not be saved."));
            setBusy(false);
          }
        }}
      >
        <div className="admin-form">{children}</div>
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
            {busy ? "Saving…" : label}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function PlannedDates({ projectId, rows, onClose, onDone }: { projectId: string; rows: DocumentRow[]; onClose: () => void; onDone: (message: string) => void }) {
  const [date, setDate] = useState(rows.length === 1 ? (rows[0].planned_submission_date?.slice(0, 10) ?? "") : "");
  return (
    <SmallForm
      title={`Planned submission date for ${rows.length === 1 ? rows[0].name : many(rows.length)}`}
      label="Set date"
      onClose={onClose}
      submit={async () => {
        const { updated } = await setPlannedDates(projectId, rows.map((row) => row.id), date || null);
        onDone(`The planned submission date of ${rows.length === 1 ? rows[0].name : many(updated)} was ${date ? "set" : "cleared"}.`);
      }}
    >
      <label htmlFor="bulk-date">Planned submission date</label>
      <input id="bulk-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} autoFocus />
      <p className="admin-field-hint">Leave it empty to clear the date.</p>
    </SmallForm>
  );
}

function ChooseEditor({
  projectId,
  rows,
  scopes,
  editors,
  onClose,
  onDone,
}: {
  projectId: string;
  /** The chosen documents; null asks for a scope instead. */
  rows: DocumentRow[] | null;
  scopes: SimpleEntry[];
  editors: ProjectMember[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [scopeId, setScopeId] = useState("");
  const [editorId, setEditorId] = useState("");
  return (
    <SmallForm
      title={rows ? `Editor for ${rows.length === 1 ? rows[0].name : many(rows.length)}` : "Assign an Editor by scope"}
      label="Assign"
      onClose={onClose}
      submit={async () => {
        const { updated } = await assignEditor(projectId, editorId, rows ? { document_ids: rows.map((row) => row.id) } : { scope_id: scopeId });
        onDone(updated === 0 ? "There was no unfinished document to change." : `The Editor of ${many(updated)} was set.`);
      }}
    >
      {!rows && (
        <>
          <label htmlFor="scope-editor-scope">Scope</label>
          <select id="scope-editor-scope" value={scopeId} onChange={(event) => setScopeId(event.target.value)} required>
            <option value="" disabled>
              Choose a scope
            </option>
            {scopes
              .filter((scope) => scope.is_active)
              .map((scope) => (
                <option key={scope.id} value={scope.id}>
                  {scope.name}
                </option>
              ))}
          </select>
        </>
      )}
      <label htmlFor="scope-editor-person">Editor</label>
      <select id="scope-editor-person" value={editorId} onChange={(event) => setEditorId(event.target.value)} required>
        <option value="" disabled>
          Choose an Editor
        </option>
        {editors.map((person) => (
          <option key={person.user_id} value={person.user_id}>
            {person.name}
          </option>
        ))}
      </select>
      <p className="admin-field-hint">Finalized documents keep their Editor. Documents in editing move to the new Editor now.</p>
    </SmallForm>
  );
}
