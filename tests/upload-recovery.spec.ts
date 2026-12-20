import { test, expect } from "@playwright/test";

test("an interrupted upload remains retryable and a retry can finalize bytes already stored", async ({
  page,
}) => {
  let intentCount = 0,
    transfers = 0,
    status = "",
    completed = 0;
  const document = () => ({
    id: "doc",
    project_id: "project",
    filename: "retry.docx",
    size_bytes: 3,
    role: "source",
    status,
    analysis_status: "not_started",
    version_id: "version",
    created_at: "2026-11-28",
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/documents/uploads")) {
      intentCount++;
      status = "upload_pending";
      await route.fulfill({
        json: {
          document_id: "doc",
          version_id: "version",
          object_key: "same-key",
          upload_url: "/recovery-storage",
          expires_in_seconds: 900,
          upload_required: intentCount === 1,
        },
      });
    } else if (path.endsWith("/uploads/failed")) {
      status = "upload_failed";
      await route.fulfill({ status: 204 });
    } else if (path.endsWith("/uploads/complete")) {
      status = "uploaded";
      completed++;
      await route.fulfill({ json: document() });
    } else if (path.endsWith("/documents")) {
      await route.fulfill({ json: status ? [document()] : [] });
    } else {
      await route.fulfill({
        json: {
          id: "project",
          name: "Recovery",
          document_count: 0,
          created_at: "2026-11-28",
          updated_at: "2026-11-28",
        },
      });
    }
  });
  await page.route("**/recovery-storage", async (route) => {
    transfers++;
    await route.abort("connectionfailed");
  });
  await page.goto("/projects/project");
  const file = {
    name: "retry.docx",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    buffer: Buffer.from("abc"),
  };
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByText(/Upload did not finish/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry upload", exact: true }),
  ).toBeVisible();
  expect(transfers).toBe(3);
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect.poll(() => completed).toBe(1);
  await expect(
    page.getByRole("button", { name: "Retry upload", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("ul.documents").getByText("retry.docx", { exact: true })).toHaveCount(1);
  expect(intentCount).toBe(2);
  expect(transfers).toBe(3);
});
