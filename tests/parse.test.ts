import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeEncodedWords, htmlToText, parseHeaderDate, parseMessage } from "../src/lib/mime";
import { extractReceipt, findDuplicate, parseAmount, toDraft } from "../src/lib/extract";
import { EXAMPLE_RECEIPT, EXAMPLE_TRIAL } from "../src/lib/samples";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
const opts = { today: "2025-06-10", numericDateOrder: "DMY" as const };

describe("mime parsing", () => {
  it("decodes RFC 2047 encoded words in B and Q form", () => {
    expect(decodeEncodedWords("=?UTF-8?B?U3BvdGlmeSBCaWxsaW5n?=")).toBe("Spotify Billing");
    expect(decodeEncodedWords("=?UTF-8?Q?Your_receipt_=E2=80=93_June?=")).toBe("Your receipt – June");
  });

  it("reads the calendar date from a Date header without timezone shifts", () => {
    expect(parseHeaderDate("Fri, 20 Jun 2025 23:59:00 -0700")).toBe("2025-06-20");
    expect(parseHeaderDate("garbage")).toBeNull();
  });

  it("parses multipart/alternative with quoted-printable and prefers the plain part", () => {
    const msg = parseMessage(fixture("spotify-multipart.eml"));
    expect(msg.isEml).toBe(true);
    expect(msg.from).toContain("Spotify Billing");
    expect(msg.subject).toBe("Your Spotify receipt – June 2025");
    expect(msg.date).toBe("2025-06-07");
    expect(msg.bodyKind).toBe("plain");
    expect(msg.body).toContain("Total charged: €10.99 / month");
  });

  it("falls back to base64 HTML and keeps table labels on the same line as values", () => {
    const msg = parseMessage(fixture("notion-html-only.eml"));
    expect(msg.bodyKind).toBe("html");
    expect(msg.body).toMatch(/Total\s+\$96\.00/);
  });

  it("treats text without headers as raw body", () => {
    const msg = parseMessage("Total: $5.00 per month");
    expect(msg.isEml).toBe(false);
    expect(msg.body).toBe("Total: $5.00 per month");
  });

  it("strips scripts, styles and entities from HTML", () => {
    expect(htmlToText("<style>x{}</style><p>A&amp;B&nbsp;&#36;5</p><script>alert(1)</script>")).toBe("A&B $5");
  });
});

describe("amount parsing", () => {
  it.each([
    ["1,299.00", 1299],
    ["1.299,00", 1299],
    ["15,99", 15.99],
    ["15.99", 15.99],
    ["1,299", 1299],
  ])("parses %s", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });
});

describe("receipt extraction", () => {
  it("extracts a labelled plain-text receipt with explicit renewal date", () => {
    const r = extractReceipt(EXAMPLE_RECEIPT, opts);
    expect(r.merchant.value).toBe("Netflix");
    expect(r.amount.value).toBe(22.98);
    expect(r.currency.value).toBe("SGD");
    expect(r.interval.value).toBe("monthly");
    expect(r.renewalDate.value).toBe("2025-07-03");
    expect(r.renewalDate.confidence).toBe("high");
    expect(r.category.value).toBe("Streaming");
    expect(r.status.value).toBe("active");
    expect(r.amount.evidence).toContain("22.98");
  });

  it("ignores subtotal and VAT lines and decodes a multipart .eml", () => {
    const r = extractReceipt(fixture("spotify-multipart.eml"), opts);
    expect(r.merchant.value).toBe("Spotify");
    expect(r.amount.value).toBe(10.99);
    expect(r.currency.value).toBe("EUR");
    expect(r.interval.value).toBe("monthly");
    expect(r.renewalDate.value).toBe("2025-07-07");
    expect(r.chargeDate.value).toBe("2025-06-07");
    expect(r.category.value).toBe("Music");
  });

  it("extracts from an HTML-only message and notes that the source was HTML", () => {
    const r = extractReceipt(fixture("notion-html-only.eml"), opts);
    expect(r.merchant.value).toBe("Notion");
    expect(r.amount.value).toBe(96);
    expect(r.interval.value).toBe("yearly");
    expect(r.renewalDate.value).toBe("2026-06-20");
    expect(r.warnings.map((w) => w.code)).toContain("html-only");
  });

  it("detects a trial, uses its end as first renewal and prefers the post-trial price over $0.00", () => {
    const r = extractReceipt(EXAMPLE_TRIAL, { ...opts, today: "2025-06-17" });
    expect(r.merchant.value).toBe("Headspace");
    expect(r.amount.value).toBe(69.99);
    expect(r.interval.value).toBe("yearly");
    expect(r.trialEnd.value).toBe("2025-06-30");
    expect(r.renewalDate.value).toBe("2025-06-30");
    expect(r.status.value).toBe("trial");
  });

  it("warns about an ambiguous numeric date, an ambiguous $ and conflicting intervals", () => {
    const r = extractReceipt(fixture("trial-ambiguous.txt"), { today: "2025-06-17", numericDateOrder: "DMY" });
    const codes = r.warnings.map((w) => w.code);
    expect(codes).toContain("date-ambiguous");
    expect(codes).toContain("currency-ambiguous");
    expect(codes).toContain("interval-conflict");
    expect(r.trialEnd.value).toBe("2025-07-03");
    expect(r.interval.value).toBe("monthly");
    expect(r.currency.value).toBe("USD");
    expect(r.currency.confidence).toBe("low");
  });

  it("reads numeric dates as month/day when the setting says so", () => {
    const r = extractReceipt(fixture("trial-ambiguous.txt"), { today: "2025-06-17", numericDateOrder: "MDY" });
    expect(r.trialEnd.value).toBe("2025-03-07");
  });

  it("handles a receipt without email headers, an ISO date and a merchant in the first line", () => {
    const r = extractReceipt(fixture("plain-receipt.txt"), opts);
    expect(r.merchant.value).toBe("Orchard Gym");
    expect(r.amount.value).toBe(62);
    expect(r.currency.value).toBe("SGD");
    expect(r.interval.value).toBe("monthly");
    expect(r.renewalDate.value).toBe("2025-07-01");
    expect(r.chargeDate.value).toBe("2025-06-01");
  });

  it("derives the renewal date from charge date plus interval and says so", () => {
    const r = extractReceipt(
      "From: Acme <billing@acme.example>\nSubject: Payment received\nDate: Tue, 3 Jun 2025 10:00:00 +0000\n\nAmount paid: US$12.00 billed monthly",
      opts,
    );
    expect(r.renewalDate.value).toBe("2025-07-03");
    expect(r.renewalDate.rule).toContain("derived");
    expect(r.warnings.map((w) => w.code)).toContain("renewal-derived");
  });

  it("flags year-less dates and infers the next occurrence", () => {
    const r = extractReceipt("Netflix\nTotal: $15.49 monthly\nYour plan renews on 5 July", opts);
    expect(r.renewalDate.value).toBe("2025-07-05");
    expect(r.warnings.map((w) => w.code)).toContain("date-year-inferred");
  });

  it("reports missing fields instead of guessing", () => {
    const r = extractReceipt("Thanks for stopping by!", opts);
    expect(r.amount.value).toBeNull();
    expect(r.renewalDate.value).toBeNull();
    const codes = r.warnings.map((w) => w.code);
    expect(codes).toEqual(expect.arrayContaining(["amount-missing", "interval-missing", "renewal-missing", "merchant-missing"]));
  });

  it("flags cancellation emails as cancelled", () => {
    const r = extractReceipt("Subject: Your Spotify subscription has been cancelled\n\nYour plan will not renew. Last charge: $10.99", opts);
    expect(r.status.value).toBe("cancelled");
  });

  it("warns when two equally likely totals disagree", () => {
    const r = extractReceipt("Netflix\nTotal: $10.00 per month\nTotal: $12.00 per month", opts);
    expect(r.warnings.map((w) => w.code)).toContain("amount-ambiguous");
    expect(r.amount.confidence).toBe("low");
  });

  it("builds an editable draft with safe defaults", () => {
    const draft = toDraft(extractReceipt("nothing useful", opts), "2025-06-10", "id-1");
    expect(draft).toMatchObject({ id: "id-1", merchant: "", amount: 0, interval: "monthly", renewalDate: "2025-06-10", source: "email" });
  });

  it("finds an existing subscription from the same merchant", () => {
    const draft = toDraft(extractReceipt(EXAMPLE_RECEIPT, opts), "2025-06-10", "new");
    const existing = [{ ...draft, id: "old", amount: 22.98, currency: "SGD" }];
    expect(findDuplicate(draft, existing)).toMatchObject({ sameAmount: true });
    expect(findDuplicate({ ...draft, amount: 1 }, existing)).toMatchObject({ sameAmount: false });
    expect(findDuplicate({ ...draft, merchant: "Other" }, existing)).toBeNull();
  });
});
