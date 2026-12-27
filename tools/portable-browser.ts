import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

// Playwright runs under Node 24. Windows hosts already have Edge installed.
const baseURL = process.argv[2];
assert.match(baseURL, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
try {
  const page = await browser.newPage({ baseURL, reducedMotion: "no-preference" });
  const errors: string[] = [];
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const panel = page.getByRole("complementary");
  const dialog = page.getByRole("dialog");
  const nepaliTime = /[०-९]{1,2}:[०-९]{2}\s+(?:पूर्वाह्न|अपराह्न)/;
  const submit = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== baseURL) errors.push("Unexpected external request");
    if (r.url().endsWith("/api/telemetry")) errors.push("Unexpected location report");
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Watch a (bus|vehicle)$/ }).click();
  const bus = page.locator(".map-bus.active");
  await bus.waitFor();
  const position = await bus.evaluate((el) => {
    const { x, y } = el.getBoundingClientRect();
    return { x, y, id: el.getAttribute("data-vehicle") };
  });
  assert(position.id);
  // The initial fix can land just before a 50-second simulated radio gap.
  // Allow the next ten-second report and rider poll, on the same vehicle.
  await page.waitForFunction(
    ({ x, y, id }) => {
      const active = document.querySelector(".map-bus.active");
      if (!active || active.getAttribute("data-vehicle") !== id) return false;
      const current = active.getBoundingClientRect();
      return Math.hypot(current.x - x, current.y - y) > 3;
    },
    position,
    { timeout: 70_000 },
  );
  // Follow the rider examples in START-HERE.txt using the embedded catalogue.
  await page.getByRole("button", { name: /Search stops/ }).click();
  const search = page.getByRole("searchbox");
  await search.fill("Naya Baneshwar");
  await search.press("Enter");
  await panel.getByRole("heading", { name: "New Baneshwor" }).waitFor();
  await button("Where to board").click();
  await dialog.getByRole("button", { name: /^B1 Towards Bhaktapur .*Shantinagar/ }).waitFor();
  await submit("Close");
  await button("Where to?").click();
  await panel.getByRole("button", { name: /^Koteshwor .*Direct/ }).click();
  await button("Swap stops").click();
  const direct = panel.getByRole("region", { name: "B12 · Ratna Park" });
  await direct
    .getByRole("button", { name: /KTM .*Departs .*Arrives/ })
    .nth(1)
    .click();
  await panel.getByText(/Get off at New Baneshwor/).waitFor();
  await button("Routes").click();
  await button("Coverage").click();
  await submit("East");
  await dialog.getByRole("button", { name: /^Nagarkot / }).click();
  await panel.getByRole("button", { name: /^S6 Suryabinayak/ }).waitFor();

  // On a phone, start with a destination and choose a departure without a route code.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/plan");
  await button("Where to?").click();
  await search.fill("Naya Baneshwar");
  await search.press("Enter");
  await button("Direct (56)").waitFor();
  await panel.getByRole("button", { name: /^Babar Mahal .*Direct/ }).click();
  await panel.getByRole("heading", { name: "5 direct routes" }).waitFor();
  const east = panel.getByRole("region", { name: "B12 · Banepa Tindobato" });
  // A bus may not yet have left Ratna Park. Check boarding without requiring a prediction.
  await east.getByRole("button", { name: "Where to board · B12 · Babar Mahal" }).click();
  await dialog.getByText(/Next: Buddhanagar/).waitFor();
  await submit("Close");
  await button("Swap stops").click();
  await button("Where to board · B12 · New Baneshwor").click();
  await dialog.getByText("Towards Ratna Park", { exact: true }).waitFor();
  await dialog.getByText(/Next: Buddhanagar/).waitFor();
  await submit("Close");
  console.log("New Baneshwor: 56 direct origins, five routes from Babar Mahal and B12 both ways.");

  // More of the return route lies before New Baneshwor. Several B12s
  // can still pick us up, so we can switch without relying on a bus due now.
  const west = panel.getByRole("region", { name: "B12 · Ratna Park" });
  await west
    .getByRole("button", { name: /KTM .*Departs .*Arrives/ })
    .nth(1)
    .click();
  await panel.getByText("Board at New Baneshwor", { exact: true }).waitFor();
  const original = new URL(page.url()).searchParams;
  assert(original.has("vehicle") && original.has("at"));
  await panel.getByRole("button", { name: /^Vehicles/ }).click();
  const options = panel.getByRole("button", { name: /Towards Ratna Park Board at New Baneshwor/ });
  const replacement = await options.nth(2).locator("strong").innerText();
  await options.filter({ hasText: replacement }).click();
  const card = panel.getByRole("region", { name: replacement, exact: true });
  await card.getByText("Board at New Baneshwor", { exact: true }).waitFor();
  await card.getByText("Get off at Babar Mahal", { exact: true }).waitFor();
  const changed = new URL(page.url()).searchParams;
  assert.notEqual(changed.get("vehicle"), original.get("vehicle"));
  assert.equal(changed.get("vehicle"), await bus.getAttribute("data-vehicle"));
  assert(Number(changed.get("at")) > Number(original.get("at")));
  console.log("Switched B12 buses from New Baneshwor to Babar Mahal and kept both stops.");

  // Chromium used to join the two stop names around the arrow, even when
  // Playwright's DOM-based name calculation included a space.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/plan?from=sankhu&to=aakashdhara");
  await panel.getByRole("button", { name: /^M6 Chabahil to Aakashdhara / }).waitFor();
  const session = await page.context().newCDPSession(page);
  async function checkLeg(prefix: string) {
    const { nodes } = await session.send("Accessibility.getFullAXTree");
    assert(
      nodes.some((n) => n.role?.value === "button" && n.name?.value?.startsWith(prefix)),
      `Missing transfer in the browser's accessibility tree: ${prefix}`,
    );
  }
  await checkLeg("M6 Chabahil to Aakashdhara ");
  await button("नेपालीमा हेर्नुहोस्").click();
  await button("कहाँ चढ्ने? · M6 · चाबहिल").waitFor();
  await checkLeg("M6 चाबहिलदेखि आकाशधारासम्म ");
  await session.detach();
  await button("यहाँबाट जाने सवारी · चाबहिल").first().click();
  await page.waitForURL("/plan?from=chabahil&to=aakashdhara");
  const onward = panel.getByRole("region", { name: "M6 · आकाशधारा" });
  await onward.getByRole("button", { name: "कहाँ चढ्ने? · M6 · चाबहिल" }).waitFor();
  await page.goto("/plan?from=new-baneshwor&to=babar-mahal&direct=true");
  await panel
    .getByRole("region", { name: /^B12 ·/ })
    .getByRole("button", { name: /KTM .*छुट्ने समय/ })
    .nth(1)
    .click();
  await panel.getByText("चढ्ने बिसौनी नयाँ बानेश्वर", { exact: true }).waitFor();
  assert.match(await panel.locator(".boarding-selection").innerText(), nepaliTime);
  assert.match(await panel.locator(".alight-selection").innerText(), nepaliTime);
  console.log("Rides from here: continued from Chabahil to Aakashdhara in Nepali.");
  await button("Switch to English").click();
  await page.setViewportSize({ width: 1280, height: 720 });
  console.log("Bilingual transfer names and the connection at Chabahil verified.");

  // Check the operator-to-sender handoff on one PC, with GPS left off.
  await page.goto("/admin");
  await button("Try demo operator").click();
  await button("Routes").click();
  await page.getByRole("button", { name: /^B1 Ratna Park/ }).click();
  await submit("Add vehicle");
  await dialog.getByLabel("Vehicle ID").fill("test-bus");
  await dialog.getByLabel("Vehicle name").fill("Test Bus");
  await submit("Add vehicle");
  await button("Set up GPS").click();
  await submit("Get pairing code");
  const code = await dialog.locator(".aa-code-box code").innerText();
  assert(/^\d{5} \d{5}$/.test(code));
  await page.goto("/tracker");
  await page.getByLabel("Pairing code", { exact: true }).evaluate((el: HTMLInputElement, value) => {
    el.value = value;
  }, code);
  await button("Pair device").click();
  await page.getByRole("heading", { name: "Test Bus" }).waitFor();
  await page.getByText(/Ratna Park.*Bhaktapur/).waitFor();
  await button("नेपाली").click();
  assert.match(await page.getByText(/पहुँचको अन्तिम समय/).innerText(), nepaliTime);
  await button("English").click();
  console.log("Nepali departure, arrival and pairing expiry verified.");
  const stopped = page.waitForResponse("**/api/sender/stop");
  await button("Cancel and disconnect").click();
  assert((await stopped).ok());
  assert.deepEqual(errors, []);
  console.log(
    `Browser ${browser.version()}: movement, direct trip, Nagarkot and pairing verified.`,
  );
} finally {
  await browser.close();
}
