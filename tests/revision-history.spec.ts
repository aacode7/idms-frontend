import { expect, test } from "@playwright/test";

test("the latest version shows a formatting-only change and its embedded history", async ({
  page,
}) => {
  await page.route("**/api/v1/documents/doc/versions", async (route) => {
    await route.fulfill({
      json: [
        {
          id: "v2",
          version_number: 2,
          created_at: "2026-12-02T10:30:00Z",
          created_by: "Test editor",
          description: "Formatting update",
          parent_version_id: "v1",
          is_latest: true,
          download_url: "/download",
          comparison: {
            base_version_id: "v1",
            target_version_id: "v2",
            base_version_number: 1,
            target_version_number: 2,
            changed: true,
            diff: [],
            revision_history: {
              status: "embedded",
              created_at: "2026-12-02T10:30:00Z",
              created_by: "Test editor",
              details: [
                "Section Reference Documents: changed text formatting to bold.",
              ],
              context: { operation: "save" },
            },
          },
        },
      ],
    });
  });
  await page.goto("/documents/doc/versions");
  await page
    .getByRole("button", { name: "View changes for this version" })
    .click();
  await expect(
    page.getByRole("region", { name: "Project revision history" }),
  ).toContainText("changed text formatting to bold");
  await expect(
    page.getByText(
      "Recorded in the document’s project revision-history table.",
    ),
  ).toBeVisible();
  await expect(page.getByText("No differences.", { exact: true })).toHaveCount(
    0,
  );
});

test("an initial version without a project table exposes its recorded history", async ({
  page,
}) => {
  await page.route("**/api/v1/documents/doc/versions", async (route) => {
    await route.fulfill({
      json: [
        {
          id: "v1",
          version_number: 1,
          created_at: "2026-12-02T10:30:00Z",
          created_by: "Test editor",
          description: "Initial merge",
          parent_version_id: null,
          is_latest: true,
          download_url: "/download",
          comparison: {
            base_version_id: null,
            target_version_id: "v1",
            base_version_number: null,
            target_version_number: 1,
            changed: false,
            diff: [],
            revision_history: {
              status: "not_present",
              created_at: "2026-12-02T10:30:00Z",
              created_by: "Test editor",
              details: [
                "Initial IDMS version; no comparison baseline was supplied.",
              ],
              context: { operation: "save" },
            },
          },
        },
      ],
    });
  });
  await page.goto("/documents/doc/versions");
  await page
    .getByRole("button", { name: "View changes for this version" })
    .click();
  await expect(
    page.getByRole("region", { name: "Project revision history" }),
  ).toContainText("no comparison baseline");
  await expect(
    page.getByText(
      "No project revision-history table was found. The change history is recorded here.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Initial version → v1" }),
  ).toBeVisible();
});
