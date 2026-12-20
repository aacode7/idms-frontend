import { expect, test, type Page, type Route } from "@playwright/test";

const user = {
  id: "user-1",
  email: "pm@example.test",
  name: "Priya Menon",
  role: "project_manager",
  permissions: ["projects.create", "merges.create", "audit.view"],
};

type Options = {
  /** Status for GET /auth/me before sign-in. */
  me?: 200 | 401 | 404;
  onLogin?: (route: Route) => Promise<void>;
  projectsStatus?: number;
};

async function mockApi(page: Page, options: Options = {}) {
  let signedIn = options.me === 200;
  const calls: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, "");
    calls.push(`${route.request().method()} ${path}`);
    const json = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/auth/me") {
      if (options.me === 404) return json({ detail: "Not Found" }, 404);
      return signedIn ? json(user) : json({ detail: "Not signed in" }, 401);
    }
    if (path === "/auth/providers") {
      if (options.me === 404) return json({ detail: "Not Found" }, 404);
      return json({ password: true, microsoft: { enabled: false } });
    }
    if (path === "/auth/login") {
      if (options.onLogin) return options.onLogin(route);
      signedIn = true;
      return json(user);
    }
    if (path === "/auth/logout") {
      signedIn = false;
      return route.fulfill({ status: 204 });
    }
    if (path === "/projects") {
      return json([], options.projectsStatus ?? 200);
    }
    if (path === "/document-merges") return json([]);
    return json([]);
  });
  return calls;
}

test("signed-out visitors are sent to sign in and returned afterwards", async ({
  page,
}) => {
  await mockApi(page, { me: 401 });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Work email").fill(user.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Priya")).toBeVisible();
});

test("a wrong password shows a clear message and clears the field", async ({
  page,
}) => {
  await mockApi(page, {
    me: 401,
    onLogin: (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          detail: { code: "invalid_credentials", message: "Invalid." },
        }),
      }),
  });
  await page.goto("/login");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Work email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".auth-error")).toContainText(
    "That email and password don't match",
  );
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
});

test("a locked account explains what to do", async ({ page }) => {
  await mockApi(page, {
    me: 401,
    onLogin: (route) =>
      route.fulfill({
        status: 423,
        contentType: "application/json",
        body: JSON.stringify({ detail: { code: "account_locked" } }),
      }),
  });
  await page.goto("/login");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Work email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("whatever-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator(".auth-error")).toContainText("locked");
});

test("sign-in never redirects to another site", async ({ page }) => {
  await mockApi(page, { me: 401 });
  await page.goto("/login?next=//evil.example/steal");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Work email").fill(user.email);
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct horse battery");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1|localhost/);
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("an expired session mid-work returns the user to sign in", async ({
  page,
}) => {
  await mockApi(page, { me: 200, projectsStatus: 401 });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard&reason=expired/);
  await expect(page.getByText("Your session ended")).toBeVisible();
});

test("signing out ends the session", async ({ page }) => {
  const calls = await mockApi(page, { me: 200 });
  await page.goto("/dashboard");
  await page
    .getByRole("button", { name: `Account menu for ${user.name}` })
    .click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login\?reason=signed-out/);
  expect(calls).toContain("POST /auth/logout");
  await expect(page.getByText("You have signed out.")).toBeVisible();
});

test("without sign-in on the server the workspace works as before", async ({
  page,
}) => {
  await mockApi(page, { me: 404 });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(
    page.getByRole("button", { name: "Create project" }),
  ).toBeVisible();
});

test("reset links are checked and the password rule is enforced", async ({
  page,
}) => {
  await mockApi(page, { me: 401 });
  await page.route("**/api/v1/auth/password-tokens/inspect", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        purpose: "reset",
        email: user.email,
        name: user.name,
      }),
    }),
  );
  let saved: unknown = null;
  await page.route("**/api/v1/auth/reset-password", async (route) => {
    saved = route.request().postDataJSON();
    await route.fulfill({ status: 204 });
  });
  await page.goto("/reset-password?token=one-time-token");
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel("New password", { exact: true }).fill("short");
  await page.getByLabel("Confirm new password").fill("short");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.locator(".auth-error")).toContainText("at least 12");
  await page
    .getByLabel("New password", { exact: true })
    .fill("a long new passphrase");
  await page.getByLabel("Confirm new password").fill("a long new passphrase");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/login\?reason=password-set/);
  expect(saved).toEqual({
    token: "one-time-token",
    password: "a long new passphrase",
  });
});
