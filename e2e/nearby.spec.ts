import { expect, type Locator, type Page, test } from "@playwright/test";

const button = (scope: Locator | Page, name: string) =>
  scope.getByRole("button", { name, exact: true });

test("compare eastern stops and their direct rides before choosing a distant origin", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 85.515, latitude: 27.744, accuracy: 10 });
  const sent: string[] = [];
  page.on("request", (r) => {
    if (/85\.515|27\.744/.test(r.url() + r.postData())) sent.push(r.method());
  });
  await page.goto("/plan?to=suryabinayak");
  const panel = page.getByRole("complementary");
  await button(panel, "Find my nearest stop").click();
  const nearby = page.getByRole("dialog", { name: "Nearby stops" });
  await expect(nearby).toContainText("Going to Suryabinayak");
  await expect(nearby).toContainText("Straight-line distances");
  await expect(nearby.locator(".list-row")).toHaveCount(3);
  await expect(nearby.locator(".list-row").first()).toContainText("Pauwa");
  await expect(nearby.locator(".list-row").first()).toContainText("No direct ride");
  const direct = nearby.getByRole("button", { name: /^Nagarkot .*Direct S6/ });
  await expect(direct).toContainText("2.9 km");
  await expect(page).toHaveURL("/plan?to=suryabinayak");
  await direct.click();
  await expect(page).toHaveURL("/plan?from=nagarkot&to=suryabinayak");
  await expect(panel.getByRole("region", { name: "S6 · Suryabinayak" })).toBeVisible();
  await button(panel, "Where to board · S6 · Nagarkot").click();
  await expect(page.getByRole("dialog")).toContainText(/Next: Telkot/);
  expect(sent).toEqual([]);
});

test("a rider close to a stop can compare alternatives without sharing location again", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 85.32264, latitude: 27.66708, accuracy: 20 });
  await page.goto("/");
  await button(page, "Nearest stop").click();
  await expect(page).toHaveURL("/?stop=lagankhel");
  await context.clearPermissions();
  const compare = page.getByRole("button", { name: /0 m .*Compare nearby stops/ });
  await compare.press("Enter");
  const nearby = page.getByRole("dialog", { name: "Nearby stops" });
  await expect(nearby.locator(".list-row").first()).toContainText("Lagankhel");
  await button(nearby, "Close").press("Escape");
  await expect(compare).toBeFocused();
  await compare.click();
  await nearby.getByRole("button", { name: /^Patan .*174 m/ }).click();
  await expect(page).toHaveURL("/?stop=patan");
  await expect(page.getByText("174 m", { exact: true })).toBeVisible();
  await button(page.getByRole("complementary"), "Where to?").click();
  await expect(page.locator(".walk-summary")).toContainText("Walk to Patan · 182 m · ~3 min");
  await page.locator(".walking-leg summary").click();
  await expect(page.getByRole("img", { name: "Walk to Patan" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/?stop=patan");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Patan", exact: true })).toBeVisible();
  await expect(page.getByText("174 m", { exact: true })).toHaveCount(0);
});

test("a pending location lookup cannot replace a manual starting pin", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (done) => {
      window.addEventListener("deliver", () =>
        done({
          coords: { latitude: 27.66708, longitude: 85.32264, accuracy: 5 },
        } as GeolocationPosition),
      );
    };
  });
  await page.goto("/plan");
  const panel = page.getByRole("complementary");
  await button(panel, "Find my nearest stop").click();
  await expect(page.getByRole("status")).toContainText("Getting your location");
  await button(panel, "Pin your starting point").click();
  await page.evaluate(() => window.dispatchEvent(new Event("deliver")));
  await button(page.getByRole("dialog"), "Close").click();
  await expect(page).toHaveURL("/plan");
  await expect(button(panel, "Starting stop")).toBeVisible();
});

test("asking again for the nearest stop uses the new position immediately", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 85.33553, latitude: 27.68822, accuracy: 20 });
  await page.goto("/");
  const locate = button(page, "Nearest stop");
  await locate.click();
  await expect(page).toHaveURL("/?stop=new-baneshwor");
  await context.setGeolocation({ longitude: 85.515, latitude: 27.744, accuracy: 10 });
  await locate.click();
  const nearby = page.getByRole("dialog", { name: "Nearby stops" });
  await expect(nearby.locator(".list-row").first()).toContainText("Pauwa");
  await nearby.getByRole("button", { name: /^Nagarkot / }).click();
  await expect(page).toHaveURL("/?stop=nagarkot");
  await expect(page.getByText("2.9 km", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (_, fail) =>
      fail?.({ code: 1 } as GeolocationPositionError);
  });
  await locate.click();
  await expect(page.getByText(/Couldn’t get your location/)).toBeVisible();
  await expect(page).toHaveURL("/?stop=nagarkot");
  await expect(page.getByText("2.9 km", { exact: true })).toHaveCount(0);
});

test("low accuracy asks for confirmation in Nepali and the destination is never an origin", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ longitude: 85.33553, latitude: 27.68822, accuracy: 1200 });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await button(page, "नेपालीमा हेर्नुहोस्").click();
  await button(page, "नजिकको बिसौनी").click();
  const nearby = page.getByRole("dialog", { name: "नजिकका बिसौनी" });
  await expect(nearby).toContainText("1.2 किमि भित्र");
  await expect(nearby.locator(".list-row").first()).toContainText("नयाँ बानेश्वर");
  await button(nearby, "बन्द गर्नुहोस्").click();
  await expect(page).toHaveURL("/");
  await context.setGeolocation({ longitude: 85.33553, latitude: 27.68822, accuracy: 8 });
  await page.goto("/plan?to=new-baneshwor");
  await button(page.getByRole("complementary"), "मेरो नजिकको बिसौनी").click();
  await expect(nearby.locator(".list-row").first()).toContainText("Minbhawan");
  await expect(nearby.locator(".list-row")).not.toContainText(["New Baneshwor"]);
  await nearby.locator(".list-row").first().click();
  await expect(page).toHaveURL("/plan?from=minbhawan&to=new-baneshwor");
});

test("a late location result cannot replace an open stop search", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (done) => {
      window.addEventListener("deliver", () =>
        done({
          coords: { latitude: 27.66708, longitude: 85.32264, accuracy: 5 },
        } as GeolocationPosition),
      );
    };
  });
  await page.goto("/");
  await button(page, "Nearest stop").click();
  await expect(page.getByRole("status")).toContainText("Getting your location");
  await page.locator(".search-trigger").click();
  await page.getByRole("searchbox").fill("Nagarkot");
  await page.evaluate(() => window.dispatchEvent(new Event("deliver")));
  await expect(page.getByRole("searchbox")).toHaveValue("Nagarkot");
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL("/?stop=nagarkot");
});
