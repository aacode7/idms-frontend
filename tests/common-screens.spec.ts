import { expect, test, type Page } from "@playwright/test";

// Common screens (FRS 3.2) against a mocked API: global search, profile, dates,
// the shared list table and document numbers.

type Call = { method: string; path: string; query: URLSearchParams; body: unknown; raw: Buffer | null };
type Handler = (call: Call) => unknown;

class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {}
}

const me = {
  id: "u-me",
  name: "Asha Rao",
  email: "asha@example.test",
  role: "admin",
  permissions: ["users.manage", "projects.create", "merges.create", "audit.view"],
  email_notifications: true,
  time_zone: "UTC",
  date_format: "DD-MM-YYYY",
  signature_updated_at: null as string | null,
};

const project = {
  id: "p1",
  name: "Refinery Plant",
  description: null,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
  document_count: 3,
  my_role: null,
  permissions: ["project.read", "content.read", "content.write", "project.team.manage", "audit.read"],
};

function doc(id: string, filename: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    project_id: "p1",
    filename,
    size_bytes: 2048,
    role: "source",
    status: "uploaded",
    analysis_status: "completed",
    extraction_status: "completed",
    version_id: `v-${id}`,
    created_at: "2026-12-10T08:00:00Z",
    yokogawa_number: null as string | null,
    purchaser_number: null as string | null,
    ...overrides,
  };
}

async function mockApi(page: Page, handlers: Record<string, Handler> = {}) {
  const calls: Call[] = [];
  const defaults: Record<string, Handler> = {
    "GET /auth/me": () => me,
    "GET /auth/providers": () => ({ password: true, microsoft: { enabled: false } }),
    "GET /projects": () => [project],
    "GET /projects/p1": () => project,
    "GET /document-merges": () => [],
    "GET /workflow/queue": () => ({ items: [], total: 0, limit: 50, offset: 0 }),
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const raw = request.postDataBuffer();
    let body: unknown;
    try {
      body = raw && request.headers()["content-type"]?.includes("json") ? JSON.parse(raw.toString()) : undefined;
    } catch {
      body = undefined;
    }
    const call = { method: request.method(), path, query: url.searchParams, body, raw };
    calls.push(call);
    const handler = handlers[`${call.method} ${path}`] ?? defaults[`${call.method} ${path}`];
    if (!handler) return route.fulfill({ status: 404, json: { detail: "Not Found" } });
    const result = handler(call);
    if (result instanceof Reply) return route.fulfill({ status: result.status, json: result.body });
    if (result instanceof Buffer) return route.fulfill({ body: result, contentType: "image/png" });
    return route.fulfill({ json: result });
  });
  return calls;
}

const results = {
  query: "pump",
  projects: [{ id: "p1", name: "Pump station", description: null, document_count: 2 }],
  documents: [
    {
      id: "d1",
      project_id: "p1",
      project_name: "Refinery Plant",
      filename: "Pump datasheet.docx",
      role: "source",
      yokogawa_number: "YK-1001",
      purchaser_number: null,
      matched: "name",
    },
    {
      id: "d2",
      project_id: "p1",
      project_name: "Refinery Plant",
      filename: "Merged manual.docx",
      role: "generated",
      yokogawa_number: null,
      purchaser_number: "PO-PUMP-7",
      matched: "purchaser_number",
    },
  ],
  project_total: 1,
  document_total: 2,
};

// --- global search -------------------------------------------------------------

test("the top-bar search shows matches as you type and opens them", async ({ page }) => {
  const calls = await mockApi(page, { "GET /search": () => results });
  await page.goto("/dashboard");
  const box = page.getByRole("combobox", { name: "Search projects and documents" });
  await box.fill("p");
  await expect(page.getByRole("listbox")).toHaveCount(0); // needs 2 characters
  await box.fill("pump");
  const list = page.getByRole("listbox", { name: "Search results" });
  await expect(list.getByRole("option", { name: /Pump station/ })).toHaveAttribute("href", "/projects/p1");
  await expect(list.getByRole("option", { name: /Pump datasheet\.docx/ })).toHaveAttribute(
    "href",
    "/documents/d1/versions",
  );
  const merged = list.getByRole("option", { name: /Merged manual\.docx/ });
  await expect(merged).toHaveAttribute("href", "/documents/d2");
  await expect(merged).toContainText("Purchaser no. PO-PUMP-7");
  await expect(list.locator("mark").first()).toHaveText(/pump/i);
  expect(calls.filter((call) => call.path === "/search").at(-1)?.query.get("q")).toBe("pump");

  await box.press("ArrowDown");
  await expect(list.getByRole("option", { name: /Pump station/ })).toHaveAttribute("aria-selected", "true");
  await box.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);

  await box.focus();
  await box.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=pump$/);
});

test("the search page lists every result with document numbers", async ({ page }) => {
  await mockApi(page, {
    "GET /search": (call) =>
      call.query.get("q") === "nothing"
        ? { ...results, query: "nothing", projects: [], documents: [], project_total: 0, document_total: 0 }
        : results,
  });
  await page.goto("/search?q=pump");
  await expect(page.getByRole("heading", { name: "Search", level: 1 })).toBeVisible();
  const documents = page.getByRole("region", { name: /Documents/ });
  await expect(documents.getByRole("row", { name: /Pump datasheet/ })).toContainText("YK-1001");
  await expect(documents.getByRole("row", { name: /Merged manual/ })).toContainText("PO-PUMP-7");
  await expect(page.getByRole("region", { name: /Workspaces/ })).toContainText("Pump station");

  const field = page.getByRole("searchbox", { name: "Search projects and documents" }).last();
  await field.fill("nothing");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/q=nothing/);
  await expect(page.getByText("No workspaces or documents you can open match “nothing”.")).toBeVisible();
});

// --- profile and dates -----------------------------------------------------------

test("the Account page saves name, time zone and date format, and dates follow them", async ({ page }) => {
  let current = { ...me };
  const calls = await mockApi(page, {
    "GET /auth/me": () => current,
    "PATCH /auth/me": (call) => {
      current = { ...current, ...(call.body as object) };
      return current;
    },
  });
  await page.goto("/account");
  await expect(page.getByText("Right now:")).toContainText(/\d{2}-\d{2}-\d{4} \d{2}:\d{2}/);
  const save = page.getByRole("button", { name: "Save profile" });
  await expect(save).toBeDisabled();

  await page.getByLabel("Name", { exact: true }).fill("Asha R.");
  await page.getByLabel("Time zone").selectOption("Asia/Kolkata");
  await page.getByLabel("Date format").selectOption("YYYY-MM-DD");
  await expect(page.getByText("Right now:")).toContainText(/\d{2}-\d{2}-\d{4}/); // not saved yet
  await save.click();
  await expect(page.getByText("Your profile was saved.")).toBeVisible();
  expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({
    name: "Asha R.",
    time_zone: "Asia/Kolkata",
    date_format: "YYYY-MM-DD",
  });
  await expect(page.getByText("Right now:")).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
});

test("dates in lists use the profile's time zone and format", async ({ page }) => {
  await mockApi(page, {
    "GET /auth/me": () => ({ ...me, time_zone: "Asia/Kolkata", date_format: "DD MMM YYYY" }),
    "GET /audit": () => ({
      items: [
        {
          id: "e1",
          occurred_at: "2026-12-17T20:00:00Z", // 01:30 on the 18th in India
          actor_id: "u1",
          actor_name: "Priya PM",
          action: "project.created",
          project_id: "p1",
          document_id: null,
          version_id: null,
          target_label: "Refinery Plant",
          details: {},
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
    }),
  });
  await page.goto("/audit");
  await expect(page.getByRole("table", { name: "Audit events" })).toContainText("18 Dec 2026 01:30");
});

test("the signature image is uploaded, shown, checked and removed", async ({ page }) => {
  let current = { ...me };
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const calls = await mockApi(page, {
    "GET /auth/me": () => current,
    "PUT /auth/me/signature": () => {
      current = { ...current, signature_updated_at: "2026-12-20T10:00:00Z" };
      return current;
    },
    "DELETE /auth/me/signature": () => {
      current = { ...current, signature_updated_at: null };
      return current;
    },
    "GET /auth/me/signature": () => png,
  });
  await page.goto("/account");
  await expect(page.getByText("No signature yet")).toBeVisible();

  await page.getByLabel("Signature image").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: png });
  await expect(page.getByText("Choose a PNG or JPEG image.")).toBeVisible();

  await page.getByLabel("Signature image").setInputFiles({ name: "sign.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("Your signature was saved.")).toBeVisible();
  await expect(page.getByRole("img", { name: "Your signature" })).toBeVisible();
  const put = calls.find((call) => call.method === "PUT");
  expect(put?.raw?.equals(png)).toBe(true);

  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Your signature was removed.")).toBeVisible();
  await expect(page.getByText("No signature yet")).toBeVisible();
});

// --- the shared list table -------------------------------------------------------

const users = [
  { id: "u1", name: "Zoe Approver", email: "zoe@example.test", role: "approver", status: "active", last_login_at: "2026-12-19T09:00:00Z", created_at: "2026-12-01T00:00:00Z" },
  { id: "u2", name: "adam Editor", email: "adam@example.test", role: "editor", status: "invited", last_login_at: null, created_at: "2026-12-01T00:00:00Z" },
  { id: "u3", name: "Bea Reviewer", email: "bea@example.test", role: "reviewer", status: "active", last_login_at: "2026-12-20T09:00:00Z", created_at: "2026-12-01T00:00:00Z" },
];

const names = async (page: Page) =>
  (await page.getByRole("table", { name: "Users" }).locator("tbody tr td:first-child strong").allTextContents());

test("list tables sort, search, filter and remember the chosen columns", async ({ page }) => {
  await mockApi(page, { "GET /users": () => users });
  await page.goto("/admin/users");
  const table = page.getByRole("table", { name: "Users" });
  await expect(table).toBeVisible();
  expect(await names(page)).toEqual(["adam Editor", "Bea Reviewer", "Zoe Approver"]);

  await table.getByRole("button", { name: /Name/ }).click(); // already A-Z: now Z-A
  expect(await names(page)).toEqual(["Zoe Approver", "Bea Reviewer", "adam Editor"]);
  await expect(table.getByRole("columnheader", { name: /Name/ })).toHaveAttribute("aria-sort", "descending");

  await table.getByRole("button", { name: /Last sign-in/ }).click(); // newest first, never signed in last
  expect(await names(page)).toEqual(["Bea Reviewer", "Zoe Approver", "adam Editor"]);

  await page.getByRole("searchbox", { name: "Search users" }).fill("zoe");
  expect(await names(page)).toEqual(["Zoe Approver"]);
  await page.getByRole("searchbox", { name: "Search users" }).fill("");
  await page.getByLabel("Filter by main role").selectOption("reviewer");
  expect(await names(page)).toEqual(["Bea Reviewer"]);
  await page.getByLabel("Filter by main role").selectOption("");

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("group", { name: "Columns to show" }).getByLabel("Status").uncheck();
  await expect(table.getByRole("columnheader", { name: "Status" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("table", { name: "Users" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Users" }).getByRole("columnheader", { name: "Status" })).toHaveCount(0);
  expect(await names(page)).toEqual(["Bea Reviewer", "Zoe Approver", "adam Editor"]); // sort kept too

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("button", { name: "Reset columns and sort" }).click();
  await expect(page.getByRole("table", { name: "Users" }).getByRole("columnheader", { name: "Status" })).toBeVisible();
  expect(await names(page)).toEqual(["adam Editor", "Bea Reviewer", "Zoe Approver"]);
});

test("paged lists ask the server for the chosen sort", async ({ page }) => {
  const calls = await mockApi(page, {
    "GET /workflow/queue": () => ({
      items: [
        {
          document_id: "doc",
          project_id: "p1",
          project_name: "Refinery Plant",
          filename: "Manual.docx",
          yokogawa_number: "YK-55",
          purchaser_number: null,
          stage: "review",
          status: "in_progress",
          cycle: 1,
          assignee_name: "Bea Reviewer",
          assignee_id: "u3",
          stage_entered_at: "2026-12-15T09:00:00Z",
          days_in_stage: 2,
          updated_at: "2026-12-15T09:00:00Z",
          unresolved_comments: 0,
          closed_comments: 0,
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
    }),
  });
  await page.goto("/my-work");
  const table = page.getByRole("table", { name: "Waiting for me" });
  await expect(table).toContainText("Manual.docx");
  await expect(table.getByRole("columnheader", { name: "Yokogawa no." })).toHaveCount(0);

  await table.getByRole("button", { name: /Document/ }).click();
  await expect.poll(() => calls.filter((call) => call.path === "/workflow/queue").at(-1)?.query.get("sort")).toBe("document");
  expect(calls.filter((call) => call.path === "/workflow/queue").at(-1)?.query.get("order")).toBe("asc");

  await table.getByRole("button", { name: /Waiting/ }).click(); // longest waiting first
  await expect.poll(() => calls.filter((call) => call.path === "/workflow/queue").at(-1)?.query.get("sort")).toBe("waiting");
  expect(calls.filter((call) => call.path === "/workflow/queue").at(-1)?.query.get("order")).toBe("asc");

  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("group", { name: "Columns to show" }).getByLabel("Yokogawa no.").check();
  await expect(table).toContainText("YK-55");
});

// --- document numbers ------------------------------------------------------------

test("a project's Documents table shows and edits document numbers", async ({ page }) => {
  let documents = [
    doc("d1", "Pump datasheet.docx", { yokogawa_number: "YK-2" }),
    doc("d2", "Valve list.docx", { role: "master", yokogawa_number: "YK-1", created_at: "2026-12-11T08:00:00Z" }),
    doc("d3", "Pending.docx", { status: "upload_pending" }),
  ];
  const calls = await mockApi(page, {
    "GET /projects/p1/documents": () => documents,
    "PATCH /documents/d1": (call) => {
      const body = call.body as { yokogawa_number: string; purchaser_number: string };
      documents = documents.map((item) =>
        item.id === "d1"
          ? { ...item, yokogawa_number: body.yokogawa_number || null, purchaser_number: body.purchaser_number || null }
          : item,
      );
      return documents[0];
    },
  });
  await page.goto("/projects/p1");
  const table = page.getByRole("table", { name: "Documents" });
  await expect(table.locator("tbody tr")).toHaveCount(2); // unfinished uploads are not listed
  await expect(table.getByRole("row", { name: /Valve list/ })).toContainText("Master");

  await table.getByRole("button", { name: /Yokogawa no\./ }).click();
  await expect(table.locator("tbody tr").first()).toContainText("Valve list.docx");

  await page.getByRole("searchbox", { name: "Search this workspace's documents" }).fill("YK-2");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit numbers of Pump datasheet.docx" }).click();
  const dialog = page.getByRole("dialog", { name: "Document numbers" });
  await expect(dialog.getByLabel("Yokogawa number")).toHaveValue("YK-2");
  await dialog.getByLabel("Purchaser number").fill("PO-9");
  await dialog.getByRole("button", { name: "Save numbers" }).click();
  await expect(dialog).toHaveCount(0);
  expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ yokogawa_number: "YK-2", purchaser_number: "PO-9" });
  await expect(table.getByRole("row", { name: /Pump datasheet/ })).toContainText("PO-9");
});

test("readers see document numbers without the edit button", async ({ page }) => {
  await mockApi(page, {
    "GET /auth/me": () => ({ ...me, role: "reviewer", permissions: [] }),
    "GET /projects/p1": () => ({ ...project, my_role: "reviewer", permissions: ["project.read", "content.read"] }),
    "GET /projects/p1/documents": () => [doc("d1", "Pump datasheet.docx", { purchaser_number: "PO-1" })],
  });
  await page.goto("/projects/p1");
  const table = page.getByRole("table", { name: "Documents" });
  await expect(table).toContainText("PO-1");
  await expect(page.getByRole("button", { name: /Edit numbers/ })).toHaveCount(0);
});
