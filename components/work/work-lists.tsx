"use client";

import { useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import type { DocumentRow } from "../../lib/api/documents";
import {
  approvalQueue,
  myWork,
  pendingWorkflow,
  reviewQueue,
  type ApprovalRow,
  type MyWorkTab,
  type PendingRow,
  type ReviewRow,
} from "../../lib/api/workflow";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { DataTable, type Column, type SortState } from "../data-table";
import { DueText, StagePill } from "../documents/doc-ui";

function useRows<T>(load: () => Promise<T[]>, deps: unknown[]) {
  const { mode } = useAuth();
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    setRows(null);
    setError("");
    load()
      .then((value) => !cancelled && setRows(value))
      .catch((failure) => !cancelled && setError(errorText(failure, "The list could not be loaded.")));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ...deps]);
  return { rows, error };
}

/** One waiting list as the shared table: every column sorts (FRS 3.8), and the columns can be chosen. */
function WorkTable<T extends DocumentRow>({
  id,
  rows,
  error,
  empty,
  columns,
  label,
  sort,
}: {
  id: string;
  rows: T[] | null;
  error: string;
  empty: string;
  columns: Column<T>[];
  label: string;
  sort: SortState;
}) {
  if (error)
    return (
      <p className="admin-notice admin-notice-error" role="alert">
        {error}
      </p>
    );
  if (!rows) return <p className="admin-muted">Loading…</p>;
  if (!rows.length) return <p className="loc-empty">{empty}</p>;
  return (
    <DataTable
      id={id}
      label={label}
      rows={rows}
      rowKey={(row) => row.id}
      emptyText={empty}
      defaultSort={sort}
      tableClassName="loc-table projects-table projects-home work-table"
      rowClassName={(row) => (row.overdue ? "doc-row-overdue" : undefined)}
      columns={[
        {
          key: "name",
          label: "Document",
          required: true,
          sortValue: (row) => row.name,
          render: (row) => (
            <>
              <a className="project-link" href={`/documents/${row.id}`}>
                {row.name}
              </a>
              {row.revision && <small className="project-sub">Rev {row.revision}</small>}
            </>
          ),
        },
        { key: "project", label: "Project", sortValue: (row) => row.project, render: (row) => row.project ?? "—" },
        ...columns,
      ]}
    />
  );
}

const stage: Column<DocumentRow> = {
  key: "stage",
  label: "Stage",
  sortValue: (row) => ["editing", "review", "approval", "approved"].indexOf(row.workflow_stage ?? ""),
  render: (row) => <StagePill row={row} />,
};
const due: Column<DocumentRow> = { key: "due", label: "Due", sortValue: (row) => row.due_at, render: (row) => <DueText row={row} /> };
const days = (value: number | null) => (value === null ? "—" : `${value} ${Math.abs(value) === 1 ? "day" : "days"}`);

const tabs: { key: MyWorkTab; label: string; empty: string }[] = [
  { key: "assigned", label: "Assigned to me", empty: "Nothing is waiting for you." },
  { key: "sent", label: "Sent by me", empty: "Nothing you sent is waiting on someone else." },
  { key: "overdue", label: "Overdue", empty: "Nothing of yours is overdue." },
  { key: "due_week", label: "Due this week", empty: "Nothing of yours is due in the next 7 days." },
];

/** The documents waiting for the signed-in person (FRS 3.8). */
export function MyWork() {
  const [tab, setTab] = useState<MyWorkTab>("assigned");
  // The dashboard links here with ?tab=overdue or ?tab=due_week.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (tabs.some((item) => item.key === wanted)) setTab(wanted as MyWorkTab);
  }, []);
  const { rows, error } = useRows(() => myWork(tab), [tab]);
  const current = tabs.find((item) => item.key === tab)!;
  return (
    <PageFrame back={{ href: "/dashboard", label: "Home" }} eyebrow="WORKFLOW" title="My work" lead="Documents you hold, have sent on, or need to finish soon.">
      <section className="admin-card">
        <div className="admin-filters" role="tablist" aria-label="My work">
          {tabs.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={item.key === tab} aria-pressed={item.key === tab} onClick={() => setTab(item.key)}>
              {item.label}
            </button>
          ))}
        </div>
        <WorkTable
          rows={rows}
          error={error}
          empty={current.empty}
          id={`my-work-${tab}`}
          label={current.label}
          sort={{ key: "due", order: "asc" }}
          columns={[
            stage,
            tab === "sent"
              ? { key: "with", label: "With", sortValue: (row) => row.assigned_to, render: (row) => row.assigned_to ?? "—" }
              : { key: "from", label: "From", sortValue: (row) => row.assigned_from, render: (row) => row.assigned_from ?? "—" },
            due,
          ]}
        />
      </section>
    </PageFrame>
  );
}

/** Documents in review held by the signed-in Reviewer. */
export function ReviewQueue() {
  const { rows, error } = useRows<ReviewRow>(reviewQueue, []);
  return (
    <PageFrame back={{ href: "/my-work", label: "My work" }} eyebrow="WORKFLOW" title="Review queue" lead="Documents sent to you for review, the most urgent first.">
      <section className="admin-card">
        <WorkTable
          rows={rows}
          error={error}
          empty="No documents are waiting for your review."
          id="review-queue"
          label="Review queue"
          sort={{ key: "due", order: "asc" }}
          columns={[
            { key: "editor", label: "Editor", sortValue: (row) => row.editor, render: (row) => row.editor ?? "—" },
            { key: "waiting", label: "Waiting", firstOrder: "desc", sortValue: (row) => row.age_days, render: (row) => days(row.age_days) },
            due,
            {
              key: "left",
              label: "Left",
              sortValue: (row) => row.days_remaining,
              render: (row) =>
                row.days_remaining === null ? "—" : row.days_remaining < 0 ? <span className="doc-overdue-text">{days(-row.days_remaining)} late</span> : days(row.days_remaining),
            },
          ]}
        />
      </section>
    </PageFrame>
  );
}

/** Documents in approval held by the signed-in Approver. */
export function ApprovalQueue() {
  const { rows, error } = useRows<ApprovalRow>(approvalQueue, []);
  return (
    <PageFrame back={{ href: "/my-work", label: "My work" }} eyebrow="WORKFLOW" title="Approval queue" lead="Documents forwarded to you for approval.">
      <section className="admin-card">
        <WorkTable
          rows={rows}
          error={error}
          empty="No documents are waiting for your approval."
          id="approval-queue"
          label="Approval queue"
          sort={{ key: "waiting", order: "desc" }}
          columns={[
            { key: "reviewer", label: "Reviewer", sortValue: (row) => row.reviewer, render: (row) => row.reviewer ?? "—" },
            {
              key: "comments",
              label: "Comments",
              firstOrder: "desc",
              sortValue: (row) => row.open_comments,
              render: (row) => (
                <span>
                  <strong className={row.open_comments ? "doc-overdue-text" : undefined}>{row.open_comments} open</strong>
                  <span className="admin-muted"> · {row.closed_comments} closed</span>
                </span>
              ),
            },
            { key: "waiting", label: "Waiting", firstOrder: "desc", sortValue: (row) => row.days_waiting, render: (row) => days(row.days_waiting) },
            due,
          ]}
        />
      </section>
    </PageFrame>
  );
}

/** Every active document in the projects the person manages (Admin: all). */
export function PendingWorkflow() {
  const { rows, error } = useRows<PendingRow>(pendingWorkflow, []);
  const [stageFilter, setStageFilter] = useState("");
  const shown = rows?.filter((row) => !stageFilter || row.workflow_stage === stageFilter) ?? null;
  return (
    <PageFrame back={{ href: "/dashboard", label: "Home" }} eyebrow="WORKFLOW" title="Pending workflow" lead="Documents in your projects that are still moving, longest in their stage first.">
      <section className="admin-card">
        <div className="admin-filters" role="group" aria-label="Stage">
          {[
            ["", "All"],
            ["editing", "Editing"],
            ["review", "Review"],
            ["approval", "Approval"],
            ["approved", "Approved"],
          ].map(([value, label]) => (
            <button key={value || "all"} type="button" aria-pressed={stageFilter === value} onClick={() => setStageFilter(value)}>
              {label}
              {rows && value ? ` ${rows.filter((row) => row.workflow_stage === value).length}` : ""}
            </button>
          ))}
        </div>
        <WorkTable
          rows={shown}
          error={error}
          empty="No documents are pending."
          id="pending-workflow"
          label="Pending workflow"
          sort={{ key: "in_stage", order: "desc" }}
          columns={[
            stage,
            { key: "with", label: "With", sortValue: (row) => row.assigned_to, render: (row) => row.assigned_to ?? "—" },
            { key: "in_stage", label: "In stage", firstOrder: "desc", sortValue: (row) => row.days_in_stage, render: (row) => days(row.days_in_stage) },
            due,
          ]}
        />
      </section>
    </PageFrame>
  );
}
