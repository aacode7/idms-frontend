import { test, expect } from "@playwright/test";

const readyDocument = {
  id: "master",
  project_id: "project",
  filename: "master.docx",
  size_bytes: 3,
  role: "master",
  status: "uploaded",
  analysis_status: "completed",
  extraction_status: "completed",
  version_id: "version",
  created_at: "2026-12-08",
};
const project = {
  id: "project",
  name: "Readiness check",
  document_count: 2,
  created_at: "2026-12-08",
  updated_at: "2026-12-08",
};

for (const state of [
  { status: "upload_pending" },
  { status: "upload_failed" },
  { status: "upload_expired" },
  { analysis_status: "queued" },
  { extraction_status: "not_started" },
  { extraction_status: "retry_wait" },
  { extraction_status: "failed" },
  { extraction_status: "running" },
  { extraction_status: "running", outline_ready: false },
  { extraction_status: "failed", outline_ready: true },
  { extraction_status: "retry_wait", outline_ready: true },
]) {
  test(`merge workspace stays disabled for an incomplete document: ${JSON.stringify(state)}`, async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        json: new URL(route.request().url()).pathname.endsWith("/documents")
          ? [
              readyDocument,
              {
                ...readyDocument,
                id: "source",
                filename: "source.docx",
                role: "master_candidate",
                ...state,
              },
            ]
          : project,
      }),
    );
    await page.goto("/projects/project");
    await expect(
      page.getByRole("button", { name: /Open merge workspace/ }),
    ).toBeDisabled();
    await expect(
      page.getByRole("link", { name: /Open merge workspace/ }),
    ).toHaveCount(0);
    await expect(page.getByText(/ready to compose/i)).toHaveCount(0);
  });
}

test("starting another upload immediately disables the merge workspace", async ({
  page,
}) => {
  let finishUpload!: () => void;
  const uploadPending = new Promise<void>((resolve) => {
    finishUpload = resolve;
  });
  let uploaded = false;
  const source = {
    ...readyDocument,
    id: "source",
    filename: "source.docx",
    role: "source",
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith("/documents/uploads")
      ? {
          document_id: "source",
          version_id: "source-version",
          object_key: "source",
          upload_url: "/readiness-storage",
          expires_in_seconds: 900,
        }
      : path.endsWith("/uploads/complete")
        ? ((uploaded = true), source)
        : path.endsWith("/documents")
          ? uploaded
            ? [readyDocument, source]
            : [readyDocument]
          : project;
    await route.fulfill({ json });
  });
  await page.route("**/readiness-storage", async (route) => {
    await uploadPending;
    await route.fulfill({ status: 200, body: "" });
  });
  await page.goto("/projects/project");
  await expect(
    page.getByRole("link", { name: /Open merge workspace/ }),
  ).toBeVisible();
  try {
    await page.locator('input[type="file"]').setInputFiles({
      name: "source.docx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: Buffer.from("abc"),
    });
    await expect(
      page.getByRole("button", { name: /Open merge workspace/ }),
    ).toBeDisabled();
    await expect(
      page.getByRole("link", { name: /Open merge workspace/ }),
    ).toHaveCount(0);
  } finally {
    finishUpload();
  }
  await expect(page.locator("ul.documents").getByText("source.docx", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Open merge workspace/ }),
  ).toBeVisible();
});

test("published heading labels open the merge workspace while deep extraction finishes", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith("/documents")
        ? [
            readyDocument,
            {
              ...readyDocument,
              id: "source",
              filename: "source.docx",
              role: "master_candidate",
              extraction_status: "running",
              extraction_stage: "validating",
              outline_ready: true,
            },
          ]
        : project,
    }),
  );
  await page.goto("/projects/project");
  await expect(
    page.getByText(
      "Outline ready — deep extraction finishing in the background",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Open merge workspace/ }),
  ).toBeVisible();
});
