import { expect, type Page } from "@playwright/test";

export interface Account {
  name: string;
  org: string;
  email: string;
  password: string;
}

/** A unique test workspace. The password is random and never printed. */
export function newAccount(tag: string): Account {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  return {
    name: "E2E Founder",
    org: `E2E ${tag} ${id}`,
    email: `e2e-${tag}-${id}@example.test`,
    password: `E2e-${id}-${Math.random().toString(36).slice(2, 10)}`,
  };
}

/** Registers through the real sign-up form and lands on the dashboard. */
export async function registerViaUi(page: Page, account: Account) {
  await page.goto("/register");
  await page.getByLabel("Your full name").fill(account.name);
  await page.getByLabel("Agency / Workspace name").fill(account.org);
  await page.getByLabel("Work email address").fill(account.email);
  await page.getByLabel("Password").fill(account.password);
  await page.getByRole("button", { name: /Start Workspace Free/ }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByRole("heading", { name: "Operations Dashboard" })).toBeVisible();
}

/** Fails the test on uncaught page errors and on console errors other than known browser noise. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    // Expected 4xx responses the UI handles (e.g. a deliberate wrong password) and dev-only HMR noise.
    if (/Failed to load resource: the server responded with a status of 4\d\d/.test(t)) return;
    if (/\[HMR\]|webpack-hmr|Fast Refresh/.test(t)) return;
    errors.push(`console: ${t}`);
  });
  return errors;
}

/** Waits until the page has no "Loading…" placeholders left. */
export async function settled(page: Page) {
  await expect(page.getByText(/^Loading(…|\.\.\.)?/).first()).toHaveCount(0, { timeout: 30_000 }).catch(async () => {
    await expect(page.getByText(/Loading/).first()).toBeHidden({ timeout: 30_000 });
  });
}
