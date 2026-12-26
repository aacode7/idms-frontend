"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../lib/api/client";
import {
  auditOptions,
  auditPageSize,
  exportAuditUrl,
  reportFileUrl,
  reportNames,
  runReport,
  searchAudit,
  type AuditFilters,
  type AuditRow,
  type Report,
  type ReportFilters,
  type ReportName,
} from "../../lib/api/insights";
import { listCustomerTypes } from "../../lib/api/master-data";
import { listProjects, type Project } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { auditWords, detailText } from "./audit-text";
import { DataTable, useTableSort, type Column } from "../data-table";
import { PageFrame } from "../admin/page-frame";
import { dayText, timeText } from "../documents/doc-ui";

function useProjects() {
  const { mode } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    if (mode !== "checking") listProjects().then(setProjects).catch(() => setProjects([]));
  }, [mode]);
  return projects;
}

/** Who did what, when (FRS 3.10). Project Managers see their projects. */
export function AuditLog() {
  const projects = useProjects();
  const [draft, setDraft] = useState<AuditFilters>({});
  const [filters, setFilters] = useState<AuditFilters>({});
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [options, setOptions] = useState<Awaited<ReturnType<typeof auditOptions>>>({ actions: [], people: [] });
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { sort, setSort, ready } = useTableSort("audit", { key: "occurred_at", order: "desc" });
  const { mode } = useAuth();
  const oldestFirst = sort?.order === "asc";
  // Only the newest request may fill the list; a slow older answer is dropped.
  const latest = useRef(0);

  const load = async (next: AuditFilters, offset: number) => {
    const request = ++latest.current;
    setBusy(true);
    setError("");
    try {
      const page = await searchAudit(next, offset, oldestFirst);
      if (request !== latest.current) return;
      setRows((current) => (offset ? [...(current ?? []), ...page] : page));
      setMore(page.length === auditPageSize);
    } catch (failure) {
      if (request === latest.current) setError(failure instanceof ApiError && failure.status === 403 ? "Your role cannot see the audit log." : errorText(failure, "The audit log could not be loaded."));
    } finally {
      if (request === latest.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (mode !== "checking" && ready) void load(filters, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, filters, ready, oldestFirst]);

  useEffect(() => {
    if (mode !== "checking") auditOptions().then(setOptions).catch(() => undefined);
  }, [mode]);

  const apply = (event: FormEvent) => {
    event.preventDefault();
    setFilters(Object.fromEntries(Object.entries(draft).filter(([, value]) => value)) as AuditFilters);
  };
  const set = (patch: Partial<AuditFilters>) => setDraft((current) => ({ ...current, ...patch }));
  const filtered = Object.keys(filters).length > 0;

  const columns: Column<AuditRow>[] = [
    {
      key: "occurred_at",
      label: "Time",
      required: true,
      serverSortable: true,
      firstOrder: "desc",
      className: "admin-date",
      render: (row) => timeText(row.occurred_at),
    },
    { key: "actor", label: "User", render: (row) => row.actor ?? "System" },
    { key: "action", label: "Action", render: (row) => auditWords(row.action) },
    {
      key: "item",
      label: "Item",
      render: (row) => (
        <>
          {row.document_id && row.document ? (
            <a href={`/documents/${row.document_id}`}>{row.document}</a>
          ) : row.project_id && row.project && row.entity_type === "project" ? (
            <a href={`/projects/${row.project_id}`}>{row.project}</a>
          ) : (
            auditWords(row.entity_type)
          )}
          {row.project && row.entity_type !== "project" && <small>{row.project}</small>}
        </>
      ),
    },
    {
      key: "details",
      label: "Details",
      className: "insight-details",
      render: (row) => detailText(row.details) || "â€”",
    },
    { key: "ip", label: "IP address", defaultHidden: true, render: (row) => row.ip ?? "â€”" },
  ];

  return (
    <PageFrame
      wide
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="ADMIN"
      title="Audit log"
      lead="Every change in IDMS, newest first."
      actions={
        <a className="button secondary" href={exportAuditUrl(filters)}>
          Export to Excel
        </a>
      }
    >
      <section className="admin-card">
        <form className="settings-inline insight-filters" onSubmit={apply} aria-label="Filter the audit log">
          <label>
            Project
            <select aria-label="Project" value={draft.project_id ?? ""} onChange={(event) => set({ project_id: event.target.value })}>
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            User
            <select aria-label="User" value={draft.actor_id ?? ""} onChange={(event) => set({ actor_id: event.target.value })}>
              <option value="">Everyone</option>
              {options.people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Action
            <select aria-label="Action" value={draft.action ?? ""} onChange={(event) => set({ action: event.target.value })}>
              <option value="">All actions</option>
              {options.actions.map((action) => (
                <option key={action} value={action}>
                  {auditWords(action)}
                </option>
              ))}
            </select>
          </label>
          <label>
            From
            <input aria-label="From" type="date" value={draft.date_from ?? ""} onChange={(event) => set({ date_from: event.target.value })} />
          </label>
          <label>
            To
            <input aria-label="To" type="date" value={draft.date_to ?? ""} onChange={(event) => set({ date_to: event.target.value })} />
          </label>
          <button className="admin-primary" disabled={busy}>
            Apply
          </button>
          {filtered && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setDraft({});
                setFilters({});
              }}
            >
              Clear
            </button>
          )}
        </form>
        {error && (
          <p className="admin-notice admin-notice-error" role="alert">
            {error}
          </p>
        )}
        {!rows && !error && <p className="admin-muted">Loading…</p>}
        {rows && (
          <DataTable
            id="audit"
            label="Audit log"
            columns={columns}
            rows={rows}
            rowKey={(row) => String(row.id)}
            emptyText="Nothing was recorded for these filters."
            sort={sort}
            onSort={(next) => setSort(next ?? { key: "occurred_at", order: "desc" })}
          />
        )}
        {more && (
          <button type="button" className="secondary insight-more" disabled={busy} onClick={() => void load(filters, rows?.length ?? 0)}>
            {busy ? "Loading…" : "Show more"}
          </button>
        )}
      </section>
    </PageFrame>
  );
}

function cellText(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.length > 10 ? timeText(value) : dayText(value);
  return String(value);
}

/** The four standard reports, on screen or as Excel or PDF (FRS 3.10). */
export function Reports() {
  const projects = useProjects();
  const { mode } = useAuth();
  const [customerTypes, setCustomerTypes] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState<ReportName>("document-status");
  const [draft, setDraft] = useState<ReportFilters>({});
  const [filters, setFilters] = useState<ReportFilters>({});
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    listCustomerTypes(true)
      .then((rows) => setCustomerTypes(rows as { id: string; name: string }[]))
      .catch(() => setCustomerTypes([]));
  }, []);

  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    setReport(null);
    setError("");
    runReport(name, filters)
      .then((value) => !cancelled && setReport(value))
      .catch((failure) => !cancelled && setError(errorText(failure, "The report could not be run.")));
    return () => {
      cancelled = true;
    };
  }, [mode, name, filters]);

  const set = (patch: Partial<ReportFilters>) => setDraft((current) => ({ ...current, ...patch }));
  const current = reportNames.find((item) => item.key === name)!;

  return (
    <PageFrame
      back={{ href: "/dashboard", label: "Home" }}
      eyebrow="REPORTS"
      title="Reports"
      lead={current.text}
      actions={
        <>
          <a className="button secondary" href={reportFileUrl(name, filters, "xlsx")}>
            Download Excel
          </a>
          <a className="button secondary" href={reportFileUrl(name, filters, "pdf")}>
            Download PDF
          </a>
        </>
      }
    >
      <section className="admin-card">
        <div className="admin-filters" role="tablist" aria-label="Report">
          {reportNames.map((item) => (
            <button key={item.key} type="button" role="tab" aria-selected={item.key === name} aria-pressed={item.key === name} onClick={() => setName(item.key)}>
              {item.label}
            </button>
          ))}
        </div>
        <form
          className="settings-inline insight-filters"
          aria-label="Filter the report"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters(Object.fromEntries(Object.entries(draft).filter(([, value]) => value)) as ReportFilters);
          }}
        >
          <label>
            Project
            <select aria-label="Project" value={draft.project_id ?? ""} onChange={(event) => set({ project_id: event.target.value })}>
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Customer type
            <select aria-label="Customer type" value={draft.customer_type_id ?? ""} onChange={(event) => set({ customer_type_id: event.target.value })}>
              <option value="">All</option>
              {customerTypes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select aria-label="Status" value={draft.status ?? ""} onChange={(event) => set({ status: event.target.value })}>
              <option value="">All</option>
              <option value="initiated">Initiated</option>
              <option value="in_progress">In progress</option>
              <option value="finalized">Finalized</option>
            </select>
          </label>
          <label>
            From
            <input aria-label="From" type="date" value={draft.date_from ?? ""} onChange={(event) => set({ date_from: event.target.value })} />
          </label>
          <label>
            To
            <input aria-label="To" type="date" value={draft.date_to ?? ""} onChange={(event) => set({ date_to: event.target.value })} />
          </label>
          <button className="admin-primary">Run report</button>
        </form>
        {error && (
          <p className="admin-notice admin-notice-error" role="alert">
            {error}
          </p>
        )}
        {!report && !error && <p className="admin-muted">Running the report…</p>}
        {report && (
          <>
            <p className="admin-muted insight-count">
              {report.rows.length} {report.rows.length === 1 ? "row" : "rows"}
            </p>
            {report.rows.length === 0 ? (
              <p className="loc-empty">No rows for these filters.</p>
            ) : (
              <div className="loc-table-wrap">
                <table className="loc-table projects-table insight-table" aria-label={report.title}>
                  <thead>
                    <tr>
                      {report.columns.map((column) => (
                        <th key={column.key}>{column.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, index) => (
                      <tr key={index}>
                        {report.columns.map((column) => (
                          <td key={column.key}>{cellText(row[column.key])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </PageFrame>
  );
}
