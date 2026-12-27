// Notifications, global search, the audit log, reports and the dashboard
// (FRS 3.10, 3.11, 4.1).

import { fileUrl, get, post, type Query } from "./client";
import { readerZone } from "../dates";
import type { DocumentRow } from "./documents";

export type Notification = {
  id: string;
  event: string;
  message: string;
  project_id: string | null;
  project: string | null;
  document_id: string | null;
  document: string | null;
  actor: string | null;
  created_at: string;
  read_at: string | null;
};

/** How often the bell asks for the unread count. */
export const notificationPollMs = 45_000;

export const listNotifications = (unread = false, limit = 30) =>
  get<Notification[]>("/notifications", { unread: unread || undefined, limit });
export const unreadCount = () => get<{ unread: number }>("/notifications/unread-count");
export const markRead = (id: string) => post<void>(`/notifications/${id}/read`);
export const markAllRead = () => post<void>("/notifications/read-all");

export type SearchResults = {
  projects: { id: string; name: string; project_number: string | null; status: string; archived: boolean }[];
  documents: {
    id: string;
    name: string;
    project_id: string;
    project: string;
    yokogawa_number: string | null;
    purchaser_number: string | null;
    revision: string | null;
    status: string;
  }[];
};

/** Fewer than 2 characters answers nothing. */
export const globalSearch = (q: string, limit = 8) => get<SearchResults>("/search", { q, limit });

export type AuditRow = {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  project_id: string | null;
  project: string | null;
  document_id: string | null;
  document: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
};

export type AuditFilters = {
  project_id?: string;
  document_id?: string;
  actor_id?: string;
  action?: string;
  date_from?: string;
  date_to?: string;
};

export const auditPageSize = 100;
/** The days in the filter and the times in the Excel file are the reader's own. */
export const searchAudit = (filters: AuditFilters, offset = 0, oldestFirst = false) =>
  get<AuditRow[]>("/audit", {
    ...filters,
    time_zone: readerZone(),
    oldest_first: oldestFirst || undefined,
    limit: auditPageSize,
    offset,
  } as Query);
export const exportAuditUrl = (filters: AuditFilters) =>
  fileUrl("/audit/export", { ...filters, time_zone: readerZone() } as Query);
/** The actions and people the log can be filtered by. */
export const auditOptions = () =>
  get<{ actions: string[]; people: { id: string; name: string }[] }>("/audit/options");
export const documentAudit = (documentId: string) => get<AuditRow[]>(`/documents/${documentId}/audit`);

export type ReportName = "document-status" | "revision-history" | "due-date-performance" | "user-workload";
export type DueResult = "met" | "missed" | "overdue" | "upcoming" | "no_date";
export type ReportFilters = {
  project_id?: string;
  customer_type_id?: string;
  /** Document status only. */
  status?: string;
  comments?: string;
  /** Due-date performance only. */
  result?: string;
  date_from?: string;
  date_to?: string;
};

type ReportPlace = {
  document_id: string;
  document: string;
  yokogawa_number: string | null;
  project_id: string;
  project: string;
  project_number: string | null;
};
export type StatusRow = ReportPlace & {
  revision: string | null;
  purchaser_number: string | null;
  scope: string | null;
  status: "initiated" | "in_progress" | "finalized" | "closed";
  stage: DocumentRow["workflow_stage"];
  assigned_to: string | null;
  editor: string | null;
  planned_submission_date: string | null;
  due_at: string | null;
  stage_overdue: boolean;
  open_comments: number;
};
export type RevisionRow = ReportPlace & {
  revision_id: string;
  revision: string;
  created_at: string;
  created_by: string | null;
  finalized_at: string | null;
  finalized_by: string | null;
  submitted_on: string | null;
  customer_return_code: string | null;
};
export type DueRow = ReportPlace & {
  editor: string | null;
  planned_submission_date: string | null;
  finalized_on: string | null;
  /** Negative when it was finalized early. */
  days_late: number | null;
  result: DueResult;
};
export type WorkloadRow = {
  user_id: string;
  user: string | null;
  role: string | null;
  total: number;
  editing: number;
  review: number;
  approval: number;
  approved: number;
  overdue: number;
  steps_taken: number;
};
export type ReportRows = {
  "document-status": StatusRow;
  "revision-history": RevisionRow;
  "due-date-performance": DueRow;
  "user-workload": WorkloadRow;
};

export const runReport = <N extends ReportName>(name: N, filters: ReportFilters) =>
  get<{ title: string; rows: ReportRows[N][] }>(`/reports/${name}`, { ...filters, time_zone: readerZone() } as Query);
export const reportFileUrl = (name: ReportName, filters: ReportFilters, format: "xlsx" | "pdf") =>
  fileUrl(`/reports/${name}`, { ...filters, time_zone: readerZone(), format } as Query);

export type DashboardFilters = {
  customer_type_id?: string;
  project_id?: string;
  date_from?: string;
  date_to?: string;
};

/** Only the widgets listed in `widgets` are present; they follow the role (FRS 4.1). */
export type Dashboard = {
  role: string;
  widgets: string[];
  project_status?: { status: string; count: number; percent: number }[];
  document_status?: { status: string; count: number }[];
  due_dates?: Record<"met" | "missed" | "overdue" | "upcoming" | "no_date", number>;
  users_by_role?: { role: string; count: number }[];
  pending_by_stage?: { stage: string; count: number }[];
  my_queue?: { assigned: number; overdue: number; due_this_week: number };
  planned_next_14_days?: { id: string; name: string; project_id: string; project: string; planned_submission_date: string; stage: string | null }[];
  average_days_per_stage?: Record<string, number | null>;
  comments?: { open: number; addressed: number; closed: number };
  approved_vs_rejected_by_week?: { week: string; approved: number; rejected: number }[];
  documents_per_user?: { user_id: string; name: string | null; holding: number }[];
  recent_activity?: {
    occurred_at: string;
    actor: string | null;
    action: string;
    entity_type: string;
    document_id: string | null;
    document: string | null;
    project_id: string | null;
    project: string | null;
  }[];
};

export const getDashboard = (filters: DashboardFilters) => get<Dashboard>("/dashboard", { ...filters, time_zone: readerZone() } as Query);
