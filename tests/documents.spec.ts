import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { detail, documentRow, members, now, project, scopes } from "./support/v2-fixtures";

type Call = { method: string; path: string; query: string; body: unknown };

async function mockApi(page: Page, options: { role?: Parameters<typeof meFor>[0]; document?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  let docs = [documentRow("d1", "Instrument Datasheet"), documentRow("d2", "Cable Schedule", { overdue: true, needs_numbers: true, yokogawa_number: null, purchaser_number: null })];
  let jobPolls = 0;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = request.method();
    let body: unknown = null;
    try { body = request.postData() ? JSON.parse(request.postData()!) : null; } catch { body = "multipart"; }
    calls.push({ method, path, query: url.search, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
    const b = body as Record<string, unknown>;
    if (path === "/auth/me") return json(meFor(options.role ?? "admin"));
    if (path === "/projects/p1") return json(project);
    if (path === "/projects/p1/documents" && method === "GET") return json(docs);
    if (path === "/projects/p1/documents" && method === "POST") {
      const row = documentRow("d9", b.name as string, { editor: "Ravi Kumar" });
      docs = [...docs, row];
      return json(row, 201);
    }
    if (path === "/projects/p1/documents/from-mappings") return json((b as unknown as unknown[]).map((_, i) => documentRow(`m${i}`, "From mapping")), 201);
    if (path === "/projects/p1/documents/import") return json({ created: 2, errors: [{ row: 4, error: "Unknown scope: Piping" }] });
    if (path === "/projects/p1/documents/planned-dates") return json({ updated: (b.document_ids as string[]).length });
    if (path === "/projects/p1/documents/revisions") return json([{ document_id: "d1", name: "Instrument Datasheet", revision_id: "d1-r1", revision: "A", sequence: 1, is_current: true, created_at: now }]);
    if (path === "/projects/p1/members") return json(members);
    if (path === "/projects/p1/status-history" || path === "/projects/p1/section-replacements") return json([]);
    if (path === "/master-data/scopes") return json(scopes);
    if (path === "/mappings")
      return json([{ id: "m1", document_name: "Loop Diagram", customer_type_id: "ct1", customer_type: "EPC", scopes: [{ id: "s2", name: "Control System" }], is_active: true, item_count: 6, documents_using: 0 }]);
    if (path === "/documents/d2" && method === "GET") return json(detail(docs[1], { can_edit_content: true }));
    if (/^\/documents\/(d9|m\d)\/numbers$/.test(path)) {
      if (b.yokogawa_number === "YK-1") return json({ detail: "Another document already has this Yokogawa document number." }, 409);
      return json(documentRow(path.split("/")[2], "Loop Diagram", { editor: "Ravi Kumar", ...b }));
    }
    if (path === "/documents/d2/numbers") {
      if (b.yokogawa_number === "YK-1") return json({ detail: "Another document already has this Yokogawa document number." }, 409);
      return json({ ...docs[1], ...b, needs_numbers: false });
    }
    if (path === "/documents/d3" && method === "GET")
      return json(detail(documentRow("d3", "Control Narrative", { status: "finalized", workflow_stage: "finalized", revision: "B", revision_id: "r-b" }), {
        revisions: [
          { id: "r-a", label: "A", sequence: 1, keep_highlights: false, created_at: now },
          { id: "r-b", label: "B", sequence: 2, keep_highlights: true, created_at: now },
        ],
        ...options.document,
      }));
    if (path === "/documents/d3/compare")
      return json({ from_revision: "A", to_revision: "B", changed: true, changes: [{ action: "changed", kind: "paragraph", location: "2.1 Hardware", before: "Two cabinets", after: "Three cabinets" }], details: null, diff: ["-Two cabinets", "+Three cabinets"] });
    if (path === "/documents/d3/export-pdf") return json({ id: "j1", kind: "export_pdf", status: "queued", url: null, stuck: false, created_at: now }, 202);
    if (path === "/jobs/j1") {
      jobPolls += 1;
      return json({ id: "j1", kind: "export_pdf", status: jobPolls > 1 ? "succeeded" : "running", url: jobPolls > 1 ? "/files/out.pdf" : null, stuck: false, created_at: now });
    }
    if (path === "/documents/d3/revisions") return json(detail(documentRow("d3", "Control Narrative", { revision: "C", revision_id: "r-c" })), 201);
    if (path === "/documents/d3/submissions" && method === "GET") return json([]);
    if (path === "/documents/d3/submissions" && method === "POST")
      return json({ id: "sub1", revision_id: b.revision_id, revision: "B", submitted_on: b.submitted_on, customer_return_code: b.customer_return_code, recorded_by: "Temporary Admin", recorded_at: now }, 201);
    if (path === "/files/out.pdf") return json({});
    return json([]);
  });
  return calls;
}

test("the project shows its documents with overdue rows and missing numbers", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1");
  const overdue = page.getByRole("row", { name: /Cable Schedule/ });
  await expect(overdue).toHaveClass(/doc-row-overdue/);
  await expect(overdue).toContainText("Numbers needed");
  await expect(page.getByRole("row", { name: /Instrument Datasheet/ })).toContainText("YK-d1");
  await page.getByLabel("Latest revisions only").uncheck();
  await expect(page.getByRole("row", { name: /Instrument Datasheet/ })).toContainText("Yes");
});

test("a document is added from a mapping with its scope", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "＋ Add document" }).click();
  await page.getByLabel("Start from a mapping").selectOption("m1");
  await expect(page.getByLabel("Document name")).toHaveValue("Loop Diagram");
  await page.getByLabel("Planned submission date").fill("2027-02-01");
  // Both numbers are asked for while adding the document.
  await expect(page.getByLabel("Yokogawa document number")).toHaveAttribute("required", "");
  await page.getByLabel("Yokogawa document number").fill("YK-1");
  await page.getByLabel("Purchaser document number").fill("ADN-77");
  await page.getByRole("button", { name: "Add document", exact: true }).click();
  // A duplicate number keeps the dialog open; only the numbers are sent again.
  await expect(page.getByRole("dialog").getByText(/Loop Diagram was added, but its numbers were not saved: Another document already has/)).toBeVisible();
  await page.getByLabel("Yokogawa document number").fill("YK-2");
  await page.getByRole("button", { name: "Save numbers" }).click();
  await expect(page.getByText(/Loop Diagram was added/)).toBeVisible();
  expect(calls.filter((call) => call.method === "POST" && call.path === "/projects/p1/documents")).toHaveLength(1);
  expect(calls.filter((call) => call.path === "/documents/d9/numbers").map((call) => call.body)).toEqual([
    { yokogawa_number: "YK-1", purchaser_number: "ADN-77" },
    { yokogawa_number: "YK-2", purchaser_number: "ADN-77" },
  ]);
  expect(calls.find((call) => call.method === "POST" && call.path === "/projects/p1/documents")?.body).toEqual({
    name: "Loop Diagram", scope_id: "s2", planned_submission_date: "2027-02-01", editor_id: null, mapping_id: "m1",
  });
});

test("several documents are added from mappings at once", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "Add from mappings" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Loop Diagram" }).check();
  await page.getByLabel("Editor for Loop Diagram").selectOption("u-ed");
  await page.getByLabel("Yokogawa number for Loop Diagram").fill("YK-5");
  await page.getByLabel("Purchaser number for Loop Diagram").fill("ADN-5");
  await page.getByRole("button", { name: "Add 1 document" }).click();
  await expect(page.getByText("1 document was added from mappings.")).toBeVisible();
  expect(calls.find((call) => call.path === "/projects/p1/documents/from-mappings")?.body).toEqual([
    { mapping_id: "m1", scope_id: "s2", planned_submission_date: null, editor_id: "u-ed" },
  ]);
  expect(calls.find((call) => call.path === "/documents/m0/numbers")?.body).toEqual({ yokogawa_number: "YK-5", purchaser_number: "ADN-5" });
});

test("an Excel import lists the rows it skipped", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "Import from Excel" }).click();
  await page.getByLabel("Excel file (.xlsx)").setInputFiles({ name: "docs.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Row 4: Unknown scope: Piping")).toBeVisible();
});

test("planned dates are set for the selected documents", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByLabel("Select all documents").check();
  await page.getByRole("button", { name: "Set planned date (2)" }).click();
  await page.getByRole("dialog").getByLabel("Planned submission date").fill("2027-03-01");
  await page.getByRole("button", { name: "Set date" }).click();
  await expect(page.getByText("The planned date of 2 documents was set.")).toBeVisible();
  expect(calls.find((call) => call.path === "/projects/p1/documents/planned-dates")?.body).toEqual({
    document_ids: ["d1", "d2"], planned_submission_date: "2027-03-01",
  });
});

test("the Editor is asked for the document numbers and sees a duplicate", async ({ page }) => {
  await mockApi(page, { role: "editor" });
  await page.goto("/documents/d2");
  const dialog = page.getByRole("dialog", { name: "Document numbers" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Yokogawa document number").fill("YK-1");
  await dialog.getByLabel("Purchaser document number").fill("PU-1");
  await dialog.getByRole("button", { name: "Save numbers" }).click();
  await expect(dialog.getByRole("alert")).toContainText("already has this Yokogawa document number");
  await dialog.getByLabel("Yokogawa document number").fill("YK-200");
  await dialog.getByRole("button", { name: "Save numbers" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("YK-200 / PU-1")).toBeVisible();
});

test("revisions compare and export a PDF after polling the job", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d3");
  await page.getByRole("tab", { name: "Revisions" }).click();
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("row", { name: /2.1 Hardware/ })).toContainText("Three cabinets");
  expect(calls.find((call) => call.path === "/documents/d3/compare")?.query).toBe("?from_revision_id=r-a&to_revision_id=r-b");
  await expect(page.getByRole("link", { name: "Export Word" })).toHaveAttribute("href", "/api/v1/documents/d3/export.docx");
  const download = page.waitForRequest("**/files/out.pdf");
  await page.getByRole("button", { name: "Export PDF" }).click();
  await download;
  expect(calls.filter((call) => call.path === "/jobs/j1").length).toBeGreaterThanOrEqual(2);
});

test("the next revision can keep the highlights", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d3");
  await page.getByRole("tab", { name: "Revisions" }).click();
  await page.getByRole("button", { name: "＋ Start the next revision" }).click();
  await page.getByLabel("Keep the previous highlights").check();
  await page.getByRole("button", { name: "Start revision" }).click();
  await expect(page.getByText("Rev C").first()).toBeVisible();
  expect(calls.find((call) => call.path === "/documents/d3/revisions")?.body).toEqual({ keep_highlights: true });
});

test("a finalized revision is recorded as submitted", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/documents/d3");
  await page.getByRole("tab", { name: "Submissions" }).click();
  await page.getByLabel("Customer return code").fill("Code 1");
  await page.getByRole("button", { name: "Record submission" }).click();
  await expect(page.getByRole("row", { name: /Code 1/ })).toContainText("Rev B");
  expect(calls.find((call) => call.method === "POST" && call.path === "/documents/d3/submissions")?.body).toMatchObject({
    customer_return_code: "Code 1", revision_id: "r-b",
  });
});
