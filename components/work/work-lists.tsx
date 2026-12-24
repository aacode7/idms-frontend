"use client";

import { useEffect, useState, type ReactNode } from "react";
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
import { DueText, StagePill } from "../documents/doc-ui";

type Column<T> = { label: string; cell: (row: T) => ReactNode };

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

function WorkTable<T extends DocumentRow>({
  rows,
  error,
  empty,
  columns,
  label,
}: {
  rows: T[] | null;
  error: string;
  empty: string;
  columns: Column<T>[];
  label: string;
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
    <div className="loc-table-wrap">
      <table className="loc-table projects-table work-table" aria-label={label}>
        <thead>
          <tr>
            <th>Document</th>
            {columns.map((column) => (
              <th key={column.label}>{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={row.overdue ? "doc-row-overdue" : undefined}>
              <td>
                <a className="project-link" href={`/documents/${row.id}`}>
                  {row.name}
                </a>
                <small className="project-sub">
                  {row.project ?? ""}
                  {row.revision ? ` · Rev ${row.revision}` : ""}
                </small>
              </td>
              {columns.map((column) => (
                <td key={column.label}>{column.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const stage: Column<DocumentRow> = { label: "Stage", cell: (row) => <StagePill row={row} /> };
const due: Column<DocumentRow> = { label: "Due", cell: (row) => <DueText row={row} /> };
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
          label={current.label}
          columns={[
            stage,
            tab === "sent"
              ? { label: "With", cell: (row) => row.assigned_to ?? "—" }
              : { label: "From", cell: (row) => row.assigned_from ?? "—" },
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
          label="Review queue"
          columns={[
            { label: "Editor", cell: (row) => row.editor ?? "—" },
            { label: "Waiting", cell: (row) => days(row.age_days) },
            due,
            {
              label: "Left",
              cell: (row) =>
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
          label="Approval queue"
          columns={[
            { label: "Reviewer", cell: (row) => row.reviewer ?? "—" },
            {
              label: "Comments",
              cell: (row) => (
                <span>
                  <strong className={row.open_comments ? "doc-overdue-text" : undefined}>{row.open_comments} open</strong>
                  <span className="admin-muted"> · {row.closed_comments} closed</span>
                </span>
              ),
            },
            { label: "Waiting", cell: (row) => days(row.days_waiting) },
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
          label="Pending workflow"
          columns={[
            stage,
            { label: "With", cell: (row) => row.assigned_to ?? "—" },
            { label: "In stage", cell: (row) => days(row.days_in_stage) },
            due,
          ]}
        />
      </section>
    </PageFrame>
  );
}
