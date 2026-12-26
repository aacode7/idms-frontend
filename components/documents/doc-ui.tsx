"use client";

import type { ReactNode } from "react";
import {
  stageLabels,
  statusLabels,
  type DocumentRow,
} from "../../lib/api/documents";

/** "2026-12-24" shown in local time, without shifting a day. */
export function dayText(value: string | null | undefined) {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** The day of a moment in time; timeText adds the hour. */
export const dateText = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export function timeText(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function StagePill({ row }: { row: Pick<DocumentRow, "workflow_stage" | "status"> }) {
  const stage = row.workflow_stage;
  return (
    <span className={`doc-stage doc-stage-${stage ?? row.status}`}>
      {stage ? stageLabels[stage] : statusLabels[row.status]}
    </span>
  );
}

export function DueText({ row }: { row: Pick<DocumentRow, "due_at" | "overdue"> }) {
  if (!row.due_at) return <>—</>;
  return (
    <span className={row.overdue ? "doc-overdue-text" : undefined} title={timeText(row.due_at)}>
      {dayText(row.due_at)}
      {row.overdue && <small>Overdue</small>}
    </span>
  );
}

export function Dialog({
  title,
  children,
  wide,
  onClose,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
  onClose: () => void;
}) {
  return (
    <div
      className="delete-backdrop"
      role="presentation"
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <section
        className={`delete-dialog admin-dialog${wide ? " doc-dialog-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <h2>{title}</h2>
        {children}
      </section>
    </div>
  );
}
