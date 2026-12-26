"use client";

import { FormEvent, useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import { actionLabels } from "../../lib/api/workflow";
import { getDashboard, type Dashboard, type DashboardFilters } from "../../lib/api/insights";
import { listCustomerTypes } from "../../lib/api/master-data";
import { listProjects, type Project } from "../../lib/api/projects";
import { useAuth } from "../../lib/auth/session";
import { PageFrame } from "../admin/page-frame";
import { dayText, timeText } from "../documents/doc-ui";

const labels: Record<string, string> = {
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  initiated: "Initiated",
  in_progress: "In progress",
  finalized: "Finalized",
  editing: "Editing",
  review: "Review",
  approval: "Approval",
  approved: "Approved",
  met: "Met",
  missed: "Missed",
  overdue: "Overdue",
  upcoming: "Upcoming",
  no_date: "No due date",
};
const label = (key: string) => labels[key] ?? key.replace(/_/g, " ");
const verbs: Record<string, string> = { comment: "commented on", delete_comment: "deleted a comment on", export_report: "exported a report" };
const activity = (action: string) => verbs[action] ?? (actionLabels[action] ?? label(action)).toLowerCase();

function Tile({ value, text, href, tone }: { value: number; text: string; href?: string; tone?: "alert" }) {
  const body = (
    <>
      <strong>{value}</strong>
      <span>{text}</span>
    </>
  );
  return href ? (
    <a className={`dash-tile${tone ? " dash-tile-alert" : ""}`} href={href}>
      {body}
    </a>
  ) : (
    <div className={`dash-tile${tone ? " dash-tile-alert" : ""}`}>{body}</div>
  );
}

function Card({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`admin-card dash-card${wide ? " dash-wide" : ""}`} aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** Horizontal bars for one measure: label, bar, value. Thin marks, one hue. */
function Bars({ rows, unit = "", href }: { rows: { key: string; label: string; value: number | null }[]; unit?: string; href?: (key: string) => string }) {
  const max = Math.max(1, ...rows.map((row) => row.value ?? 0));
  return (
    <ul className="dash-bars">
      {rows.map((row) => {
        const value = row.value ?? 0;
        const text = row.value === null ? "—" : `${row.value}${unit}`;
        const inner = (
          <>
            <span className="dash-bar-label">{row.label}</span>
            <span className="dash-bar-track">
              <span className="dash-bar" style={{ width: `${(value / max) * 100}%` }} />
            </span>
            <span className="dash-bar-value">{text}</span>
          </>
        );
        return (
          <li key={row.key} title={`${row.label}: ${text}`}>
            {href ? <a href={href(row.key)}>{inner}</a> : inner}
          </li>
        );
      })}
    </ul>
  );
}

/** Approved vs rejected per week: two series side by side, legend above. */
function WeeklyBars({ rows }: { rows: { week: string; approved: number; rejected: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.length) return <p className="admin-muted">No approvals or rejections in this period.</p>;
  const max = Math.max(1, ...rows.flatMap((row) => [row.approved, row.rejected]));
  return (
    <div className="dash-weekly">
      <p className="dash-legend">
        <span className="dash-key dash-key-1" /> Approved <span className="dash-key dash-key-2" /> Rejected
      </p>
      <div className="dash-cols" role="img" aria-label="Approved and rejected documents per week">
        {rows.map((row, index) => (
          <div
            key={row.week}
            className="dash-col"
            onMouseEnter={() => setHover(index)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(index)}
            onBlur={() => setHover(null)}
            tabIndex={0}
          >
            <div className="dash-col-bars">
              <span className="dash-col-bar dash-series-1" style={{ height: `${(row.approved / max) * 100}%` }} />
              <span className="dash-col-bar dash-series-2" style={{ height: `${(row.rejected / max) * 100}%` }} />
            </div>
            <small>{dayText(row.week).replace(/, \d{4}$/, "")}</small>
            {hover === index && (
              <span className="dash-tip" role="tooltip">
                Week of {dayText(row.week)}
                <br />
                Approved {row.approved} · Rejected {row.rejected}
              </span>
            )}
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>Approved and rejected per week</caption>
        <thead>
          <tr>
            <th>Week</th>
            <th>Approved</th>
            <th>Rejected</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.week}>
              <td>{row.week}</td>
              <td>{row.approved}</td>
              <td>{row.rejected}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The role-based dashboard (FRS 4.1). Each role gets its own widgets. */
export function OverviewDashboard() {
  const { mode, can } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [customerTypes, setCustomerTypes] = useState<{ id: string; name: string }[]>([]);
  const [draft, setDraft] = useState<DashboardFilters>({});
  const [filters, setFilters] = useState<DashboardFilters>({});
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (mode === "checking") return;
    listProjects().then(setProjects).catch(() => setProjects([]));
    listCustomerTypes(true)
      .then((rows) => setCustomerTypes(rows as { id: string; name: string }[]))
      .catch(() => setCustomerTypes([]));
  }, [mode]);

  useEffect(() => {
    if (mode === "checking") return;
    let cancelled = false;
    setError("");
    getDashboard(filters)
      .then((value) => !cancelled && setData(value))
      .catch((failure) => !cancelled && setError(errorText(failure, "The dashboard could not be loaded.")));
    return () => {
      cancelled = true;
    };
  }, [mode, filters]);

  const set = (patch: Partial<DashboardFilters>) => setDraft((current) => ({ ...current, ...patch }));
  const apply = (event: FormEvent) => {
    event.preventDefault();
    setFilters(Object.fromEntries(Object.entries(draft).filter(([, value]) => value)) as DashboardFilters);
  };
  // A widget opens the matching report for the same project and customer type (FRS 4.1).
  const report = (name: string, extra: Record<string, string> = {}) => {
    if (!can("reports", "view")) return undefined;
    const scope = { ...(filters.project_id && { project_id: filters.project_id }), ...(filters.customer_type_id && { customer_type_id: filters.customer_type_id }) };
    const query = new URLSearchParams({ report: name, ...scope, ...extra });
    return `/reports?${query}`;
  };
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? "";

  return (
    <PageFrame back={{ href: "/dashboard", label: "Home" }} eyebrow="DASHBOARD" title="Dashboard" lead="Where the work stands, for your role.">
      <form className="admin-card settings-inline insight-filters dash-filters" onSubmit={apply} aria-label="Filter the dashboard">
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
          From
          <input aria-label="From" type="date" value={draft.date_from ?? ""} onChange={(event) => set({ date_from: event.target.value })} />
        </label>
        <label>
          To
          <input aria-label="To" type="date" value={draft.date_to ?? ""} onChange={(event) => set({ date_to: event.target.value })} />
        </label>
        <button className="admin-primary">Apply</button>
      </form>
      {error && (
        <p className="admin-notice admin-notice-error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p className="admin-muted">Loading the dashboard…</p>}
      {data && (
        <div className="dash-grid">
          {(data.my_queue || data.due_dates || data.comments) && (
            <div className="dash-tiles dash-wide">
              {data.my_queue && (
                <>
                  <Tile value={data.my_queue.assigned} text="Waiting for me" href="/my-work" />
                  <Tile value={data.my_queue.overdue} text="Mine overdue" href="/my-work?tab=overdue" tone={data.my_queue.overdue ? "alert" : undefined} />
                  <Tile value={data.my_queue.due_this_week} text="Mine due this week" href="/my-work?tab=due_week" />
                </>
              )}
              {data.due_dates && (
                <>
                  <Tile value={data.due_dates.overdue} text="Documents overdue" href={report("due-date-performance", { result: "overdue" })} tone={data.due_dates.overdue ? "alert" : undefined} />
                  <Tile value={data.due_dates.met} text="Due dates met" href={report("due-date-performance", { result: "met" })} />
                  <Tile value={data.due_dates.missed} text="Due dates missed" href={report("due-date-performance", { result: "missed" })} />
                </>
              )}
              {data.comments && <Tile value={data.comments.open} text="Open comments" />}
            </div>
          )}
          {data.project_status && (
            <Card title="Projects by status">
              <Bars rows={data.project_status.map((row) => ({ key: row.status, label: label(row.status), value: row.count }))} />
            </Card>
          )}
          {data.document_status && (
            <Card title="Documents by status">
              <Bars rows={data.document_status.map((row) => ({ key: row.status, label: label(row.status), value: row.count }))} href={can("reports", "view") ? (key) => report("document-status", { status: key })! : undefined} />
            </Card>
          )}
          {data.pending_by_stage && (
            <Card title="Pending by stage">
              <Bars rows={data.pending_by_stage.map((row) => ({ key: row.stage, label: label(row.stage), value: row.count }))} href={(key) => `/workflow/pending?stage=${key}`} />
            </Card>
          )}
          {data.average_days_per_stage && (
            <Card title="Average days per stage">
              <Bars
                unit=" d"
                rows={Object.entries(data.average_days_per_stage).map(([stage, value]) => ({ key: stage, label: label(stage), value }))}
              />
            </Card>
          )}
          {data.comments && (
            <Card title="Review comments">
              <Bars rows={(["open", "addressed", "closed"] as const).map((key) => ({ key, label: label(key === "open" ? "Open" : key === "addressed" ? "Addressed" : "Closed"), value: data.comments![key] }))} />
            </Card>
          )}
          {data.users_by_role && (
            <Card title="Active users by role">
              <Bars rows={data.users_by_role.map((row) => ({ key: row.role, label: row.role, value: row.count }))} />
            </Card>
          )}
          {data.approved_vs_rejected_by_week && (
            <Card title="Approved and rejected per week" wide>
              <WeeklyBars rows={data.approved_vs_rejected_by_week} />
            </Card>
          )}
          {data.documents_per_user && (
            <Card title="Workload by person">
              {data.documents_per_user.length === 0 ? (
                <p className="admin-muted">Nobody holds a document right now.</p>
              ) : (
                <table className="loc-table dash-table">
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Holding</th>
                      <th>Editor of</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.documents_per_user.slice(0, 10).map((row) => (
                      <tr key={row.user_id}>
                        <td>{row.name ?? "—"}</td>
                        <td>{row.holding}</td>
                        <td>{row.editor_of}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}
          {data.planned_next_14_days && (
            <Card title="Planned for the next 14 days">
              {data.planned_next_14_days.length === 0 ? (
                <p className="admin-muted">No submissions are planned in the next two weeks.</p>
              ) : (
                <ul className="dash-list">
                  {data.planned_next_14_days.map((row) => (
                    <li key={row.id}>
                      <a href={`/documents/${row.id}`}>{row.name}</a>
                      <small>
                        {[projectName(row.project_id), row.stage ? label(row.stage) : null].filter(Boolean).join(" · ")}
                      </small>
                      <span>{dayText(row.planned_submission_date)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {data.recent_activity && (
            <Card title="Recent activity" wide>
              {data.recent_activity.length === 0 ? (
                <p className="admin-muted">Nothing has happened yet.</p>
              ) : (
                <ul className="dash-list">
                  {data.recent_activity.map((row, index) => (
                    <li key={index}>
                      <span>
                        <strong>{row.actor ?? "System"}</strong> {activity(row.action)}
                        {row.document && row.document_id && (
                          <>
                            {" "}
                            · <a href={`/documents/${row.document_id}`}>{row.document}</a>
                          </>
                        )}
                      </span>
                      <span className="admin-muted">{timeText(row.occurred_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}
    </PageFrame>
  );
}
