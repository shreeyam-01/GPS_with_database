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

test("signing up and visiting settings preserve the planned trip and selected vehicle", async ({
  page,
  baseURL,
}) => {
  const path = "/plan?from=ratna-park&to=bhaktapur&option=0";
  const password = randomUUID();
  await page.goto(path);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  const back = page.getByRole("link", { name: "Back to trip" });
  await expect(back).toHaveAttribute("href", path);
  await expect(page.getByRole("link", { name: "explore the map" })).toHaveAttribute("href", path);
  await back.click();
  await expect(page).toHaveURL(path);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Username", { exact: true }).fill(`trip-${randomUUID().slice(0, 12)}`);
  await enterPassword(page.getByLabel("Password", { exact: true }), password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(path);
  try {
    const board = page.getByRole("complementary");
    const direct = board.getByRole("region", { name: "B1 · Bhaktapur" });
    await direct
      .getByRole("button", { name: /KTM .*Departs/ })
      .first()
      .click();
    await expect(board.getByText(/Vehicle ID: demo-/)).toBeVisible();
    const selection = new URL(page.url()).searchParams;
    await page.getByRole("link", { name: "My account" }).click();
    await expect(back).toBeVisible();
    await back.click();
    await expect(board.getByText(/Vehicle ID: demo-/)).toBeVisible();
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(
      Object.fromEntries(selection),
    );
  } finally {
    const deleted = await page.request.delete("/api/account", {
      headers: { Origin: new URL(baseURL as string).origin },
      data: { password },
    });
    expect(deleted.ok()).toBe(true);
  }
});

test("signing up in Nepali keeps the language and leaves guest bookmarks on the phone", async ({
  page,
  baseURL,
}) => {
  const password = randomUUID();
  const board = page.getByRole("complementary");
  await page.goto("/?stop=nagarkot");
  await board.getByRole("button", { name: "Save", exact: true }).click();
  await expect(board.getByRole("button", { name: "Remove from saved" })).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
  await page.getByLabel("प्रयोगकर्ता नाम", { exact: true }).fill(`ne-${randomUUID().slice(0, 12)}`);
  await enterPassword(page.getByLabel("पासवर्ड", { exact: true }), password);
  await page.locator("form").getByRole("button", { name: "खाता बनाउनुहोस्" }).click();
  await page.waitForURL("/?stop=nagarkot");
  try {
    expect((await session(page)).user?.preferences).toMatchObject({
      language: "ne",
      saved: [],
      recent: [],
    });
    await expect(board.getByRole("heading", { name: "नगरकोट", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("link", { name: /मेरो खाता/ })).toBeVisible();
    await page.getByRole("navigation").getByRole("button", { name: "सुरक्षित" }).click();
    await expect(board.getByRole("button", { name: "मेरो खातामा राख्नुहोस्" })).toBeVisible();
  } finally {
    const deleted = await page.request.delete("/api/account", {
      headers: { Origin: new URL(baseURL as string).origin },
      data: { password },
    });
    expect(deleted.ok()).toBe(true);
  }
});

const riderSession: Session = {
  authenticated: true,
  demoLogin: false,
  user: {
    username: "rider",
    role: "user",
    preferenceRevision: "1",
    preferences: {
      saved: ["stop:ratna-park"],
      recent: ["patan"],
      language: "en",
      mode: "all",
      homeStop: null,
    },
  },
};

test("offline riders can switch language and search without writing to their account", async ({
  page,
  context,
}) => {
  await page.route("**/api/session", (route) => route.fulfill({ json: riderSession }));
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/preferences")) writes.push(request.method());
  });
  await page.goto("/");
  const bookmark = page.locator(".save");
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await context.setOffline(true);
  await expect(bookmark).toBeDisabled();
  await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
  await expect(page.getByRole("heading", { name: "रत्नपार्क", exact: true })).toBeVisible();
  await page.locator(".search-trigger").click();
  const search = page.getByRole("dialog");
  await expect(search.getByRole("heading", { name: "हालै हेरेका बिसौनी" })).toBeVisible();
  await expect(search.getByRole("button", { name: "हटाउनुहोस्" })).toHaveCount(0);
  await search.getByRole("searchbox").fill("Bhaktapur");
  await search.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL("/?stop=bhaktapur");
  await expect(bookmark).toBeDisabled();
  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".feed-status")).toHaveText("अफलाइन");
  await context.setOffline(false);
  await expect(bookmark).toBeEnabled();
  await expect(page.getByRole("heading", { name: "भक्तपुर", exact: true })).toBeVisible();
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("aayo:language"))).toBeNull();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Bhaktapur", exact: true })).toBeVisible();
});

test("a restored account leaves the offline reading language and guest bookmarks alone", async ({
  page,
  context,
}) => {
  let connected = false;
  await page.route("**/api/session", (route) =>
    connected ? route.fulfill({ json: riderSession }) : route.abort(),
  );
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(request.url());
  });
  await Promise.all([
    page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/session")),
    page.goto("/?stop=koteshwor"),
  ]);
  await context.setOffline(true);
  await expect(page.locator(".feed-status")).toHaveText("Offline");
  const bookmark = page.locator(".save");
  await bookmark.click();
  await expect(bookmark).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
  const heading = page.getByRole("heading", { name: "कोटेश्वर", exact: true });
  await expect(heading).toBeVisible();
  connected = true;
  await context.setOffline(false);
  await expect(page.locator(".profile-link")).toContainText("rider");
  await expect(heading).toBeVisible();
  await expect(bookmark).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("aayo:saved"))).toBe("stop:koteshwor");
  expect(await page.evaluate(() => localStorage.getItem("aayo:language"))).toBeNull();
  expect(writes).toEqual([]);
  await page.reload();
  await expect(page.getByRole("link", { name: "rider · My account" })).toBeVisible();
});

test("account edits pause offline and an open confirmation can still be cancelled", async ({
  page,
  context,
}) => {
  await page.route("**/api/session", (route) => route.fulfill({ json: riderSession }));
  await page.goto("/account");
  const clear = page.getByRole("button", { name: /Clear recent stops/ });
  await clear.click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Clear", exact: true });
  await expect(confirm).toBeEnabled();
  await context.setOffline(true);
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole("status")).toContainText("Reconnect");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(clear).toBeDisabled();
  await expect(page.getByLabel("Home stop")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Suggestion inbox" })).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByLabel("Home stop")).toBeEnabled();
  await expect(clear).toBeEnabled();
  await expect(page.getByRole("link", { name: "Suggestion inbox" })).toBeVisible();
});

test("unknown post-login destinations keep the local map link", async ({ page }) => {
  await page.goto("/login?next=%2F%2Fexample.org");
  await expect(page.getByRole("link", { name: "Map", exact: true })).toHaveAttribute("href", "/");
});

test("a guest can leave inbox sign-in for the public map", async ({ page }) => {
  await page.goto("/inbox");
  await expect(page).toHaveURL("/login?next=%2Finbox");
  await page.getByRole("link", { name: "explore the map" }).click();
  await expect(page.getByRole("heading", { name: "Ratna Park", exact: true })).toBeVisible();
  expect((await session(page)).authenticated).toBe(false);
});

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
