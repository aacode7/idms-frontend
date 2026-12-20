import { expect, test, type Page } from "@playwright/test";

// Workflow, comments and audit screens (FRS 2, 3.2, 3.7-3.9) against a mocked API.

type Role = "admin" | "project_manager" | "editor" | "reviewer" | "approver";
type Call = { method: string; path: string; query: URLSearchParams; body: unknown };
type Handler = (call: Call) => unknown;

/** A handler result that answers with an HTTP error instead of 200. */
class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}

const people = {
  editor: { id: "u-ed", name: "Eve Editor", email: "eve@example.test" },
  reviewer: { id: "u-rev", name: "Ravi Reviewer", email: "ravi@example.test" },
  approver: { id: "u-app", name: "Asha Rao", email: "asha@example.test" },
  project_manager: { id: "u-pm", name: "Priya PM", email: "priya@example.test" },
  admin: { id: "u-admin", name: "Ada Admin", email: "ada@example.test" },
};

const projectPermissions: Record<Role, string[]> = {
  admin: ["project.read", "content.read", "project.delete", "project.team.manage", "content.write", "audit.read", "workflow.manage"],
  project_manager: ["project.read", "content.read", "project.team.manage", "content.write", "audit.read", "comment.create", "workflow.manage"],
  editor: ["project.read", "content.read", "content.write", "comment.create", "comment.address", "workflow.send", "workflow.recall_own"],
  reviewer: ["project.read", "content.read", "comment.create", "comment.close", "workflow.review"],
  approver: ["project.read", "content.read", "comment.create", "comment.close", "workflow.approve"],
};

const members = (["editor", "reviewer", "approver", "project_manager"] as const).map((role) => ({
  user: { ...people[role], role, status: "active" },
  role,
}));

function workflowState(overrides: Record<string, unknown> = {}) {
  return {
    document_id: "doc",
    project_id: "p1",
    project_name: "Plant manual",
    filename: "Manual.docx",
    stage: "review",
    status: "in_progress",
    cycle: 1,
    assignee_id: people.reviewer.id,
    assignee_name: people.reviewer.name,
    sent_by_id: people.editor.id,
    sent_by_name: people.editor.name,
    editor_id: people.editor.id,
    editor_name: people.editor.name,
    reviewer_id: people.reviewer.id,
    reviewer_name: people.reviewer.name,
    approver_id: null,
    approver_name: null,
    latest_version_id: "v3",
    latest_version_number: 3,
    submitted_version_id: "v3",
    submitted_version_number: 3,
    stage_entered_at: "2026-12-15T09:00:00Z",
    days_in_stage: 2.4,
    opened_at: null,
    last_action: "send_for_review",
    updated_at: "2026-12-15T09:00:00Z",
    unresolved_comments: 0,
    closed_comments: 0,
    allowed_actions: [],
    ...overrides,
  };
}

function thread(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    document_id: "doc",
    version_id: "v3",
    version_number: 3,
    parent_id: null,
    section_key: "n1",
    section_title: "1 Scope",
    severity: "major",
    status: "open",
    body: "Scope misses the pumps.",
    mentions: [],
    author_id: people.reviewer.id,
    author_name: people.reviewer.name,
    created_at: "2026-12-16T10:00:00Z",
    updated_at: "2026-12-16T10:00:00Z",
    addressed_by_name: null,
    addressed_at: null,
    closed_by_name: null,
    closed_at: null,
    reopened_by_name: null,
    reopened_at: null,
    replies: [],
    ...overrides,
  };
}

/** Signs the browser in as `role` and answers API calls from `handlers` ("GET /path"). */
/** What /auth/me sends for each main role (app/services/access.py menu_permissions);
 * in these tests the person holds the same role in project p1. */
const menuPermissions = (role: Role) => [
  ...(role === "admin" ? ["users.manage"] : []),
  ...(role === "admin" || role === "project_manager" ? ["projects.create", "audit.view"] : []),
  ...(role === "reviewer" || role === "approver" ? [] : ["merges.create"]),
];

async function mockApi(page: Page, role: Role, handlers: Record<string, Handler> = {}) {
  const calls: Call[] = [];
  const defaults: Record<string, Handler> = {
    "GET /auth/me": () => ({ ...people[role], role, permissions: menuPermissions(role) }),
    "GET /auth/providers": () => ({ password: true, microsoft: { enabled: false } }),
    "GET /projects": () => [{ id: "p1", name: "Plant manual", document_count: 2, my_role: role === "admin" ? null : role, permissions: projectPermissions[role] }],
    "GET /projects/p1": () => ({ id: "p1", name: "Plant manual", document_count: 2, my_role: role === "admin" ? null : role, permissions: projectPermissions[role] }),
    "GET /projects/p1/members": () => members,
    "GET /documents/doc/workflow/history": () => [],
    "GET /documents/doc/comments": () => [],
    "GET /documents/doc/outline": () => [
      { node_key: "n1", title: "Scope", automatic_label: "1", level: 1, parent_node_key: null, block_index: 0, end_block_index: 4 },
      { node_key: "n2", title: "Pumps", automatic_label: "1.1", level: 2, parent_node_key: "n1", block_index: 5, end_block_index: 9 },
    ],
    "GET /workflow/queue": () => ({ items: [], total: 0, limit: 50, offset: 0 }),
    "GET /document-merges": () => [],
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const raw = request.postData();
    const call = { method: request.method(), path, query: url.searchParams, body: raw ? JSON.parse(raw) : undefined };
    calls.push(call);
    const handler = handlers[`${call.method} ${path}`] ?? defaults[`${call.method} ${path}`];
    if (!handler) return route.fulfill({ status: 404, json: { detail: "Not Found" } });
    const result = handler(call);
    if (result instanceof Reply) return route.fulfill({ status: result.status, json: result.body });
    return route.fulfill({ json: result });
  });
  return calls;
}

test("only the Editor holding the document gets Open in editor (FRS 5)", async ({ page }) => {
  const editing = { stage: "editing", assignee_id: "someone-else", assignee_name: "Other Editor", submitted_version_id: null };
  let canEdit = false;
  await mockApi(page, "editor", {
    "GET /documents/doc/workflow": () => workflowState({ ...editing, can_edit: canEdit }),
  });
  await page.goto("/documents/doc");
  await expect(page.getByRole("heading", { name: "Manual.docx" })).toBeVisible();
  // Another Editor holds it: the server says no, although this Editor has content.write.
  await expect(page.getByRole("link", { name: "Open in editor" })).toHaveCount(0);

  canEdit = true;
  await page.reload();
  await expect(page.getByRole("link", { name: "Open in editor" })).toHaveAttribute(
    "href",
    "/documents/doc/versions/v3/edit?mode=edit&returnTo=%2Fdocuments%2Fdoc",
  );
});

test("a Reviewer forwards a document to the project's Approver", async ({ page }) => {
  let state = workflowState({ allowed_actions: ["return_to_editor", "forward"] });
  const calls = await mockApi(page, "reviewer", {
    "GET /documents/doc/workflow": () => state,
    "POST /documents/doc/workflow/forward": () => {
      state = workflowState({
        stage: "approval",
        assignee_id: people.approver.id,
        assignee_name: people.approver.name,
        approver_id: people.approver.id,
        approver_name: people.approver.name,
        allowed_actions: [],
      });
      return state;
    },
  });

  await page.goto("/documents/doc");
  await expect(page.getByRole("heading", { name: "Manual.docx" })).toBeVisible();
  await expect(page.locator(".wf-card .wf-stage")).toHaveText("In review");
  await expect(page.getByText("Ravi Reviewer (Reviewer)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Return to Editor" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  // A Reviewer reads the submitted version and cannot edit.
  await expect(page.getByRole("link", { name: "Read version 3" })).toHaveAttribute(
    "href",
    "/documents/doc/versions/v3/view?returnTo=%2Fdocuments%2Fdoc",
  );
  await expect(page.getByRole("link", { name: "Open in editor" })).toHaveCount(0);

  await page.getByRole("button", { name: "Forward for approval" }).click();
  const dialog = page.getByRole("dialog", { name: "Forward for approval" });
  // The only Approver in the project is chosen already.
  await expect(dialog.getByRole("combobox")).toHaveValue(people.approver.id);
  await dialog.getByRole("textbox").fill("Ready from my side.");
  await dialog.getByRole("button", { name: "Forward", exact: true }).click();

  await expect(page.getByText("The document is now in approval, with Asha Rao.")).toBeVisible();
  await expect(page.locator(".wf-card .wf-stage")).toHaveText("In approval");
  const sent = calls.find((call) => call.method === "POST");
  expect(sent?.path).toBe("/documents/doc/workflow/forward");
  expect(sent?.body).toEqual({ assignee_id: people.approver.id, reason: "Ready from my side." });
});

test("rejecting needs a reason and can go back to the Reviewer", async ({ page }) => {
  const calls = await mockApi(page, "approver", {
    "GET /documents/doc/workflow": () =>
      workflowState({
        stage: "approval",
        assignee_id: people.approver.id,
        assignee_name: people.approver.name,
        allowed_actions: ["reject", "approve"],
      }),
    "POST /documents/doc/workflow/reject": () => workflowState({ allowed_actions: [] }),
  });

  await page.goto("/documents/doc");
  await page.getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog", { name: "Reject" });
  const confirm = dialog.getByRole("button", { name: "Reject" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("radio", { name: /Reviewer/ }).check();
  await dialog.getByLabel("Reason for rejecting").fill("Section 2 contradicts the datasheet.");
  await confirm.click();

  await expect(dialog).toHaveCount(0);
  const sent = calls.find((call) => call.method === "POST");
  expect(sent?.body).toEqual({ reason: "Section 2 contradicts the datasheet.", target: "reviewer" });
});

test("a server refusal is shown in the dialog", async ({ page }) => {
  await mockApi(page, "editor", {
    "GET /documents/doc/workflow": () =>
      workflowState({
        stage: "approved",
        assignee_id: people.editor.id,
        assignee_name: people.editor.name,
        unresolved_comments: 1,
        allowed_actions: ["finalize"],
      }),
    "POST /documents/doc/workflow/finalize": () =>
      new Reply(409, { detail: "Close the 1 open or addressed comment thread(s) before finalizing." }),
    // The comments panel recounts unresolved threads: keep it in step with the workflow's count.
    "GET /documents/doc/comments": () => [thread()],
  });

  await page.goto("/documents/doc");
  await expect(page.getByText(/must be closed before the document can be finalized/)).toBeVisible();
  await page.getByRole("button", { name: "Finalize" }).click();
  const dialog = page.getByRole("dialog", { name: "Finalize" });
  await dialog.getByRole("button", { name: "Finalize" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Close the 1 open or addressed comment thread(s) before finalizing.");
});

test("a Reviewer comments on a section", async ({ page }) => {
  const calls = await mockApi(page, "reviewer", {
    "GET /documents/doc/workflow": () => workflowState({ allowed_actions: ["return_to_editor", "forward"] }),
    "POST /documents/doc/comments": (call) => {
      const body = call.body as Record<string, string>;
      return thread({ id: "c9", body: body.body, severity: body.severity, section_key: body.section_key, section_title: body.section_title });
    },
  });

  await page.goto("/documents/doc");
  await expect(page.getByText("No open comments.")).toBeVisible();
  await page.getByLabel("New comment").fill("Add the pump curve.");
  await page.getByLabel("Section").selectOption("n2");
  await page.getByLabel("Severity").selectOption("minor");
  await page.getByRole("button", { name: "Add comment" }).click();

  const added = page.locator(".wf-thread");
  await expect(added).toContainText("Add the pump curve.");
  await expect(added).toContainText("1.1 Pumps");
  await expect(page.getByRole("tab", { name: "Unresolved (1)" })).toBeVisible();
  const sent = calls.find((call) => call.method === "POST");
  // Recorded on the version shown (the latest), with the section chosen.
  expect(sent?.body).toEqual({
    body: "Add the pump curve.", severity: "minor", version_id: "v3", section_key: "n2", section_title: "1.1 Pumps",
  });
  // Reviewers close threads; they do not address them.
  await expect(added.getByRole("button", { name: "Close" })).toBeVisible();
  await expect(added.getByRole("button", { name: "Mark addressed" })).toHaveCount(0);
});

test("comments on a merged document offer the editor's sections (FRS 3.8)", async ({ page }) => {
  // Merged documents have no basic analysis: /outline answers 409, the version's sections do not.
  const calls = await mockApi(page, "reviewer", {
    "GET /documents/doc/workflow": () => workflowState({ allowed_actions: ["return_to_editor", "forward"] }),
    "GET /documents/doc/outline": () => new Reply(409, { detail: "Document analysis is not complete." }),
    "GET /versions/v3/editable-sections": () => [
      { key: "heading-7", title: "1 Introduction", authored_title: "1 Introduction", level: 1, block_index: 6 },
      { key: "heading-11", title: "3 Design Basis", authored_title: "3 Design Basis", level: 1, block_index: 10 },
      { key: "heading-14", title: "3.1 Ambient", authored_title: "3.1 Ambient", level: 2, block_index: 12 },
    ],
    "POST /documents/doc/comments": (call) => {
      const body = call.body as Record<string, string>;
      return thread({ id: "c9", body: body.body, section_key: body.section_key, section_title: body.section_title });
    },
  });

  await page.goto("/documents/doc");
  const section = page.getByLabel("Section");
  await expect(section.locator("option")).toHaveText(["Whole document", "1 Introduction", "3 Design Basis", "3.1 Ambient"].map(
    (title) => new RegExp(title.replace(/\./g, "\\.")),
  ));
  await page.getByLabel("New comment").fill("Cite the ambient source.");
  await section.selectOption("heading-14");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.locator(".wf-thread")).toContainText("3.1 Ambient");
  const sent = calls.find((call) => call.method === "POST");
  expect(sent?.body).toMatchObject({ version_id: "v3", section_key: "heading-14", section_title: "3.1 Ambient" });
});

test("an Editor marks a comment addressed with a note", async ({ page }) => {
  const calls = await mockApi(page, "editor", {
    "GET /documents/doc/workflow": () =>
      workflowState({
        stage: "editing",
        assignee_id: people.editor.id,
        assignee_name: people.editor.name,
        unresolved_comments: 1,
        allowed_actions: ["send_for_review"],
      }),
    "GET /documents/doc/comments": () => [thread()],
    "POST /comments/c1/address": () =>
      thread({
        status: "addressed",
        addressed_by_name: people.editor.name,
        replies: [{ ...thread(), id: "r1", parent_id: "c1", severity: null, status: null, body: "Added the pumps table.", author_name: people.editor.name }],
      }),
  });

  await page.goto("/documents/doc");
  await expect(page.getByRole("link", { name: "Open in editor" })).toBeVisible();
  const item = page.locator(".wf-thread");
  await expect(item.getByRole("button", { name: "Close" })).toHaveCount(0);
  await item.getByRole("button", { name: "Mark addressed" }).click();
  await item.getByLabel("What did you change? (optional)").fill("Added the pumps table.");
  await item.getByRole("button", { name: "Mark addressed" }).click();

  await expect(item).toContainText("Addressed by Eve Editor");
  await expect(item).toContainText("Added the pumps table.");
  expect(calls.find((call) => call.method === "POST")?.body).toEqual({ reply: "Added the pumps table." });
});

test("My work lists the queues and links to each document", async ({ page }) => {
  const item = workflowState({ assignee_id: people.reviewer.id, unresolved_comments: 2 });
  const calls = await mockApi(page, "reviewer", {
    "GET /workflow/queue": (call) =>
      call.query.get("assigned_to_me") === "true"
        ? { items: [item], total: 1, limit: 50, offset: 0 }
        : { items: [], total: 0, limit: 50, offset: 0 },
  });

  await page.goto("/dashboard");
  const card = page.locator(".wf-waiting");
  await expect(card).toContainText("Waiting for you");
  await expect(card.getByRole("link", { name: /Manual\.docx/ })).toHaveAttribute("href", "/documents/doc");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Audit" })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "My work" }).click();
  await expect(page).toHaveURL(/\/my-work$/);
  const row = page.locator(".wf-queue tbody tr");
  await expect(row).toContainText("Manual.docx");
  await expect(row).toContainText("Plant manual");
  await expect(row).toContainText("2 days");
  await expect(row).toContainText("2 unresolved");

  await page.getByRole("tab", { name: "Review queue" }).click();
  await expect(page).toHaveURL(/tab=review/);
  await expect(page.getByText("No document is in review.")).toBeVisible();
  const queued = calls.filter((call) => call.path === "/workflow/queue").at(-1);
  expect(queued?.query.getAll("stage")).toEqual(["review"]);
  expect(queued?.query.get("assigned_to_me")).toBeNull();
});

for (const role of ["reviewer", "approver"] as const) {
  test(`a ${role} sees no Merge documents menu or card (FRS 5)`, async ({ page }) => {
    await mockApi(page, role);
    await page.goto("/dashboard");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "My work" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Merge documents" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Merge documents" })).toHaveCount(0);
    await expect(page.getByText("Merging is available to Admins, Project Managers and Editors.")).toBeVisible();

    await page.goto("/document-merges/new");
    await expect(page.getByRole("note")).toContainText("Merging documents is available to Admins, Project Managers and Editors.");
    await expect(page.getByLabel("First DOCX document")).toHaveCount(0);
  });
}

test("Editors and Project Managers keep the Merge documents menu", async ({ page }) => {
  await mockApi(page, "editor");
  await page.goto("/dashboard");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Merge documents" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Merge documents" })).toBeVisible();
});

test("the Audit menu follows the server, so a PM in any project sees it", async ({ page }) => {
  // Main role Editor, but Project Manager in a project: the server adds audit.view.
  await mockApi(page, "editor", {
    "GET /auth/me": () => ({ ...people.editor, role: "editor", permissions: ["merges.create", "audit.view"] }),
  });
  await page.goto("/dashboard");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Audit" })).toBeVisible();
});

test("the audit page filters events for an Admin", async ({ page }) => {
  const event = {
    id: "e1",
    occurred_at: "2026-12-17T08:30:00Z",
    actor_id: people.approver.id,
    actor_name: people.approver.name,
    action: "workflow.approved",
    project_id: "p1",
    document_id: "doc",
    version_id: "v3",
    target_label: "Manual.docx",
    details: {},
  };
  const calls = await mockApi(page, "admin", {
    "GET /audit": () => ({ items: [event], total: 1, limit: 50, offset: 0 }),
  });

  await page.goto("/dashboard");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Audit" }).click();
  const row = page.locator(".wf-audit-table tbody tr");
  await expect(row).toContainText("Asha Rao");
  await expect(row).toContainText("Approved");
  await expect(row).toContainText("Plant manual");
  await expect(row.getByRole("link", { name: "Manual.docx" })).toHaveAttribute("href", "/documents/doc");

  await page.getByLabel("Action").selectOption("workflow.approved");
  await page.getByLabel("Person").fill("Asha Rao");
  await page.getByLabel("From", { exact: true }).fill("2026-12-01");
  await page.getByLabel("To", { exact: true }).fill("2026-12-17");
  await page.getByRole("button", { name: "Apply" }).click();

  await expect.poll(() => calls.filter((call) => call.path === "/audit").length).toBe(2);
  const query = calls.filter((call) => call.path === "/audit").at(-1)!.query;
  expect(query.get("action")).toBe("workflow.approved");
  expect(query.get("actor")).toBe("Asha Rao");
  expect(new Date(query.get("from")!).getTime()).toBeLessThan(new Date(query.get("to")!).getTime());
});

test("the audit page explains when the user may not see it", async ({ page }) => {
  await mockApi(page, "editor", {
    "GET /audit": () => new Reply(403, { detail: { code: "forbidden", message: "Forbidden" } }),
  });
  await page.goto("/audit");
  await expect(page.locator(".admin-notice-error")).toHaveText(
    "Only Admins, and Project Managers for their own projects, can see the audit trail.",
  );
});

test("the viewer records that the Reviewer opened the document and shows comments beside it", async ({ page }) => {
  let opened = false;
  const calls = await mockApi(page, "reviewer", {
    "GET /documents/doc/workflow": () => workflowState({ allowed_actions: opened ? ["return_to_editor", "forward"] : ["open", "return_to_editor", "forward"] }),
    "POST /documents/doc/workflow/open": () => {
      opened = true;
      return workflowState({ opened_at: "2026-12-18T09:00:00Z", allowed_actions: ["return_to_editor", "forward"] });
    },
    "GET /documents/doc/comments": () => [thread()],
    "POST /versions/v3/viewer-session": () => ({
      session_id: "view-v3",
      version_number: 3,
      documentServerUrl: "/onlyoffice",
      document: { title: "Manual.docx" },
      editorConfig: { mode: "view" },
    }),
  });
  await page.route("**/onlyoffice/web-apps/apps/api/documents/api.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.DocsAPI={DocEditor:function(id,config){
        document.getElementById(id).textContent='Rendered clean document';
        setTimeout(function(){config.events.onDocumentReady()},10);
        this.destroyEditor=function(){};
      }};`,
    }),
  );

  await page.goto("/documents/doc/versions/v3/view");
  await expect(page.getByText("Rendered clean document")).toBeVisible();
  const side = page.getByRole("complementary", { name: "Comments" });
  await expect(side).toContainText("Scope misses the pumps.");
  await expect(page.getByRole("button", { name: "Comments (1)" })).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => opened).toBe(true);
  expect(calls.filter((call) => call.path === "/documents/doc/workflow/open")).toHaveLength(1);

  await side.getByRole("button", { name: "Close comments" }).click();
  await expect(side).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Comments (1)" })).toHaveAttribute("aria-expanded", "false");
});

test("typing @ in a comment offers the project's members and sends the picked ones (FRS 3.2)", async ({ page }) => {
  const calls = await mockApi(page, "reviewer", {
    "GET /documents/doc/workflow": () => workflowState({ allowed_actions: ["return_to_editor", "forward"] }),
    "POST /documents/doc/comments": (call) => {
      const body = call.body as Record<string, unknown>;
      return thread({ id: "c9", body: body.body, mentions: ["Asha Rao"], mention_ids: body.mention_ids });
    },
  });

  await page.goto("/documents/doc");
  const box = page.getByLabel("New comment");
  await box.click();
  await box.pressSequentially("Please check @");
  const list = page.getByRole("listbox", { name: "Mention a project member" });
  // Everyone on the team but the person writing.
  await expect(list.getByRole("option")).toHaveText([/Eve Editor/, /Asha Rao/, /Priya PM/]);
  await box.pressSequentially("as");
  await expect(list.getByRole("option")).toHaveText([/Asha Rao/]);
  await box.press("Enter");
  await expect(list).toHaveCount(0);
  await expect(box).toHaveValue("Please check @Asha Rao ");

  // A second person picked with the mouse, then removed from the text: not sent.
  await box.pressSequentially("and @ev");
  await page.getByRole("option", { name: /Eve Editor/ }).click();
  await expect(box).toHaveValue("Please check @Asha Rao and @Eve Editor ");
  await box.fill("Please check @Asha Rao and Eve");
  await page.getByRole("button", { name: "Add comment" }).click();

  await expect(page.locator(".wf-thread")).toContainText("Please check @Asha Rao and Eve");
  const sent = calls.find((call) => call.method === "POST");
  expect(sent?.body).toEqual({
    body: "Please check @Asha Rao and Eve", severity: "info", version_id: "v3", mention_ids: [people.approver.id],
  });
});

test("Escape closes the @ list and a reply sends its mentions", async ({ page }) => {
  const calls = await mockApi(page, "editor", {
    "GET /documents/doc/workflow": () =>
      workflowState({ stage: "editing", assignee_id: people.editor.id, assignee_name: people.editor.name }),
    "GET /documents/doc/comments": () => [thread()],
    "POST /comments/c1/replies": () =>
      thread({ replies: [{ ...thread(), id: "r1", parent_id: "c1", severity: null, status: null, body: "Done, @Ravi Reviewer", author_name: people.editor.name }] }),
  });

  await page.goto("/documents/doc");
  const item = page.locator(".wf-thread");
  await item.getByRole("button", { name: "Reply" }).click();
  const box = item.getByLabel("Reply");
  const list = page.getByRole("listbox", { name: "Mention a project member" });
  await box.pressSequentially("Done, @r");
  // Any word of the name: Ravi Reviewer and Asha Rao.
  await expect(list.getByRole("option")).toHaveText([/Ravi Reviewer/, /Asha Rao/]);
  await box.press("Escape");
  await expect(list).toHaveCount(0);
  await box.press("Backspace");
  await box.pressSequentially("rav");
  await expect(list.getByRole("option")).toHaveText([/Ravi Reviewer/]);
  await box.press("ArrowDown"); // one match: stays on Ravi
  await box.press("Tab");
  await expect(box).toHaveValue("Done, @Ravi Reviewer ");
  await item.getByRole("button", { name: "Send reply" }).click();
  await expect(item).toContainText("Done, @Ravi Reviewer");
  expect(calls.find((call) => call.method === "POST")?.body).toEqual({
    body: "Done, @Ravi Reviewer", mention_ids: [people.reviewer.id],
  });
});

test("the Account page switches notification emails off and on", async ({ page }) => {
  let on = true;
  const calls = await mockApi(page, "editor", {
    "GET /auth/me": () => ({ ...people.editor, role: "editor", permissions: [], email_notifications: on }),
    "PATCH /auth/me": (call) => {
      on = (call.body as { email_notifications: boolean }).email_notifications;
      return { ...people.editor, role: "editor", permissions: [], email_notifications: on };
    },
  });

  await page.goto("/account");
  const toggle = page.getByLabel("Email me about my documents");
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(page.getByRole("status")).toHaveText("Notification emails are off.");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.getByRole("status")).toHaveText("Notification emails are on.");
  expect(calls.filter((call) => call.method === "PATCH").map((call) => call.body)).toEqual([
    { email_notifications: false },
    { email_notifications: true },
  ]);
});

test("the Account page hides the switch on a server without notifications", async ({ page }) => {
  await mockApi(page, "editor"); // /auth/me without email_notifications
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Change password" })).toBeVisible();
  await expect(page.getByText("Email notifications")).toHaveCount(0);
});

test("the email switch goes back when saving fails", async ({ page }) => {
  await mockApi(page, "editor", {
    "GET /auth/me": () => ({ ...people.editor, role: "editor", permissions: [], email_notifications: true }),
    "PATCH /auth/me": () => new Reply(503, { detail: "The database is not available." }),
  });
  await page.goto("/account");
  const toggle = page.getByLabel("Email me about my documents");
  await toggle.click();
  await expect(page.getByText("Your setting could not be saved.")).toBeVisible();
  await expect(toggle).toBeChecked();
});
