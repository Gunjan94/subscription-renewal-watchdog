import { describe, expect, it } from "vitest";
import { csvCell, generateCsv } from "../src/lib/csv";
import { escapeHtml, generateReport } from "../src/lib/report";
import { STORAGE_KEY, ImportError, loadState, parseBackup, saveState, serializeBackup, emptyState, sanitizeSubscription } from "../src/lib/storage";
import { SETTINGS, TODAY, sub } from "./helpers";

describe("CSV export", () => {
  it("writes a header, one row per subscription and computed columns", () => {
    const csv = generateCsv([sub({ amount: 120, interval: "yearly", renewalDate: "2025-08-01" })], TODAY);
    const [header, row] = csv.trim().split("\r\n");
    expect(header.split(",")).toContain("monthly_equivalent");
    expect(row).toBe("Netflix,Streaming,active,120.00,USD,yearly,10.00,120.00,2025-08-01,,2025-08-01,manual,");
  });

  it("quotes commas, quotes and newlines and neutralises spreadsheet formulas", () => {
    expect(csvCell('He said "hi", ok')).toBe('"He said ""hi"", ok"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell(5)).toBe("5");
  });

  it("leaves next_renewal empty for cancelled subscriptions", () => {
    expect(generateCsv([sub({ status: "cancelled" })], TODAY)).toContain(",,2025-06-15,manual,");
  });
});

describe("HTML report", () => {
  const subs = [
    sub({ id: "a", merchant: "Netflix", amount: 10, renewalDate: "2025-06-12" }),
    sub({ id: "b", merchant: "Gym <b>X</b>", amount: 40, currency: "SGD", category: "Fitness & Health", renewalDate: "2025-06-25" }),
    sub({ id: "c", merchant: "Yen Co", amount: 500, currency: "JPY", renewalDate: "2025-06-20" }),
  ];

  it("is standalone: no scripts, no external requests", () => {
    const html = generateReport(subs, SETTINGS, TODAY);
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/(src|href)=["']https?:/i);
    expect(html).not.toMatch(/<link/i);
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`);
  });

  it("shows burn, upcoming charges and the missing-rate note", () => {
    const html = generateReport(subs, SETTINGS, TODAY);
    expect(html).toContain("USD 40.00"); // 10 + 40*0.75
    expect(html).toContain("12 Jun 2025");
    expect(html).toContain("No manual exchange rate for JPY");
    expect(html).toContain("All subscriptions (3)");
  });

  it("escapes user text", () => {
    const html = generateReport(subs, SETTINGS, TODAY);
    expect(html).toContain("Gym &lt;b&gt;X&lt;/b&gt;");
    expect(html).not.toContain("<b>X</b>");
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });

  it("handles an empty list", () => {
    const html = generateReport([], SETTINGS, TODAY);
    expect(html).toContain("No subscriptions recorded.");
    expect(html).toContain("Nothing is due in the next 30 days.");
  });
});

describe("persistence and backup", () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
  };

  it("round-trips state through storage", () => {
    const store = memory();
    const state = { ...emptyState(), subscriptions: [sub()], seeded: true };
    saveState(store, state);
    expect(loadState(store)).toEqual(state);
  });

  it("falls back to empty state on corrupt data and drops invalid records", () => {
    const store = memory();
    store.data.set(STORAGE_KEY, "{not json");
    expect(loadState(store).subscriptions).toEqual([]);
    store.data.set(STORAGE_KEY, JSON.stringify({ subscriptions: [sub(), { merchant: "", amount: -1 }, "x"], settings: { baseCurrency: "sgd", rates: { EUR: 1.2, bad: 3, USD: -1 } } }));
    const loaded = loadState(store);
    expect(loaded.subscriptions).toHaveLength(1);
    expect(loaded.settings).toMatchObject({ baseCurrency: "SGD", rates: { EUR: 1.2 } });
  });

  it("serialises a backup that parses back identically", () => {
    const state = { subscriptions: [sub(), sub({ id: "s2", merchant: "Spotify" })], settings: SETTINGS };
    const parsed = parseBackup(serializeBackup(state, new Date(0)));
    expect(parsed.subscriptions).toEqual(state.subscriptions);
    expect(parsed.settings).toEqual(SETTINGS);
    expect(parsed.skipped).toBe(0);
  });

  it("rejects files that are not backups and counts skipped records", () => {
    expect(() => parseBackup("nope")).toThrow(ImportError);
    expect(() => parseBackup(JSON.stringify({ hello: 1 }))).toThrow(/not a Renewal Watchdog backup/);
    const text = JSON.stringify({ format: "subscription-renewal-watchdog", version: 1, subscriptions: [sub(), { merchant: "x" }] });
    expect(parseBackup(text)).toMatchObject({ skipped: 1, settings: null });
  });

  it("gives records that share an id a fresh id on restore", () => {
    const text = JSON.stringify({ format: "subscription-renewal-watchdog", version: 1, subscriptions: [sub({ id: "dup" }), sub({ id: "dup", merchant: "Other" })] });
    const { subscriptions } = parseBackup(text);
    expect(subscriptions).toHaveLength(2);
    expect(subscriptions[0].id).toBe("dup");
    expect(new Set(subscriptions.map((s) => s.id)).size).toBe(2);
  });

  it("repairs unknown enum values and rejects impossible dates", () => {
    expect(sanitizeSubscription({ ...sub(), interval: "fortnightly", category: "??", status: "weird" })).toMatchObject({ interval: "monthly", category: "Other", status: "active" });
    expect(sanitizeSubscription({ ...sub(), renewalDate: "2025-02-30" })).toBeNull();
  });
});
