import { expect, type Locator, test } from "@playwright/test";

// Intersection alone misses a sticky header covering the focused control.
async function readable(target: Locator) {
  await expect
    .poll(() =>
      target.evaluate((element) => {
        const { left, width, top, bottom } = element.getBoundingClientRect();
        return [top + 3, bottom - 3].every((y) =>
          element.contains(document.elementFromPoint(left + width / 2, y)),
        );
      }),
    )
    .toBe(true);
}

async function center(row: Locator) {
  await row.evaluate((node) => node.scrollIntoView({ block: "center" }));
  await readable(row);
}

const top = (panel: Locator) => panel.evaluate((el) => Math.round(el.scrollTop));

test("Back and Forward restore the selected route, its stops and the expanded sheet", async ({
  page,
  hasTouch,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/routes");
  const panel = page.locator(".panel-body");
  const sheet = page.locator(".sheet-handle");
  const routes = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: "Routes" });
  await sheet.click();
  await expect(sheet).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: /^B1 .*on GPS/ }).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page
    .locator(".panel")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const low = panel.locator(".list-row").nth(34);
  await center(low);
  const routeTop = await top(panel);
  expect(routeTop).toBeGreaterThan(1000);
  if (hasTouch) await low.tap();
  else await low.click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(low).toBeFocused();
  await readable(low);
  await expect(sheet).toHaveAttribute("aria-expanded", "true");
  await expect.poll(async () => Math.abs((await top(panel)) - routeTop)).toBeLessThan(3);
  await page.goForward();
  await expect(page.locator(".line-title")).toBeVisible();
  await expect(sheet).toHaveAttribute("aria-expanded", "false");
  await page.goBack();
  await expect(low).toBeFocused();
  await readable(low);
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Shift+Tab");
    await readable(panel.locator(".list-row:focus"));
  }
  await routes.click();
  await expect.poll(() => top(panel)).toBe(0);
  await expect(panel.locator("h1")).toBeFocused();
  await panel.locator(".list-row").first().click();
  await sheet.click();
  const end = panel.locator(".timeline-row").last();
  await center(end);
  if (hasTouch) await end.tap();
  else await end.click();
  await expect(page.locator(".stop-head")).toBeVisible();
  await panel.getByRole("button", { name: "Back to B1", exact: true }).click();
  await expect(end).toBeFocused();
  await readable(end);
  await expect(sheet).toHaveAttribute("aria-expanded", "true");
  await page.locator(".panel-context").getByRole("button", { name: /Top/ }).click();
  await expect.poll(() => top(panel)).toBe(0);
});

test("return from service information to the same part of a long list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/routes");
  await page.locator(".sheet-handle").click();
  const panel = page.locator(".panel-body");
  await page
    .locator(".panel")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await expect(panel.locator(".gps-count").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const row = panel.locator(".list-row").nth(32);
  await center(row);
  const before = await top(panel);
  await page.locator(".feed-status").click();
  await page.getByRole("dialog").getByRole("link", { name: "Offline map" }).click();
  await expect(page).toHaveTitle("Offline routes and map · Aayo");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(panel).toBeFocused();
  await expect.poll(async () => Math.abs((await top(panel)) - before)).toBeLessThan(3);
  await readable(row);
});

test("a late GPS refresh restores the board after a guide unless the rider moves on", async ({
  page,
}) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 640 });
  const { version: networkVersion } = await (await page.request.get("/api/network")).json();
  let blocked: Promise<void> | undefined;
  await page.route("**/api/live", async (route) => {
    await blocked;
    await route.fulfill({ json: { vehicles: [], time: Date.now(), networkVersion } });
  });
  await page.goto("/?stop=koteshwor");
  const panel = page.locator(".panel-body");
  const row = panel.locator(".untimed").nth(9);
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const moved of [false, true]) {
    await center(row);
    const before = await top(panel);
    await page.locator(".feed-status").click();
    await page.getByRole("dialog").getByRole("link", { name: "Fares & discounts" }).click();
    await expect(page.getByRole("table")).toBeVisible();
    await page.clock.fastForward(6500);
    const gate = Promise.withResolvers<void>();
    blocked = gate.promise;
    const search = page.locator(".search-trigger");
    try {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(panel.locator(".skeleton")).toBeVisible();
      if (moved) await search.focus();
    } finally {
      gate.resolve();
    }
    await expect(row).toBeVisible();
    if (moved) {
      await expect(search).toBeFocused();
      await expect(row).not.toBeInViewport();
    } else {
      await readable(row);
      await expect.poll(async () => Math.abs((await top(panel)) - before)).toBeLessThan(3);
    }
  }
});

test("undo a removed trip in place and return to the same saved journey", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/plan?from=ratna-park&to=dhulikhel");
  const panel = page.locator(".panel-body");
  await panel.getByRole("button", { name: "Save trip on device" }).click();
  await page.getByRole("button", { name: "Saved", exact: true }).click();
  const link = panel.getByRole("link", { name: "Ratna Park → Dhulikhel" });
  const remove = panel.getByRole("button", { name: "Remove Ratna Park to Dhulikhel" });
  const undo = panel.getByRole("button", { name: "Undo" });
  await remove.press("Enter");
  await expect(link).toHaveCount(0);
  await expect(undo).toBeFocused();
  await readable(undo);
  expect(await page.evaluate(() => localStorage.getItem("aayo:journeys"))).toBe("");
  await undo.press("Enter");
  await expect(remove).toBeFocused();
  await link.click();
  await expect(panel.locator(".trip-meta")).toBeVisible();
  await page.goBack();
  await expect(link).toBeFocused();
  await readable(link);
  await page.reload();
  await expect(link).toBeVisible();
});

test("return through a vehicle list and a reversed route without losing the filter", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/routes");
  const panel = page.locator(".panel-body");
  const bus = panel.getByRole("button", { name: "Bus", exact: true });
  await bus.click();
  const line = panel.locator('[data-item="line:B15"]');
  await center(line);
  await line.click();
  await panel.getByRole("button", { name: "Reverse direction" }).click();
  await panel.getByRole("button", { name: /^Vehicles/ }).click();
  const unit = panel.locator(".list-row").last();
  await center(unit);
  const id = await unit.getAttribute("data-item");
  await unit.click();
  await expect(panel.locator(".vehicle-card")).toBeVisible();
  await page.goBack();
  await expect(panel.getByRole("button", { name: /^Vehicles/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(panel.locator(`[data-item="${id}"]`)).toBeFocused();
  await page.goBack();
  await expect(panel.getByRole("button", { name: "Stops", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goForward();
  await expect(panel.locator(`[data-item="${id}"]`)).toBeFocused();
  await page.locator(".panel-context").getByRole("button", { name: "Back to Routes" }).click();
  await expect(line).toBeFocused();
  await expect(bus).toHaveAttribute("aria-pressed", "true");
  await readable(line);
});

test("landscape trip comparison reveals the new result and returns to the option", async ({
  page,
}) => {
  await page.setViewportSize({ width: 640, height: 320 });
  const { version: networkVersion } = await (await page.request.get("/api/network")).json();
  await page.route("**/api/live", (r) =>
    r.fulfill({ json: { vehicles: [], time: Date.now(), networkVersion } }),
  );
  await page.goto("/plan?from=kirtipur&to=bhaktapur");
  const panel = page.locator(".panel-body");
  const options = panel.locator(".plan-options button");
  await expect(options).toHaveCount(2);
  const initial = options.first();
  const next = options.last();
  await page.evaluate(() => document.fonts.ready);
  await center(initial);
  await next.press("Enter");
  await expect(next).toHaveAttribute("aria-pressed", "true");
  await readable(next);
  await readable(panel.locator(".trip-meta h2"));
  await page.goBack();
  await expect(initial).toHaveAttribute("aria-pressed", "true");
  await expect(next).toBeFocused();
  await readable(next);
  await page.goForward();
  await expect(next).toHaveAttribute("aria-pressed", "true");
  await readable(panel.locator(".trip-meta h2"));
});

test("landscape pin search keeps the map and nearby stops in reach together", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto("/plan");
  await page.getByRole("button", { name: "Pin your starting point" }).click();
  const dialog = page.getByRole("dialog");
  const results = dialog.locator(".pin-results");
  await results.locator(".pin-choice").last().scrollIntoViewIfNeeded();
  expect(await top(results)).toBeGreaterThan(0);
  const find = dialog.getByRole("searchbox");
  await find.fill("New Baneshwor");
  await find.press("Enter");
  const target = dialog.locator(".pin-target");
  await expect(target).toBeFocused();
  const choice = dialog.getByRole("button", { name: "New Baneshwor At the pin" });
  await expect.poll(() => top(results)).toBe(0);
  await readable(choice);
  await expect(target).toBeInViewport({ ratio: 0.98 });
  await choice.click();
  await expect(page.locator(".plan-fields")).toContainText("New Baneshwor");
});

test("browser traversal leaves an open search, pin picker or boarding guide with its page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/routes");
  const panel = page.locator(".panel-body");
  const row = panel.locator(".list-row").nth(30);
  await expect(row).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await center(row);
  const original = await top(panel);
  for (const trigger of ["Where to?", "Pin your starting point", "Where to board"]) {
    const tab = trigger === "Where to board" ? "Map" : "Plan trip";
    await page.getByRole("navigation").getByRole("button", { name: tab, exact: true }).click();
    await panel.getByRole("button", { name: trigger, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL("/routes");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => Math.abs((await top(panel)) - original)).toBeLessThan(3);
    await expect(panel).toBeFocused();
    await readable(row);
    await page.goForward();
    await expect(panel.locator("h1")).toHaveText(tab === "Map" ? "Ratna Park" : "Plan a trip");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goBack();
    await readable(row);
  }
});

test("Back restores a later batch of All stops and retapping Plan trip keeps both endpoints", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/plan?from=koteshwor");
  const panel = page.locator(".panel-body");
  const tab = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("button", { name: "Plan trip" });
  await tab.click();
  const all = panel.getByRole("button", { name: "All stops" });
  await all.click();
  await panel.getByRole("button", { name: /^Show more stops/ }).scrollIntoViewIfNeeded();
  const late = panel.locator(".plan-stops .list-row").nth(50);
  await center(late);
  const stop = await late.locator("strong").innerText();
  await late.press("Enter");
  await expect(panel.locator(".plan-fields")).toContainText(stop);
  await page.goBack();
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(late).toBeFocused();
  await readable(late);
  await page.goForward();
  await expect(panel.locator(".trip-meta")).toBeVisible();
  const address = page.url();
  await panel.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await tab.click();
  await expect.poll(() => top(panel)).toBe(0);
  await expect(page).toHaveURL(address);
  await expect(panel.locator(".plan-fields")).toContainText(stop);
  await expect(panel.locator(".plan-fields")).toContainText("Koteshwor");
});

test("jump between search result groups and choose a route by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto("/");
  await page.locator(".search-trigger").click();
  const search = page.getByRole("dialog");
  const input = search.getByRole("searchbox");
  await input.fill("Ra");
  const shortcuts = search.getByRole("group", { name: "Jump to results" });
  await shortcuts.getByRole("button", { name: /^Routes/ }).click();
  await search.getByRole("button", { name: "Clear search" }).press("Enter");
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(shortcuts).toHaveCount(0);
  await expect(search.locator(".modal-scroll")).toHaveJSProperty("scrollTop", 0);
  await expect(search.getByRole("button", { name: "Close" })).toHaveText("Close");
  await input.fill("Ra");
  for (const name of ["Routes", "Stops", "Routes"]) {
    await shortcuts.getByRole("button", { name: new RegExp(`^${name} \\d+`) }).click();
    const heading = search.getByRole("heading", { name, exact: true });
    await expect(heading).toBeFocused();
    await readable(heading);
  }
  await page.keyboard.press("Tab");
  await readable(search.locator(".list-row:focus"));
  await page.keyboard.press("Enter");
  await expect(page.locator(".line-title")).toBeVisible();
});

test("jump through fares in both languages and return directly to the trip", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const url = "/plan?from=ratna-park&to=dhulikhel";
  await page.goto(url);
  await page.getByRole("link", { name: "Fare rules & discounts" }).click();
  await expect(page).toHaveTitle("Fares and discounts · Aayo");
  for (const [i, id] of ["prices", "discounts", "night", "rights"].entries()) {
    if (i === 2) await page.getByRole("button", { name: "नेपालीमा हेर्नुहोस्" }).click();
    await page.locator(".fare-index button").nth(i).click();
    await expect(page.locator(`#${id}`)).toBeFocused();
    await readable(page.locator(`#${id}`));
    await page.locator(".fare-top").click();
    await readable(page.locator("#fare-title"));
  }
  await expect(page).toHaveTitle("भाडादर र छुट · Aayo");
  await page.goBack();
  await expect(page).toHaveURL(url);
  await expect(page.locator(".trip-meta")).toBeFocused();
});

test("sender keyboard actions reveal errors without starting GPS", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto("/tracker");
  const code = page.getByLabel("Pairing code");
  await readable(code);
  await readable(page.getByRole("button", { name: "Pair device" }));
  await code.fill("१२३");
  await code.press("Enter");
  const status = page.getByRole("status");
  await expect(status).toHaveText("Enter all 10 digits of the code.");
  await readable(status);
  await expect(code).toBeFocused();
  await readable(code);
  await page.setViewportSize({ width: 568, height: 320 });
  await page.getByRole("button", { name: "Use a device token" }).click();
  const id = page.getByLabel("Device ID");
  await expect(id).toBeFocused();
  await readable(page.locator("label").filter({ has: id }));
  await id.press("Enter");
  const token = page.getByLabel("Device token");
  await expect(token).toBeFocused();
  await token.press("Enter");
  await expect(status).toContainText("Enter the device ID");
  await readable(status);
  await expect(id).toBeFocused();
  await expect(id).toHaveAttribute("aria-invalid", "true");
  await readable(id);
  await id.fill("practice");
  await expect(id).toHaveAttribute("aria-invalid", "false");
  await token.press("Enter");
  await expect(status).toHaveText("Enter the 43-character device token.");
  await expect(token).toBeFocused();
  await expect(token).toHaveAttribute("aria-invalid", "true");
  await readable(token);
  await readable(status);
  await page.getByRole("button", { name: "Use a pairing code" }).click();
  await expect(code).toBeFocused();
  await expect(code).toHaveValue("");
  await expect(status).toHaveText("GPS is off");
});
