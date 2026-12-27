import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";
import { detail, documentRow, members, mockOffice, now, preview, project, scopes } from "./support/v2-fixtures";

type Call = { method: string; path: string; query: string; body: unknown };

async function mockApi(page: Page, options: { role?: Parameters<typeof meFor>[0]; document?: Record<string, unknown> } = {}) {
  const calls: Call[] = [];
  let docs = [documentRow("d1", "Instrument Datasheet", { allowed_actions: ["reassign", "remind"] }), documentRow("d2", "Cable Schedule", { overdue: true, needs_numbers: true, yokogawa_number: null, purchaser_number: null })];
  const uploads: number[] = [];
  let jobPolls = 0;
  await mockOffice(page);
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
    if (path === "/projects/p1/documents/upload") return uploads.push(1) === 2 ? json({ detail: "This file is damaged." }, 422) : json(documentRow("u1", "Uploaded"), 201);
    if (path === "/template-merges") {
      const source = (id: string, name: string, template: string) => ({ version_id: id, template_id: id, source: name, template, version_label: "1" });
      const merge = (id: string, name: string, status: string, active = true) => ({
        id, name, status, is_built: true, sources: [source("v1", "GES", "FDS"), source("v2", "YMA", "Loop")],
        result: status === "saved" ? { ...source(`r-${id}`, "IDM", name), is_active: active } : null, created_by: "Admin", created_at: now, saved_at: now,
      });
      return json([merge("mg1", "Pump FDS", "saved"), merge("mg2", "Tank FDS", "saved"), merge("mg3", "Not saved", "draft"), merge("mg4", "Switched off", "saved", false)]);
    }
    if (path === "/projects/p1/documents/from-merge") return json(documentRow("g1", b.name as string, { editor: "Ravi Kumar" }), 201);
    if (path === "/projects/p1/documents/assign-editor") return json({ updated: 1 });
    if (path === "/documents/d1/workflow/remind") return json(docs[0]);
    if (/^\/documents\/d\d\/preview$/.test(path)) return json(preview(`pv${url.search}`));
    if (path === "/sections/s1/lock") return json({ expires_at: now });
    if (path === "/sections/s1/editor") return json({ ...preview("s1"), editing: true });
    if (/^\/revisions\/.+\/sections$/.test(path)) return json([{ id: "s1", level: 1, number: "1", title: "Hardware", is_front_matter: false, edit_count: 0, updated_at: now }]);
    if (path === "/projects/p1/documents/from-mappings") return json((b as unknown as unknown[]).map((_, i) => documentRow(`m${i}`, "From mapping")), 201);
    if (path === "/projects/p1/documents/import") return json({ created: 2, errors: [{ row: 4, error: "Unknown scope: Piping" }] });
    if (path === "/projects/p1/documents/planned-dates") return json({ updated: (b.document_ids as string[]).length });
    if (path === "/projects/p1/documents/revisions") return json([{ document_id: "d1", name: "Instrument Datasheet", revision_id: "d1-r0", revision: "Z", sequence: 1, is_current: false, created_at: now }]);
    if (path === "/projects/p1/members") return json(members);
    if (path === "/projects/p1/status-history" || path === "/projects/p1/section-replacements") return json([]);
    if (path === "/master-data/scopes") return json(scopes);
    if (path === "/mappings")
      return json([{ id: "m1", document_name: "Loop Diagram", customer_type_id: "ct1", customer_type: "EPC", scopes: [{ id: "s2", name: "Control System" }], is_active: true, item_count: 6, documents_using: 0 }]);
    if (path === "/documents/d2" && method === "GET") return json(detail(docs[1], { can_edit_content: true }));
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

test("the project shows its documents with the FRS columns, overdue rows and missing numbers", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1");
  const table = page.getByRole("table", { name: "Documents" });
  for (const name of ["Document Name", "Scope", "Revision", "Status", "Workflow Status", "Assigned From", "Assigned To", "Updated On", "Planned Submission Date"])
    await expect(table.getByRole("columnheader", { name, exact: true })).toBeVisible();
  const overdue = page.getByRole("row", { name: /Cable Schedule/ });
  await expect(overdue).toHaveClass(/doc-row-overdue/);
  await expect(overdue).toContainText("No document numbers");
  await expect(overdue.getByRole("link", { name: "Open Cable Schedule" })).toHaveAttribute("href", "/documents/d2");
  await expect(page.getByRole("row", { name: /Instrument Datasheet/ })).toContainText("YK-d1 / PU-d1");
  // Earlier revisions are rows of their own that open that revision.
  await page.getByLabel("Latest revisions only").uncheck();
  await expect(page.getByRole("link", { name: "Open Instrument Datasheet Rev Z" })).toHaveAttribute("href", "/documents/d1?revision=d1-r0");
  await expect(table.getByRole("row", { name: /Earlier revision/ })).toHaveCount(1);
});

test("the list is narrowed by workflow status, search and person, and exports the same", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1");
  const names = page.locator(".doc-table .projects-name");
  await page.getByRole("button", { name: "Overdue 1" }).click();
  await expect(names).toHaveText(["Cable Schedule"]);
  await page.getByRole("button", { name: "Review 0" }).click();
  await expect(page.getByText("No document matches these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await page.getByLabel("Search documents").fill("pu-d1");
  await expect(names).toHaveText(["Instrument Datasheet"]);
  await expect(page.getByRole("button", { name: "All 1" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "More for the list" }).click();
  const file = page.waitForRequest(/documents\/export/);
  await page.getByRole("button", { name: "Export to Excel" }).click();
  expect(new URL((await file).url()).searchParams.get("q")).toBe("pu-d1");
});

test("own Word files are added, and a file that fails can be tried again", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "＋ Add documents" }).click();
  const dialog = page.getByRole("dialog", { name: "Add documents" });
  const file = (name: string) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await dialog.getByLabel("Word files", { exact: true }).setInputFiles([file("Loop_List.docx"), file("notes.pdf"), file("FAT.docx")]);
  await expect(dialog.getByRole("alert")).toHaveText("Not a Word file (.docx): notes.pdf");
  const rows = dialog.getByRole("list", { name: "Files to add" }).getByRole("listitem");
  await expect(rows.first().getByLabel("Document name")).toHaveValue("Loop List");
  // The team has one Editor, so there is nothing to choose.
  await expect(rows.first().getByLabel("Editor")).toHaveValue("u-ed");
  await dialog.getByRole("button", { name: "Add 2 documents" }).click();
  await expect(rows.first()).toContainText("Added");
  await expect(rows.last()).toContainText("This file is damaged.");
  await dialog.getByRole("button", { name: "Add 1 document" }).click();
  await expect(page.getByText("2 documents were added.")).toBeVisible();
  expect(calls.filter((call) => call.path === "/projects/p1/documents/upload")).toHaveLength(3);
});

test("a file saved in Document merge is added as a document", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "＋ Add documents" }).click();
  const dialog = page.getByRole("dialog", { name: "Add documents" });
  await expect(dialog.getByText("Merge Word files")).toHaveCount(0); // merging has its own page
  await dialog.getByRole("radio", { name: /Merged file/ }).check({ force: true });
  const files = dialog.getByRole("list", { name: "Merged files" });
  // Drafts and files that are switched off are not offered.
  await expect(files.getByRole("listitem").locator("strong")).toHaveText(["Pump FDS", "Tank FDS"]);
  await expect(dialog.getByText("1 merge is still a draft.")).toBeVisible();
  await expect(files.getByRole("listitem").first()).toContainText("Merged from GES FDS 1 and YMA Loop 1");
  await expect(files.getByRole("link", { name: "View Pump FDS in a new tab" })).toHaveAttribute("href", "/admin/merges/mg1");
  await expect(dialog.getByRole("button", { name: "Add document", exact: true })).toBeDisabled();
  await files.getByRole("radio", { name: /Pump FDS/ }).check();
  await expect(dialog.getByRole("textbox", { name: "Document name" })).toHaveValue("Pump FDS");
  await files.getByRole("radio", { name: /Tank FDS/ }).check();
  await dialog.getByLabel("Planned date").fill("2027-02-01");
  await dialog.getByRole("button", { name: "Add document", exact: true }).click();
  await expect(page.getByText("Tank FDS was added and given to Ravi Kumar.")).toBeVisible();
  expect(calls.find((call) => call.path === "/projects/p1/documents/from-merge")?.body).toEqual({
    merge_id: "mg2", name: "Tank FDS", yokogawa_number: null, purchaser_number: null, scope_id: null, planned_submission_date: "2027-02-01", editor_id: "u-ed",
  });
});

test("an empty document and documents from mappings are added", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  const dialog = page.getByRole("dialog", { name: "Add documents" });
  await page.getByRole("button", { name: "＋ Add documents" }).click();
  await dialog.getByRole("radio", { name: /Empty document/ }).check({ force: true });
  await dialog.getByRole("textbox", { name: "Document name" }).fill("Loop Diagram");
  await dialog.getByLabel("Yokogawa document number").fill(" YK-7 ");
  await dialog.getByLabel("Planned date").fill("2027-02-01");
  await dialog.getByRole("button", { name: "Add document", exact: true }).click();
  await expect(page.getByText("Loop Diagram was added and given to Ravi Kumar.")).toBeVisible();
  expect(calls.find((call) => call.method === "POST" && call.path === "/projects/p1/documents")?.body).toEqual({
    name: "Loop Diagram", yokogawa_number: "YK-7", purchaser_number: null, scope_id: null, planned_submission_date: "2027-02-01", editor_id: "u-ed",
  });
  await page.getByRole("button", { name: "＋ Add documents" }).click();
  await dialog.getByRole("radio", { name: /From a mapping/ }).check({ force: true });
  await dialog.getByRole("checkbox", { name: "Loop Diagram" }).check();
  await dialog.getByLabel("Purchaser document number for Loop Diagram").fill("PU-7");
  await dialog.getByRole("button", { name: "Add 1 document" }).click();
  await expect(page.getByText("1 document was added from mappings.")).toBeVisible();
  expect(calls.find((call) => call.path === "/projects/p1/documents/from-mappings")?.body).toEqual([
    { mapping_id: "m1", yokogawa_number: null, purchaser_number: "PU-7", scope_id: "s2", planned_submission_date: null, editor_id: "u-ed" },
  ]);
});

test("an Excel list says which rows it skipped", async ({ page }) => {
  await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "＋ Add documents" }).click();
  await page.getByRole("radio", { name: /List from Excel/ }).check({ force: true });
  await page.getByLabel("Excel file (.xlsx)").setInputFiles({ name: "docs.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("PK") });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Row 4: Unknown scope: Piping")).toBeVisible();
});

test("the chosen documents get a planned date and an Editor", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByLabel("Select all documents").check();
  await page.getByRole("button", { name: "Set planned date" }).click();
  await page.getByRole("dialog").getByLabel("Planned submission date").fill("2027-03-01");
  await page.getByRole("button", { name: "Set date" }).click();
  await expect(page.getByText("The planned submission date of 2 documents was set.")).toBeVisible();
  expect(calls.find((call) => call.path === "/projects/p1/documents/planned-dates")?.body).toEqual({
    document_ids: ["d1", "d2"], planned_submission_date: "2027-03-01",
  });
  await page.getByLabel("Select Cable Schedule").check();
  await page.getByRole("button", { name: "Assign Editor", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Editor").selectOption("u-ed");
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.getByText("The Editor of 1 document was set.")).toBeVisible();
  expect(calls.find((call) => call.path === "/projects/p1/documents/assign-editor")?.body).toEqual({ editor_id: "u-ed", document_ids: ["d2"] });
});

test("the row menu offers what the server allows", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/projects/p1");
  await page.getByRole("button", { name: "More for Cable Schedule" }).click();
  await expect(page.getByRole("button", { name: "Remind" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "More for Instrument Datasheet" }).click();
  await page.getByRole("button", { name: "Remind" }).click();
  await page.getByRole("button", { name: "Send reminder" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Instrument Datasheet:" })).toBeVisible();
  expect(calls.some((call) => call.path === "/documents/d1/workflow/remind")).toBe(true);
});

test("someone who cannot add documents sees who does", async ({ page }) => {
  await mockApi(page, { role: "editor" });
  await page.route("**/api/v1/projects/p1/documents", (route) => route.fulfill({ contentType: "application/json", body: "[]" }));
  await page.goto("/projects/p1");
  await expect(page.getByText("The Project Manager adds the documents.")).toBeVisible();
  await expect(page.getByRole("button", { name: "＋ Add documents" })).toHaveCount(0);
});

test("the Editor works without the numbers, which only the Project Manager gives", async ({ page }) => {
  await mockApi(page, { role: "editor" });
  await page.goto("/documents/d2");
  await expect(page.getByText("No document numbers")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /document numbers/i })).toHaveCount(0);
  await page.getByRole("button", { name: "Edit document" }).click();
  await expect(page.getByRole("button", { name: "Done editing" })).toBeVisible();
});

test("the Project Manager gives the document numbers and sees a duplicate", async ({ page }) => {
  const calls = await mockApi(page); // has every right on the document list, as the Project Manager does
  await page.goto("/documents/d2");
  await page.getByRole("button", { name: "Add document numbers" }).click();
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
  // The text behind the window was filled without the numbers, so it is asked for again.
  await expect.poll(() => calls.filter((call) => call.path === "/documents/d2/preview").length).toBe(2);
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
