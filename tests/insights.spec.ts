import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { now } from "./support/v2-fixtures";

type Call = { method: string; path: string; query: string };

async function mockApi(page: Page, role: Parameters<typeof meFor>[0] = "admin") {
  const calls: Call[] = [];
  let unread = 2;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    calls.push({ method, path, query: url.search });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    if (path === "/auth/me") return json(meFor(role));
    if (path === "/notifications/unread-count") return json({ unread });
    if (path === "/notifications")
      return json([
        { id: "n1", event: "assigned", message: "Control Narrative was sent to you for review.", project_id: "p1", project: "Habshan Upgrade", document_id: "d1", document: "Control Narrative", actor: "Ravi Kumar", created_at: now, read_at: null },
        { id: "n2", event: "mention", message: "Mia Chen mentioned you on FAT Procedure.", project_id: "p1", project: "Habshan Upgrade", document_id: "d2", document: "FAT Procedure", actor: "Mia Chen", created_at: now, read_at: null },
      ]);
    if (path === "/notifications/read-all") {
      unread = 0;
      return route.fulfill({ status: 204 });
    }
    if (path === "/notifications/n1/read") return route.fulfill({ status: 204 });
    if (path === "/search")
      return json({
        projects: [{ id: "p1", name: "Habshan Upgrade", project_number: "YME-24-101", status: "active", archived: false }],
        documents: [{ id: "d1", name: "Habshan Control Narrative", project_id: "p1", project: "Habshan Upgrade", yokogawa_number: "YME-CTL-003", purchaser_number: "ADN-3", revision: "A", status: "in_progress" }],
      });
    if (path === "/projects") return json([{ id: "p1", name: "Habshan Upgrade" }, { id: "p2", name: "Ruwais Expansion" }]);
    if (path === "/master-data/customer-types") return json([{ id: "ct1", name: "EPC", is_active: true }]);
    if (path === "/audit/options") return json({ actions: ["edit", "send_for_review"], people: [{ id: "u1", name: "Temporary Admin" }] });
    if (path === "/audit")
      return json(
        Array.from({ length: url.searchParams.get("offset") === "0" ? 100 : 3 }, (_, index) => ({
          id: index + Number(url.searchParams.get("offset")), occurred_at: now, actor_id: "u1", actor: "Temporary Admin", action: "send_for_review",
          entity_type: "document", entity_id: "d1", project_id: "p1", project: "Habshan Upgrade", document_id: "d1", document: "Control Narrative", details: { revision: "A", to: "Mia Chen", max_size_bytes: 26214400, is_active: true, user_id: "01a2b19a-d948-7773-ad0f-8528138c9d29" }, ip: null,
        })),
      );
    if (path.startsWith("/reports/"))
      return json({
        title: "Document status",
        columns: [{ key: "project", label: "Project" }, { key: "document", label: "Document" }, { key: "stage", label: "Stage" }, { key: "due_at", label: "Due" }],
        rows: [{ project: "Habshan Upgrade", document: "Control Narrative", stage: "review", due_at: "2026-12-30" }],
      });
    if (path === "/dashboard")
      return json({
        role: "admin",
        widgets: ["project_status", "document_status", "due_dates", "pending_by_stage", "my_queue", "approved_vs_rejected_by_week", "recent_activity", "planned_next_14_days"],
        project_status: [{ status: "active", count: 6, percent: 75 }, { status: "on_hold", count: 1, percent: 12.5 }, { status: "completed", count: 1, percent: 12.5 }],
        document_status: [{ status: "initiated", count: 4 }, { status: "in_progress", count: 18 }, { status: "finalized", count: 9 }],
        due_dates: { met: 7, missed: 2, overdue: 3, upcoming: 12, no_date: 7 },
        pending_by_stage: [{ stage: "editing", count: 9 }, { stage: "review", count: 5 }, { stage: "approval", count: 3 }, { stage: "approved", count: 1 }],
        my_queue: { assigned: 4, overdue: 1, due_this_week: 2 },
        approved_vs_rejected_by_week: [{ week: "2026-12-07", approved: 3, rejected: 1 }, { week: "2026-12-14", approved: 5, rejected: 0 }],
        recent_activity: [{ occurred_at: now, actor: "Mia Chen", action: "comment", entity_type: "document", document_id: "d1", document: "Control Narrative", project_id: "p1" }],
        planned_next_14_days: [{ id: "d3", name: "Loop Diagrams", project_id: "p1", planned_submission_date: "2027-01-02", stage: "editing" }],
      });
    return json([]);
  });
  return calls;
}

test("the bell shows the unread count, lists notifications and marks all read", async ({ page }) => {
  await mockApi(page);
  await page.goto("/my-work");
  const bell = page.getByRole("button", { name: "Notifications, 2 unread" });
  await expect(bell).toBeVisible();
  await bell.click();
  const panel = page.getByRole("region", { name: "Notifications" });
  await expect(panel).toContainText("Control Narrative was sent to you for review.");
  await panel.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Notifications", exact: true })).toBeVisible();
});

test("opening a notification marks it read and goes to the document", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/my-work");
  await page.getByRole("button", { name: /Notifications/ }).click();
  await page.getByRole("button", { name: /sent to you for review/ }).click();
  await expect(page).toHaveURL(/\/documents\/d1$/);
  expect(calls.some((call) => call.method === "POST" && call.path === "/notifications/n1/read")).toBe(true);
});

test("global search finds projects and documents", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/my-work");
  await page.getByRole("combobox", { name: "Search projects and documents" }).fill("Habshan");
  const results = page.getByRole("region", { name: "Search results" });
  await expect(results.getByRole("link", { name: /YME-24-101/ })).toHaveAttribute("href", "/projects/p1");
  await expect(results.getByRole("link", { name: /Habshan Control Narrative/ })).toHaveAttribute("href", "/documents/d1");
  expect(calls.filter((call) => call.path === "/search").at(-1)?.query).toBe("?q=Habshan&limit=8");
});

test("the audit log filters, pages and exports with the same filters", async ({ page }) => {
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const filters = `project_id=p2&actor_id=u1&action=send_for_review&date_from=2026-12-01&time_zone=${encodeURIComponent(zone)}`;
  const calls = await mockApi(page);
  await page.goto("/admin/audit");
  await expect(page.getByRole("table", { name: "Audit log" }).getByRole("row")).toHaveCount(101);
  await expect(page.getByRole("table", { name: "Audit log" })).toContainText("Revision: A · To: Mia Chen · Max size: 25 MB · Active: Yes");
  await expect(page.getByRole("table", { name: "Audit log" })).not.toContainText("01a2b19a");
  await expect(page.getByRole("link", { name: "Control Narrative" }).first()).toHaveAttribute("href", "/documents/d1");
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.getByRole("table", { name: "Audit log" }).getByRole("row")).toHaveCount(104);
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await page.getByLabel("Project", { exact: true }).selectOption("p2");
  await page.getByLabel("User", { exact: true }).selectOption({ label: "Temporary Admin" });
  await page.getByLabel("Action", { exact: true }).selectOption({ label: "Send for review" });
  await page.getByLabel("From", { exact: true }).fill("2026-12-01");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => calls.filter((call) => call.path === "/audit").at(-1)?.query).toBe(`?${filters}&limit=100&offset=0`);
  await expect(page.getByRole("link", { name: "Export to Excel" })).toHaveAttribute("href", `/api/v1/audit/export?${filters}`);
  await page.getByRole("button", { name: /^Time/ }).click();
  await expect.poll(() => calls.filter((call) => call.path === "/audit").at(-1)?.query).toContain("oldest_first=true");
  await page.getByRole("button", { name: "Clear" }).click();
  await expect.poll(() => calls.filter((call) => call.path === "/audit").at(-1)?.query).not.toContain("project_id");
});

test("reports run on screen and download as Excel or PDF", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/reports");
  await expect(page.getByRole("table", { name: "Document status" })).toContainText("Control Narrative");
  await page.getByRole("tab", { name: "User workload" }).click();
  await expect.poll(() => calls.at(-1)?.path).toBe("/reports/user-workload");
  await page.getByLabel("Status", { exact: true }).selectOption("finalized");
  await page.getByRole("button", { name: "Run report" }).click();
  await expect(page.getByRole("link", { name: "Download Excel" })).toHaveAttribute("href", "/api/v1/reports/user-workload?status=finalized&format=xlsx");
  await expect(page.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", "/api/v1/reports/user-workload?status=finalized&format=pdf");
});

test("the dashboard shows the role's widgets and links into the work lists", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/overview");
  await expect(page.getByRole("link", { name: /1\s*Mine overdue/ })).toHaveAttribute("href", "/my-work?tab=overdue");
  await expect(page.getByRole("region", { name: "Documents by status" })).toContainText("In progress");
  await expect(page.getByRole("region", { name: "Pending by stage" }).getByRole("link").first()).toHaveAttribute("href", "/workflow/pending?stage=editing");
  await expect(page.getByRole("region", { name: "Planned for the next 14 days" }).getByRole("link", { name: "Loop Diagrams" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Average days per stage" })).toHaveCount(0);
  await page.getByLabel("Project", { exact: true }).selectOption("p1");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect.poll(() => calls.filter((call) => call.path === "/dashboard").at(-1)?.query).toBe("?project_id=p1");
});

test("my work opens the tab named in the link", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/my-work?tab=overdue");
  await expect(page.getByRole("tab", { name: "Overdue" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => calls.filter((call) => call.path === "/my-work").at(-1)?.query).toBe("?tab=overdue");
});
