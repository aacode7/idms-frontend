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
    if (path.startsWith("/reports/")) {
      if (url.searchParams.get("format") === "pdf") return route.fulfill({ status: 503, contentType: "application/json", body: '{"detail":"no office"}' });
      const place = (id: string, document: string) => ({ document_id: id, document, yokogawa_number: `YK-${id}`, project_id: "p1", project: "Habshan Upgrade", project_number: "YME-24-101" });
      const rows = {
        "document-status": [
          { ...place("d1", "Control Narrative"), revision: "A", purchaser_number: null, scope: "DCS", status: "in_progress", stage: "review", assigned_to: "Mia Chen", editor: "Ravi Kumar", planned_submission_date: null, due_at: "2026-12-20T10:00:00Z", stage_overdue: true, open_comments: 2 },
          { ...place("d2", "Loop Diagrams"), revision: "A", purchaser_number: null, scope: "DCS", status: "finalized", stage: "finalized", assigned_to: null, editor: "Ravi Kumar", planned_submission_date: "2027-01-02", due_at: null, stage_overdue: false, open_comments: 0 },
        ],
        "revision-history": [{ ...place("d1", "Control Narrative"), revision_id: "r1", revision: "A", created_at: now, created_by: "Priya Nair", finalized_at: null, finalized_by: null, submitted_on: null, customer_return_code: null }],
        "due-date-performance": [
          { ...place("d1", "Control Narrative"), editor: "Ravi Kumar", planned_submission_date: "2026-12-20", finalized_on: null, days_late: 4, result: "overdue" },
          { ...place("d2", "Loop Diagrams"), editor: "Ravi Kumar", planned_submission_date: "2026-12-20", finalized_on: "2026-12-18", days_late: -2, result: "met" },
        ],
        "user-workload": [{ user_id: "u-ed", user: "Ravi Kumar", role: "Editor", total: 3, editing: 3, review: 0, approval: 0, approved: 0, overdue: 1, steps_taken: 7 }],
      }[path.split("/")[2]];
      return json({ title: "Report", columns: [], rows });
    }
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

test("each report has its own filters, and the files follow them", async ({ page }) => {
  const calls = await mockApi(page);
  const last = () => calls.filter((call) => call.path.startsWith("/reports/")).at(-1);
  await page.goto("/reports");
  const status = page.getByRole("table", { name: "Document status" });
  await expect(status.getByRole("row", { name: /Control Narrative/ })).toContainText("Mia Chen");
  await expect(status.getByRole("link", { name: "Control Narrative" })).toHaveAttribute("href", "/documents/d1");
  await expect(page.locator("input[type=date]")).toHaveCount(0);
  await page.getByRole("button", { name: "Finalized 1" }).click();
  await expect(status.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Export to Excel" })).toHaveAttribute("href", /\/reports\/document-status\?status=finalized&time_zone=.+&format=xlsx$/);
  await expect(page).toHaveURL(/report=document-status&status=finalized$/);

  await page.getByRole("tab", { name: "Revision history" }).click();
  await expect(page.getByText("1 revision · 0 finalized · 0 submitted")).toBeVisible();
  await page.getByLabel("Started from").fill("2026-12-01");
  await expect.poll(() => last()?.query).toContain("date_from=2026-12-01");
  expect(last()?.query).not.toContain("status=");
  await page.getByLabel("Started to").fill("2026-11-01");
  await expect(page.getByRole("alert").filter({ hasText: "The first date is after the second one." })).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByLabel("Started from")).toHaveValue("");

  await page.getByRole("tab", { name: "User workload" }).click();
  await expect(page.getByRole("row", { name: /Ravi Kumar/ })).toContainText("Editor");
  await expect(page.getByRole("columnheader", { name: "Holding now" })).toBeVisible();
});

test("the due-date report opens from a link and says when a PDF fails", async ({ page }) => {
  await mockApi(page);
  await page.goto("/reports?report=due-date-performance&result=overdue");
  await expect(page.getByRole("button", { name: "Overdue 1" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("table", { name: "Due-date performance" }).locator("tbody tr")).toHaveCount(1);
  await expect(page.getByText("100% on time (1 of 1 finalized documents with a planned date)")).toBeVisible();
  await expect(page.getByRole("row", { name: /Control Narrative/ })).toContainText("4 days late");
  await page.getByRole("button", { name: "Export to PDF" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The PDF could not be made. Try again." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export to PDF" })).toBeEnabled();
});

test("the dashboard shows the role's widgets, and each number opens its list", async ({ page }) => {
  const calls = await mockApi(page);
  const asked = () => calls.filter((call) => call.path === "/dashboard").at(-1)?.query ?? "";
  const card = (name: string) => page.getByRole("region", { name });
  await page.goto("/overview");
  await expect(page.getByRole("link", { name: /1\s*Mine overdue/ })).toHaveAttribute("href", "/my-work?tab=overdue");
  await expect(card("Documents by status").getByRole("link").first()).toHaveAttribute("href", "/reports?report=document-status&status=initiated");
  await expect(card("Due dates").getByRole("link", { name: /Overdue\s*3/ })).toHaveAttribute("href", "/reports?report=due-date-performance&result=overdue");
  await expect(card("Due dates")).toContainText("No date set");
  await expect(card("Projects by status").getByRole("link", { name: /On hold/ })).toHaveAttribute("href", "/dashboard?status=on_hold");
  await expect(card("Projects by status")).toContainText("6 · 75%");
  await expect(card("Pending by stage").getByRole("link").first()).toHaveAttribute("href", "/workflow/pending?stage=editing");
  await expect(card("Planned for the next 14 days").getByRole("link", { name: "Loop Diagrams" })).toBeVisible();
  await expect(card("Average days per stage")).toHaveCount(0);

  await page.getByLabel("Project", { exact: true }).selectOption("p1");
  await expect.poll(asked).toContain("project_id=p1");
  await expect(page).toHaveURL(/\/overview\?project_id=p1$/);
  await page.getByLabel("Period from").fill("2026-12-01");
  await expect.poll(asked).toContain("date_from=2026-12-01");
  await expect(card("Due dates").getByRole("link").first()).toHaveAttribute("href", /project_id=p1&result=met&date_from=2026-12-01$/);
  await expect(page.getByText("The period applies to due dates")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page).toHaveURL(/\/overview$/);
});

test("the profile's time zone and date format are used on every screen", async ({ page }) => {
  await mockApi(page);
  const me = { ...meFor("editor"), time_zone: "America/New_York", date_format: "DD-MM-YYYY" };
  const saved: unknown[] = [];
  await page.route("**/api/v1/auth/me", (route) => route.fulfill({ json: me }));
  await page.route("**/api/v1/me", (route) => {
    saved.push(route.request().postDataJSON());
    Object.assign(me, route.request().postDataJSON());
    return route.fulfill({ json: me });
  });
  await page.goto("/reports?report=due-date-performance");
  await expect(page.getByRole("row", { name: /Control Narrative/ })).toContainText("20-12-2026");

  await page.goto("/account");
  const save = page.getByRole("button", { name: "Save details" });
  await expect(page.getByLabel("Date format")).toHaveValue("DD-MM-YYYY");
  await expect(save).toBeDisabled();
  await page.getByLabel("Name").fill("Pat Changed");
  // Coming back to the tab reads the session again; what is being typed stays.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForResponse("**/api/v1/auth/me");
  await expect(page.getByLabel("Name")).toHaveValue("Pat Changed");
  await page.getByLabel("Date format").selectOption("YYYY-MM-DD");
  await save.click();
  await expect(page.getByText("Your details were saved.")).toBeVisible();
  expect(saved).toEqual([{ name: "Pat Changed", time_zone: "America/New_York", date_format: "YYYY-MM-DD", email_notifications: true }]);
  await page.goto("/reports?report=due-date-performance");
  await expect(page.getByRole("row", { name: /Control Narrative/ })).toContainText("2026-12-20");
});

test("my work opens the tab named in the link", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/my-work?tab=overdue");
  await expect(page.getByRole("tab", { name: "Overdue" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => calls.filter((call) => call.path === "/my-work").at(-1)?.query).toBe("?tab=overdue");
});
