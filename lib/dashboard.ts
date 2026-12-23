// FRS 4.1 dashboard: which widget each role sees, the shared filters, and the
// numbers behind every widget. Pure functions over what the API returns, so
// the dashboard and the filtered document list count things the same way.

import type { UserRole } from "../types/auth";
import type { Project } from "../types/contracts";
import type {
  WorkflowItem,
  WorkflowStage,
  WorkflowStatus,
  WorkflowTransition,
} from "../types/workflow";

export type WidgetId =
  | "project-status"
  | "document-status"
  | "due-dates"
  | "users-by-role"
  | "pending-by-stage"
  | "my-queue"
  | "planned-submissions"
  | "avg-days-per-stage"
  | "comments"
  | "approved-vs-rejected"
  | "documents-per-user"
  | "recent-activity";

/** Table 4 — Dashboard widgets by role. */
export const WIDGET_ROLES: Record<WidgetId, readonly UserRole[]> = {
  "project-status": ["admin", "project_manager"],
  "document-status": ["admin", "project_manager", "editor"],
  "due-dates": ["admin", "project_manager", "editor", "reviewer", "approver"],
  "users-by-role": ["admin"],
  "pending-by-stage": ["admin", "project_manager"],
  "my-queue": ["project_manager", "editor", "reviewer", "approver"],
  "planned-submissions": ["project_manager", "editor"],
  "avg-days-per-stage": ["admin", "project_manager", "reviewer", "approver"],
  comments: ["project_manager", "editor", "reviewer"],
  "approved-vs-rejected": ["admin", "project_manager", "approver"],
  "documents-per-user": ["admin", "project_manager"],
  "recent-activity": [
    "admin",
    "project_manager",
    "editor",
    "reviewer",
    "approver",
  ],
};

export const widgetsFor = (role: UserRole): WidgetId[] =>
  (Object.keys(WIDGET_ROLES) as WidgetId[]).filter((id) =>
    WIDGET_ROLES[id].includes(role),
  );

/* ---------- Shared filters: Customer Type, Project, date range ---------- */

export type DashboardFilters = {
  customerType: string;
  projectId: string;
  /** Inclusive yyyy-mm-dd bounds on when a document last changed or an
   * event happened. Empty means open-ended. */
  from: string;
  to: string;
};

export const emptyFilters: DashboardFilters = {
  customerType: "",
  projectId: "",
  from: "",
  to: "",
};

const dayStart = (date: string) => new Date(`${date}T00:00:00`);
const dayEnd = (date: string) => new Date(`${date}T23:59:59.999`);

export function inRange(iso: string, filters: DashboardFilters): boolean {
  const at = new Date(iso);
  if (filters.from && at < dayStart(filters.from)) return false;
  if (filters.to && at > dayEnd(filters.to)) return false;
  return true;
}

/** Projects left after the Customer Type and Project filters. */
export function filterProjects(
  projects: Project[],
  filters: DashboardFilters,
): Project[] {
  return projects.filter(
    (project) =>
      (!filters.projectId || project.id === filters.projectId) &&
      (!filters.customerType ||
        project.customer_type_name === filters.customerType),
  );
}

export function filterItems(
  items: WorkflowItem[],
  projects: Project[],
  filters: DashboardFilters,
): WorkflowItem[] {
  const allowed = filters.customerType
    ? new Set(filterProjects(projects, filters).map((project) => project.id))
    : null;
  return items.filter(
    (item) =>
      (!filters.projectId || item.project_id === filters.projectId) &&
      (!allowed || allowed.has(item.project_id)) &&
      inRange(item.updated_at, filters),
  );
}

export const customerTypes = (projects: Project[]): string[] =>
  [
    ...new Set(
      projects
        .map((project) => project.customer_type_name)
        .filter((name): name is string => Boolean(name)),
    ),
  ].sort((a, b) => a.localeCompare(b));

/* ---------- Project status ---------- */

export type ProjectStatus = "active" | "on_hold" | "completed";
export const projectStatusLabels: Record<ProjectStatus, string> = {
  active: "Active",
  on_hold: "On Hold",
  completed: "Completed",
};

export function projectStatusCounts(projects: Project[]) {
  const counts: Record<ProjectStatus, number> = {
    active: 0,
    on_hold: 0,
    completed: 0,
  };
  for (const project of projects) counts[project.status ?? "active"] += 1;
  return counts;
}

/* ---------- Document status and stages ---------- */

export function statusCounts(items: WorkflowItem[]) {
  const counts: Record<WorkflowStatus, number> = {
    initiated: 0,
    in_progress: 0,
    finalized: 0,
  };
  for (const item of items) counts[item.status] += 1;
  return counts;
}

/** Stages a document can wait at; finalized documents are no longer pending. */
export const PENDING_STAGES: WorkflowStage[] = [
  "editing",
  "review",
  "approval",
  "approved",
];

export function pendingByStage(items: WorkflowItem[]) {
  return PENDING_STAGES.map((stage) => ({
    stage,
    count: items.filter((item) => item.stage === stage).length,
  }));
}

/* ---------- Due dates (FRS 3.6, 4.2) ---------- */

export type DueState = "met" | "missed" | "overdue" | "on_track" | "none";
export const dueLabels: Record<DueState, string> = {
  met: "Met",
  missed: "Missed",
  overdue: "Overdue",
  on_track: "On track",
  none: "No date set",
};

const today = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
};

/** Met or missed once submitted; overdue or on track while still open. */
export function dueState(item: WorkflowItem, now = today()): DueState {
  if (!item.planned_submission_date) return "none";
  const planned = dayEnd(item.planned_submission_date.slice(0, 10));
  if (item.actual_submission_date) {
    return new Date(item.actual_submission_date) <= planned ? "met" : "missed";
  }
  return planned < now ? "overdue" : "on_track";
}

export function dueCounts(items: WorkflowItem[]) {
  const counts: Record<DueState, number> = {
    met: 0,
    missed: 0,
    overdue: 0,
    on_track: 0,
    none: 0,
  };
  for (const item of items) counts[dueState(item)] += 1;
  return counts;
}

const addDays = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** Open documents planned for submission today or in the next `days` days. */
export function plannedWithin(
  items: WorkflowItem[],
  days: number,
  now = today(),
): WorkflowItem[] {
  const last = addDays(now, days);
  return items
    .filter((item) => {
      if (!item.planned_submission_date || item.actual_submission_date)
        return false;
      const planned = dayStart(item.planned_submission_date.slice(0, 10));
      return planned >= now && planned <= last;
    })
    .sort((a, b) =>
      (a.planned_submission_date ?? "").localeCompare(
        b.planned_submission_date ?? "",
      ),
    );
}

/* ---------- My queue ---------- */

export type QueueSlice = "assigned" | "overdue" | "week";
export const queueLabels: Record<QueueSlice, string> = {
  assigned: "Assigned to me",
  overdue: "Overdue",
  week: "Due this week",
};

export function inQueueSlice(
  item: WorkflowItem,
  slice: QueueSlice,
  userId: string,
): boolean {
  if (item.assignee_id !== userId) return false;
  if (slice === "assigned") return true;
  if (slice === "overdue") return dueState(item) === "overdue";
  return plannedWithin([item], 7).length > 0;
}

/* ---------- Comments and people ---------- */

export function commentTotals(items: WorkflowItem[]) {
  return items.reduce(
    (totals, item) => ({
      open: totals.open + item.unresolved_comments,
      resolved: totals.resolved + item.closed_comments,
    }),
    { open: 0, resolved: 0 },
  );
}

/** Documents each person currently holds, most first. */
export function documentsPerUser(items: WorkflowItem[]) {
  const byPerson = new Map<
    string,
    { id: string; name: string; count: number }
  >();
  for (const item of items) {
    if (!item.assignee_id) continue;
    const entry = byPerson.get(item.assignee_id) ?? {
      id: item.assignee_id,
      name: item.assignee_name ?? "Unknown",
      count: 0,
    };
    entry.count += 1;
    byPerson.set(item.assignee_id, entry);
  }
  return [...byPerson.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
}

/* ---------- Workflow history: stage durations and decisions ---------- */

export function averageDaysPerStage(transitions: WorkflowTransition[]) {
  return PENDING_STAGES.map((stage) => {
    const days = transitions
      .filter(
        (step) => step.from_stage === stage && step.days_in_from_stage != null,
      )
      .map((step) => step.days_in_from_stage as number);
    const average = days.length
      ? days.reduce((sum, value) => sum + value, 0) / days.length
      : null;
    return { stage, average, samples: days.length };
  });
}

/** Monday of the week the date falls in, as yyyy-mm-dd (local time). */
export function weekStart(iso: string): string {
  const date = new Date(iso);
  const monday = addDays(date, -((date.getDay() + 6) % 7));
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
}

/** Approvals and rejections per week, oldest first, gaps filled with zero. */
export function decisionsByWeek(
  transitions: WorkflowTransition[],
  weeks = 8,
  now = today(),
) {
  const buckets = new Map<string, { approved: number; rejected: number }>();
  for (let index = weeks - 1; index >= 0; index -= 1) {
    buckets.set(weekStart(addDays(now, -7 * index).toISOString()), {
      approved: 0,
      rejected: 0,
    });
  }
  for (const step of transitions) {
    if (step.action !== "approve" && step.action !== "reject") continue;
    const bucket = buckets.get(weekStart(step.occurred_at));
    if (!bucket) continue;
    if (step.action === "approve") bucket.approved += 1;
    else bucket.rejected += 1;
  }
  return [...buckets.entries()].map(([week, counts]) => ({ week, ...counts }));
}

/* ---------- The filtered document list a widget opens ---------- */

export type DocumentQuery = Partial<{
  stage: WorkflowStage;
  status: WorkflowStatus;
  due: DueState;
  queue: QueueSlice;
  assignee: string;
  planned: "14";
  comments: "open" | "resolved";
}>;

export function documentListHref(
  filters: DashboardFilters,
  query: DocumentQuery,
): string {
  const params = new URLSearchParams();
  if (filters.customerType) params.set("customerType", filters.customerType);
  if (filters.projectId) params.set("project", filters.projectId);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `/documents?${text}` : "/documents";
}

export function parseDocumentQuery(params: URLSearchParams): {
  filters: DashboardFilters;
  query: DocumentQuery;
} {
  const get = (key: string) => params.get(key) ?? "";
  // A hand-edited or stale link may carry values that no longer exist; those
  // are dropped rather than shown as "Stage: undefined" with an empty list.
  const allowed: Record<keyof DocumentQuery, readonly string[] | null> = {
    stage: ["editing", "review", "approval", "approved", "finalized"],
    status: ["initiated", "in_progress", "finalized"],
    due: Object.keys(dueLabels),
    queue: Object.keys(queueLabels),
    assignee: null,
    planned: ["14"],
    comments: ["open", "resolved"],
  };
  const query: DocumentQuery = {};
  for (const key of Object.keys(allowed) as (keyof DocumentQuery)[]) {
    const value = params.get(key);
    const options = allowed[key];
    if (value && (!options || options.includes(value)))
      (query as Record<string, string>)[key] = value;
  }
  return {
    filters: {
      customerType: get("customerType"),
      projectId: get("project"),
      from: get("from"),
      to: get("to"),
    },
    query,
  };
}

/** The documents a widget's click stands for. */
export function matchesQuery(
  item: WorkflowItem,
  query: DocumentQuery,
  userId: string | null,
): boolean {
  if (query.stage && item.stage !== query.stage) return false;
  if (query.status && item.status !== query.status) return false;
  if (query.due && dueState(item) !== query.due) return false;
  if (query.assignee && item.assignee_id !== query.assignee) return false;
  if (query.planned && plannedWithin([item], 14).length === 0) return false;
  if (query.comments === "open" && item.unresolved_comments === 0) return false;
  if (query.comments === "resolved" && item.closed_comments === 0) return false;
  if (query.queue && !(userId && inQueueSlice(item, query.queue, userId)))
    return false;
  return true;
}

/** A short heading for the active widget filter, e.g. "Stage: Review". */
export function describeQuery(
  query: DocumentQuery,
  names: { assignee?: string },
): string[] {
  const parts: string[] = [];
  const stage: Record<WorkflowStage, string> = {
    editing: "Editing",
    review: "Review",
    approval: "Approval",
    approved: "Approved",
    finalized: "Finalized",
  };
  const status: Record<WorkflowStatus, string> = {
    initiated: "Initiated",
    in_progress: "In Progress",
    finalized: "Finalized",
  };
  if (query.stage) parts.push(`Stage: ${stage[query.stage]}`);
  if (query.status) parts.push(`Status: ${status[query.status]}`);
  if (query.due) parts.push(`Due date: ${dueLabels[query.due]}`);
  if (query.queue) parts.push(`My queue: ${queueLabels[query.queue]}`);
  if (query.assignee)
    parts.push(`With: ${names.assignee ?? "selected person"}`);
  if (query.planned) parts.push("Planned in the next 14 days");
  if (query.comments === "open") parts.push("Has open comments");
  if (query.comments === "resolved") parts.push("Has resolved comments");
  return parts;
}
