// Signed-in people in the shape GET /auth/me returns (backend schema v2).

const modules = [
  "roles_users",
  "master_data",
  "templates",
  "cover_sheets",
  "projects",
  "project_team",
  "document_list",
  "document_content",
  "comments",
  "workflow",
  "reports",
  "audit_settings",
] as const;

const all = {
  scope: "all",
  view: true,
  create: true,
  edit: true,
  delete: true,
  approve: true,
};
const viewOwn = {
  scope: "own",
  view: true,
  create: false,
  edit: false,
  delete: false,
  approve: false,
};

export function meFor(
  workflowRole:
    "admin" | "project_manager" | "editor" | "reviewer" | "approver",
  extra: Record<string, unknown> = {},
) {
  const admin = workflowRole === "admin";
  const names = {
    admin: "Admin",
    project_manager: "Project Manager",
    editor: "Editor",
    reviewer: "Reviewer",
    approver: "Approver",
  };
  return {
    id: "user-1",
    email: "pat@example.test",
    name: "Pat Person",
    role: names[workflowRole],
    role_id: `role-${workflowRole}`,
    workflow_role: workflowRole,
    permissions: Object.fromEntries(
      modules.map((module) => [module, admin ? all : viewOwn]),
    ),
    project_roles: [],
    company_id: null,
    company_name: null,
    location_id: null,
    location_name: null,
    time_zone: null,
    date_format: null,
    email_notifications: true,
    has_signature: false,
    last_login_at: null,
    ...extra,
  };
}
