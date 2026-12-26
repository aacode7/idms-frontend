import { expect, test, type Page } from "@playwright/test";
import { meFor } from "./support/users";

const user = meFor("project_manager", { name: "Priya Menon" });

async function mockApi(
  page: Page,
  options: { signedIn?: boolean; projectsStatus?: number } = {},
) {
  let signedIn = options.signedIn ?? false;
  const calls: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    calls.push(`${route.request().method()} ${path}${url.search}`);
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/auth/me")
      return signedIn ? json(user) : json({ detail: "Not signed in" }, 401);
    if (path === "/auth/login") {
      // Stands in for Microsoft: straight back to `next` with a session.
      signedIn = true;
      return route.fulfill({
        status: 302,
        headers: { location: url.searchParams.get("next") ?? "/" },
      });
    }
    if (path === "/auth/logout") {
      signedIn = false;
      return route.fulfill({ status: 204 });
    }
    if (path === "/projects") {
      // A session that ended answers 401 everywhere from then on.
      if (options.projectsStatus === 401) signedIn = false;
      return json([], options.projectsStatus ?? 200);
    }
    return json([]);
  });
  return calls;
}

test("signed-out visitors sign in with Microsoft and come back", async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(page.getByLabel(/password/i)).toHaveCount(0);
  const link = page.getByRole("link", { name: "Sign in with Microsoft" });
  await expect(link).toHaveAttribute(
    "href",
    "/api/v1/auth/login?next=%2Fdashboard",
  );
  await link.click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(calls).toContain("GET /auth/login?next=%2Fdashboard");
});

test("each sign-in error code has its own message", async ({ page }) => {
  await mockApi(page);
  const messages: Record<string, RegExp> = {
    not_registered: /not set up in IDMS yet/,
    inactive: /deactivated/,
    wrong_tenant: /company Microsoft account/,
    sign_in_expired: /took too long/,
    sign_in_failed: /did not complete/,
  };
  for (const [code, message] of Object.entries(messages)) {
    await page.goto(`/login?error=${code}`);
    await expect(page.locator(".auth-error")).toHaveText(message);
  }
});

test("sign-in never sends the browser to another site", async ({ page }) => {
  await mockApi(page);
  await page.goto("/login?next=//evil.example/steal");
  await expect(
    page.getByRole("link", { name: "Sign in with Microsoft" }),
  ).toHaveAttribute("href", "/api/v1/auth/login?next=%2Fdashboard");
});

test("an expired session mid-work returns the user to sign in", async ({
  page,
}) => {
  await mockApi(page, { signedIn: true, projectsStatus: 401 });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard&reason=expired/);
  await expect(page.getByText("Your session ended")).toBeVisible();
});

test("signing out ends the session and goes to sign in", async ({ page }) => {
  const calls = await mockApi(page, { signedIn: true });
  await page.goto("/dashboard");
  await page
    .getByRole("button", { name: `Account menu for ${user.name}` })
    .click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?reason=signed-out/);
  expect(calls).toContain("POST /auth/logout");
});

test("the old password pages are gone", async ({ page }) => {
  await mockApi(page);
  for (const path of ["/forgot-password", "/reset-password"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
  }
});
