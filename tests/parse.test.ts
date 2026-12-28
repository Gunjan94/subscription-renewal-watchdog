import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeEncodedWords, htmlToText, parseHeaderDate, parseMessage } from "../src/lib/mime";
import { extractReceipt, findDuplicate, parseAmount, toDraft } from "../src/lib/extract";
import { EXAMPLE_RECEIPT, exampleTrial } from "../src/lib/samples";
import { occurrencesBetween } from "../src/lib/renewal";
import { sub } from "./helpers";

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
    const r = extractReceipt(exampleTrial("2025-06-16"), { ...opts, today: "2025-06-17" });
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

describe("pasted text that is not a single receipt", () => {
  const codes = (raw: string) => extractReceipt(raw, opts).warnings.map((w) => w.code);

  it("warns when several unlabelled charge lines are pasted, and only the first is read", () => {
    const r = extractReceipt(
      "12 Nov NETFLIX.COM S$18.98\n14 Nov SPOTIFY P1234 USD 11.99\n15 Nov GRAB*RIDE S$12.50\n16 Nov REFUND NETFLIX.COM -S$18.98",
      opts,
    );
    expect(r.amount.value).toBe(18.98);
    expect(r.amount.confidence).toBe("low");
    const w = r.warnings.find((x) => x.code === "several-charges");
    expect(w?.severity).toBe("warn");
    expect(w?.message).toContain("paste one receipt at a time");
  });

  it("does not warn about several charges on a normal single receipt", () => {
    expect(codes(EXAMPLE_RECEIPT)).not.toContain("several-charges");
    expect(codes("Netflix\nTotal: $15.49 per month\nTax $1.00")).not.toContain("several-charges");
  });

  it("excludes refund wording in every form", () => {
    for (const text of ["We refunded $11.99 to your card.", "You have been refunded $9.99 for Netflix", "Refunds: $5.00 issued"]) {
      const r = extractReceipt(text, opts);
      expect(r.amount.value, text).toBeNull();
    }
  });

  it.each([
    ["NETFLIX.COM -S$18.98"],
    ["NETFLIX.COM \u2212S$18.98"],
    ["NETFLIX.COM (S$18.98) CR"],
    ["REVERSAL NETFLIX.COM (S$18.98)"],
    ["NETFLIX.COM $-18.98"],
  ])("treats a signed or bracketed amount as a credit: %s", (text) => {
    const r = extractReceipt(text, opts);
    expect(r.amount.value).toBeNull();
    expect(r.warnings.map((w) => w.code)).toContain("amount-credit");
  });

  it("does not treat a spaced dash or a per-period bracket as a credit", () => {
    expect(extractReceipt("Netflix - $15.49 per month", opts).amount.value).toBe(15.49);
    expect(extractReceipt("Netflix Premium ($15.49/month)", opts).amount.value).toBe(15.49);
  });

  it("does not glue a currency code at the end of a line to a number on the next line", () => {
    const csv =
      "date,description,amount,currency\n2025-11-12,NETFLIX.COM,18.98,SGD\n2025-11-14,SPOTIFY P1234,11.99,USD";
    const r = extractReceipt(csv, opts);
    expect(r.amount.value).not.toBe(2025);
    expect(r.amount.value).toBeNull();
    expect(r.warnings.map((w) => w.code)).toContain("amount-missing");
  });

  it("warns about a 1.299 style number and names both readings", () => {
    const r = extractReceipt("Total: $1.299 per year", opts);
    expect(r.amount.value).toBe(1.299);
    const w = r.warnings.find((x) => x.code === "amount-format-ambiguous");
    expect(w?.severity).toBe("warn");
    expect(w?.message).toContain("1.299");
    expect(w?.message).toContain("1299");
    expect(codes("Total: $1,299 per year")).not.toContain("amount-format-ambiguous");
    expect(codes("Total: $1.29 per year")).not.toContain("amount-format-ambiguous");
  });

  it("keeps the charge date as the anchor when the renewal is only derived", () => {
    const r = extractReceipt("Netflix monthly $9.99\nCharged on 31 Jan 2025\nTotal charged: $9.99", opts);
    expect(r.renewalDate.value).toBe("2025-02-28");
    expect(r.renewalAnchor).toBe("2025-01-31");
    const dates = occurrencesBetween(sub({ renewalDate: r.renewalAnchor! }), "2025-02-01", "2025-06-30").map((o) => o.date);
    expect(dates).toEqual(["2025-02-28", "2025-03-31", "2025-04-30", "2025-05-31", "2025-06-30"]);
  });

  it.each([
    ["Bravo Music monthly $5.00\nCharged on 28 Dec 2026\nTotal charged: $5.00", "2027-01-28"],
    ["Bravo Music monthly $5.00\nCharged on 5 Jan 2027\nTotal charged: $5.00", "2027-02-05"],
  ])("keeps no anchor when the charge date is today or later, so the derived date is stored: %#", (text, derived) => {
    const r = extractReceipt(text, { ...opts, today: "2026-12-28" });
    expect(r.renewalAnchor).toBeNull();
    expect(r.renewalDate.value).toBe(derived);
  });

  it("keeps a bracketed price as an amount unless the line says credit, refund, reversal or CR", () => {
    for (const text of [
      "Netflix Standard (S$15.98) billed monthly\nNext billing date: 2025-07-10",
      "Total (S$15.98) monthly Netflix",
      "Netflix Premium (S$9.99)",
    ]) {
      const r = extractReceipt(text, opts);
      expect(r.amount.value, text).not.toBeNull();
      expect(r.warnings.map((w) => w.code), text).not.toContain("amount-credit");
    }
    expect(extractReceipt("Netflix Standard (S$15.98) billed monthly\nNext billing date: 2025-07-10", opts).amount.value).toBe(15.98);
    expect(extractReceipt("Credit note (S$15.98) Netflix", opts).amount.value).toBeNull();
    expect(extractReceipt("Refund (S$15.98) Netflix", opts).warnings.map((w) => w.code)).toContain("amount-credit");
  });

  it("does not report several charges when one price is repeated on two lines", () => {
    const r = extractReceipt("YouTube Premium\nS$13.98\nS$13.98 monthly", opts);
    expect(r.amount.value).toBe(13.98);
    expect(r.warnings.map((w) => w.code)).not.toContain("several-charges");
  });

  it("does not add the credit warning when the credit line is a labelled discount and a total was chosen", () => {
    const r = extractReceipt("Netflix\nTotal: $9.99 monthly\nPromo discount: -$2.00", opts);
    expect(r.amount.value).toBe(9.99);
    expect(r.warnings.map((w) => w.code)).not.toContain("amount-credit");
  });

  it("builds the example trial dates from today", () => {
    const r = extractReceipt(exampleTrial("2027-03-10"), { ...opts, today: "2027-03-10" });
    expect(r.trialEnd.value).toBe("2027-03-24");
    expect(r.warnings.map((w) => w.code)).not.toContain("renewal-past");
  });

  it("has no anchor when the receipt states the renewal date", () => {
    expect(extractReceipt(EXAMPLE_RECEIPT, opts).renewalAnchor).toBeNull();
  });
});
