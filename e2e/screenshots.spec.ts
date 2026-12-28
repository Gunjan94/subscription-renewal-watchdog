import { test } from "@playwright/test";
import { todayISO } from "../src/lib/dates";
import { exampleTrial } from "../src/lib/samples";
import { openView } from "./helpers";

// Run with: npm run screenshots
test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to regenerate docs/screenshots");
test.use({ viewport: { width: 1440, height: 1400 } });

const out = (name: string) => ({ path: `docs/screenshots/${name}.png`, fullPage: true });

test("capture screenshots", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("strip").waitFor();
  await page.screenshot(out("overview"));

  await openView(page, "Timeline");
  await page.getByTestId("timeline").waitFor();
  await page.screenshot(out("timeline"));

  await openView(page, "Subscriptions");
  await page.screenshot(out("subscriptions"));
  await page.getByTestId("sub-row").filter({ hasText: "NordVPN" }).click();
  await page.getByRole("dialog").waitFor();
  await page.screenshot(out("editor"));
  await page.keyboard.press("Escape");

  await openView(page, "Import receipts");
  await page.getByTestId("paste-input").fill(exampleTrial(todayISO()));
  await page.getByTestId("extract-btn").click();
  await page.getByTestId("review-card").first().waitFor();
  await page.screenshot(out("import-review"));

  await openView(page, "Export & backup");
  await page.screenshot(out("export"));
});
