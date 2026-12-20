import { expect, test, type Page } from "@playwright/test";

const project = (
  id: string,
  name: string,
  created_at: string,
  document_count: number,
  description: string | null = null,
) => ({ id, name, description, document_count, created_at, updated_at: created_at });

const projects = [
  project("p1", "Campus expansion", "2026-12-01T10:00:00Z", 2, "North site proposal"),
  project("p2", "Bridge retrofit", "2026-12-05T10:00:00Z", 7),
  project("p3", "Airport terminal", "2026-11-20T10:00:00Z", 0),
  project("p4", "Water treatment plant", "2026-12-10T10:00:00Z", 4, "Phase 2 design basis"),
];

async function mockProjects(page: Page, list = projects) {
  let current = [...list];
  await page.route("**/api/v1/projects", (route) => route.fulfill({ json: current }));
  await page.route("**/api/v1/projects/*", (route) => {
    if (route.request().method() !== "DELETE") return route.fulfill({ status: 404, json: {} });
    const id = route.request().url().split("/").pop();
    current = current.filter((item) => item.id !== id);
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/v1/document-merges", (route) => route.fulfill({ json: [] }));
}

const names = (page: Page) => page.locator(".project-list .project-open strong");

test("View all on the dashboard opens the All workspaces page", async ({ page }) => {
  await mockProjects(page);
  await page.goto("/dashboard");
  const recent = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Recent workspaces", exact: true }),
  });
  await expect(recent.locator(".project")).toHaveCount(3);
  await recent.getByRole("link", { name: "View all 4" }).click();

  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole("heading", { name: "All workspaces", level: 1 })).toBeVisible();
  await expect(page.getByText("4 workspaces you can open")).toBeVisible();
  // Newest first by default.
  await expect(names(page)).toHaveText([
    "Water treatment plant",
    "Bridge retrofit",
    "Campus expansion",
    "Airport terminal",
  ]);
  await expect(page.getByRole("link", { name: "Campus expansion" })).toHaveAttribute("href", "/projects/p1");

  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("the dashboard shows no View all link with three or fewer workspaces", async ({ page }) => {
  await mockProjects(page, projects.slice(0, 3));
  await page.goto("/dashboard");
  await expect(page.locator(".project-list .project")).toHaveCount(3);
  await expect(page.getByRole("link", { name: /View all/ })).toHaveCount(0);
});

test("search filters by name and description, and sort reorders", async ({ page }) => {
  await mockProjects(page);
  await page.goto("/projects");
  const search = page.getByRole("searchbox", { name: "Search workspaces" });

  await search.fill("design");  // in a description only
  await expect(names(page)).toHaveText(["Water treatment plant"]);
  await expect(page.getByText("1 of 4 workspaces")).toBeVisible();

  await search.fill("nothing like this");
  await expect(page.getByText("No workspaces match “nothing like this”")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(search).toHaveValue("");
  await expect(names(page)).toHaveCount(4);

  const sort = page.getByRole("combobox", { name: "Sort" });
  await sort.selectOption("name");
  await expect(names(page)).toHaveText([
    "Airport terminal",
    "Bridge retrofit",
    "Campus expansion",
    "Water treatment plant",
  ]);
  await sort.selectOption("documents");
  await expect(names(page)).toHaveText([
    "Bridge retrofit",
    "Water treatment plant",
    "Campus expansion",
    "Airport terminal",
  ]);
});

test("a workspace can be deleted from the All workspaces page", async ({ page }) => {
  await mockProjects(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "Actions for Bridge retrofit" }).click();
  await page.getByRole("menuitem", { name: "Delete project" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete “Bridge retrofit”?" });
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("“Bridge retrofit” and all of its files were permanently deleted.")).toBeVisible();
  await expect(names(page)).toHaveCount(3);
});

test("a failed load can be retried", async ({ page }) => {
  let fail = true;
  await page.route("**/api/v1/projects", (route) =>
    fail ? route.fulfill({ status: 503, json: { detail: "down" } }) : route.fulfill({ json: projects }),
  );
  await page.goto("/projects");
  await expect(page.getByText("Workspaces could not be loaded")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(names(page)).toHaveCount(4);
});
