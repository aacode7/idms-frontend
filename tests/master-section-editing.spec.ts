import { test, expect } from "@playwright/test";

test("master selection shares source scope behavior, stays separate and never drags", async ({
  page,
}) => {
  const node = (
    key: string,
    level: number,
    start: number,
    end: number,
    parent: string | null,
  ) => ({
    node_key: key,
    title: key,
    level,
    block_index: start,
    end_block_index: end,
    parent_node_key: parent,
  });
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith("/documents")
        ? [
            {
              id: "master",
              role: "master",
              filename: "Master.docx",
              version_id: "master-v1",
            },
            {
              id: "source",
              role: "source",
              filename: "Source.docx",
              version_id: "source-v1",
            },
          ]
        : path.endsWith("/master/outline")
          ? [
              node("Chapter", 1, 0, 9, null),
              node("Child", 2, 2, 7, "Chapter"),
              node("Grandchild", 3, 4, 7, "Child"),
              node("Deep", 4, 6, 7, "Grandchild"),
              node("Sibling", 2, 8, 9, "Chapter"),
              node("Next", 1, 10, 11, null),
            ]
          : path.endsWith("/source/outline")
            ? [node("Source heading", 1, 0, 1, null)]
            : path.endsWith("/merge-preview")
              ? { warnings: [], diagnostics: [] }
              : path.endsWith("/merge-jobs")
                ? { id: "job", status: "queued" }
                : [],
    });
  });
  await page.goto("/projects/project/merge");
  const chapter = page.getByRole("checkbox", {
    name: "Edit master Chapter",
    exact: true,
  });
  await chapter.check();
  for (const name of ["Child", "Grandchild", "Deep", "Sibling"])
    await expect(
      page.getByRole("checkbox", { name: `Edit master ${name}`, exact: true }),
    ).toBeChecked();
  await page
    .getByRole("checkbox", { name: "Edit master Child", exact: true })
    .uncheck();
  await expect(
    page.getByRole("checkbox", { name: "Edit master Grandchild", exact: true }),
  ).toBeChecked();
  const editing = page.getByRole("region", {
    name: "Master section editing",
    exact: true,
  });
  await expect(editing).toContainText("4 master sections selected for editing");
  await expect(page.locator(".plan-row")).toHaveCount(0);
  expect(
    await chapter
      .locator('xpath=ancestor::div[contains(@class,"source-node")]')
      .getAttribute("draggable"),
  ).toBe("false");
  await expect(
    page.getByRole("button", { name: "Place Chapter", exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Content scope for Chapter", { exact: true })
    .selectOption("section");
  await expect(editing).toContainText("1 master section selected for editing");
  await expect(
    page.getByRole("checkbox", { name: "Edit master Deep", exact: true }),
  ).not.toBeChecked();
  await page
    .getByRole("checkbox", { name: "Edit master Deep", exact: true })
    .check();
  await expect(
    page.getByRole("button", { name: "Create editable document", exact: true }),
  ).toBeEnabled();
  const check = page.waitForRequest((r) => r.url().endsWith("/merge-preview"));
  await page
    .getByRole("button", { name: "Check compatibility", exact: true })
    .click();
  expect((await check).postDataJSON()).toMatchObject({
    operations: [],
    master_version_id: "master-v1",
    master_edit_sections: [
      { node_key: "Chapter", content: "section" },
      { node_key: "Deep", content: "section" },
    ],
  });
  await page.getByRole("button", { name: /Source.docx/ }).click();
  await page
    .getByRole("checkbox", { name: "Include Source heading", exact: true })
    .check();
  await page.locator(".master-node").filter({ hasText: "Next" }).click();
  await expect(page.locator(".plan-row")).toHaveCount(1);
  const combined = page.waitForRequest((r) =>
    r.url().endsWith("/merge-preview"),
  );
  await page
    .getByRole("button", { name: "Check compatibility", exact: true })
    .click();
  const payload = (await combined).postDataJSON();
  expect(payload.operations).toHaveLength(1);
  expect(payload.operations[0].source_node_key).toBe("Source heading");
  expect(payload.master_edit_sections).toHaveLength(2);
  await page
    .getByRole("button", { name: "Clear master selection", exact: true })
    .click();
  await expect(editing).toContainText("0 master sections");
  await expect(page.locator(".plan-row")).toHaveCount(1);
});
