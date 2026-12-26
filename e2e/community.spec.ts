import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const queue = "/api/admin/contributions";

async function check(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const findings = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(findings.violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)])).toEqual([]);
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll("main,.account-page,.community,fieldset,article")]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    ),
  ).toEqual([]);
}

test("an anonymous rider contributes in Nepali; only an operator can review, export or dismiss", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/contribute");
  await expect(page.getByRole("heading", { name: "Suggest a route update" })).toBeVisible();
  await button(page, "Send suggestion").click();
  await expect(page.getByLabel("From", { exact: true })).toBeFocused();
  await expect(page.getByRole("alert")).toBeInViewport();
  await button(page, "Frequency").click();
  const service = `परीक्षण ${randomUUID().slice(0, 8)}`;
  await page.getByLabel("Route name, number or endpoints").fill(service);
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  const minutes = page.getByLabel("दुई सवारीबीचको समय (मिनेट)");
  await minutes.fill("०");
  await button(page, "सुझाव पठाउनुहोस्").click();
  await expect(page.getByRole("alert")).toContainText("३६०");
  await minutes.fill("१५");
  await check(page);
  await button(page, "सुझाव पठाउनुहोस्").click();
  await expect(page.getByRole("heading", { name: "सुझाव प्राप्त भयो" })).toBeVisible();
  expect((await page.request.get(queue)).status()).toBe(401);
  expect((await page.request.get(`${queue}/export`)).status()).toBe(401);
  const login = await page.request.post("/api/session", {
    headers: { Origin: new URL(baseURL as string).origin },
    data: { username: "admin", password: "" },
  });
  expect(login.ok()).toBe(true);
  await page.goto("/contributions");
  const entry = page.getByRole("article").filter({ hasText: service });
  await expect(entry.getByText("15", { exact: true })).toBeVisible();
  await check(page);
  await entry.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(page.getByText("Marked as reviewed.")).toBeInViewport();
  await button(page, "Reviewed").click();
  await expect(entry).toBeVisible();
  const link = page.getByRole("link", { name: "Export all reviewed (JSON)" });
  await expect(link).toHaveAttribute("href", `${queue}/export`);
  const file = await page.request.get(`${queue}/export`);
  expect((await file.json()).reviewed).toContainEqual(
    expect.objectContaining({
      proposal: { kind: "frequency", intervalMinutes: 15, route: service },
    }),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await entry.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText("Suggestion dismissed.")).toBeVisible();
  expect(await (await page.request.get(`${queue}/export`)).text()).not.toContain(service);
  expect(await (await page.request.get("/api/network")).text()).not.toContain(service);
});

test("reviewers can return one page at a time and switch queues from the start", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/session", (route) =>
    route.fulfill({
      json: {
        authenticated: true,
        demoLogin: true,
        user: {
          username: "admin",
          role: "admin",
          preferenceRevision: "1",
          preferences: { language: "en", saved: [], recent: [], homeStop: null, mode: "all" },
        },
      },
    }),
  );
  await page.route("**/api/admin/contributions?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const first = Number(query.get("after")) + 1;
    const items = Array.from({ length: 4 }, (_, i) => ({
      id: first + i,
      submittedAt: Date.now(),
      proposal: {
        kind: "stop",
        stop: `${query.get("status")} stop ${first + i}`,
        location: "North side",
      },
    }));
    return route.fulfill({ json: { items, next: first < 9 ? first + 3 : null } });
  });
  await page.goto("/contributions");
  for (const [action, n] of [
    ["Next page", 2],
    ["Next page", 3],
    ["Previous page", 2],
    ["Reviewed", 1],
  ] as const) {
    await button(page, action).click();
    const label = page.getByText(`Page ${n}`, { exact: true });
    const state = action === "Reviewed" ? "reviewed" : "pending";
    await expect(page.getByRole("article").first()).toContainText(`${state} stop ${4 * n - 3}`);
    await expect(label).toBeInViewport();
    await expect(page.locator(".community [aria-live=polite]")).toBeFocused();
    await expect(page.getByRole("article").first()).toBeInViewport();
  }
});

test("a failed submission keeps the draft, and only the chosen fields are sent", async ({
  page,
}) => {
  await page.goto("/contribute");
  await page.getByLabel("From", { exact: true }).fill("Ratna Park");
  await page.getByLabel("To", { exact: true }).fill("Banepa");
  await button(page, "Route change").click();
  await expect(page.getByLabel("What changed?")).toBeVisible();
  await button(page, "Stop or bay").click();
  await page.getByLabel("Stop or area name").fill("New Baneshwor");
  const location = page.getByLabel("Where to board");
  await location.fill("East bay");
  await page.route("**/api/contributions", (route) => route.fulfill({ status: 429 }));
  await button(page, "Send suggestion").click();
  await expect(page.getByRole("alert")).toContainText("try again later");
  await expect(location).toHaveValue("East bay");
  await page.route("**/api/contributions", (route) =>
    route.fulfill({ status: 202, json: { received: true } }),
  );
  const request = page.waitForRequest("**/api/contributions");
  await button(page, "Send suggestion").click();
  expect((await request).postDataJSON()).toEqual({
    kind: "stop",
    stop: "New Baneshwor",
    location: "East bay",
  });
  await expect(page.getByRole("heading", { name: "Suggestion received" })).toBeFocused();
  await button(page, "Send another suggestion").click();
  await expect(location).toHaveValue("");
});
