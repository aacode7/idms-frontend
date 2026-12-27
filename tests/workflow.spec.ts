import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { detail, documentRow, members, mockOffice, now, preview } from "./support/v2-fixtures";

type Role = "admin" | "project_manager" | "editor" | "reviewer" | "approver";
type Call = { method: string; path: string; query: string; body: unknown };

const ids: Record<Role, string> = { admin: "u-admin", project_manager: "u-pm", editor: "u-ed", reviewer: "u-rv", approver: "u-ap" };
const full = { scope: "own", view: true, create: true, edit: true, delete: false, approve: true };

function person(role: Role) {
  const grant = {
    project_id: "p1", role_id: `r-${role}`, role_name: role, workflow_role: role,
    permissions: { workflow: full, comments: full, document_list: { ...full, approve: false }, document_content: full },
  };
  return meFor(role, { id: ids[role], name: { admin: "Temporary Admin", project_manager: "Priya PM", editor: "Ravi Kumar", reviewer: "Mia Chen", approver: "Omar Haddad" }[role], project_roles: role === "admin" ? [] : [grant] });
}

const stages = {
  editing: { workflow_stage: "editing", assigned_to_id: "u-ed", assigned_to: "Ravi Kumar", assigned_from_id: "u-pm" },
  review: { workflow_stage: "review", assigned_to_id: "u-rv", assigned_to: "Mia Chen", assigned_from_id: "u-ed", opened_at: null },
  approval: { workflow_stage: "approval", assigned_to_id: "u-ap", assigned_to: "Omar Haddad", assigned_from_id: "u-rv" },
  approved: { workflow_stage: "approved", assigned_to_id: "u-ed", assigned_to: "Ravi Kumar", assigned_from_id: "u-ap" },
};

/** The buttons the server offers each role at each stage (idms-backend app/workflow.py `allowed_actions`). */
const offered: Record<keyof typeof stages, Partial<Record<Role, string[]>>> = {
  editing: { editor: ["send_for_review"], project_manager: ["reassign", "remind"], admin: ["reassign", "remind", "close"] },
  review: { editor: ["recall"], reviewer: ["forward_for_approval", "return_to_editor"], project_manager: ["recall", "reassign", "remind"], admin: ["recall", "reassign", "remind", "close"] },
  approval: { approver: ["approve", "reject"], project_manager: ["recall", "reassign", "remind"], admin: ["recall", "reassign", "remind", "close"] },
  approved: { editor: ["finalize"], project_manager: ["reassign", "remind"], admin: ["reassign", "remind", "close"] },
};
const daysFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

const comment = (id: string, extra: Record<string, unknown> = {}) => ({
  id, document_id: "d1", revision_id: "d1-r1", section_id: null, parent_id: null, author_id: "u-rv", author: "Mia Chen",
  body: "Check the cabinet count.", severity: "major", status: "open", addressed_by: null, addressed_at: null, closed_by: null,
  closed_at: null, mentions: [], created_at: now, updated_at: now, ...extra,
});

async function mockApi(page: Page, role: Role, stage: keyof typeof stages) {
  const calls: Call[] = [];
  let row: Record<string, unknown> = documentRow("d1", "Instrument Datasheet", { ...stages[stage], allowed_actions: offered[stage][role] ?? [], open_comments: 1 });
  let comments: Record<string, unknown>[] = [comment("c1"), comment("c2", { parent_id: "c1", author_id: "u-ed", author: "Ravi Kumar", body: "Updated to three.", severity: null })];
  await mockOffice(page);
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    const body = request.postData() ? JSON.parse(request.postData()!) : null;
    calls.push({ method, path, query: url.search, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/me") return json(person(role));
    if (path === "/documents/d1") return json(detail(row as ReturnType<typeof documentRow>, { can_edit_content: role === "editor" && stage === "editing" }));
    if (path === "/documents/d1/preview") return json(preview(url.search));
    if (path === "/projects/p1") return json({ id: "p1", name: "Habshan Upgrade" });
    if (path === "/projects/p1/members") return json([...members, { user_id: "u-rv2", name: "Lena Ortiz", email: "l@example.test", is_active: true, role_id: "r-rv", role_name: "Reviewer", workflow_role: "reviewer", added_at: now }]);
    if (path === "/revisions/d1-r1/sections") return json([{ id: "s1", level: 1, number: "1", title: "Hardware", is_front_matter: false, edit_count: 0, updated_at: now }]);
    if (path.startsWith("/documents/d1/workflow/")) {
      const action = path.split("/").pop();
      if (action === "send_for_review") row = { ...row, ...stages.review, assigned_to_id: body.to_user_id, assigned_to: body.to_user_id === "u-rv2" ? "Lena Ortiz" : "Mia Chen" };
      if (action === "reject") row = { ...row, ...stages.editing };
      if (action === "close") row = { ...row, workflow_stage: "closed", assigned_to_id: null, assigned_to: null };
      row = { ...row, allowed_actions: offered[row.workflow_stage as keyof typeof stages]?.[role] ?? [], updated_at: `${now}-${calls.length}` };
      return json(row);
    }
    if (path === "/documents/d1/history")
      return json([
        { action: "send_for_review", from_stage: "editing", to_stage: "review", revision: "A", actor: "Ravi Kumar", from_user: "Ravi Kumar", to_user: "Mia Chen", reason: "Ready", occurred_at: now },
        { action: "create", from_stage: null, to_stage: "editing", revision: "A", actor: "Priya PM", from_user: null, to_user: "Ravi Kumar", reason: null, occurred_at: now },
      ]);
    if (path === "/documents/d1/audit")
      return json([{ id: 7, occurred_at: now, actor_id: "u-ed", actor: "Ravi Kumar", action: "set_numbers", entity_type: "document", entity_id: "d1", project_id: "p1", document_id: "d1", details: { yokogawa_number: "YK-1" }, ip: null }]);
    if (path === "/documents/d1/comments" && method === "GET") return json(comments);
    if (path === "/documents/d1/comments" && method === "POST") {
      const created = comment(`c${comments.length + 1}`, { author_id: ids[role], author: person(role).name, body: body.body, severity: body.severity ?? null, section_id: body.section_id ?? null, parent_id: body.parent_id ?? null, mentions: body.mention_ids.map((id: string) => ({ user_id: id, name: members.find((m) => m.user_id === id)?.name })) });
      comments = [...comments, created];
      return json(created, 201);
    }
    const statusMatch = path.match(/^\/comments\/(\w+)\/(address|close|reopen)$/);
    if (statusMatch) {
      const to = { address: "addressed", close: "closed", reopen: "open" }[statusMatch[2]];
      comments = comments.map((item) => (item.id === statusMatch[1] ? { ...item, status: to!, addressed_by: to === "addressed" ? "Ravi Kumar" : null, addressed_at: to === "addressed" ? now : null } : item));
      return json(comments.find((item) => item.id === statusMatch[1]));
    }
    if (path === "/comments/c2" && method === "DELETE") return route.fulfill({ status: 204 });
    if (path === "/my-work/counts") return json({ assigned: 1, sent: 1, overdue: 0, due_week: 1 });
    if (path === "/my-work") return json(url.searchParams.get("tab") === "sent" ? [{ ...documentRow("d5", "Sent Doc", stages.review), project: "Habshan Upgrade" }] : [{ ...documentRow("d1", "Instrument Datasheet", stages.editing), project: "Habshan Upgrade" }]);
    if (path === "/queues/review") return json([{ ...documentRow("d1", "Instrument Datasheet", stages.review), project: "Habshan Upgrade", stage_overdue: true, due_at: daysFromNow(-1) }]);
    if (path === "/queues/approval") return json([{ ...documentRow("d1", "Instrument Datasheet", stages.approval), project: "Habshan Upgrade", open_comments: 2, closed_comments: 5, days_in_stage: 3 }]);
    if (path === "/workflow/pending")
      return json([
        { ...documentRow("d1", "Instrument Datasheet", stages.review), project: "Habshan Upgrade", days_in_stage: 4, allowed_actions: offered.review[role] ?? [] },
        { ...documentRow("d2", "Cable Schedule", stages.editing), project: "Jubail Tank Farm", days_in_stage: 1, allowed_actions: offered.editing[role] ?? [] },
        { ...documentRow("d3", "Loop Drawings", { ...stages.editing, assigned_to_id: null, assigned_to: null, due_at: null }), project: "Habshan Upgrade", days_in_stage: 9, needs_holder: true, allowed_actions: ["reassign"] },
      ]);
    return json([]);
  });
  return calls;
}

const header = (page: Page) => page.locator(".admin-head-actions");
/** Everything that is not the person's own next step is in the menu. */
const menu = async (page: Page, action: string) => {
  await header(page).getByRole("button", { name: "More for this document" }).click();
  await header(page).getByRole("button", { name: action }).click();
};

test("the Editor sends for review to the default Reviewer or another one", async ({ page }) => {
  const calls = await mockApi(page, "editor", "editing");
  await page.goto("/documents/d1");
  await expect(header(page).getByRole("button", { name: "Recall" })).toHaveCount(0);
  await header(page).getByRole("button", { name: "Send for review" }).click();
  const dialog = page.getByRole("dialog", { name: "Send for review" });
  await expect(dialog.getByLabel("Reviewer", { exact: true })).toHaveValue("u-rv");
  await expect(dialog.getByLabel("Reviewer", { exact: true }).locator("option")).toHaveText(["Choose a person", "Mia Chen (Reviewer)", "Lena Ortiz (Reviewer)"]);
  await dialog.getByLabel("Reviewer", { exact: true }).selectOption("u-rv2");
  await dialog.getByLabel("Note for the Reviewer").fill("Ready for you");
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent for review. It is now with Lena Ortiz.")).toBeVisible();
  expect(calls.find((call) => call.path === "/documents/d1/workflow/send_for_review")?.body).toEqual({ to_user_id: "u-rv2", reason: "Ready for you" });
  await expect(header(page).getByRole("button", { name: "Send for review" })).toHaveCount(0);
});

test("the Reviewer forwards or returns; the sender can recall before it is opened", async ({ page }) => {
  await mockApi(page, "reviewer", "review");
  await page.goto("/documents/d1");
  await expect(header(page).getByRole("button", { name: "Forward for approval" })).toBeVisible();
  await expect(header(page).getByRole("button", { name: "Return to Editor" })).toBeVisible();
  await expect(header(page).getByRole("button", { name: "Approve" })).toHaveCount(0);
});

test("the Editor who sent it may recall it while unopened", async ({ page }) => {
  const calls = await mockApi(page, "editor", "review");
  await page.goto("/documents/d1");
  await menu(page, "Recall");
  await page.getByRole("dialog").getByRole("button", { name: "Recall" }).click();
  await expect.poll(() => calls.some((call) => call.path === "/documents/d1/workflow/recall")).toBe(true);
});

test("the Approver must give a reason to reject and chooses where it goes", async ({ page }) => {
  const calls = await mockApi(page, "approver", "approval");
  await page.goto("/documents/d1");
  await header(page).getByRole("button", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this document" });
  await expect(dialog.getByRole("button", { name: "Reject" })).toBeDisabled();
  await dialog.getByLabel("Send it back to").selectOption("reviewer");
  await dialog.getByLabel("Reason for the rejection").fill("Section 2 is missing the loop list.");
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByText(/^Rejected\./)).toBeVisible();
  expect(calls.find((call) => call.path === "/documents/d1/workflow/reject")?.body).toEqual({
    to_user_id: undefined, reason: "Section 2 is missing the loop list.", to: "reviewer",
  });
});

test("after approval the Editor finalizes", async ({ page }) => {
  const calls = await mockApi(page, "editor", "approved");
  await page.goto("/documents/d1");
  await header(page).getByRole("button", { name: "Finalize" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Finalize" }).click();
  await expect.poll(() => calls.some((call) => call.path === "/documents/d1/workflow/finalize")).toBe(true);
});

test("an Admin can reassign, remind and close with a reason", async ({ page }) => {
  const calls = await mockApi(page, "admin", "review");
  await page.goto("/documents/d1");
  await menu(page, "Reassign");
  const reassign = page.getByRole("dialog", { name: "Reassign the Reviewer" });
  await expect(reassign.getByLabel("Reviewer", { exact: true }).locator("option")).toHaveText(["Choose a person", "Lena Ortiz (Reviewer)"]);
  await reassign.getByRole("button", { name: "Cancel" }).click();
  await menu(page, "Close workflow");
  await page.getByLabel("Reason for closing").fill("Customer cancelled this document.");
  await page.getByRole("dialog").getByRole("button", { name: "Close workflow" }).click();
  await expect(page.getByText("This document will not be completed.")).toBeVisible();
  expect(calls.find((call) => call.path === "/documents/d1/workflow/close")?.body).toMatchObject({ reason: "Customer cancelled this document." });
});

test("the history tab lists each step with its reason", async ({ page }) => {
  await mockApi(page, "editor", "review");
  await page.goto("/documents/d1");
  await page.getByRole("tab", { name: "History" }).click();
  const history = page.getByRole("list", { name: "Workflow history" });
  await expect(history.getByRole("listitem").first()).toContainText("Sent for review · Editing → Review · Rev A");
  await expect(history.getByRole("listitem").first()).toContainText("Ravi Kumar → Mia Chen");
  await expect(history).toContainText("Ready");
});

test("the Reviewer comments on a section with a severity and a mention", async ({ page }) => {
  const calls = await mockApi(page, "reviewer", "review");
  await page.goto("/documents/d1");
  await expect(page.getByRole("button", { name: "Open 1" })).toBeVisible();
  await page.getByLabel("New comment").fill("Tag numbers do not match the P&ID.");
  await page.getByLabel("Severity").selectOption("minor");
  await page.getByLabel("Section", { exact: true }).selectOption("s1");
  await page.getByLabel("Mention someone").selectOption("u-ed");
  await expect(page.getByRole("button", { name: "Remove mention of Ravi Kumar" })).toBeVisible();
  await page.getByRole("button", { name: "Add comment" }).click();
  const thread = page.getByRole("listitem").filter({ hasText: "Tag numbers do not match" }).first();
  await expect(thread.getByRole("button", { name: "1 Hardware" })).toBeVisible();
  await expect(thread).toContainText("@Ravi Kumar");
  expect(calls.find((call) => call.method === "POST" && call.path === "/documents/d1/comments")?.body).toEqual({
    body: "Tag numbers do not match the P&ID.", severity: "minor", section_id: "s1", mention_ids: ["u-ed"],
  });
  await page.getByRole("button", { name: "Open 2" }).click();
  await expect(page.getByRole("list", { name: "Comment threads" }).locator(":scope > li")).toHaveCount(2);
});

test("the Editor replies, marks addressed, and deletes their own reply", async ({ page }) => {
  const calls = await mockApi(page, "editor", "editing");
  await page.goto("/documents/d1");
  const thread = page.getByRole("list", { name: "Comment threads" }).locator(":scope > li").first();
  await expect(thread).toContainText("Major");
  await thread.getByRole("button", { name: "Mark addressed" }).click();
  await expect(thread).toContainText("Addressed by Ravi Kumar");
  await expect(thread.getByRole("button", { name: "Reopen" })).toBeVisible();
  await thread.getByRole("button", { name: "Delete comment by Ravi Kumar" }).click();
  await thread.getByRole("button", { name: "Delete it" }).click();
  await expect(thread).not.toContainText("Updated to three.");
  expect(calls.some((call) => call.method === "DELETE" && call.path === "/comments/c2")).toBe(true);
  await thread.getByRole("button", { name: "Reply" }).click();
  await thread.getByLabel("Reply").fill("Fixed in 2.1");
  await thread.getByRole("button", { name: "Reply" }).last().click();
  await expect(thread).toContainText("Fixed in 2.1");
  expect(calls.find((call) => call.method === "POST" && call.path === "/documents/d1/comments")?.body).toEqual({
    body: "Fixed in 2.1", parent_id: "c1", mention_ids: [],
  });
});

test("my work switches tabs and the sidebar shows the queues for the role", async ({ page }) => {
  const calls = await mockApi(page, "reviewer", "review");
  await page.goto("/my-work");
  await expect(page.getByRole("table", { name: "Assigned to me" })).toContainText("Instrument Datasheet");
  await page.getByRole("tab", { name: "Sent by me" }).click();
  await expect(page.getByRole("table", { name: "Sent by me" })).toContainText("Sent Doc");
  expect(calls.filter((call) => call.path === "/my-work").map((call) => call.query)).toEqual(["?tab=assigned", "?tab=sent"]);
  await expect(page.getByRole("link", { name: "Review queue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Approval queue" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Pending workflow" })).toHaveCount(0);
});

test("the queues show waiting time, comments and lateness", async ({ page }) => {
  await mockApi(page, "admin", "review");
  await page.goto("/queues/review");
  await expect(page.getByRole("row", { name: /Instrument Datasheet/ })).toContainText("1 day late");
  await page.goto("/queues/approval");
  await expect(page.getByRole("row", { name: /Instrument Datasheet/ })).toContainText("2 open · 5 closed");
  await page.goto("/workflow/pending");
  await page.getByRole("button", { name: "Editing 2" }).click();
  await expect(page.getByRole("table", { name: "Pending workflow" }).getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("table", { name: "Pending workflow" })).toContainText("Cable Schedule");
});

test("the history tab also lists what was recorded on the document", async ({ page }) => {
  await mockApi(page, "editor", "editing");
  await page.goto("/documents/d1");
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByRole("table", { name: "Document activity" })).toContainText("Set numbers");
  await expect(page.getByRole("table", { name: "Document activity" })).toContainText("Yokogawa number: YK-1");
});

test("only the Editor marks a comment as addressed; the Reviewer closes it", async ({ page }) => {
  await mockApi(page, "reviewer", "review");
  await page.goto("/documents/d1");
  await expect(page.getByRole("button", { name: "Close", exact: true }).and(page.locator(".cm-thread button"))).toBeVisible();
  await expect(page.getByRole("button", { name: "Mark addressed" })).toHaveCount(0);
});

test("the Editor cannot close the Reviewer's comment", async ({ page }) => {
  await mockApi(page, "editor", "editing");
  await page.goto("/documents/d1");
  await expect(page.getByRole("button", { name: "Mark addressed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Close", exact: true }).and(page.locator(".cm-thread button"))).toHaveCount(0);
});

test("the review queue sorts by project, due date and age", async ({ page }) => {
  await mockApi(page, "reviewer", "review");
  const row = (id: string, name: string, project: string, due: string, age: number) => ({ ...documentRow(id, name, { ...stages.review, due_at: due }), project, days_in_stage: age });
  await page.route("**/api/v1/queues/review", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify([
      row("d1", "First", "Zulu", "2027-01-01T00:00:00Z", 1), row("d2", "Second", "Alpha", "2027-01-09T00:00:00Z", 8), row("d3", "Third", "Mike", "2027-01-05T00:00:00Z", 4),
    ]) }));
  await page.goto("/queues/review");
  const names = page.locator("tbody .project-link");
  await expect(names).toHaveText(["First", "Third", "Second"]);
  await page.getByRole("button", { name: /^Project/ }).click();
  await expect(names).toHaveText(["Second", "Third", "First"]);
  await page.getByRole("button", { name: /^Waiting/ }).click();
  await expect(names).toHaveText(["Second", "Third", "First"]);
  await page.getByRole("button", { name: /^Waiting/ }).click();
  await expect(names).toHaveText(["First", "Third", "Second"]);
});

test("a blank field is explained in plain words", async ({ page }) => {
  await mockApi(page, "editor", "editing");
  await page.route("**/api/v1/documents/d1/comments", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ detail: [{ type: "string_too_short", loc: ["body", "body"], msg: "String should have at least 1 character", ctx: { min_length: 1 } }] }) })
      : route.fallback());
  await page.goto("/documents/d1");
  await page.getByLabel("New comment").fill("x");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText("Enter the text.")).toBeVisible();
});

test("a stuck document is reassigned from the pending list", async ({ page }) => {
  const calls = await mockApi(page, "admin", "review");
  await page.goto("/workflow/pending");
  const table = page.getByRole("table", { name: "Pending workflow" });
  await page.getByRole("button", { name: "Needs a person 1" }).click();
  await expect(table.getByRole("row", { name: /Loop Drawings/ })).toContainText("Nobody");
  await page.getByRole("button", { name: "More for Loop Drawings" }).click();
  await expect(page.getByRole("button", { name: "Remind" })).toHaveCount(0);
  await page.getByRole("button", { name: "All 3" }).click();
  await page.getByRole("button", { name: "More for Instrument Datasheet" }).click();
  await page.getByRole("button", { name: "Reassign" }).click();
  const dialog = page.getByRole("dialog", { name: "Reassign the Reviewer" });
  await dialog.getByLabel("Reviewer", { exact: true }).selectOption("u-rv2");
  await dialog.getByRole("button", { name: "Reassign" }).click();
  await expect(page.getByRole("status")).toContainText("Instrument Datasheet:");
  expect(calls.find((call) => call.path === "/documents/d1/workflow/reassign")?.body).toMatchObject({ to_user_id: "u-rv2" });
  expect(calls.filter((call) => call.path === "/workflow/pending").length).toBeGreaterThan(1);
});

test("a link from the dashboard shows one project, also when nothing waits there", async ({ page }) => {
  await mockApi(page, "admin", "review");
  const rows = page.getByRole("table", { name: "Pending workflow" }).locator("tbody tr");
  await page.goto("/workflow/pending?project=Jubail+Tank+Farm");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Cable Schedule");
  await page.goto("/workflow/pending?project=Quiet+Project");
  await expect(page.getByText("Nothing matches the search or filters.")).toBeVisible();
  await expect(page.getByText("Cable Schedule")).toHaveCount(0);
});

test("workflow lists can be searched, filtered by project and exported", async ({ page }) => {
  await mockApi(page, "project_manager", "review");
  await page.goto("/workflow/pending?stage=editing");
  await expect(page.getByRole("button", { name: "Editing 2" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: "Export to Excel" })).toHaveAttribute("href", /\/workflow\/pending\/export\?stage=editing&time_zone=/);
  await page.getByRole("button", { name: "All 3" }).click();
  const names = page.locator("tbody .project-link");
  await page.getByPlaceholder("Search documents, numbers or people").fill("mia chen");
  await expect(names).toHaveText(["Instrument Datasheet"]);
  await page.getByPlaceholder("Search documents, numbers or people").fill("");
  await page.getByLabel("Filter by project").selectOption("Jubail Tank Farm");
  await expect(names).toHaveText(["Cable Schedule"]);
});

test("the document page shows the steps and warns about open comments", async ({ page }) => {
  await mockApi(page, "reviewer", "review");
  await page.goto("/documents/d1");
  const status = page.getByRole("region", { name: "Workflow status" });
  await expect(status.locator("[aria-current=step]")).toHaveText("Review");
  await expect(status).toContainText("With Mia Chen since");
  await expect(page.getByRole("button", { name: "Comments 1" })).toHaveAttribute("aria-pressed", "true");
  await header(page).getByRole("button", { name: "Forward for approval" }).click();
  await expect(page.getByRole("dialog").getByRole("note")).toHaveText("1 comment is not closed yet.");
});

test("a Reviewer sees what changed since the last revision and can switch it off", async ({ page }) => {
  const calls = await mockApi(page, "reviewer", "review");
  await page.route("**/api/v1/documents/d1", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(detail(documentRow("d1", "Instrument Datasheet", { ...stages.review, revision: "B", revision_id: "d1-r1", allowed_actions: offered.review.reviewer }), {
      revisions: [{ id: "d1-r0", label: "A", sequence: 1, keep_highlights: false, created_at: now }, { id: "d1-r1", label: "B", sequence: 2, keep_highlights: false, created_at: now }],
    })) }));
  await page.goto("/documents/d1");
  const changes = page.getByRole("button", { name: "Changes since Rev A" });
  await expect(changes).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => calls.filter((call) => call.path === "/documents/d1/preview").at(-1)?.query).toBe("?revision_id=d1-r1&changes=true");
  await changes.click();
  await expect.poll(() => calls.filter((call) => call.path === "/documents/d1/preview").at(-1)?.query).toBe("?revision_id=d1-r1");
  // The revision before is one choice away, and nobody can act on it there.
  await page.getByLabel("Revision").selectOption("d1-r0");
  await expect(page).toHaveURL(/revision=d1-r0/);
  await expect(page.getByText("Rev A is kept as it was.")).toBeVisible();
});

test("a comment's section opens beside it, and a new comment starts there", async ({ page }) => {
  await mockApi(page, "reviewer", "review");
  await page.route("**/api/v1/sections/s1/editor", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ config: { document: { title: "Hardware.docx", key: "s1-0" }, editorConfig: { mode: "view" } }, document_server_url: "/onlyoffice", editing: false, lock_expires_at: null }) }));
  await page.goto("/documents/d1");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "1 Hardware", exact: true }).click();
  await expect(page.getByText("ONLYOFFICE view: Hardware.docx")).toBeVisible();
  await expect(page.getByLabel("Section", { exact: true })).toHaveValue("s1");
  await page.getByLabel("Only on this section").check();
  await expect(page.getByText("No comments on this section yet.")).toBeVisible();
});
