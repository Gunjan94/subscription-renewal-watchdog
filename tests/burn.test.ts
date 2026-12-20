import { describe, expect, it } from "vitest";
import { annualEquivalent, computeBurn, formatMoney, monthlyEquivalent, toBase, upcomingTotal } from "../src/lib/burn";
import { SETTINGS, TODAY, sub } from "./helpers";

describe("monthly and annual equivalents", () => {
  it("normalises every interval to a monthly cost", () => {
    expect(monthlyEquivalent(10, "monthly")).toBe(10);
    expect(monthlyEquivalent(120, "yearly")).toBe(10);
    expect(monthlyEquivalent(30, "quarterly")).toBe(10);
    expect(monthlyEquivalent(60, "semiannual")).toBe(10);
    expect(monthlyEquivalent(12, "weekly")).toBeCloseTo(52, 6);
    expect(annualEquivalent(12, "weekly")).toBeCloseTo(624, 6);
    expect(annualEquivalent(9.99, "monthly")).toBeCloseTo(119.88, 6);
  });

  it("converts with manual rates and reports missing ones", () => {
    expect(toBase(10, "USD", SETTINGS)).toBe(10);
    expect(toBase(10, "SGD", SETTINGS)).toBeCloseTo(7.5, 6);
    expect(toBase(10, "JPY", SETTINGS)).toBeNull();
  });
});

describe("burn totals", () => {
  const subs = [
    sub({ id: "a", amount: 10, category: "Streaming" }),
    sub({ id: "b", amount: 120, interval: "yearly", category: "Software" }),
    sub({ id: "c", amount: 40, currency: "SGD", category: "Fitness & Health" }),
    sub({ id: "d", amount: 5, currency: "JPY", category: "Gaming" }),
    sub({ id: "e", amount: 50, status: "cancelled" }),
    sub({ id: "f", amount: 50, status: "paused" }),
    sub({ id: "g", amount: 12, status: "trial", trialEnd: "2025-06-20", renewalDate: "2025-06-20" }),
    sub({ id: "h", amount: 8, status: "trial", trialEnd: "2025-05-01", renewalDate: "2025-05-01" }),
  ];

  it("counts active subscriptions and trials that already converted, in the base currency", () => {
    const burn = computeBurn(subs, SETTINGS, TODAY);
    // a 10 + b 10 + c 40*0.75=30 + h 8 = 58. JPY has no rate.
    expect(burn.combined.monthly).toBeCloseTo(58, 6);
    expect(burn.combined.annual).toBeCloseTo(696, 6);
    expect(burn.combined.count).toBe(4);
    expect(burn.combined.excluded).toEqual(["JPY"]);
  });

  it("keeps per-currency totals including currencies without a rate", () => {
    const burn = computeBurn(subs, SETTINGS, TODAY);
    const byCur = Object.fromEntries(burn.byCurrency.map((c) => [c.currency, c]));
    expect(byCur.USD.monthly).toBeCloseTo(28, 6);
    expect(byCur.SGD.monthly).toBe(40);
    expect(byCur.JPY.annual).toBe(60);
  });

  it("separates running trials, paused and cancelled from the burn", () => {
    const burn = computeBurn(subs, SETTINGS, TODAY);
    expect(burn.counts).toEqual({ active: 5, trial: 1, paused: 1, cancelled: 1 });
    expect(burn.trialPending).toEqual({ count: 1, monthly: 12 });
  });

  it("groups spend by category and sorts largest first", () => {
    const burn = computeBurn(subs, SETTINGS, TODAY);
    expect(burn.byCategory[0]).toMatchObject({ category: "Fitness & Health", monthly: 30 });
    expect(burn.byCategory.map((c) => c.category)).not.toContain("Gaming");
  });

  it("sums charges due in 7 and 30 days", () => {
    const list = [
      sub({ id: "a", amount: 10, renewalDate: "2025-06-12" }),
      sub({ id: "b", amount: 100, interval: "yearly", renewalDate: "2025-06-30" }),
      sub({ id: "c", amount: 40, currency: "SGD", renewalDate: "2025-07-09" }),
      sub({ id: "d", amount: 3, currency: "JPY", renewalDate: "2025-06-11" }),
    ];
    const d7 = upcomingTotal(list, SETTINGS, TODAY, 7);
    expect(d7.count).toBe(2);
    expect(d7.total).toBe(10);
    expect(d7.excluded).toEqual(["JPY"]);
    const d30 = upcomingTotal(list, SETTINGS, TODAY, 30);
    // 10 (monthly a, again on 07-12 is outside) + 100 + 30 (SGD) = 140
    expect(d30.count).toBe(4);
    expect(d30.total).toBeCloseTo(140, 6);
  });

  it("formats money with the ISO code", () => {
    expect(formatMoney(1234.5, "USD")).toBe("USD 1,234.50");
  });
});
