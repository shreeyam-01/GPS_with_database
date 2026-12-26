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

async function openFleet(page: Page, editable = false) {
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
  await page.route("**/api/admin/fleet", (route) => {
    const fleet = simulatedFleet(count);
    if (editable) {
      for (const row of [...fleet.vehicles, ...fleet.devices]) row.simulated = false;
    }
    return route.fulfill({ json: fleet });
  });
  await page.goto("/admin");
  await expect(page.getByText("1–12 of 15")).toBeVisible();
  return (size: number) => {
    count = size;
  };
}

test("leaving a GPS confirmation returns to its exact control without changing the fleet", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openFleet(page, true);
  const writes: string[] = [];
  await page.route("**/api/admin/devices/**", (route) => {
    writes.push(route.request().method());
    return route.abort();
  });
  await page.getByRole("button", { name: "Devices", exact: true }).click();
  const edit = page.getByRole("button", { name: "Edit device gps-11", exact: true });
  await edit.press("Enter");
  const dialog = page.getByRole("dialog");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const title = dialog.getByRole("heading");
  for (const name of ["Delete device", "Rotate token", "Pair sender"]) {
    await button(name).press("Enter");
    await expect(title).toBeFocused();
    await expect(title).toHaveText(name === "Pair sender" ? "Issue a pairing code?" : `${name}?`);
    if (name === "Rotate token") await page.keyboard.press("Escape");
    else await button("Back").click();
    await expect(title).toHaveText("Edit device");
    await expect(button(name)).toBeFocused();
    await expect(button(name)).toBeInViewport({ ratio: 0.99 });
    const action = await button(name).boundingBox();
    const footer = await dialog.locator(".aa-footer").boundingBox();
    expect(action && footer && action.y + action.height <= footer.y).toBe(true);
  }
  await page.setViewportSize({ width: 640, height: 320 });
  const enabled = dialog.getByLabel("Device enabled");
  await enabled.uncheck();
  await button("Save changes").click();
  await expect(title).toHaveText("Confirm changes");
  await button("Back").click();
  await expect(enabled).not.toBeChecked();
  await expect(enabled).toBeFocused();
  await expect(enabled).toBeInViewport({ ratio: 0.99 });
  await button("Cancel").click();
  await expect(edit).toBeFocused();
  expect(writes).toEqual([]);
});

test("back from reviewing a recipient keeps the draft and reveals the username", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await openFleet(page);
  await page.route("**/api/admin/vehicles/*/suggestions", (route) =>
    route.fulfill({ json: { link: null } }),
  );
  const suggestions = page.getByRole("button", { name: "Suggestions for 11", exact: true });
  await suggestions.press("Enter");
  const dialog = page.getByRole("dialog");
  const recipient = dialog.getByLabel("Recipient username");
  await recipient.fill("test-recipient");
  await recipient.press("Enter");
  await expect(dialog.getByText("Invite @test-recipient")).toBeInViewport();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(recipient).toHaveValue("test-recipient");
  await expect(recipient).toBeFocused();
  await expect(recipient).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press("Escape");
  await expect(suggestions).toBeFocused();
});

test("fleet statistics reveal results and retain controls from the last row", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openFleet(page);
  await page.getByRole("button", { name: /^Live / }).click();
  await expect(page.getByRole("region", { name: "Devices" })).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Feed status" })).toHaveValue("Live");
  await expect(page.getByRole("listitem").first()).toBeInViewport();
  await page.getByRole("listitem").last().scrollIntoViewIfNeeded();
  const back = page.getByRole("button", { name: "Back to fleet overview" });
  await expect(back).toBeInViewport({ ratio: 0.99 });
  await back.click();
  await expect(page.getByRole("heading", { name: "Fleet overview" })).toBeFocused();
  await expect(page.locator(".aa-bar")).toBeInViewport();
  await page.getByRole("button", { name: /^Devices / }).click();
  const picker = page.getByRole("combobox", { name: "Go to page" });
  await expect(picker).toBeInViewport();
  await picker.selectOption({ label: "Page 2 of 2" });
  await expect(page.getByText("13–15 of 15")).toBeVisible();
  await expect(page.getByRole("listitem").first()).toBeInViewport();
  await page.getByRole("searchbox").fill("gps १५");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("listitem")).toContainText("gps-15");
});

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
  // A parallel device test can have its own registrations in Actual.
  await page.getByRole("button", { name: "Simulated", exact: true }).click();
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
  await page.getByRole("searchbox").fill("no-such-vehicle");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("1–12 of 15")).toBeVisible();
  await page.getByRole("button", { name: "Back to B1 in Routes" }).click();
  await expect(search).toHaveValue("नयाँ बानेश्वर");
  await expect(line).toBeFocused();
  await expect(line).toBeInViewport({ ratio: 0.99 });
  await line.press("Enter");
  await details.getByRole("button", { name: "Vehicles (15)" }).click();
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
