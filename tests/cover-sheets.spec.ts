import { expect, test, type Page } from "@playwright/test";

// Cover sheets (FRS 3.4) against a mocked API: the Admin page, the project's note and the
// "With cover sheet" downloads and preview on the document page.

type Call = { method: string; path: string; search: string; body: unknown; raw: Buffer | null };
type Handler = (call: Call) => unknown;

class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}

const admin = {
  id: "u-admin",
  name: "Ada Admin",
  email: "ada@example.test",
  role: "admin",
  permissions: ["users.manage", "projects.create", "audit.view", "merges.create"],
  email_notifications: true,
  time_zone: "UTC",
  date_format: "DD-MM-YYYY",
  signature_updated_at: null,
};
const editor = { ...admin, id: "u-ed", name: "Eve Editor", role: "editor", permissions: ["merges.create"] };

const project = {
  id: "p1",
  name: "Refinery upgrade",
  document_count: 1,
  member_count: 2,
  cover_sheet: "generic",
  status: "active",
  archived_at: null,
  read_only_reason: null,
  my_role: "editor",
  permissions: ["project.read", "content.read", "content.write"],
};

const sheet = (id: string, filename: string, projectId: string | null = null, unknown: string[] = []) => ({
  id,
  project_id: projectId,
  filename,
  size_bytes: 12000,
  fields: ["Project Name", "Customer Name", ...unknown],
  unknown_fields: unknown,
  uploaded_by_name: "Ada Admin",
  created_at: "2026-12-20T09:00:00Z",
});

const supported_fields = [
  { name: "Project Name", source: "project", aliases: ["Name of Project"] },
  { name: "Customer Name", source: "project" },
  { name: "Yokogawa Document Number", source: "document" },
  { name: "Date", source: "export" },
];

async function mockApi(page: Page, me: typeof admin, handlers: Record<string, Handler> = {}) {
  const calls: Call[] = [];
  const defaults: Record<string, Handler> = {
    "GET /auth/me": () => me,
    "GET /auth/providers": () => ({ password: true, microsoft: { enabled: false } }),
    "GET /roles": () => [],
    "GET /projects": () => [project, { ...project, id: "p2", name: "Water plant" }],
    "GET /projects/p1": () => project,
    "GET /projects/p1/members": () => [],
    "GET /document-merges": () => [],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const raw = request.postDataBuffer();
    let body: unknown;
    try {
      body = raw && raw.length ? JSON.parse(raw.toString("utf-8")) : undefined;
    } catch {
      body = undefined; // a file upload
    }
    const call = { method: request.method(), path, search: url.search, body, raw };
    calls.push(call);
    const handler = handlers[`${call.method} ${path}`] ?? defaults[`${call.method} ${path}`];
    if (!handler) return route.fulfill({ status: 404, json: { detail: "Not Found" } });
    const result = handler(call);
    if (result instanceof Reply) return route.fulfill({ status: result.status, json: result.body });
    if (result === null) return route.fulfill({ status: 204 });
    return route.fulfill({ json: result });
  });
  return calls;
}

const docx = { name: "cover.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  buffer: Buffer.from("PK fake docx") };

test("the Admin uploads the generic sheet and is told which fields are not filled", async ({ page }) => {
  let generic: unknown = null;
  const calls = await mockApi(page, admin, {
    "GET /cover-sheets": () => ({ generic, projects: [], supported_fields }),
    "PUT /cover-sheets/generic": () => {
      generic = sheet("s1", "cover.docx", null, ["Plant Code"]);
      return generic;
    },
  });
  await page.goto("/admin/cover-sheets");
  await expect(page.getByRole("heading", { name: "Cover sheets", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Cover sheets" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("cell", { name: "<Project Name>", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "<Name of Project>" })).toBeVisible();
  const card = page.getByRole("region", { name: "Generic cover sheet" });
  await expect(card).toContainText("None uploaded.");

  await card.getByLabel("Word file for the generic cover sheet").setInputFiles(docx);
  await expect(page.getByRole("status")).toContainText("will stay as typed: Plant Code");
  await expect(card.getByRole("link", { name: "cover.docx" })).toHaveAttribute("href", "/api/v1/cover-sheets/s1/file");
  await expect(card).toContainText("Not filled (unknown names): Plant Code");
  const upload = calls.find((call) => call.method === "PUT")!;
  expect(upload.search).toBe("?filename=cover.docx");
  expect(upload.raw?.toString()).toBe("PK fake docx");
});

test("the Admin gives a project its own sheet and removes it again", async ({ page }) => {
  let projects: unknown[] = [];
  const calls = await mockApi(page, admin, {
    "GET /cover-sheets": () => ({ generic: sheet("s1", "generic.docx"), projects, supported_fields }),
    "PUT /projects/p2/cover-sheet": () => {
      const own = sheet("s2", "water.docx", "p2");
      projects = [{ project_id: "p2", project_name: "Water plant", sheet: own }];
      return own;
    },
    "DELETE /projects/p2/cover-sheet": () => {
      projects = [];
      return null;
    },
  });
  await page.goto("/admin/cover-sheets");
  const card = page.getByRole("region", { name: "Project cover sheets" });
  await expect(card).toContainText("No project has its own cover sheet.");
  await expect(card.getByRole("button", { name: "Upload Word file…" })).toBeDisabled();
  await card.getByLabel("Project", { exact: true }).selectOption("p2");
  await card.getByLabel("Word file for the project's cover sheet").setInputFiles({ ...docx, name: "water.docx" });
  await expect(page.getByRole("status")).toContainText("Water plant: The cover sheet was saved.");
  await expect(card).toContainText("Water plant");
  await card.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("status")).toContainText("Water plant now uses the generic cover sheet.");
  expect(calls.filter((call) => call.method === "DELETE").map((call) => call.path)).toEqual(["/projects/p2/cover-sheet"]);
});

test("someone who is not an Admin cannot manage cover sheets", async ({ page }) => {
  await mockApi(page, editor);
  await page.goto("/admin/cover-sheets");
  await expect(page.getByRole("alert").filter({ hasText: "Only Admins" })).toHaveText(
    "Only Admins can manage cover sheets.",
  );
});

const workflow = {
  document_id: "doc",
  project_id: "p1",
  project_name: "Refinery upgrade",
  filename: "Manual.docx",
  stage: "editing",
  status: "in_progress",
  cycle: 1,
  assignee_id: null,
  assignee_name: null,
  editor_id: null,
  editor_name: null,
  reviewer_id: null,
  reviewer_name: null,
  approver_id: null,
  approver_name: null,
  latest_version_id: "v3",
  latest_version_number: 3,
  submitted_version_id: null,
  submitted_version_number: null,
  stage_entered_at: "2026-12-15T09:00:00Z",
  days_in_stage: 1,
  unresolved_comments: 0,
  closed_comments: 0,
  allowed_actions: [],
  can_edit: false,
};

const documentPage = {
  "GET /documents/doc/workflow": () => workflow,
  "GET /documents/doc/workflow/history": () => [],
  "GET /documents/doc/comments": () => [],
  "GET /documents/doc": () => ({ id: "doc", project_id: "p1", filename: "Manual.docx", yokogawa_number: "YK-1",
    purchaser_number: null }),
};

test("a merged document is downloaded and previewed with its cover sheet", async ({ page }) => {
  let polls = 0;
  const calls = await mockApi(page, editor, {
    ...documentPage,
    "GET /projects/p1/cover-sheet": () => ({ option: "generic", applies: "project",
      own: sheet("s2", "refinery.docx", "p1"), generic: sheet("s1", "generic.docx") }),
    "POST /versions/v3/exports": () => ({ id: "job1", kind: "pdf_export", status: "queued" }),
    "GET /jobs/job1": () => (++polls < 2
      ? { id: "job1", kind: "pdf_export", status: "running" }
      : { id: "job1", kind: "pdf_export", status: "completed", download_url: "/api/v1/jobs/job1/download" }),
  });
  await page.route("**/api/v1/jobs/job1/download?inline=true", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<p>PDF preview</p>" }),
  );
  await page.goto("/documents/doc");
  await page.getByRole("button", { name: "With cover sheet" }).click();
  const dialog = page.getByRole("dialog", { name: "With cover sheet" });
  await expect(dialog).toContainText("Cover sheet: refinery.docx (this project's own)");
  await expect(dialog.getByRole("link", { name: "Download Word" })).toHaveAttribute(
    "href",
    "/api/v1/documents/doc/versions/v3/download-with-cover",
  );
  await dialog.getByRole("button", { name: "Preview PDF" }).click();
  await expect(dialog.getByRole("button", { name: "Preparing preview…" })).toBeDisabled();
  const preview = dialog.locator("iframe.cover-preview");
  await expect(preview).toHaveAttribute("src", "/api/v1/jobs/job1/download?inline=true");
  await expect(page.frameLocator("iframe.cover-preview").getByText("PDF preview")).toBeVisible();
  expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([{ cover_sheet: true }]);
});

test("a project that skips the cover sheet offers no downloads", async ({ page }) => {
  await mockApi(page, editor, {
    ...documentPage,
    "GET /projects/p1/cover-sheet": () => ({ option: "skip", applies: "skip", own: null, generic: sheet("s1", "g.docx") }),
  });
  await page.goto("/documents/doc");
  await page.getByRole("button", { name: "With cover sheet" }).click();
  const dialog = page.getByRole("dialog", { name: "With cover sheet" });
  await expect(dialog).toContainText("This project skips the cover sheet");
  await expect(dialog.getByRole("link", { name: "Download Word" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});

test("project details say which cover sheet the project uses", async ({ page }) => {
  await mockApi(page, admin, {
    "GET /projects/p1": () => ({ ...project, my_role: null, permissions: ["project.read", "project.edit"] }),
    "GET /projects/p1/status-history": () => [],
    "GET /customer-types": () => [],
    "GET /revision-patterns": () => [],
    "GET /projects/p1/cover-sheet": () => ({ option: "generic", applies: "generic", own: null,
      generic: sheet("s1", "generic.docx") }),
  });
  await page.goto("/projects/p1/settings");
  await expect(page.getByText("The generic cover sheet: generic.docx.")).toBeVisible();
  await page.getByLabel("Skip the cover sheet").check();
  await expect(page.getByText("Exports of this project have no cover sheet.")).toBeVisible();
});
