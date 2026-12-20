import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import type { Session } from "../packages/transit/src";

test.use({ trace: "off", screenshot: "off", video: "off" });

async function session(page: Page): Promise<Session> {
  const response = await page.request.get("/api/session");
  expect(response.status()).toBe(200);
  return response.json();
}

// Keep password values out of Playwright's fill step titles and error logs.
async function enterPassword(field: Locator, password: string) {
  await expect(field).toBeEditable();
  await field.evaluate((input: HTMLInputElement, value) => {
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, password);
}

test("rider preferences persist across browsers and account changes revoke sessions", async ({
  page,
  browser,
  baseURL,
}) => {
  const username = `rider-${randomUUID().slice(0, 16)}`;
  const password = randomUUID();
  const replacement = randomUUID();
  const preferences = { mode: "tempo", homeStop: "lagankhel" };
  const rider = { authenticated: true, user: { username, role: "user", preferences } };
  const anonymous = { authenticated: false, user: null };

  async function authenticate(client: Page, secret: string, signup = false) {
    await client.goto("/login");
    if (signup) await client.getByRole("button", { name: "Sign up" }).click();
    await client.getByLabel("Username", { exact: true }).fill(username);
    await enterPassword(client.getByLabel("Password", { exact: true }), secret);
    await client
      .getByRole("button", { name: signup ? "Create account" : "Sign in", exact: true })
      .click();
    await client.waitForURL("/");
  }

  await authenticate(page, password, true);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Operator access required" })).toBeVisible();
  await page.getByRole("link", { name: "Manage account" }).click();
  await expect(page).toHaveURL("/account");
  await expect(page.getByRole("heading", { name: username })).toBeVisible();
  await page.getByLabel("Default vehicle type").selectOption(preferences.mode);
  await expect(page.getByRole("status")).toHaveText("Preferences saved.");
  await page.getByLabel("Home stop").selectOption(preferences.homeStop);
  await expect(page.getByLabel("Home stop")).toBeEnabled();
  expect(await session(page)).toMatchObject(rider);

  const other = await browser.newContext({ baseURL });
  try {
    const second = await other.newPage();
    expect(await session(second)).toMatchObject(anonymous);
    await authenticate(second, password);
    const board = second.getByRole("complementary");
    await expect(board.getByRole("heading", { name: "Lagankhel", exact: true })).toBeVisible();
    await expect(board.getByRole("button", { name: "Tempo", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await board.getByRole("button", { name: "Save", exact: true }).click();
    await second.getByRole("button", { name: /Search stops, routes or vehicles/ }).click();
    const search = second.getByRole("dialog");
    await search.getByRole("searchbox").fill("Ratna Park");
    await search
      .getByRole("button", { name: /Ratna Park/ })
      .first()
      .click();
    await expect
      .poll(async () => (await session(second)).user?.preferences)
      .toMatchObject({
        saved: ["stop:lagankhel"],
        recent: ["ratna-park"],
      });
    await page.goto("/saved");
    await expect(
      page.getByRole("complementary").getByRole("button", { name: /Lagankhel/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Search stops, routes or vehicles/ }).click();
    await expect(page.getByRole("heading", { name: "Recent stops" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/account");
    await second.goto("/account");
    await expect(second.getByLabel("Default vehicle type")).toHaveValue(preferences.mode);
    await expect(second.getByLabel("Home stop")).toHaveValue(preferences.homeStop);
    expect(await session(second)).toMatchObject(rider);

    await page.getByRole("button", { name: "Change password" }).click();
    const dialog = page.getByRole("dialog");
    await enterPassword(dialog.getByLabel("Current password"), password);
    await enterPassword(dialog.getByLabel("New password", { exact: true }), replacement);
    await enterPassword(dialog.getByLabel("Confirm new password"), replacement);
    await dialog.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("status")).toHaveText("Password changed.");
    expect(await session(page)).toMatchObject(rider);
    expect(await session(second)).toMatchObject(anonymous);

    await authenticate(second, replacement);
    expect(await session(second)).toMatchObject(rider);
    await page.getByRole("button", { name: "Delete account" }).click();
    await enterPassword(dialog.getByLabel("Current password"), replacement);
    await dialog.getByRole("button", { name: "Delete account" }).click();
    await page.waitForURL("/");
    expect(await session(page)).toMatchObject(anonymous);
    expect(await session(second)).toMatchObject(anonymous);
  } finally {
    await other.close();
  }
});
