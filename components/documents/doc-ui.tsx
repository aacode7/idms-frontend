"use client";

import type { ReactNode } from "react";
import {
  stageLabels,
  statusLabels,
  type DocumentRow,
} from "../../lib/api/documents";
import { dateText, dayOf, dayText, timeText } from "../../lib/dates";

export { dateText, dayText, timeText };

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
  const day = (moment: string | Date) => {
    const [year, month, date] = dayOf(moment);
    return Date.UTC(year, month - 1, date);
  };
  return Math.round((day(value) - day(new Date())) / 86_400_000);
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
