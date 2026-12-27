"use client";

import { useEffect, useState, type ReactNode } from "react";
import { errorText } from "../../lib/api/client";
import { getDashboard, type Dashboard, type DashboardFilters } from "../../lib/api/insights";
import { useAuth } from "../../lib/auth/session";
import { dayText, shortDay, timeText } from "../../lib/dates";
import { PageFrame } from "../admin/page-frame";
import { activityVerb } from "./audit-text";
import { FilterRow, wrongDates } from "./filter-row";
import { useProjects } from "./audit-log";

const labels: Record<string, string> = {
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  initiated: "Initiated",
  in_progress: "In progress",
  finalized: "Finalized",
  closed: "Closed",
  editing: "Editing",
  review: "Review",
  approval: "Approval",
  approved: "Approved",
  met: "Met",
  missed: "Missed",
  overdue: "Overdue",
  upcoming: "Upcoming",
  no_date: "No date set",
  open: "Open",
  addressed: "Addressed",
};
const kept = ["project_id", "customer_type_id", "date_from", "date_to"] as const;

function Tile({ value, text, href, alert }: { value: number; text: string; href: string; alert?: boolean }) {
  return (
    <a className={`dash-tile${alert && value ? " dash-tile-alert" : ""}`} href={href}>
      <strong>{value}</strong>
      <span>{text}</span>
    </a>
  );
}

function Card({ title, note, more, children }: { title: string; note?: string; more?: { href?: string; label: string }; children: ReactNode }) {
  return (
    <section className="admin-card dash-card" aria-label={title}>
      <header>
        <h2>{title}</h2>
        {note && <small>{note}</small>}
        {more?.href && <a href={more.href}>{more.label}</a>}
      </header>
      {children}
    </section>
  );
}

type Bar = { key: string; label: string; value: number; text?: string; href?: string; alert?: boolean };

/** Horizontal bars for one measure: label, bar, value. Thin marks, one hue; a row opens the list behind it. */
function Bars({ rows }: { rows: Bar[] }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="dash-bars">
      {rows.map((row) => {
        const text = row.text ?? String(row.value);
        const inner = (
          <>
            <span className="dash-bar-label">{row.label}</span>
            <span className="dash-bar-track">
              <span className="dash-bar" style={{ width: `${(row.value / max) * 100}%` }} />
            </span>
            <span className={`dash-bar-value${row.alert && row.value ? " dash-bar-alert" : ""}`}>{text}</span>
          </>
        );
        return (
          <li key={row.key} title={`${row.label}: ${text}`}>
            {row.href ? <a href={row.href}>{inner}</a> : <div>{inner}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** Approved vs rejected per week: two series side by side, legend above. */
function WeeklyBars({ rows }: { rows: { week: string; approved: number; rejected: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.some((row) => row.approved || row.rejected)) return <p className="admin-muted">Nothing was approved or rejected in this period.</p>;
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
              {([row.approved, row.rejected] as const).map((value, series) => (
                <span key={series} className="dash-col-slot">
                  {value > 0 && rows.length <= 12 && <b>{value}</b>}
                  {value > 0 && <span className={`dash-col-bar dash-series-${series + 1}`} style={{ height: `${(value / max) * 100}%` }} />}
                </span>
              ))}
            </div>
            <small>{shortDay(row.week)}</small>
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

/** The role-based dashboard (FRS 4.1). Each role gets its own widgets; a widget opens the list behind it. */
export function OverviewDashboard() {
  const { mode, can } = useAuth();
  const projects = useProjects();
  const [filters, setFilters] = useState<DashboardFilters | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setFilters(Object.fromEntries(kept.map((key) => [key, query.get(key)]).filter(([, value]) => value)));
  }, []);

  const chosen: DashboardFilters = Object.fromEntries(Object.entries(filters ?? {}).filter(([, value]) => value));
  const filtered = Object.keys(chosen).length > 0;
  const crossed = wrongDates(chosen);
  const key = JSON.stringify(chosen);

  useEffect(() => {
    if (mode === "checking" || !filters || crossed) return;
    let cancelled = false;
    setError("");
    // The address follows the choices, so Back from a report returns to the same dashboard.
    window.history.replaceState(window.history.state, "", `/overview${filtered ? `?${new URLSearchParams(chosen)}` : ""}`);
    getDashboard(chosen)
      .then((value) => !cancelled && setData(value))
      .catch((failure) => {
        if (cancelled) return;
        setData(null); // never old numbers under new filters
        setError(errorText(failure, "The dashboard could not be loaded."));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, filters === null, key, crossed]);

  // A widget opens the matching list with the same filters.
  const scope = { ...(chosen.project_id && { project_id: chosen.project_id }), ...(chosen.customer_type_id && { customer_type_id: chosen.customer_type_id }) };
  const period = { ...(chosen.date_from && { date_from: chosen.date_from }), ...(chosen.date_to && { date_to: chosen.date_to }) };
  const report = (name: string, extra: Record<string, string> = {}) =>
    can("reports", "view") ? `/reports?${new URLSearchParams({ report: name, ...scope, ...extra })}` : undefined;
  const projectName = projects.find((project) => project.id === chosen.project_id)?.name;
  const work = (path: string, query: Record<string, string> = {}) => {
    const search = new URLSearchParams({ ...query, ...(projectName && { project: projectName }) }).toString();
    return search ? `${path}?${search}` : path;
  };
  const stageList = (stage: string) => {
    if (data?.role === "admin" || data?.role === "project_manager") return work("/workflow/pending", { stage });
    if (data?.role === "reviewer" && stage === "review") return work("/queues/review");
    if (data?.role === "approver" && stage === "approval") return work("/queues/approval");
    return undefined;
  };
  const days = (value: number | null) => (value === null ? "—" : value < 1 ? "< 1 day" : `${value} ${value === 1 ? "day" : "days"}`);

  return (
    <PageFrame wide back={{ href: "/dashboard", label: "Home" }} eyebrow="DASHBOARD" title="Dashboard" lead="Where the work stands. Click a number to open the list behind it.">
      <FilterRow
        filters={filters ?? {}}
        dates="Period"
        onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))}
        onReset={filtered ? () => setFilters({}) : undefined}
      />
      {(chosen.date_from || chosen.date_to) && !crossed && (
        <p className="dash-hint">The period applies to due dates, decisions, days per stage, comments and activity. Everything else shows today.</p>
      )}
      {(error || crossed) && (
        <p className="admin-notice admin-notice-error" role="alert">
          {crossed ? "The first date is after the second one." : error}
        </p>
      )}
      {!data && !error && !crossed && <p className="admin-muted">Loading the dashboard…</p>}
      {data && !crossed && (
        <>
          {data.my_queue && (
            <section className="dash-tiles" aria-label="My queue">
              <Tile value={data.my_queue.assigned} text="Waiting for me" href={work("/my-work")} />
              <Tile value={data.my_queue.overdue} text="Mine overdue" href={work("/my-work", { tab: "overdue" })} alert />
              <Tile value={data.my_queue.due_this_week} text="Mine due this week" href={work("/my-work", { tab: "due_week" })} />
            </section>
          )}
          <div className="dash-grid">
            {data.project_status && (
              <Card title="Projects by status">
                <Bars
                  rows={data.project_status.map((row) => ({
                    key: row.status,
                    label: labels[row.status],
                    value: row.count,
                    text: `${row.count} · ${Math.round(row.percent)}%`,
                    href: chosen.project_id
                      ? `/projects/${chosen.project_id}`
                      : `/dashboard?${new URLSearchParams({ status: row.status, ...(chosen.customer_type_id && { customer_type_id: chosen.customer_type_id }) })}`,
                  }))}
                />
              </Card>
            )}
            {data.document_status && (
              <Card title="Documents by status">
                <Bars rows={data.document_status.map((row) => ({ key: row.status, label: labels[row.status], value: row.count, href: report("document-status", { status: row.status }) }))} />
              </Card>
            )}
            {data.due_dates && (
              <Card title="Due dates" note="planned submission">
                <Bars
                  rows={(["met", "missed", "overdue", "upcoming", "no_date"] as const).map((result) => ({
                    key: result,
                    label: labels[result],
                    value: data.due_dates![result],
                    href: report("due-date-performance", { result, ...period }),
                    alert: result === "overdue",
                  }))}
                />
              </Card>
            )}
            {data.pending_by_stage && (
              <Card title="Pending by stage">
                <Bars rows={data.pending_by_stage.map((row) => ({ key: row.stage, label: labels[row.stage], value: row.count, href: stageList(row.stage) }))} />
              </Card>
            )}
            {data.average_days_per_stage && (
              <Card title="Average days per stage">
                <Bars rows={Object.entries(data.average_days_per_stage).map(([stage, value]) => ({ key: stage, label: labels[stage], value: value ?? 0, text: days(value), href: stageList(stage) }))} />
              </Card>
            )}
            {data.comments && (
              <Card title="Review comments">
                <Bars rows={(["open", "addressed", "closed"] as const).map((state) => ({ key: state, label: labels[state], value: data.comments![state], href: report("document-status", { comments: state }) }))} />
              </Card>
            )}
            {data.users_by_role && (
              <Card title="Active users by role">
                <Bars rows={data.users_by_role.map((row) => ({ key: row.role, label: row.role, value: row.count, href: `/admin/users?${new URLSearchParams({ status: "active", q: row.role })}` }))} />
              </Card>
            )}
            {data.role === "approver" && data.approved_vs_rejected_by_week && (
              <Card title="My decisions per week">
                <WeeklyBars rows={data.approved_vs_rejected_by_week} />
              </Card>
            )}
          </div>
          <div className="dash-grid dash-grid-large">
            {data.role !== "approver" && data.approved_vs_rejected_by_week && (
              <Card title="Approved and rejected per week">
                <WeeklyBars rows={data.approved_vs_rejected_by_week} />
              </Card>
            )}
            {data.documents_per_user && (
              <Card title="Documents per person" note="held now" more={{ href: report("user-workload"), label: "See the workload" }}>
                {data.documents_per_user.length === 0 ? (
                  <p className="admin-muted">Nobody holds a document right now.</p>
                ) : (
                  <Bars rows={data.documents_per_user.slice(0, 8).map((row) => ({ key: row.user_id, label: row.name ?? "—", value: row.holding }))} />
                )}
              </Card>
            )}
            {data.planned_next_14_days && (
              <Card title="Planned for the next 14 days" more={data.planned_next_14_days.length > 8 ? { href: report("due-date-performance", { result: "upcoming" }), label: "See all planned" } : undefined}>
                {data.planned_next_14_days.length === 0 ? (
                  <p className="admin-muted">No submissions are planned in the next two weeks.</p>
                ) : (
                  <ul className="dash-list">
                    {data.planned_next_14_days.slice(0, 8).map((row) => (
                      <li key={row.id}>
                        <span>
                          <a href={`/documents/${row.id}`}>{row.name}</a>
                          <small>{[row.project, row.stage && labels[row.stage]].filter(Boolean).join(" · ")}</small>
                        </span>
                        <time>{dayText(row.planned_submission_date)}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
            {data.recent_activity && (
              <Card title="Recent activity" more={can("audit_settings", "view") ? { href: "/admin/audit", label: "See the audit log" } : undefined}>
                {data.recent_activity.length === 0 ? (
                  <p className="admin-muted">{filtered ? "Nothing happened here with these filters." : "Nothing has happened yet."}</p>
                ) : (
                  <ul className="dash-list">
                    {data.recent_activity.map((row, index) => (
                      <li key={index}>
                        <span>
                          <strong>{row.actor ?? "System"}</strong> {activityVerb(row.action)}{" "}
                          {row.document_id ? (
                            <a href={`/documents/${row.document_id}`}>{row.document}</a>
                          ) : (
                            <>
                              {row.entity_type !== "project" && "a document in "}
                              {row.project ? <a href={`/projects/${row.project_id}`}>{row.project}</a> : "a project"}
                            </>
                          )}
                        </span>
                        <time>{timeText(row.occurred_at)}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}
          </div>
        </>
      )}
    </PageFrame>
  );
}
