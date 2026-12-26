"use client";

import { useEffect, useState } from "react";
import { errorText } from "../../lib/api/client";
import { stageLabels, statusLabels } from "../../lib/api/documents";
import {
  reportFileUrl,
  runReport,
  type DueResult,
  type DueRow,
  type ReportFilters,
  type ReportName,
  type ReportRows,
  type RevisionRow,
  type StatusRow,
  type WorkloadRow,
} from "../../lib/api/insights";
import { listCustomerTypes } from "../../lib/api/master-data";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { DataTable, type Column, type SortState } from "../data-table";
import { dateText, dayText, DueText, timeText } from "../documents/doc-ui";
import { useProjects } from "./audit-log";

type Row = ReportRows[ReportName];
type Choice = { value: string; label: string };
type View<T> = {
  name: ReportName;
  label: string;
  text: string;
  /** What the two dates mean; without it the report has no dates. */
  dates?: string;
  /** The buttons above the table: one value of the rows, also sent with the downloads. */
  choice?: { filter: "status" | "result"; of: (row: T) => string; options: Choice[] };
  columns: Column<T>[];
  sort: SortState;
  rowKey: (row: T) => string;
  late?: (row: T) => boolean;
  summary?: (rows: T[]) => string;
};

const days = (value: number) => `${value} ${value === 1 ? "day" : "days"}`;
const lateness = (value: number | null) =>
  value === null ? "—" : value === 0 ? "On the day" : value > 0 ? `${days(value)} late` : `${days(-value)} early`;
const statusText: Record<StatusRow["status"], string> = { ...statusLabels, closed: "Closed" };
const resultText: Record<DueResult, string> = { met: "Met", missed: "Missed", overdue: "Overdue", upcoming: "Upcoming", no_date: "No date set" };
const choices = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** The document with its number under it, and its project: the same in three reports. */
function place<T extends StatusRow | RevisionRow | DueRow>(): Column<T>[] {
  return [
    {
      key: "document",
      label: "Document",
      required: true,
      sortValue: (row) => row.document,
      render: (row) => (
        <>
          <a className="project-link" href={`/documents/${row.document_id}`}>
            {row.document}
          </a>
          {row.yokogawa_number && <small className="project-sub">{row.yokogawa_number}</small>}
        </>
      ),
    },
    {
      key: "project",
      label: "Project",
      className: "work-project",
      sortValue: (row) => row.project,
      render: (row) => (
        <>
          {row.project}
          {row.project_number && <small className="project-sub">{row.project_number}</small>}
        </>
      ),
    },
  ];
}

const count = (key: keyof WorkloadRow & string, label: string, tone = ""): Column<WorkloadRow> => ({
  key,
  label,
  firstOrder: "desc",
  className: "rep-number",
  sortValue: (row) => row[key] as number,
  render: (row) => (row[key] ? <span className={tone || undefined}>{row[key]}</span> : <span className="rep-zero">0</span>),
});

const documentStatus: View<StatusRow> = {
  name: "document-status",
  label: "Document status",
  text: "Where every document stands, who has it and when it is due.",
  choice: { filter: "status", of: (row) => row.status, options: choices(statusText) },
  sort: { key: "document", order: "asc" },
  rowKey: (row) => row.document_id,
  late: (row) => row.stage_overdue,
  columns: [
    ...place<StatusRow>(),
    { key: "revision", label: "Rev", className: "work-short", sortValue: (row) => row.revision, render: (row) => row.revision ?? "—" },
    { key: "status", label: "Status", className: "work-short", sortValue: (row) => ["initiated", "in_progress", "finalized", "closed"].indexOf(row.status), render: (row) => statusText[row.status] },
    {
      key: "stage",
      label: "Stage",
      sortValue: (row) => Object.keys(stageLabels).indexOf(row.stage ?? ""),
      render: (row) => (row.stage ? <span className={`doc-stage doc-stage-${row.stage}`}>{stageLabels[row.stage]}</span> : "—"),
    },
    { key: "assigned_to", label: "With", className: "work-person", sortValue: (row) => row.assigned_to, render: (row) => row.assigned_to ?? "—" },
    { key: "due_at", label: "Stage due", sortValue: (row) => row.due_at, render: (row) => <DueText row={row} /> },
    { key: "planned", label: "Planned", className: "work-short", sortValue: (row) => row.planned_submission_date, render: (row) => dayText(row.planned_submission_date) },
    { key: "editor", label: "Editor", defaultHidden: true, className: "work-person", sortValue: (row) => row.editor, render: (row) => row.editor ?? "—" },
    { key: "scope", label: "Scope", defaultHidden: true, sortValue: (row) => row.scope, render: (row) => row.scope ?? "—" },
    { key: "purchaser_number", label: "Purchaser number", defaultHidden: true, sortValue: (row) => row.purchaser_number, render: (row) => row.purchaser_number ?? "—" },
  ],
};

const revisionHistory: View<RevisionRow> = {
  name: "revision-history",
  label: "Revision history",
  text: "Every revision: when it started, was finalized and was submitted to the customer.",
  dates: "Started",
  sort: { key: "created_at", order: "desc" },
  rowKey: (row) => row.revision_id,
  summary: (rows) =>
    `${rows.length} ${rows.length === 1 ? "revision" : "revisions"} · ${rows.filter((row) => row.finalized_at).length} finalized · ${rows.filter((row) => row.submitted_on).length} submitted`,
  columns: [
    ...place<RevisionRow>(),
    { key: "revision", label: "Rev", className: "work-short", sortValue: (row) => row.revision, render: (row) => <strong>{row.revision}</strong> },
    ...(
      [
        ["created_at", "Started", "created_by"],
        ["finalized_at", "Finalized", "finalized_by"],
      ] as const
    ).map(([at, label, by]): Column<RevisionRow> => ({
      key: at,
      label,
      firstOrder: "desc",
      className: "work-short",
      sortValue: (row) => row[at],
      render: (row) =>
        row[at] ? (
          <span title={timeText(row[at])}>
            {dateText(row[at])}
            {row[by] && <small className="project-sub">{row[by]}</small>}
          </span>
        ) : (
          "—"
        ),
    })),
    { key: "submitted_on", label: "Submitted", firstOrder: "desc", className: "work-short", sortValue: (row) => row.submitted_on, render: (row) => dayText(row.submitted_on) },
    { key: "customer_return_code", label: "Return code", className: "work-short", sortValue: (row) => row.customer_return_code, render: (row) => row.customer_return_code ?? "—" },
  ],
};

const dueDates: View<DueRow> = {
  name: "due-date-performance",
  label: "Due-date performance",
  text: "Which documents were finalized by their planned submission date.",
  dates: "Planned",
  choice: { filter: "result", of: (row) => row.result, options: choices(resultText) },
  sort: { key: "planned", order: "asc" },
  rowKey: (row) => row.document_id,
  summary: (rows) => {
    const met = rows.filter((row) => row.result === "met").length;
    const done = met + rows.filter((row) => row.result === "missed").length;
    return done ? `${Math.round((100 * met) / done)}% on time (${met} of ${done} finalized documents with a planned date)` : "No document with a planned date is finalized yet.";
  },
  columns: [
    ...place<DueRow>(),
    { key: "editor", label: "Editor", className: "work-person", sortValue: (row) => row.editor, render: (row) => row.editor ?? "—" },
    { key: "planned", label: "Planned", className: "work-short", sortValue: (row) => row.planned_submission_date, render: (row) => dayText(row.planned_submission_date) },
    { key: "finalized_on", label: "Finalized", className: "work-short", sortValue: (row) => row.finalized_on, render: (row) => dayText(row.finalized_on) },
    { key: "result", label: "Result", sortValue: (row) => Object.keys(resultText).indexOf(row.result), render: (row) => <span className={`rep-result rep-${row.result}`}>{resultText[row.result]}</span> },
    { key: "days_late", label: "Difference", firstOrder: "desc", className: "work-short", sortValue: (row) => row.days_late, render: (row) => lateness(row.days_late) },
  ],
};

const workload: View<WorkloadRow> = {
  name: "user-workload",
  label: "User workload",
  text: "What each person has to do now, and the workflow steps they took in the period.",
  dates: "Steps",
  sort: { key: "total", order: "desc" },
  rowKey: (row) => row.user_id,
  columns: [
    {
      key: "user",
      label: "Person",
      required: true,
      sortValue: (row) => row.user,
      render: (row) => (
        <>
          <strong>{row.user ?? "—"}</strong>
          {row.role && <small className="project-sub">{row.role}</small>}
        </>
      ),
    },
    count("total", "Holding now", "rep-total"),
    count("editing", "To edit"),
    count("review", "To review"),
    count("approval", "To approve"),
    count("approved", "To finalize"),
    count("overdue", "Overdue", "doc-overdue-text"),
    count("steps_taken", "Steps taken"),
  ],
};

const views = [documentStatus, revisionHistory, dueDates, workload] as unknown as View<Row>[];
const kept = ["project_id", "customer_type_id", "status", "result", "date_from", "date_to"] as const;

/** Saves a file the server needs a few seconds to make, and says so when it fails. */
async function download(url: string) {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) throw new Error(response.status === 401 ? "Your session ended. Sign in again." : "The PDF could not be made. Try again.");
  const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "report.pdf";
  const link = document.createElement("a");
  link.href = URL.createObjectURL(await response.blob());
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** The four reports of FRS 4.4, each with its own filters, on screen and as Excel or PDF. */
export function Reports() {
  const projects = useProjects();
  const { mode } = useAuth();
  const [customerTypes, setCustomerTypes] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState<ReportName | null>(null);
  const [filters, setFilters] = useState<ReportFilters>({});
  const [loaded, setLoaded] = useState<{ key: string; rows: Row[] } | null>(null);
  const [error, setError] = useState("");
  const [making, setMaking] = useState(false);

  // The dashboard links here with ?report=due-date-performance&result=overdue.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setFilters(Object.fromEntries(kept.map((key) => [key, query.get(key)]).filter(([, value]) => value)));
    setName(views.find((item) => item.name === query.get("report"))?.name ?? "document-status");
  }, []);

  useEffect(() => {
    if (mode === "checking") return;
    listCustomerTypes(true)
      .then((rows) => setCustomerTypes(rows as { id: string; name: string }[]))
      .catch(() => setCustomerTypes([]));
  }, [mode]);

  const view = views.find((item) => item.name === name) ?? views[0];
  // Only what this report uses; the rest is kept for when the person switches back.
  const used: ReportFilters = {
    project_id: filters.project_id,
    customer_type_id: filters.customer_type_id,
    ...(view.dates ? { date_from: filters.date_from, date_to: filters.date_to } : {}),
  };
  const picked = view.choice ? (filters[view.choice.filter] ?? "") : "";
  const wanted: ReportFilters = view.choice && picked ? { ...used, [view.choice.filter]: picked } : used;
  const wrongDates = Boolean(used.date_from && used.date_to && used.date_from > used.date_to);
  const key = JSON.stringify([view.name, used]);

  useEffect(() => {
    if (mode === "checking" || !name || wrongDates) return;
    let cancelled = false;
    setError("");
    runReport(view.name, used)
      .then((value) => !cancelled && setLoaded({ key, rows: value.rows }))
      .catch((failure) => !cancelled && setError(errorText(failure, "The report could not be loaded.")));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, name, key, wrongDates]);

  // The address follows the choices, so a reload, a bookmark or a shared link shows the same report.
  useEffect(() => {
    if (!name) return;
    const query = new URLSearchParams({ report: name, ...Object.fromEntries(Object.entries(wanted).filter(([, value]) => value)) });
    window.history.replaceState(window.history.state, "", `/reports?${query}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key, picked]);

  const rows = !wrongDates && loaded?.key === key ? loaded.rows : null;
  const shown = rows?.filter((row) => !picked || view.choice!.of(row) === picked);
  const set = (patch: Partial<ReportFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const filtered = Object.values(wanted).some(Boolean);

  const makePdf = async () => {
    setMaking(true);
    setError("");
    try {
      await download(reportFileUrl(view.name, wanted, "pdf"));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The PDF could not be made. Try again.");
    } finally {
      setMaking(false);
    }
  };

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="REPORTS"
      title="Reports"
      lead={view.text}
      actions={
        Boolean(shown?.length) && (
          <>
            <a className="button secondary" href={reportFileUrl(view.name, wanted, "xlsx")}>
              Export to Excel
            </a>
            <button type="button" className="secondary" disabled={making} onClick={() => void makePdf()}>
              {making ? "Preparing PDF…" : "Export to PDF"}
            </button>
          </>
        )
      }
    >
      <section className="admin-card work-card">
        <div className="rep-tabs" role="tablist" aria-label="Report">
          {views.map((item) => (
            <button key={item.name} type="button" role="tab" aria-selected={item.name === view.name} onClick={() => setName(item.name)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="rep-filters" role="group" aria-label="Filters">
          <select aria-label="Project" value={filters.project_id ?? ""} onChange={(event) => set({ project_id: event.target.value })}>
            <option value="">All projects</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          {customerTypes.length > 0 && (
            <select aria-label="Customer type" value={filters.customer_type_id ?? ""} onChange={(event) => set({ customer_type_id: event.target.value })}>
              <option value="">All customer types</option>
              {customerTypes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          )}
          {view.dates && (
            <>
              <label>
                {view.dates} from
                <input type="date" max={filters.date_to || undefined} value={filters.date_from ?? ""} onChange={(event) => set({ date_from: event.target.value })} />
              </label>
              <label>
                to
                <input aria-label={`${view.dates} to`} type="date" min={filters.date_from || undefined} value={filters.date_to ?? ""} onChange={(event) => set({ date_to: event.target.value })} />
              </label>
            </>
          )}
          {filtered && (
            <button type="button" className="secondary" onClick={() => setFilters({})}>
              Reset
            </button>
          )}
        </div>
        {(error || wrongDates) && (
          <p className="admin-notice admin-notice-error" role="alert">
            {wrongDates ? "The first date is after the second one." : error}
          </p>
        )}
        {!rows && !error && !wrongDates && <p className="admin-muted">Loading…</p>}
        {rows?.length === 0 && <p className="work-empty">{filtered ? "Nothing matches these filters." : "There is nothing to report yet."}</p>}
        {rows && rows.length > 0 && (
          <DataTable
            key={view.name}
            id={`report-${view.name}`}
            label={view.label}
            rows={shown!}
            rowKey={view.rowKey}
            emptyText="Nothing matches this choice."
            defaultSort={view.sort}
            tableClassName="loc-table projects-table projects-home work-table rep-table"
            rowClassName={(row) => (view.late?.(row) ? "doc-row-overdue" : undefined)}
            columns={view.columns}
            toolbar={
              <div className="rep-toolbar">
                {view.choice && (
                  <div className="admin-filters" role="group" aria-label="Show">
                    {[{ value: "", label: "All" }, ...view.choice.options].map((option) => (
                      <button key={option.value || "all"} type="button" aria-pressed={picked === option.value} onClick={() => set({ [view.choice!.filter]: option.value })}>
                        {option.label} {option.value ? rows.filter((row) => view.choice!.of(row) === option.value).length : rows.length}
                      </button>
                    ))}
                  </div>
                )}
                {view.summary && <p className="rep-summary">{view.summary(rows)}</p>}
              </div>
            }
          />
        )}
      </section>
    </PageFrame>
  );
}
