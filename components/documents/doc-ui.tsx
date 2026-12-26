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

const many = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

/** Whole days from today to a due date, on the reader's calendar: 0 is today, -2 two days ago. */
function daysTo(value: string) {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day(new Date(value)) - day(new Date())) / 86_400_000);
}

/** "2 days late", "Due today", "3 days left"; empty without a due date. */
export function dueState(row: Pick<DocumentRow, "due_at" | "stage_overdue">) {
  if (!row.due_at) return "";
  const left = daysTo(row.due_at);
  if (row.stage_overdue) return left < 0 ? `${many(-left)} late` : "Late today";
  return left <= 0 ? "Due today" : left === 1 ? "Due tomorrow" : `${many(left)} left`;
}

/** The due date of the current stage with the days left under it (FRS 3.8, 4.2). */
export function DueText({ row }: { row: Pick<DocumentRow, "due_at" | "stage_overdue"> }) {
  if (!row.due_at) return <>—</>;
  const tone = row.stage_overdue ? "late" : daysTo(row.due_at) <= 1 ? "soon" : "ok";
  return (
    <span className={`due due-${tone}`} title={timeText(row.due_at)}>
      {dateText(row.due_at)}
      <small>{dueState(row)}</small>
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
