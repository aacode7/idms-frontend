"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import {
  approvalQueue,
  myWork,
  myWorkCounts,
  pendingWorkflow,
  reviewQueue,
  workExportUrl,
  type MyWorkCounts,
  type MyWorkTab,
  type WorkflowAction,
  type WorkRow,
} from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { DataTable, type Column, type SortState } from "../data-table";
import { dateText, dayText, DueText, StagePill, timeText } from "../documents/doc-ui";
import { ActionDialog, actionButton } from "../documents/workflow-panels";
import { RowMenu } from "../row-menu";

/** A list that keeps its rows on screen while it is read again after an action. */
function useRows(load: () => Promise<WorkRow[]>, key = "") {
  const { mode } = useAuth();
  const [loaded, setLoaded] = useState<{ key: string; rows: WorkRow[] } | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    setError("");
    load()
      .then((rows) => !cancelled && setLoaded({ key, rows }))
      .catch((failure) => !cancelled && setError(errorText(failure, "The list could not be loaded.")));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, key, version]);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { rows: loaded?.key === key ? loaded.rows : null, error, reload, version };
}

const days = (value: number) => (value === 0 ? "Today" : `${value} ${value === 1 ? "day" : "days"}`);

const columns = {
  project: { key: "project", label: "Project", className: "work-project", sortValue: (row) => row.project, searchText: (row) => row.project, render: (row) => row.project ?? "—" },
  stage: {
    key: "stage",
    label: "Stage",
    sortValue: (row) => ["editing", "review", "approval", "approved"].indexOf(row.workflow_stage ?? ""),
    render: (row) => <StagePill row={row} />,
  },
  with: { key: "with", label: "With", className: "work-person", sortValue: (row) => row.assigned_to, searchText: (row) => row.assigned_to, render: (row) => <Holder row={row} /> },
  from: { key: "from", label: "From", className: "work-person", sortValue: (row) => row.assigned_from, searchText: (row) => row.assigned_from, render: (row) => row.assigned_from ?? "—" },
  editor: { key: "editor", label: "Editor", className: "work-person", sortValue: (row) => row.editor, searchText: (row) => row.editor, render: (row) => row.editor ?? "—" },
  reviewer: { key: "reviewer", label: "Reviewer", className: "work-person", sortValue: (row) => row.reviewer, searchText: (row) => row.reviewer, render: (row) => row.reviewer ?? "—" },
  comments: {
    key: "comments",
    label: "Comments",
    className: "work-short",
    firstOrder: "desc",
    sortValue: (row) => row.open_comments,
    render: (row) =>
      row.open_comments + row.closed_comments === 0 ? (
        <span className="admin-muted">None</span>
      ) : (
        <>
          {row.open_comments > 0 && <strong className="work-open">{row.open_comments} open</strong>}
          {row.open_comments > 0 && row.closed_comments > 0 && " · "}
          {row.closed_comments > 0 && <span className="admin-muted">{row.closed_comments} closed</span>}
        </>
      ),
  },
  waiting: { key: "waiting", label: "Waiting", className: "work-short", firstOrder: "desc", sortValue: (row) => row.days_in_stage, render: (row) => <span title={`Since ${timeText(row.stage_entered_at)}`}>{days(row.days_in_stage)}</span> },
  due: { key: "due", label: "Due", sortValue: (row) => row.due_at, render: (row) => <DueText row={row} /> },
  opened: { key: "opened", label: "Opened", sortValue: (row) => row.opened_at, render: (row) => (row.opened_at ? dateText(row.opened_at) : <span className="admin-muted">Not yet</span>) },
  scope: { key: "scope", label: "Scope", defaultHidden: true, sortValue: (row) => row.scope, searchText: (row) => row.scope, render: (row) => row.scope ?? "—" },
  planned: { key: "planned", label: "Planned submission", defaultHidden: true, sortValue: (row) => row.planned_submission_date, render: (row) => dayText(row.planned_submission_date) },
  updated: { key: "updated", label: "Last update", defaultHidden: true, firstOrder: "desc", sortValue: (row) => row.updated_at, render: (row) => <span title={timeText(row.updated_at)}>{dateText(row.updated_at)}</span> },
} satisfies Record<string, Column<WorkRow>>;

/** Who has the document, or why nobody can go on with it. */
function Holder({ row }: { row: WorkRow }) {
  if (!row.assigned_to) return row.needs_holder ? <span className="work-nobody">Nobody</span> : <>—</>;
  return (
    <>
      {row.assigned_to}
      {row.needs_holder && <small className="work-nobody">Not active on the team</small>}
    </>
  );
}

/** What can be done from a list. The other steps need the document open in front of you. */
const listActions: WorkflowAction[] = ["reassign", "remind", "recall", "close"];

/** The dashboard links here with ?project=Name when it is filtered to one project. */
const linkedProject = () => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("project") ?? ""));

/** One workflow page: a card with the shared table and the row actions (FRS 3.2, 4.3). */
function WorkPage({
  id,
  title,
  lead,
  tabs,
  list,
  label,
  empty,
  sort,
  shown,
  exportUrl,
  rows: visible,
}: {
  id: string;
  title: string;
  lead: string;
  tabs?: ReactNode;
  list: { rows: WorkRow[] | null; error: string; reload: () => void };
  label: string;
  empty: string;
  sort: SortState;
  shown: Column<WorkRow>[];
  exportUrl: string;
  /** The rows to show, when the page filters them itself. */
  rows?: WorkRow[] | null;
}) {
  const rows = visible === undefined ? list.rows : visible;
  const [open, setOpen] = useState<{ row: WorkRow; action: WorkflowAction } | null>(null);
  const [done, setDone] = useState("");
  const menu = (row: WorkRow) => listActions.filter((action) => row.allowed_actions.includes(action));
  // The linked project stays a choice when it has no rows here: the list is then empty, not everyone's.
  const projects = [...new Set([linkedProject(), ...(rows ?? []).map((row) => row.project ?? "")])].filter(Boolean).sort((a, b) => a.localeCompare(b));

  const all: Column<WorkRow>[] = [
    {
      key: "name",
      label: "Document",
      required: true,
      sortValue: (row) => row.name,
      searchText: (row) => `${row.name} ${row.yokogawa_number ?? ""} ${row.purchaser_number ?? ""}`,
      render: (row) => (
        <>
          <a className="project-link" href={`/documents/${row.id}`}>
            {row.name}
          </a>
          <small className="project-sub">
            Rev {row.revision ?? "—"}
            {row.yokogawa_number && ` · ${row.yokogawa_number}`}
          </small>
        </>
      ),
    },
    ...shown.map((column) =>
      column.key === "project" && projects.length > 1
        ? { ...column, filter: { value: (row: WorkRow) => row.project ?? "", options: projects.map((name) => ({ value: name, label: name })) } }
        : column,
    ),
    columns.scope,
    columns.planned,
    columns.updated,
    ...((list.rows ?? []).some((row) => menu(row).length)
      ? [
          {
            key: "actions",
            label: "Actions",
            required: true,
            srOnlyLabel: true,
            className: "admin-actions-cell",
            render: (row: WorkRow) =>
              menu(row).length > 0 && (
                <RowMenu label={`More for ${row.name}`}>
                  {menu(row).map((action) => (
                    <button key={action} type="button" className={action === "close" ? "row-menu-danger" : undefined} onClick={() => setOpen({ row, action })}>
                      {actionButton(action, row)}
                    </button>
                  ))}
                </RowMenu>
              ),
          },
        ]
      : []),
  ];

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="WORKFLOW"
      title={title}
      lead={lead}
      actions={
        Boolean(rows?.length) && (
          <a className="button secondary" href={exportUrl}>
            Export to Excel
          </a>
        )
      }
    >
      {done && (
        <p className="admin-notice admin-notice-ok" role="status">
          {done}
        </p>
      )}
      <section className="admin-card work-card">
        {tabs}
        {list.error ? (
          <p className="admin-notice admin-notice-error" role="alert">
            {list.error}
          </p>
        ) : !rows ? (
          <p className="admin-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="work-empty">{empty}</p>
        ) : (
          <DataTable
            id={id}
            label={label}
            rows={rows}
            rowKey={(row) => row.id}
            emptyText={empty}
            searchPlaceholder="Search documents, numbers or people"
            defaultSort={sort}
            tableClassName="loc-table projects-table projects-home work-table"
            rowClassName={(row) => (row.stage_overdue ? "doc-row-overdue" : undefined)}
            columns={all}
            initialFilters={{ project: linkedProject() }}
          />
        )}
      </section>
      {open && (
        <ActionDialog
          document={open.row}
          action={open.action}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setDone(`${open.row.name}: ${message}`);
            setOpen(null);
            list.reload();
          }}
        />
      )}
    </PageFrame>
  );
}

const tabs: { key: MyWorkTab; label: string; empty: string }[] = [
  { key: "assigned", label: "Assigned to me", empty: "Nothing is waiting for you." },
  { key: "sent", label: "Sent by me", empty: "Nothing you sent is waiting on someone else." },
  { key: "overdue", label: "Overdue", empty: "Nothing of yours is overdue." },
  { key: "due_week", label: "Due this week", empty: "Nothing of yours is due in the next 7 days." },
];

/** The documents waiting for the signed-in person (FRS 3.2). */
export function MyWork() {
  const { mode } = useAuth();
  const [tab, setTab] = useState<MyWorkTab>("assigned");
  // The dashboard links here with ?tab=overdue or ?tab=due_week.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (tabs.some((item) => item.key === wanted)) setTab(wanted as MyWorkTab);
  }, []);
  const list = useRows(() => myWork(tab), tab);
  const [counts, setCounts] = useState<MyWorkCounts | null>(null);
  useEffect(() => {
    if (mode !== "checking") myWorkCounts().then(setCounts).catch(() => setCounts(null));
  }, [mode, list.version]);
  const current = tabs.find((item) => item.key === tab)!;
  return (
    <WorkPage
      id={`my-work-${tab}`}
      title="My work"
      lead="Documents you hold, documents you sent on, and what is due next."
      list={list}
      label={current.label}
      empty={current.empty}
      sort={{ key: "due", order: "asc" }}
      exportUrl={workExportUrl("my-work", { tab })}
      shown={
        tab === "sent"
          ? [columns.project, columns.stage, columns.with, columns.opened, columns.waiting, columns.due]
          : [columns.project, columns.stage, columns.from, columns.comments, columns.waiting, columns.due]
      }
      tabs={
        <div className="admin-filters" role="tablist" aria-label="My work">
          {tabs.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={item.key === tab} aria-pressed={item.key === tab} onClick={() => setTab(item.key)}>
              {item.label}
              {counts && ` ${counts[item.key]}`}
            </button>
          ))}
        </div>
      }
    />
  );
}

/** Documents in review held by the signed-in Reviewer (FRS 3.8). */
export function ReviewQueue() {
  const list = useRows(reviewQueue);
  return (
    <WorkPage
      id="review-queue"
      title="Review queue"
      lead="Documents sent to you for review, the most urgent first."
      list={list}
      label="Review queue"
      empty="No documents are waiting for your review."
      sort={{ key: "due", order: "asc" }}
      exportUrl={workExportUrl("queues/review")}
      shown={[columns.project, columns.editor, columns.comments, columns.waiting, columns.due]}
    />
  );
}

/** Documents in approval held by the signed-in Approver (FRS 3.9). */
export function ApprovalQueue() {
  const list = useRows(approvalQueue);
  return (
    <WorkPage
      id="approval-queue"
      title="Approval queue"
      lead="Documents forwarded to you for approval, the most urgent first."
      list={list}
      label="Approval queue"
      empty="No documents are waiting for your approval."
      sort={{ key: "due", order: "asc" }}
      exportUrl={workExportUrl("queues/approval")}
      shown={[columns.project, columns.reviewer, columns.comments, columns.waiting, columns.due]}
    />
  );
}

const pendingFilters: { key: string; label: string; match: (row: WorkRow) => boolean }[] = [
  { key: "", label: "All", match: () => true },
  { key: "editing", label: "Editing", match: (row) => row.workflow_stage === "editing" },
  { key: "review", label: "Review", match: (row) => row.workflow_stage === "review" },
  { key: "approval", label: "Approval", match: (row) => row.workflow_stage === "approval" },
  { key: "approved", label: "Approved", match: (row) => row.workflow_stage === "approved" },
  { key: "overdue", label: "Overdue", match: (row) => row.stage_overdue },
  { key: "nobody", label: "Needs a person", match: (row) => row.needs_holder },
];

/** Every waiting document in the projects the person manages (Admin: all), with the ways to unblock it (FRS 4.3). */
export function PendingWorkflow() {
  const list = useRows(pendingWorkflow);
  const [filter, setFilter] = useState("");
  // The dashboard links here with ?stage=review.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("stage");
    if (pendingFilters.some((item) => item.key === wanted)) setFilter(wanted!);
  }, []);
  const current = pendingFilters.find((item) => item.key === filter)!;
  const count = (item: (typeof pendingFilters)[number]) => list.rows?.filter(item.match).length ?? 0;
  const stage = ["editing", "review", "approval", "approved"].includes(filter) ? filter : undefined;
  return (
    <WorkPage
      id="pending-workflow"
      title="Pending workflow"
      lead="Every document still waiting at a stage. Reassign it, remind the person who has it, or recall it when it is stuck."
      list={list}
      rows={list.rows?.filter(current.match) ?? null}
      label="Pending workflow"
      empty={filter ? `No documents under “${current.label}”.` : "No documents are pending."}
      sort={{ key: "waiting", order: "desc" }}
      exportUrl={workExportUrl("workflow/pending", { stage })}
      shown={[columns.project, columns.stage, columns.with, { ...columns.from, label: "Sent by" }, { ...columns.waiting, label: "In stage" }, columns.due]}
      tabs={
        <div className="admin-filters" role="group" aria-label="Show">
          {pendingFilters.map((item) => (
            <button key={item.key || "all"} type="button" aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>
              {item.label}
              {list.rows ? ` ${count(item)}` : ""}
            </button>
          ))}
        </div>
      }
    />
  );
}
