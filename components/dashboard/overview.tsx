"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  getWorkflowHistory,
  listAuditEvents,
  listUsers,
  listWorkflowQueue,
} from "../../lib/auth/api";
import { useAuth } from "../../lib/auth/session";
import { listProjects } from "../../lib/api/legacy-projects";
import {
  averageDaysPerStage,
  commentTotals,
  customerTypes,
  decisionsByWeek,
  documentListHref,
  documentsPerUser,
  dueCounts,
  dueLabels,
  emptyFilters,
  filterItems,
  filterProjects,
  inQueueSlice,
  inRange,
  pendingByStage,
  plannedWithin,
  projectStatusCounts,
  projectStatusLabels,
  queueLabels,
  statusCounts,
  widgetsFor,
  type DashboardFilters,
  type DueState,
  type WidgetId,
} from "../../lib/dashboard";
import { roleLabels, type ManagedUser, type UserRole } from "../../types/auth";
import type { Project } from "../../types/contracts";
import {
  stageLabels,
  statusLabels,
  type AuditEvent,
  type WorkflowItem,
  type WorkflowTransition,
} from "../../types/workflow";
import { AppBar } from "../app-bar";
import {
  BarList,
  DataTableView,
  SegmentedBar,
  SERIES,
  STATUS,
  StatTiles,
  WeekColumns,
} from "./charts";

/** History is fetched per document; the newest documents carry the trend. */
const HISTORY_LIMIT = 60;

type Load<T> = { data: T | null; error: string | null };
const pending = <T,>(): Load<T> => ({ data: null, error: null });
const message = (error: unknown) =>
  error instanceof Error ? error.message : "Could not load this data.";

const ALL_ROLES: UserRole[] = [
  "admin",
  "project_manager",
  "editor",
  "reviewer",
  "approver",
];

const actionLabels: Record<string, string> = {
  send_for_review: "sent for review",
  recall: "recalled",
  return_to_editor: "returned to the Editor",
  forward: "forwarded for approval",
  reject: "rejected",
  approve: "approved",
  finalize: "finalized",
  reassign: "reassigned",
  next_revision: "started the next revision of",
  open: "opened",
};

const dueParts: { key: DueState; color: string; icon: ReactNode }[] = [
  { key: "met", color: STATUS.good, icon: <DueIcon kind="met" /> },
  { key: "missed", color: STATUS.critical, icon: <DueIcon kind="missed" /> },
  { key: "overdue", color: STATUS.serious, icon: <DueIcon kind="overdue" /> },
  { key: "on_track", color: SERIES.blue, icon: <DueIcon kind="on_track" /> },
  { key: "none", color: STATUS.neutral, icon: <DueIcon kind="none" /> },
];

export function DashboardOverview() {
  const { user, mode } = useAuth();
  // Without sign-in on the server every widget shows (the server decides access).
  const role: UserRole = mode === "enabled" && user ? user.workflow_role : "admin";
  const widgets = useMemo(() => {
    const list = widgetsFor(role);
    return user ? list : list.filter((id) => id !== "my-queue");
  }, [role, user]);
  const shows = (id: WidgetId) => widgets.includes(id);

  const [filters, setFilters] = useState<DashboardFilters>(emptyFilters);
  const [projects, setProjects] = useState<Load<Project[]>>(pending);
  const [queue, setQueue] = useState<Load<WorkflowItem[]>>(pending);
  const [users, setUsers] = useState<Load<ManagedUser[]>>(pending);
  const [audit, setAudit] = useState<Load<AuditEvent[]>>(pending);
  const [history, setHistory] = useState<Map<string, WorkflowTransition[]>>(
    () => new Map(),
  );
  const [historyError, setHistoryError] = useState<string | null>(null);
  const requested = useRef(new Set<string>());

  useEffect(() => {
    listProjects()
      .then((data) => setProjects({ data, error: null }))
      .catch((error) => setProjects({ data: null, error: message(error) }));
    listWorkflowQueue()
      .then((data) => setQueue({ data, error: null }))
      .catch((error) => setQueue({ data: null, error: message(error) }));
  }, []);

  useEffect(() => {
    if (!shows("users-by-role")) return;
    listUsers()
      .then((data) => setUsers({ data, error: null }))
      .catch((error) => setUsers({ data: null, error: message(error) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgets]);

  useEffect(() => {
    // The audit trail is the Admin's activity feed (FRS 5); others see their
    // documents' workflow history instead.
    if (!shows("recent-activity") || role !== "admin") return;
    listAuditEvents(50)
      .then((page) => setAudit({ data: page.items, error: null }))
      .catch((error) => setAudit({ data: null, error: message(error) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widgets, role]);

  // Memoised so a failed project load does not hand every render a new empty
  // list, which would recompute the documents and restart the history fetch.
  const allProjects = useMemo(() => projects.data ?? [], [projects.data]);
  const items = useMemo(
    () => filterItems(queue.data ?? [], allProjects, filters),
    [queue.data, allProjects, filters],
  );
  const scopedProjects = useMemo(
    () => filterProjects(allProjects, filters),
    [allProjects, filters],
  );

  const needsHistory =
    shows("avg-days-per-stage") ||
    shows("approved-vs-rejected") ||
    (shows("recent-activity") && role !== "admin");
  const historyDocs = useMemo(
    () => items.slice(0, HISTORY_LIMIT).map((item) => item.document_id),
    [items],
  );

  useEffect(() => {
    if (!needsHistory) return;
    const missing = historyDocs.filter((id) => !requested.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => requested.current.add(id));
    const settled = new Set<string>();
    let cancelled = false;
    (async () => {
      // Six at a time keeps the browser and the server responsive.
      for (let index = 0; index < missing.length; index += 6) {
        const batch = missing.slice(index, index + 6);
        const results = await Promise.allSettled(batch.map(getWorkflowHistory));
        if (cancelled) return;
        batch.forEach((id) => settled.add(id));
        setHistory((current) => {
          const next = new Map(current);
          results.forEach((result, position) => {
            if (result.status === "fulfilled")
              next.set(batch[position], result.value);
          });
          return next;
        });
        const failed = results.find((result) => result.status === "rejected");
        if (failed && failed.status === "rejected")
          setHistoryError(message(failed.reason));
      }
    })();
    return () => {
      cancelled = true;
      // Only documents still waiting are asked for again by the next run.
      missing
        .filter((id) => !settled.has(id))
        .forEach((id) => requested.current.delete(id));
    };
  }, [historyDocs, needsHistory]);

  const transitions = useMemo(
    () =>
      historyDocs
        .flatMap((id) => history.get(id) ?? [])
        .filter((step) => inRange(step.occurred_at, filters)),
    [historyDocs, history, filters],
  );
  const historyLoaded = historyDocs.every((id) => history.has(id));
  const filenames = useMemo(
    () =>
      new Map(
        (queue.data ?? []).map((item) => [item.document_id, item.filename]),
      ),
    [queue.data],
  );

  const href = (query: Parameters<typeof documentListHref>[1]) =>
    documentListHref(filters, query);
  const firstName = user?.name.split(" ")[0];
  const queueState = queue.data ? null : (queue.error ?? "loading");

  return (
    <main className="home insights-page">
      <AppBar />
      <div className="insights-body">
        <header className="insights-head">
          <div>
            <p className="insights-eyebrow">Dashboard</p>
            <h1>{firstName ? `Welcome back, ${firstName}` : "Dashboard"}</h1>
            <p className="insights-lead">
              {mode === "enabled" && user
                ? `${user.role} view · limited to your own projects and documents. Click any widget to open the matching document list.`
                : "Click any widget to open the matching document list."}
            </p>
          </div>
        </header>

        <FilterBar
          filters={filters}
          onChange={setFilters}
          projects={allProjects}
        />

        {widgets.length === 0 && (
          <p className="insights-note">
            Your role has no dashboard widgets. Ask your IDMS admin to give your
            role one of the standard dashboard views.
          </p>
        )}

        <div className="insights-grid">
          {shows("project-status") && (
            <Widget
              title="Project status"
              subtitle={`${scopedProjects.length} project${scopedProjects.length === 1 ? "" : "s"}`}
              state={projects.data ? null : (projects.error ?? "loading")}
              table={() => {
                const counts = projectStatusCounts(scopedProjects);
                const total = scopedProjects.length || 1;
                return {
                  columns: ["Status", "Projects", "Share"],
                  rows: (["active", "on_hold", "completed"] as const).map(
                    (key) => [
                      projectStatusLabels[key],
                      counts[key],
                      `${Math.round((counts[key] / total) * 100)}%`,
                    ],
                  ),
                };
              }}
            >
              {(() => {
                const counts = projectStatusCounts(scopedProjects);
                const colors = {
                  active: SERIES.blue,
                  on_hold: SERIES.orange,
                  completed: SERIES.aqua,
                };
                return (
                  <SegmentedBar
                    unit="projects"
                    parts={(["active", "on_hold", "completed"] as const).map(
                      (key) => ({
                        key,
                        label: projectStatusLabels[key],
                        value: counts[key],
                        color: colors[key],
                        href: filters.projectId
                          ? `/projects/${filters.projectId}`
                          : "/dashboard",
                      }),
                    )}
                  />
                );
              })()}
            </Widget>
          )}

          {shows("document-status") && (
            <Widget
              title="Document status"
              subtitle={`${items.length} document${items.length === 1 ? "" : "s"} in the workflow`}
              state={queueState}
            >
              {(() => {
                const counts = statusCounts(items);
                return (
                  <StatTiles
                    stats={(
                      ["initiated", "in_progress", "finalized"] as const
                    ).map((key) => ({
                      label: statusLabels[key],
                      value: counts[key],
                      href: href({ status: key }),
                    }))}
                  />
                );
              })()}
            </Widget>
          )}

          {shows("my-queue") && user && (
            <Widget
              title="My queue"
              subtitle="Documents waiting for you"
              state={queueState}
            >
              <StatTiles
                stats={(["assigned", "overdue", "week"] as const).map(
                  (slice) => ({
                    label: queueLabels[slice],
                    value: items.filter((item) =>
                      inQueueSlice(item, slice, user.id),
                    ).length,
                    href: href({ queue: slice }),
                    tone:
                      slice === "overdue"
                        ? "critical"
                        : slice === "week"
                          ? "warning"
                          : "default",
                  }),
                )}
              />
            </Widget>
          )}

          {shows("due-dates") && (
            <Widget
              title="Due dates"
              subtitle="Against each document's planned submission date"
              state={queueState}
              wide
              table={() => {
                const counts = dueCounts(items);
                return {
                  columns: ["Due date", "Documents"],
                  rows: dueParts.map((part) => [
                    dueLabels[part.key],
                    counts[part.key],
                  ]),
                };
              }}
            >
              {(() => {
                const counts = dueCounts(items);
                return (
                  <>
                    <SegmentedBar
                      unit="documents"
                      parts={dueParts.map((part) => ({
                        key: part.key,
                        label: dueLabels[part.key],
                        value: counts[part.key],
                        color: part.color,
                        icon: part.icon,
                        href: href({ due: part.key }),
                      }))}
                    />
                    {items.length > 0 && counts.none === items.length && (
                      <p className="insights-note">
                        No planned submission dates have been set yet. Once a
                        Project Manager plans them, this widget splits into met,
                        missed and overdue.
                      </p>
                    )}
                  </>
                );
              })()}
            </Widget>
          )}

          {shows("pending-by-stage") && (
            <Widget
              title="Pending documents by workflow stage"
              subtitle="Where open documents are waiting"
              state={queueState}
              table={() => ({
                columns: ["Stage", "Documents"],
                rows: pendingByStage(items).map((row) => [
                  stageLabels[row.stage],
                  row.count,
                ]),
              })}
            >
              <BarList
                empty="No documents are waiting at any stage."
                rows={pendingByStage(items).map((row) => ({
                  key: row.stage,
                  label: stageLabels[row.stage],
                  value: row.count,
                  href: href({ stage: row.stage }),
                }))}
              />
            </Widget>
          )}

          {shows("planned-submissions") && (
            <Widget
              title="Planned submissions"
              subtitle="Due in the next 14 days"
              state={queueState}
              action={{ label: "Open list", href: href({ planned: "14" }) }}
            >
              {(() => {
                const upcoming = plannedWithin(items, 14);
                if (!upcoming.length)
                  return (
                    <p className="viz-empty">
                      Nothing is planned for submission in the next 14 days.
                    </p>
                  );
                return (
                  <ul className="insights-list">
                    {upcoming.slice(0, 6).map((item) => (
                      <li key={item.document_id}>
                        <a href={`/projects/${item.project_id}`}>
                          <strong>{item.filename}</strong>
                          <span>{item.project_name}</span>
                        </a>
                        <time>{formatDate(item.planned_submission_date)}</time>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </Widget>
          )}

          {shows("avg-days-per-stage") && (
            <Widget
              title="Average days per workflow stage"
              subtitle={historySubtitle(historyDocs.length, items.length)}
              state={queueState ?? (historyLoaded ? null : "loading")}
              error={historyError}
              table={() => ({
                columns: ["Stage", "Average days", "Steps measured"],
                rows: averageDaysPerStage(transitions).map((row) => [
                  stageLabels[row.stage],
                  row.average == null ? "—" : row.average.toFixed(1),
                  row.samples,
                ]),
              })}
            >
              <BarList
                color={SERIES.aqua}
                empty="No document has moved between stages yet."
                rows={averageDaysPerStage(transitions).map((row) => ({
                  key: row.stage,
                  label: stageLabels[row.stage],
                  value: row.average,
                  display:
                    row.average == null
                      ? "—"
                      : `${row.average.toFixed(1)} days`,
                  detail: `${row.samples} step${row.samples === 1 ? "" : "s"} measured`,
                  href: href({ stage: row.stage }),
                }))}
              />
            </Widget>
          )}

          {shows("comments") && (
            <Widget
              title="Open vs resolved comments"
              subtitle="Across your documents"
              state={queueState}
            >
              {(() => {
                const totals = commentTotals(items);
                return (
                  <SegmentedBar
                    unit="comments"
                    parts={[
                      {
                        key: "open",
                        label: "Open",
                        value: totals.open,
                        color: SERIES.orange,
                        href: href({ comments: "open" }),
                      },
                      {
                        key: "resolved",
                        label: "Resolved",
                        value: totals.resolved,
                        color: SERIES.blue,
                        href: href({ comments: "resolved" }),
                      },
                    ]}
                  />
                );
              })()}
            </Widget>
          )}

          {shows("approved-vs-rejected") && (
            <Widget
              title="Approved vs rejected by week"
              subtitle="Last 8 weeks"
              state={queueState ?? (historyLoaded ? null : "loading")}
              error={historyError}
              wide
              action={{
                label: "Approved documents",
                href: href({ stage: "approved" }),
              }}
              table={() => ({
                columns: ["Week of", "Approved", "Rejected"],
                rows: decisionsByWeek(transitions).map((point) => [
                  formatDate(point.week),
                  point.approved,
                  point.rejected,
                ]),
              })}
            >
              <WeekColumns data={decisionsByWeek(transitions)} />
            </Widget>
          )}

          {shows("users-by-role") && (
            <Widget
              title="Users by role"
              subtitle={users.data ? `${users.data.length} people` : undefined}
              state={users.data ? null : (users.error ?? "loading")}
              action={{ label: "Manage users", href: "/admin/users" }}
              table={() => ({
                columns: ["Role", "People"],
                rows: ALL_ROLES.map((key) => [
                  roleLabels[key],
                  (users.data ?? []).filter((person) => person.workflow_role === key)
                    .length,
                ]),
              })}
            >
              <BarList
                empty="No users yet."
                rows={ALL_ROLES.map((key) => ({
                  key,
                  label: roleLabels[key],
                  value: (users.data ?? []).filter(
                    (person) => person.workflow_role === key,
                  ).length,
                  href: "/admin/users",
                }))}
              />
            </Widget>
          )}

          {shows("documents-per-user") && (
            <Widget
              title="Documents per user"
              subtitle="Who holds each open document"
              state={queueState}
              table={() => ({
                columns: ["Person", "Documents"],
                rows: documentsPerUser(items).map((row) => [
                  row.name,
                  row.count,
                ]),
              })}
            >
              <BarList
                empty="No documents are assigned to anyone yet."
                rows={documentsPerUser(items)
                  .slice(0, 8)
                  .map((row) => ({
                    key: row.id,
                    label: row.name,
                    value: row.count,
                    href: href({ assignee: row.id }),
                  }))}
              />
            </Widget>
          )}

          {shows("recent-activity") && (
            <Widget
              title="Recent activity"
              subtitle={
                role === "admin" ? "Audit trail" : "Your documents' workflow"
              }
              state={
                role === "admin"
                  ? audit.data
                    ? null
                    : (audit.error ?? "loading")
                  : (queueState ?? (historyLoaded ? null : "loading"))
              }
              wide
            >
              <ActivityList
                entries={
                  role === "admin"
                    ? (audit.data ?? [])
                        .filter(
                          (event) =>
                            (!filters.projectId ||
                              event.project_id === filters.projectId) &&
                            inRange(event.occurred_at, filters),
                        )
                        .slice(0, 8)
                        .map((event) => ({
                          id: event.id,
                          who: event.actor_name ?? "System",
                          what: event.action
                            .replaceAll("_", " ")
                            .replaceAll(".", " · "),
                          target: event.target_label ?? "",
                          at: event.occurred_at,
                        }))
                    : [...transitions]
                        .sort((a, b) =>
                          b.occurred_at.localeCompare(a.occurred_at),
                        )
                        .slice(0, 8)
                        .map((step) => ({
                          id: step.id,
                          who: step.actor_name ?? "Someone",
                          what:
                            actionLabels[step.action] ??
                            step.action.replaceAll("_", " "),
                          target:
                            filenames.get(step.document_id) ?? "a document",
                          at: step.occurred_at,
                        }))
                }
              />
            </Widget>
          )}
        </div>
      </div>
    </main>
  );
}

/* ---------- Pieces ---------- */

function historySubtitle(measured: number, total: number) {
  if (total > measured)
    return `From the ${measured} most recently updated documents`;
  return "From completed workflow steps";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(
    value.length === 10 ? `${value}T00:00:00` : value,
  ).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function relativeTime(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return formatDate(iso);
}

function FilterBar({
  filters,
  onChange,
  projects,
}: {
  filters: DashboardFilters;
  onChange: (next: DashboardFilters) => void;
  projects: Project[];
}) {
  const types = customerTypes(projects);
  const visibleProjects = filters.customerType
    ? projects.filter(
        (project) => project.customer_type_name === filters.customerType,
      )
    : projects;
  const set = (patch: Partial<DashboardFilters>) =>
    onChange({ ...filters, ...patch });
  const active =
    filters.customerType || filters.projectId || filters.from || filters.to;
  return (
    <section className="insights-filters" aria-label="Dashboard filters">
      <label>
        <span>Customer Type</span>
        <select
          value={filters.customerType}
          onChange={(event) =>
            set({ customerType: event.target.value, projectId: "" })
          }
        >
          <option value="">All</option>
          {types.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Project</span>
        <select
          value={filters.projectId}
          onChange={(event) => set({ projectId: event.target.value })}
        >
          <option value="">All projects</option>
          {visibleProjects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>From</span>
        <input
          type="date"
          value={filters.from}
          max={filters.to || undefined}
          onChange={(event) => set({ from: event.target.value })}
        />
      </label>
      <label>
        <span>To</span>
        <input
          type="date"
          value={filters.to}
          min={filters.from || undefined}
          onChange={(event) => set({ to: event.target.value })}
        />
      </label>
      <button
        type="button"
        className="secondary insights-reset"
        onClick={() => onChange(emptyFilters)}
        disabled={!active}
      >
        Reset
      </button>
    </section>
  );
}

function Widget({
  title,
  subtitle,
  state,
  error,
  wide,
  action,
  table,
  children,
}: {
  title: string;
  subtitle?: string;
  /** null = ready, "loading", or an error message. */
  state: string | null;
  error?: string | null;
  wide?: boolean;
  action?: { label: string; href: string };
  table?: () => { columns: string[]; rows: (string | number)[][] };
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`insights-card${wide ? " insights-card-wide" : ""}`}>
      <header className="insights-card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="insights-card-actions">
          {table && state === null && (
            <button
              type="button"
              className="insights-toggle"
              aria-pressed={asTable}
              onClick={() => setAsTable((value) => !value)}
            >
              {asTable ? "Chart" : "Table"}
            </button>
          )}
          {action && (
            <a className="insights-link" href={action.href}>
              {action.label} →
            </a>
          )}
        </div>
      </header>
      {state === "loading" ? (
        <div className="insights-skeleton" aria-label="Loading" />
      ) : state ? (
        <p className="insights-error" role="alert">
          {state}
        </p>
      ) : asTable && table ? (
        <DataTableView {...table()} />
      ) : (
        children
      )}
      {error && state === null && (
        <p className="insights-note">
          Some history could not be loaded: {error}
        </p>
      )}
    </section>
  );
}

function ActivityList({
  entries,
}: {
  entries: {
    id: string;
    who: string;
    what: string;
    target: string;
    at: string;
  }[];
}) {
  if (!entries.length)
    return <p className="viz-empty">No activity in this period.</p>;
  return (
    <ol className="insights-activity">
      {entries.map((entry) => (
        <li key={entry.id}>
          <span className="insights-avatar" aria-hidden="true">
            {entry.who
              .split(" ")
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </span>
          <p>
            <strong>{entry.who}</strong> {entry.what}
            {entry.target ? (
              <>
                {" "}
                <em>{entry.target}</em>
              </>
            ) : null}
          </p>
          <time dateTime={entry.at}>{relativeTime(entry.at)}</time>
        </li>
      ))}
    </ol>
  );
}

function DueIcon({ kind }: { kind: DueState }) {
  const paths: Record<DueState, ReactNode> = {
    met: <path d="m5 12 4.5 4.5L19 7" />,
    missed: <path d="M7 7l10 10M17 7 7 17" />,
    overdue: (
      <>
        <path d="M12 7v5l3 2" />
        <circle cx="12" cy="12" r="8" />
      </>
    ),
    on_track: <path d="M5 12h14m-5-5 5 5-5 5" />,
    none: <path d="M6 12h12" />,
  };
  return (
    <svg
      className="viz-status-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[kind]}
    </svg>
  );
}
