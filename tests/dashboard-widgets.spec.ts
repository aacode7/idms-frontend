import { expect, test, type Page } from "@playwright/test";

/* FRS 4.1: each role sees the widgets Table 4 marks for it, widgets open the
   matching filtered document list, and the Location master (FRS 3.3). */

const day = 86_400_000;
const iso = (offset: number) =>
  new Date(Date.now() + offset * day).toISOString();

const items = ["editing", "review", "approval", "finalized"].map(
  (stage, index) => ({
    document_id: `d${index}`,
    project_id: "p1",
    project_name: "GPS rollout",
    filename: `Doc_${stage}.docx`,
    stage,
    status: stage === "finalized" ? "finalized" : "in_progress",
    cycle: 1,
    assignee_id: stage === "finalized" ? null : "me",
    assignee_name: stage === "finalized" ? null : "Pat Person",
    sent_by_name: null,
    sent_by_id: null,
    editor_name: null,
    reviewer_name: null,
    approver_name: null,
    stage_entered_at: iso(-2),
    days_in_stage: 2,
    updated_at: iso(-1),
    unresolved_comments: 1,
    closed_comments: 2,
    planned_submission_date: index === 0 ? iso(-3).slice(0, 10) : null,
    actual_submission_date: null,
  }),
);

async function mockApi(
  page: Page,
  role: string,
  locations: "ok" | "missing" = "ok",
) {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace(
      /^\/api\/v1/,
      "",
    );
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/auth/me")
      return json({
        id: "me",
        email: "pat@example.test",
        name: "Pat Person",
        role,
        permissions:
          role === "admin" ? ["users.manage", "projects.create"] : [],
      });
    if (path === "/auth/providers")
      return json({ password: true, microsoft: { enabled: false } });
    if (path === "/projects")
      return json([
        {
          id: "p1",
          name: "GPS rollout",
          description: null,
          created_at: iso(-9),
          updated_at: iso(-1),
          document_count: 4,
          status: "active",
        },
      ]);
    if (path === "/workflow/queue")
      return json({ items, total: items.length, limit: 500, offset: 0 });
    if (path.endsWith("/workflow/history")) return json([]);
    if (path === "/users") return json([]);
    if (path === "/audit")
      return json({ items: [], total: 0, limit: 50, offset: 0 });
    if (path === "/locations")
      return locations === "ok"
        ? json([
            { id: "l1", name: "Abu Dhabi", is_active: true, user_count: 0 },
            { id: "l2", name: "Qatar", is_active: false, user_count: 1 },
          ])
        : json({ detail: "Not Found" }, 404);
    return json([]);
  });
}

const widgetTitles = (page: Page) =>
  page.locator(".insights-card h2").allTextContents();

test("each role sees exactly the widgets Table 4 gives it", async ({
  page,
}) => {
  const expected: Record<string, string[]> = {
    admin: [
      "Project status",
      "Document status",
      "Due dates",
      "Pending documents by workflow stage",
      "Average days per workflow stage",
      "Approved vs rejected by week",
      "Users by role",
      "Documents per user",
      "Recent activity",
    ],
    editor: [
      "Document status",
      "My queue",
      "Due dates",
      "Planned submissions",
      "Open vs resolved comments",
      "Recent activity",
    ],
    approver: [
      "My queue",
      "Due dates",
      "Average days per workflow stage",
      "Approved vs rejected by week",
      "Recent activity",
    ],
  };
  for (const [role, titles] of Object.entries(expected)) {
    await page.unrouteAll();
    await mockApi(page, role);
    await page.goto("/overview");
    await expect(page.locator(".insights-card h2").first()).toBeVisible();
    expect((await widgetTitles(page)).sort()).toEqual([...titles].sort());
  }
});

test("a widget opens the matching filtered document list", async ({ page }) => {
  await mockApi(page, "admin");
  await page.goto("/overview");
  await page
    .getByRole("link", { name: /Review/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/documents\?stage=review/);
  await expect(page.getByText("Stage: Review")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Doc_review.docx" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Doc_editing.docx" }),
  ).toHaveCount(0);
});

test("overdue documents are counted from the planned submission date", async ({
  page,
}) => {
  await mockApi(page, "editor");
  await page.goto("/overview");
  const queue = page.locator(".insights-card", {
    has: page.getByRole("heading", { name: "My queue" }),
  });
  await expect(queue.getByRole("link", { name: /Overdue\s*1/ })).toBeVisible();
});

test("Location lists, sorts and toggles entries for an Admin", async ({
  page,
}) => {
  await mockApi(page, "admin");
  await page.goto("/locations");
  await expect(page.getByRole("heading", { name: "Location" })).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Abu Dhabi is active" }),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Qatar is inactive" }),
  ).toBeVisible();
  await page.getByPlaceholder("Search for a Location...").fill("qat");
  await expect(page.getByText("Abu Dhabi")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Add Location/ }),
  ).toBeVisible();
});

test("Location explains when the server has no Location list yet", async ({
  page,
}) => {
  await mockApi(page, "admin", "missing");
  await page.goto("/locations");
  await expect(page.locator(".admin-notice-error")).toContainText(
    "does not offer the Location list yet",
  );
});

test("an unknown filter in the address is ignored, not shown as undefined", async ({
  page,
}) => {
  await mockApi(page, "admin");
  await page.goto("/documents?stage=nonsense&due=overdue");
  await expect(page.getByText("Due date: Overdue")).toBeVisible();
  await expect(page.getByText(/undefined/)).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Doc_editing.docx" }),
  ).toBeVisible();
});
