import { expect, test } from "@playwright/test";

test("start and finish pins stay private and swap with their stops", async ({ page }) => {
  await page.goto("/plan");
  const panel = page.getByRole("complementary");
  const dialog = page.getByRole("dialog");
  for (const [label, place] of [
    ["Pin your starting point", "Koteshwor"],
    ["Pin your destination", "Dhulikhel"],
  ]) {
    await panel.getByRole("button", { name: label }).click();
    await dialog.getByRole("searchbox").fill(place);
    await dialog.getByRole("button", { name: place, exact: true }).click();
    await dialog.locator(".pin-target").press("ArrowLeft");
    await dialog.locator(".pin-target").press("ArrowUp");
    const choice = dialog.locator(".pin-choice").first();
    await expect(choice).toContainText(place);
    await expect(choice).toContainText("~2 min");
    await choice.click();
  }
  await expect(page).toHaveURL("/plan?from=koteshwor&to=dhulikhel");
  const summary = panel.locator(".walk-summary");
  await expect(summary).toContainText("Walk to Koteshwor");
  await expect(summary).toContainText("Walk from Dhulikhel");
  await panel.getByRole("button", { name: "Swap stops" }).click();
  await expect(summary).toContainText("Walk to Dhulikhel");
  await expect(summary).toContainText("Walk from Koteshwor");
  await page.reload();
  await expect(panel.getByRole("button", { name: "Swap stops" })).toBeVisible();
  await expect(summary).toHaveCount(0);
});
