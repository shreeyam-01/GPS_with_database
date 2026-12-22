import { expect, type Page, test } from "@playwright/test";
import { EXPIRE_MS, type Fleet, type Session } from "../packages/transit/src";

function simulatedFleet(count: number): Fleet {
  const time = Date.now();
  const vehicles = Array.from({ length: count }, (_, i) => ({
    id: String(i + 1),
    name: `Bus ${count - i}`,
    routeId: i % 2 ? "B1" : "B2",
    revision: "1",
    simulated: true,
  }));
  const ages = [null, 0, EXPIRE_MS + 1, EXPIRE_MS];
  const devices = vehicles.map(({ id }, i) => ({
    id: `gps-${id}`,
    vehicleId: id,
    enabled: i !== 1,
    simulated: true,
    revision: "1",
    lastFix: ages[i] === null ? null : time - (ages[i] ?? i * 1000),
    offRoute: false,
  }));
  return { time, vehicles, devices, events: [] };
}

async function openFleet(page: Page) {
  let count = 15;
  // These pagination fixtures never touch the real fleet. Isolate their
  // sessions too, so repeated runs don't consume the operator login limit.
  const session: Session = {
    authenticated: true,
    demoLogin: true,
    user: {
      username: "admin",
      role: "admin",
      preferenceRevision: "1",
      preferences: { language: "en", saved: [], recent: [], homeStop: null, mode: "all" },
    },
  };
  await page.route("**/api/session", (route) => route.fulfill({ json: session }));
  await page.route("**/api/admin/fleet", (route) => route.fulfill({ json: simulatedFleet(count) }));
  await page.goto("/admin");
  await expect(page.getByText("1–12 of 15")).toBeVisible();
  return (size: number) => {
    count = size;
  };
}

test("sort the full fleet, filter both views and open only public fixes on the map", async ({
  page,
}) => {
  await openFleet(page);
  const rows = page.getByRole("listitem");
  const sort = page.getByRole("combobox", { name: "Sort by" });
  const status = page.getByRole("combobox", { name: "Feed status" });
  const next = page.getByRole("button", { name: "Next page" });
  await expect(rows.first()).toContainText("gps-1");
  for (const i of [0, 1, 2]) await expect(rows.nth(i).getByRole("link")).toHaveCount(0);
  const map = rows.nth(3).getByRole("link", { name: /Bus 12 .*rider map.*new tab/ });
  await expect(map).toHaveAttribute("href", "/routes?line=B1&vehicle=4");
  await expect(map).toHaveAttribute("target", "_blank");
  await next.click();
  await expect(rows).toHaveCount(3);
  await sort.selectOption("Name");
  await expect(rows.first()).toContainText("gps-15");
  await sort.selectOption("Route");
  await expect(rows.first()).toContainText("B1");
  await sort.selectOption("Oldest fix");
  await expect(rows.first()).toContainText("gps-3");
  await sort.selectOption("Newest fix");
  await expect(rows.first()).toContainText("gps-2");
  await next.click();
  await expect(rows.last()).toContainText("No fix");
  await status.selectOption("Stale");
  await expect(page.getByText("1–2 of 2")).toBeVisible();
  await page.getByRole("searchbox").fill("b1");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("gps-4");
  await page.getByRole("button", { name: "Devices", exact: true }).click();
  await sort.selectOption("ID");
  await next.click();
  await expect(rows.first().getByText("gps-13", { exact: true })).toBeVisible();
  await sort.selectOption("Oldest fix");
  await expect(rows.first()).toContainText("gps-3");
  await status.selectOption("Live");
  await expect(rows).toHaveCount(11);
  await expect(rows.first().getByRole("link")).toHaveAttribute(
    "href",
    "/routes?line=B2&vehicle=15",
  );
  await page.getByRole("button", { name: "Events", exact: true }).click();
  await expect(sort).toHaveCount(0);
  await expect(page.getByText("No events yet")).toBeVisible();
});

test("refresh keeps the current page and clamps it when the fleet shrinks", async ({ page }) => {
  await page.clock.install();
  const resize = await openFleet(page);
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("13–15 of 15")).toBeVisible();
  for (const [count, range] of [
    [14, "13–14 of 14"],
    [10, "1–10 of 10"],
    [15, "1–12 of 15"],
  ] as const) {
    resize(count);
    await page.clock.fastForward(10_100);
    await expect(page.getByText(range)).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(count === 14 ? 2 : Math.min(count, 12));
  }
});

test("an operator checks each direction before registering on a fixed route", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("button", { name: "Try demo operator" }).click();
  const routes = page.getByRole("button", { name: "Routes", exact: true });
  await routes.click();
  const search = page.getByRole("searchbox", { name: "Search routes" });
  await search.fill("Naya Baneshwar");
  const line = page.getByRole("button", { name: /^B1 Ratna Park .* Bhaktapur/ });
  await expect(line).toContainText("15 assigned");
  await expect(line).toContainText("15 live");
  await expect(page.getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("button", { name: /^B12 Ratna Park .* Banepa/ })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^B15 Kalanki .* Tribhuvan Airport/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^B20 Ratna Park .* Panauti/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^B21 Ratna Park .* Dhulikhel/ })).toBeVisible();
  await page.getByLabel("Vehicle type").selectOption("tempo");
  await expect(page.getByText("No matches")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await search.fill("नयाँ बानेश्वर");
  await line.click();
  const details = page.getByRole("dialog", { name: "Route B1" });
  await expect(details.getByRole("img")).toBeVisible();
  await expect(details.getByRole("heading", { name: "Towards Bhaktapur" })).toBeVisible();
  await expect(details.getByRole("listitem").first()).toContainText("Ratna Park");
  await details.getByRole("button", { name: "Reverse stop order" }).click();
  await expect(details.getByRole("listitem").first()).toContainText("Bhaktapur");
  await details.getByRole("button", { name: "Vehicles (15)" }).click();
  await expect(page.getByText("1–12 of 15")).toBeVisible();
  await expect(page.getByText(/Route B1 only/)).toBeVisible();
  await expect(page.locator(".aa-route")).toHaveCount(12);
  for (const item of await page.locator(".aa-route").allTextContents())
    expect(item).toContain("B1 ·");
  await page.getByRole("button", { name: "Show all routes" }).click();
  await expect(page.getByText("1–12 of 600")).toBeVisible();
  await routes.click();
  await page.getByLabel("Vehicle type").selectOption("micro");
  await page.getByRole("button", { name: /^M1 Ratna Park/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Add vehicle" }).click();
  const editor = page.getByRole("dialog", { name: "Add vehicle" });
  const fixed = editor.getByRole("combobox", { name: "Route", exact: true });
  await expect(fixed).toHaveValue("M1");
  await expect(editor.getByLabel("Vehicle type")).toHaveValue("micro");
  await expect(editor.getByRole("img")).toBeVisible();
  await editor.getByLabel("Vehicle type").selectOption("tempo");
  await expect(fixed).toHaveValue("");
  await expect(fixed.locator("option")).toHaveCount(3);
  await fixed.selectOption("T1");
  await expect(editor).toContainText("Lagankhel");
  await editor.getByRole("button", { name: "Cancel" }).click();
});
