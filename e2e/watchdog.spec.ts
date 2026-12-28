import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { addMonths, formatDate, todayISO } from "../src/lib/dates";
import { RECEIPT, openView, readDownload } from "./helpers";

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Command centre" })).toBeVisible();
});

test("paste a receipt, review the extraction, edit a field, save, and keep it after reload", async ({ page }) => {
  await openView(page, "Import receipts");
  await page.getByTestId("paste-input").fill(RECEIPT);
  await page.getByTestId("extract-btn").click();

  const card = page.getByTestId("review-card").first();
  await expect(card.getByLabel("Merchant", { exact: true })).toHaveValue("Orchard Gym");
  await expect(card.getByLabel("Amount", { exact: true })).toHaveValue("62");
  await expect(card.getByLabel("Currency", { exact: true })).toHaveValue("SGD");
  await expect(card.getByLabel("Billing interval", { exact: true })).toHaveValue("monthly");
  await expect(card.getByText("high confidence").first()).toBeVisible();

  // Edit before saving: the field is marked as edited by the user.
  await card.getByLabel("Amount", { exact: true }).fill("64.5");
  await expect(card.getByText("edited by you")).toBeVisible();
  await card.getByRole("button", { name: "Add subscription" }).click();
  await expect(page.getByTestId("toast")).toContainText("Added Orchard Gym");
  await expect(card.getByText("Added")).toBeVisible();

  await openView(page, "Subscriptions");
  await page.getByLabel("Search subscriptions").fill("orchard");
  const row = page.getByTestId("sub-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("SGD 64.50");

  await page.reload();
  await openView(page, "Subscriptions");
  await page.getByLabel("Search subscriptions").fill("orchard");
  await expect(page.getByTestId("sub-row")).toContainText("SGD 64.50");
});

test("upload a multipart .eml, flag ambiguity, and reject unsupported files", async ({ page }) => {
  await openView(page, "Import receipts");
  await page.getByTestId("file-input").setInputFiles(fixture("spotify-multipart.eml"));

  const card = page.getByTestId("review-card").first();
  await expect(card.getByLabel("Merchant", { exact: true })).toHaveValue("Spotify");
  await expect(card.getByLabel("Amount", { exact: true })).toHaveValue("10.99");
  await expect(card.getByLabel("Currency", { exact: true })).toHaveValue("EUR");
  await expect(card.getByLabel("Next renewal date", { exact: true })).toHaveValue("2025-07-07");
  await expect(card.getByLabel("Category", { exact: true })).toHaveValue("Music");

  await page.getByTestId("file-input").setInputFiles(fixture("trial-ambiguous.txt"));
  const ambiguous = page.getByTestId("review-card").first();
  await expect(ambiguous.getByLabel("Trial end", { exact: true })).toHaveValue("2025-07-03");
  await expect(ambiguous.getByRole("list", { name: "Extraction warnings" })).toContainText("could be day/month or month/day");
  await expect(ambiguous.getByRole("list", { name: "Extraction warnings" })).toContainText('"$" is used by USD');

  await page.getByTestId("file-input").setInputFiles({ name: "mail.msg", mimeType: "application/octet-stream", buffer: Buffer.from("x") });
  await expect(page.getByRole("alert").filter({ hasText: "unsupported file type" })).toBeVisible();
});

test("add validation blocks an incomplete import and a duplicate offers an update", async ({ page }) => {
  await openView(page, "Import receipts");
  await page.getByTestId("paste-input").fill("Thanks for stopping by");
  await page.getByTestId("extract-btn").click();
  const card = page.getByTestId("review-card").first();
  await card.getByRole("button", { name: "Add subscription" }).click();
  await expect(card.getByRole("alert")).toContainText("Enter a merchant name");

  await page.getByTestId("paste-input").fill("Netflix\nTotal charged: $15.49 per month\nNext billing date: 2030-01-15");
  await page.getByTestId("extract-btn").click();
  const dup = page.getByTestId("review-card").first();
  await expect(dup.getByTestId("dup-warning")).toContainText("same merchant and amount");
  await dup.getByRole("button", { name: "Update existing Netflix" }).click();
  await expect(page.getByTestId("toast")).toContainText("Updated Netflix");
  await openView(page, "Subscriptions");
  await expect(page.getByTestId("sub-row").filter({ hasText: "Netflix" })).toHaveCount(1);
});

test("edit a subscription from the list, save, and persist across reload", async ({ page }) => {
  await openView(page, "Subscriptions");
  await page.getByTestId("sub-row").filter({ hasText: "NordVPN" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit NordVPN" });
  await dialog.getByLabel("Amount per billing period").fill("");
  await dialog.getByRole("button", { name: "Save subscription" }).click();
  await expect(dialog.getByRole("alert").first()).toContainText("Enter an amount");

  await dialog.getByLabel("Amount per billing period").fill("66");
  await dialog.getByLabel("Billing interval").selectOption("yearly");
  await expect(dialog.getByLabel("Calculated values")).toContainText("USD 5.50");
  await dialog.getByRole("button", { name: "Save subscription" }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await openView(page, "Subscriptions");
  const row = page.getByTestId("sub-row").filter({ hasText: "NordVPN" });
  await expect(row).toContainText("USD 66.00");
  await expect(row).toContainText("Yearly");
  await expect(row).toContainText("USD 5.50");
});

test("add a manual subscription and delete it with a confirmation step", async ({ page }) => {
  await page.getByTestId("add-btn").click();
  const dialog = page.getByRole("dialog", { name: "Add subscription" });
  await dialog.getByLabel("Merchant").fill("Test Club");
  await dialog.getByLabel("Amount per billing period").fill("9.99");
  await dialog.getByRole("button", { name: "Save subscription" }).click();
  await openView(page, "Subscriptions");
  await expect(page.getByTestId("sub-row").filter({ hasText: "Test Club" })).toHaveCount(1);

  await page.getByTestId("sub-row").filter({ hasText: "Test Club" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Confirm delete" }).click();
  await expect(page.getByTestId("sub-row").filter({ hasText: "Test Club" })).toHaveCount(0);
});

test("search and filters narrow the list", async ({ page }) => {
  await openView(page, "Subscriptions");
  const total = await page.getByTestId("sub-row").count();
  expect(total).toBeGreaterThan(10);

  await page.getByLabel("Search subscriptions").fill("netflix");
  await expect(page.getByTestId("sub-row")).toHaveCount(1);
  await page.getByLabel("Search subscriptions").fill("");

  await page.getByLabel("Filter by status").selectOption("cancelled");
  await expect(page.getByTestId("sub-row")).toHaveCount(1);
  await expect(page.getByTestId("sub-row")).toContainText("Audible");
  await page.getByLabel("Filter by status").selectOption("all");

  await page.getByLabel("Filter by category").selectOption("Streaming");
  await expect(page.getByTestId("sub-row").filter({ hasText: "Spotify" })).toHaveCount(0);
  await expect(page.getByTestId("sub-row").filter({ hasText: "Disney+" })).toHaveCount(1);
  await page.getByLabel("Search subscriptions").fill("zzzz");
  await expect(page.getByText("No subscriptions match these filters")).toBeVisible();
});

test("overview shows burn, upcoming renewals and trial reminders", async ({ page }) => {
  await expect(page.getByTestId("kpi-burn")).toContainText("USD");
  await expect(page.getByTestId("kpi-burn")).toContainText("per year");
  await expect(page.getByTestId("trial-list")).toContainText("Disney+");
  await expect(page.getByTestId("trial-list")).toContainText("Headspace");
  const week = await page.getByTestId("upcoming-list").locator("li").count();
  await page.getByRole("tab", { name: "7 days" }).click();
  const sevenDays = await page.getByTestId("upcoming-list").locator("li").count();
  await page.getByRole("tab", { name: "90 days" }).click();
  const ninety = await page.getByTestId("upcoming-list").locator("li").count();
  expect(sevenDays).toBeGreaterThan(0);
  expect(sevenDays).toBeLessThan(week);
  expect(ninety).toBeGreaterThan(week);
  await openView(page, "Timeline");
  await expect(page.getByTestId("timeline")).toContainText("Netflix");
});

test("download CSV, HTML report and ICS calendar with reminders", async ({ page }) => {
  await openView(page, "Export & backup");

  const csvPromise = page.waitForEvent("download");
  await page.getByTestId("dl-csv").click();
  const csvDownload = await csvPromise;
  expect(csvDownload.suggestedFilename()).toMatch(/^subscriptions-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readDownload(csvDownload);
  expect(csv).toContain("merchant,category,status,amount,currency,interval");
  expect(csv).toContain("Netflix,Streaming,active,15.49,USD,monthly");
  expect(csv.trim().split("\r\n")).toHaveLength(15);

  const htmlPromise = page.waitForEvent("download");
  await page.getByTestId("dl-report").click();
  const html = await readDownload(await htmlPromise);
  expect(html).toContain("<h1>Subscription report</h1>");
  expect(html).toContain("Netflix");
  expect(html).not.toMatch(/<script/i);

  await page.getByLabel("14 days before").check();
  const icsPromise = page.waitForEvent("download");
  await page.getByTestId("dl-ics").click();
  const icsDownload = await icsPromise;
  expect(icsDownload.suggestedFilename()).toMatch(/\.ics$/);
  const ics = await readDownload(icsDownload);
  expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(ics).toContain("BEGIN:VEVENT");
  expect(ics).toContain("SUMMARY:Renews: Netflix");
  expect(ics).toContain("SUMMARY:Trial ends: Disney+");
  expect(ics).toContain("BEGIN:VALARM");
  expect(ics).toContain("TRIGGER:-P13DT15H");
  expect(ics).not.toContain("Audible"); // cancelled
});

test("save a JSON backup, clear all data, and restore it", async ({ page }) => {
  await openView(page, "Export & backup");
  const jsonPromise = page.waitForEvent("download");
  await page.getByTestId("dl-json").click();
  const jsonDownload = await jsonPromise;
  const backupPath = await jsonDownload.path();
  const backup = JSON.parse(await readDownload(jsonDownload));
  expect(backup.format).toBe("subscription-renewal-watchdog");
  expect(backup.subscriptions).toHaveLength(14);

  await openView(page, "Settings");
  await page.getByRole("button", { name: "Clear all data" }).click();
  await page.getByRole("button", { name: "Confirm: delete everything" }).click();
  await openView(page, "Subscriptions");
  await expect(page.getByText("No subscriptions yet")).toBeVisible();

  await openView(page, "Export & backup");
  await page.getByTestId("json-input").setInputFiles(backupPath);
  await expect(page.getByTestId("backup-message")).toContainText("Merged 14 subscriptions");
  await openView(page, "Subscriptions");
  await expect(page.getByTestId("sub-row")).toHaveCount(14);

  await openView(page, "Export & backup");
  await page.getByTestId("json-input").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByTestId("backup-message")).toContainText("not a Renewal Watchdog backup");
});

test("a pasted bank statement warns that only the first charge was read", async ({ page }) => {
  await openView(page, "Import receipts");
  await page.getByTestId("paste-input").fill("12 Nov NETFLIX.COM S$18.98\n14 Nov SPOTIFY P1234 USD 11.99\n15 Nov GRAB*RIDE S$12.50");
  await page.getByTestId("extract-btn").click();
  const card = page.getByTestId("review-card").first();
  await expect(card.getByRole("list", { name: "Extraction warnings" })).toContainText("paste one receipt at a time");
});

test("a derived renewal date is a preview: the charge date is stored as the anchor", async ({ page }) => {
  await openView(page, "Import receipts");
  await page.getByTestId("paste-input").fill("Netflix monthly $9.99\nCharged on 31 Jan 2025\nTotal charged: $9.99");
  await page.getByTestId("extract-btn").click();
  const card = page.getByTestId("review-card").first();
  await expect(card.getByLabel("Next renewal date", { exact: true })).toHaveValue("2025-02-28");
  await card.getByRole("button", { name: "Add subscription" }).click();
  await expect(page.getByTestId("toast")).toContainText("Added Netflix");
  const stored = await page.evaluate(() => {
    const raw = window.localStorage.getItem("subscription-renewal-watchdog.v1") ?? "{}";
    return (JSON.parse(raw).subscriptions as Array<{ merchant: string; renewalDate: string; source: string }>)
      .filter((x) => x.source === "email")
      .map((x) => x.renewalDate);
  });
  expect(stored).toEqual(["2025-01-31"]);
});

test("a receipt charged today is stored with the derived next date, not today", async ({ page }) => {
  const today = todayISO();
  await openView(page, "Import receipts");
  await page.getByTestId("paste-input").fill(`Bravo Music monthly $5.00\nCharged on ${formatDate(today)}\nTotal charged: $5.00`);
  await page.getByTestId("extract-btn").click();
  const card = page.getByTestId("review-card").first();
  await card.getByLabel("Merchant").fill("Bravo");
  await card.getByRole("button", { name: "Add subscription" }).click();
  await expect(page.getByTestId("toast")).toContainText("Added Bravo");
  const stored = await page.evaluate(() => {
    const raw = window.localStorage.getItem("subscription-renewal-watchdog.v1") ?? "{}";
    return (JSON.parse(raw).subscriptions as Array<{ renewalDate: string; source: string }>).filter((x) => x.source === "email").map((x) => x.renewalDate);
  });
  expect(stored).toEqual([addMonths(today, 1)]);
});

test("the subscription table shows a scroll cue on a phone and not on a desktop", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openView(page, "Subscriptions");
  await expect(page.getByText("Scroll sideways to see more columns.")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByText("Scroll sideways to see more columns.")).toBeHidden();
});

test("no tab scrolls sideways on a 375px phone, or on a narrower 320px one", async ({ page }) => {
  // 320px leaves room for wider fonts on other platforms, where the same layout was 10px too wide.
  const names = ["Overview", "Subscriptions", "Import receipts", "Timeline", "Export & backup", "Settings"];
  for (const viewport of [375, 320]) {
    await page.setViewportSize({ width: viewport, height: 800 });
    for (const name of names) {
      await openView(page, name);
      if (name === "Import receipts") {
        // Netflix is in the sample data, so the card also shows the duplicate warning and the widest button row.
        await page.getByTestId("paste-input").fill("Netflix\nTotal charged: $15.49 per month\nNext billing date: 2030-01-15");
        await page.getByTestId("extract-btn").click();
        await expect(page.getByTestId("dup-warning").first()).toBeVisible();
      }
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, `${name} at ${viewport}px`).toBe(viewport);
    }
  }
});

test("the page policy raises no violations in normal use and blocks outside requests", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/content security policy/i.test(m.text())) violations.push(m.text());
  });
  for (const name of ["Subscriptions", "Import receipts", "Timeline", "Settings", "Export & backup"]) await openView(page, name);
  await page.getByTestId("dl-report").click();
  await page.getByTestId("dl-csv").click();
  expect(violations).toEqual([]);

  const outcome = await page.evaluate(() => fetch("https://example.com/", { mode: "no-cors" }).then(() => "sent", () => "blocked"));
  expect(outcome).toBe("blocked");
  expect(violations.join("\n")).toContain("default-src 'self'");
});
