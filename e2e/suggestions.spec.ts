import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import type { Snapshot } from "../packages/transit/src";

// Only synthetic test notes. Do not record the recipient's browser.
test.use({ trace: "off", screenshot: "off", video: "off" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const credentials = () => ({
  username: `member-${randomUUID().slice(0, 8)}`,
  password: randomUUID(),
});
// All browser projects can share a demo server. Each vehicle can have only
// one recipient, so parallel workers must invite on different vehicles.
async function availableVehicle(page: Page, routeId: string) {
  const feed: Snapshot = await (await page.request.get("/api/live")).json();
  const vehicles = feed.vehicles
    .filter((v) => v.simulated && v.routeId === routeId)
    .sort((a, b) => a.id.localeCompare(b.id));
  const vehicle = vehicles[test.info().parallelIndex];
  if (!vehicle) throw new Error(`Need a demo vehicle per worker on ${routeId}`);
  return vehicle;
}
async function check(page: Page) {
  const findings = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(findings.violations.map(({ id, nodes }) => [id, nodes.map((n) => n.target)])).toEqual([]);
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll("main,dialog,.account-page,.account-card,fieldset")]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    ),
  ).toEqual([]);
}

test("a driver or a company can opt in without exposing private suggestions to anyone else", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(105_000);
  const headers = { Origin: new URL(baseURL as string).origin };
  const first = credentials(),
    second = credentials();
  const phone = { baseURL, viewport: { width: 320, height: 568 }, hasTouch: true };
  const driver = await browser.newContext(phone),
    company = await browser.newContext(phone);
  const manager = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 820 },
    hasTouch: true,
  });
  const other = await browser.newContext(phone);
  const admin = await manager.newPage(),
    reader = await driver.newPage(),
    office = await company.newPage();
  const unrelated = await other.newPage();
  for (const browserPage of [admin, reader, office, unrelated, page])
    browserPage.setDefaultTimeout(12_000);
  const { id, name } = await availableVehicle(page, "B1");
  const path = `/api/suggestions/${id}`;
  const sample = "बिसौनीको नाम भनिदिनुहोस्। धन्यवाद 🙏";
  const signed = async (p: Page, member: ReturnType<typeof credentials>, register: boolean) => {
    expect(
      (
        await p.request.post(register ? "/api/register" : "/api/session", { data: member, headers })
      ).ok(),
    ).toBe(true);
  };
  const setup = async (
    member: ReturnType<typeof credentials>,
    recipient: Page,
    officeName?: string,
  ) => {
    await button(admin, `Suggestions for ${id}`).click();
    const dialog = admin.getByRole("dialog", { name: "Private suggestions" });
    await expect(dialog.getByText(`${name} · B1`)).toBeVisible();
    if (officeName) {
      await button(admin, "Fleet office").click();
      await dialog.getByLabel("Public company name").fill(officeName);
    } else {
      await expect(button(admin, "Driver")).toHaveAttribute("aria-pressed", "true");
    }
    await dialog.getByLabel("Recipient username").fill(member.username);
    await check(admin);
    await button(admin, "Review invitation").click();
    await expect(dialog.getByText(`Invite @${member.username}`)).toBeVisible();
    await button(admin, "Send invitation").click();
    await expect(dialog.getByText(/Waiting for acceptance/)).toBeVisible();
    expect((await page.request.get(path)).status()).toBe(404);
    await button(recipient, "Refresh").click();
    const accept = button(recipient, "Accept on this device");
    await expect(accept).toBeVisible();
    await expect(
      recipient.getByText(officeName ? `Fleet office: ${officeName}` : "This vehicle’s driver"),
    ).toBeVisible();
    await check(recipient);
    const enrolling = recipient.waitForResponse(/\/api\/inbox\/links\/[^/]+$/);
    await accept.click();
    const result = await enrolling;
    expect(result.status()).toBe(200);
    const body = result.request().postDataJSON();
    expect(Object.keys(body.publicKey).sort()).toEqual(["e", "kty", "n"]);
    await expect(recipient.getByText("Receiving suggestions")).toBeVisible();
    await expect(dialog.getByText("Ready for suggestions")).toBeVisible({ timeout: 12_000 });
    await check(admin);
    const address = await dialog.getByRole("link", { name: "Passenger form" }).getAttribute("href");
    if (!address) throw new Error("Missing passenger link");
    expect(address).toMatch(new RegExp(`^/suggest\\?vehicle=${id}&box=[a-f0-9-]{36}$`));
    const poster = await dialog
      .getByRole("link", { name: "Preview vehicle sign" })
      .getAttribute("href");
    if (!poster) throw new Error("Missing vehicle sign");
    const sign = await manager.newPage();
    await sign.goto(poster);
    await expect(sign.getByText(/Local preview only/)).toBeVisible();
    await expect(sign).toHaveURL(new URL(poster, baseURL).href);
    await check(sign);
    await expect(sign.getByRole("img", { name: "Suggestion form address" })).toHaveCount(0);
    await expect(sign.getByRole("link", { name: "Preview form" })).toHaveAttribute(
      "href",
      new URL(address, baseURL).href,
    );
    expect((await sign.content()).includes(member.username)).toBe(false);
    await sign.close();
    return address;
  };
  try {
    await admin.goto("/admin");
    await button(admin, "Try demo operator").click();
    // A separate device test may have registered a real row on the shared server.
    await button(admin, "Simulated").click();
    await admin.getByRole("searchbox").fill(id);
    await reader.goto("/inbox");
    await button(reader, "Sign up").click();
    await reader.getByLabel("Username", { exact: true }).fill(first.username);
    await reader.getByLabel("Password", { exact: true }).evaluate((e: HTMLInputElement, v) => {
      e.value = v;
    }, first.password);
    await button(reader, "Create account").click();
    await expect(reader).toHaveURL(/\/inbox$/);
    await expect(reader.getByText(/No vehicles linked/)).toBeVisible();
    await signed(office, second, true);
    await office.goto("/account");
    await office.getByRole("link", { name: "Suggestion inbox" }).click();
    await expect(office.getByText(/No vehicles linked/)).toBeVisible();
    const address = await setup(first, reader);
    const ride = `/routes?line=B1&vehicle=${id}`;
    await page.goto(ride);
    const link = page.getByRole("link", { name: "Leave a private suggestion" });
    await expect(link).toHaveAttribute("href", address);
    await link.click();
    await expect(page).toHaveURL(new URL(address, baseURL).href);
    await expect(page.getByText("This vehicle’s driver")).toBeVisible();
    await expect(page.getByText(name)).toBeVisible();
    await expect(page.getByText(/Ratna Park.*Bhaktapur/)).toBeVisible();
    await check(page);
    await button(page, "नेपालीमा हेर्नुहोस्").click();
    const note = page.getByLabel("तपाईंको सुझाव", { exact: true });
    await note.fill("  ");
    await button(page, "चालकलाई पठाउनुहोस्").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await note.fill(sample);
    await check(page);
    const attempts: string[] = [];
    // Drop the first acknowledgement after the real server has committed it.
    await page.route(`**${path}`, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const request = route.request();
      attempts.push(request.postData() ?? "");
      expect(await request.headerValue("cookie")).toBeNull();
      expect(await request.headerValue("origin")).toBe(headers.Origin);
      if (attempts.length === 1) {
        expect((await route.fetch()).status()).toBe(202);
        return route.abort("failed");
      }
      return route.continue();
    });
    await button(page, "चालकलाई पठाउनुहोस्").click();
    await expect(page.getByRole("alert")).toContainText("पुष्टि भएन");
    await button(page, "फेरि पठाउनुहोस्").click();
    await expect(page.getByRole("heading", { name: "निजी रूपमा पठाइयो" })).toBeVisible();
    expect(attempts.length === 2 && attempts[0] === attempts[1]).toBe(true);
    const submission = JSON.parse(attempts[0]);
    expect(Object.keys(submission).sort()).toEqual(["envelope", "vehicle"]);
    expect(attempts[0].includes(sample)).toBe(false);
    const state = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        history.state,
        localStorage,
        sessionStorage,
        document.body.innerHTML,
      ]),
    );
    expect(state.includes(sample) || state.includes(first.username)).toBe(false);
    await page.unroute(`**${path}`);
    await button(page, "Switch to English").click();
    await expect(button(page, "नेपालीमा हेर्नुहोस्")).toBeVisible();
    await button(page, "Back to vehicle").click();
    await expect(page).toHaveURL(ride);
    await expect(link).toHaveAttribute("href", address);
    expect((await admin.request.get("/api/inbox/notes")).status()).toBe(403);
    expect((await page.request.get("/api/inbox/notes")).status()).toBe(401);
    expect(await (await office.request.get("/api/inbox/notes")).json()).toEqual({
      notes: [],
      next: null,
    });
    await signed(unrelated, first, false);
    await unrelated.goto("/inbox");
    await button(unrelated, "Read suggestions").click();
    await expect(unrelated.getByText(/where you accepted/)).toBeVisible();
    await reader.clock.install();
    await reader.reload();
    await expect(reader.getByText(sample)).toHaveCount(0);
    await button(reader, "Read suggestions").click();
    await expect(reader.getByText(sample)).toBeVisible();
    await expect(reader.getByRole("article")).toHaveCount(1);
    await check(reader);
    await reader.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(reader.getByText(sample)).toHaveCount(0);
    await expect(button(reader, "Read suggestions")).toBeVisible();
    await button(reader, "Read suggestions").click();
    await expect(reader.getByText(sample)).toBeVisible();
    await reader.clock.fastForward(120_100);
    await expect(reader.getByText(sample)).toHaveCount(0);
    await expect(button(reader, "Read suggestions")).toBeVisible();
    await link.click();
    await page.getByLabel("Your note").fill("Keep this draft with the original recipient.");
    await button(admin, "Disconnect").click();
    await button(admin, "Confirm disconnect").click();
    await expect(admin.getByRole("dialog")).toHaveCount(0);
    const draft = await page.context().newPage();
    // Leave the draft open while the office accepts its invitation.
    await draft.goto(address);
    await expect(draft.getByRole("heading", { name: "Suggestion box unavailable" })).toBeVisible();
    await draft.close();
    const fresh = await setup(second, office, "Valley Transit");
    expect(fresh).not.toEqual(address);
    await button(page, "Send to driver").click();
    await expect(page.getByRole("heading", { name: "Vehicle or recipient changed" })).toBeVisible();
    await button(page, "Back to vehicle").click();
    await expect(page).toHaveURL(ride);
    await page.goto(address);
    await expect(page.getByRole("heading", { name: "Suggestion box unavailable" })).toBeVisible();
    await page.goto(fresh);
    await expect(page.getByText("Fleet office: Valley Transit")).toBeVisible();
    // A copied or scanned form has no previous ride to return to.
    const map = `/?line=B1&vehicle=${id}`;
    await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute(
      "href",
      map,
    );
    const unsupported = await page.context().newPage();
    await unsupported.addInitScript(() => {
      Object.defineProperty(window.crypto, "subtle", { value: undefined });
    });
    let attemptsWithoutEncryption = 0;
    unsupported.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith(path)) attemptsWithoutEncryption++;
    });
    await unsupported.goto(fresh);
    await unsupported.getByLabel("Your note").fill("A wider step would help.");
    await button(unsupported, "Send to fleet office").click();
    await expect(unsupported.getByRole("alert")).toContainText("Nothing was sent");
    expect(attemptsWithoutEncryption).toBe(0);
    await unsupported.close();
    // A signed-in passenger still delivers without a session cookie.
    await signed(page, first, false);
    await page.getByLabel("Your note").fill("Thank you for the new sign.");
    const sent = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith(path),
    );
    await button(page, "Send to fleet office").click();
    expect(await (await sent).request().headerValue("cookie")).toBeNull();
    await expect(page.getByRole("heading", { name: "Sent privately" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to vehicle" })).toHaveAttribute("href", map);
    await button(office, "Read suggestions").click();
    await expect(office.getByText("Thank you for the new sign.")).toBeVisible();
    await expect(office.getByRole("article")).toHaveCount(1);
    // The cookie changes in another tab while the old account's inbox is open.
    await page.goto("/inbox");
    await expect(page.getByRole("link", { name: `${first.username} · Account` })).toBeVisible();
    await signed(page, second, false);
    const blocked = page.waitForResponse("**/api/inbox/notes");
    await button(page, "Read suggestions").click();
    expect((await blocked).status()).toBe(403);
    await expect(page.getByRole("link", { name: `${second.username} · Account` })).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);
    await button(reader, "Read suggestions").click();
    await expect(reader.getByText(sample)).toBeVisible();
    await expect(reader.getByRole("article")).toHaveCount(1);
    await button(reader, "Delete note").click();
    await expect(button(reader, "Cancel")).toBeFocused();
    await button(reader, "Cancel").press("Enter");
    await expect(button(reader, "Delete note")).toBeFocused();
    await button(reader, "Delete note").press("Enter");
    await expect(button(reader, "Delete permanently")).toBeInViewport();
    await button(reader, "Delete permanently").click();
    await expect(reader.getByText("No suggestions here.")).toBeVisible();
    await expect(reader.getByText(/Suggestions · page 1/)).toBeFocused();
    await button(office, "Hide notes").click();
    await button(office, "Disconnect vehicle").click();
    await expect(button(office, "Cancel")).toBeFocused();
    await expect(button(office, "Confirm disconnect")).toBeInViewport();
    await button(office, "Cancel").press("Enter");
    await expect(button(office, "Disconnect vehicle")).toBeFocused();
    await button(office, "Disconnect vehicle").press("Enter");
    await button(office, "Confirm disconnect").click();
    await expect(office.getByText(/No vehicles linked/)).toBeVisible();
    await expect(office.getByText(/^Disconnected\./)).toBeInViewport();
    expect((await page.request.get(path)).status()).toBe(404);
  } finally {
    for (const [context, account] of [
      [driver, first],
      [company, second],
    ] as const) {
      await context.request.delete("/api/account", {
        headers,
        data: { password: account.password },
      });
    }
    await Promise.all([driver.close(), company.close(), manager.close(), other.close()]);
  }
});

test("an unavailable key store keeps the vehicle private and allows declining or cancelling", async ({
  browser,
  baseURL,
  page,
}) => {
  const headers = { Origin: new URL(baseURL as string).origin };
  const member = credentials();
  const { id } = await availableVehicle(page, "B2");
  const recipient = await browser.newContext({ baseURL, viewport: { width: 320, height: 568 } });
  const reader = await recipient.newPage();
  const pending = async () => {
    await page.getByLabel("Recipient username").fill(member.username);
    await button(page, "Review invitation").click();
    await button(page, "Send invitation").click();
    await expect(page.getByText(/Waiting for acceptance/)).toBeVisible();
  };
  try {
    expect((await recipient.request.post("/api/register", { headers, data: member })).ok()).toBe(
      true,
    );
    await reader.addInitScript(() => {
      Object.defineProperty(window, "indexedDB", {
        get() {
          throw new DOMException("Storage unavailable", "SecurityError");
        },
      });
    });
    await page.goto("/admin");
    await button(page, "Try demo operator").click();
    await button(page, "Simulated").click();
    await page.getByRole("searchbox").fill(id);
    await button(page, `Suggestions for ${id}`).click();
    await page.getByLabel("Recipient username").fill("admin");
    await button(page, "Review invitation").click();
    await button(page, "Send invitation").click();
    await expect(page.getByRole("alert")).toContainText("non-operator account");
    await expect(page.getByRole("alert")).toBeInViewport({ ratio: 0.99 });
    await pending();
    await reader.goto("/inbox");
    await button(reader, "Accept on this device").click();
    await expect(reader.getByRole("alert")).toContainText("storage enabled");
    expect((await reader.request.get(`/api/suggestions/${id}`)).status()).toBe(404);
    await button(reader, "Decline").click();
    await expect(reader.getByText(/No vehicles linked/)).toBeVisible();
    await expect(page.getByLabel("Recipient username")).toHaveValue("");
    await pending();
    await button(page, "Cancel invite").click();
    await button(page, "Back").click();
    await expect(button(page, "Cancel invite")).toBeFocused();
    await button(page, "Cancel invite").click();
    await button(page, "Confirm cancellation").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await (await reader.request.get("/api/inbox/links")).json()).toEqual([]);
    await page.goto(`/suggest?vehicle=${id}`);
    await expect(page.getByRole("heading", { name: "Suggestion box unavailable" })).toBeVisible();
    await expect(page.getByRole("textbox")).toHaveCount(0);
  } finally {
    await recipient.request.delete("/api/account", {
      headers,
      data: { password: member.password },
    });
    await recipient.close();
  }
});
