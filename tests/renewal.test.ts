import { describe, expect, it } from "vitest";
import { addDays, addMonths, diffDays } from "../src/lib/dates";
import { effectiveAnchor, nextOccurrence, occurrenceAt, occurrencesBetween, upcoming } from "../src/lib/renewal";
import { TODAY, sub } from "./helpers";

describe("date arithmetic", () => {
  it("clamps month-end dates and recovers the anchor day", () => {
    expect(addMonths("2025-01-31", 1)).toBe("2025-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2025-01-31", 2)).toBe("2025-03-31");
    expect(addMonths("2025-11-30", 3)).toBe("2026-02-28");
    expect(addMonths("2025-03-15", -4)).toBe("2024-11-15");
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
    expect(diffDays("2025-06-10", "2025-07-10")).toBe(30);
    expect(diffDays("2025-06-10", "2025-06-08")).toBe(-2);
  });
});

describe("renewal calculation", () => {
  it("counts billing dates from the anchor, not from the previous clamped date", () => {
    expect([0, 1, 2, 3].map((k) => occurrenceAt("2025-01-31", "monthly", k))).toEqual([
      "2025-01-31",
      "2025-02-28",
      "2025-03-31",
      "2025-04-30",
    ]);
    expect(occurrenceAt("2025-06-10", "weekly", 3)).toBe("2025-07-01");
    expect(occurrenceAt("2024-02-29", "yearly", 1)).toBe("2025-02-28");
  });

  it("keeps a future anchor as the next renewal", () => {
    expect(nextOccurrence(sub({ renewalDate: "2025-06-15" }), TODAY)).toMatchObject({ date: "2025-06-15", daysUntil: 5, kind: "renewal" });
  });

  it("rolls a past anchor forward by whole intervals", () => {
    expect(nextOccurrence(sub({ renewalDate: "2025-01-12" }), TODAY)?.date).toBe("2025-06-12");
    expect(nextOccurrence(sub({ renewalDate: "2023-03-01", interval: "yearly" }), TODAY)?.date).toBe("2026-03-01");
    expect(nextOccurrence(sub({ renewalDate: "2025-01-31", interval: "monthly" }), "2025-02-01")?.date).toBe("2025-02-28");
    expect(nextOccurrence(sub({ renewalDate: "2025-05-01", interval: "weekly" }), TODAY)?.date).toBe("2025-06-12");
    expect(nextOccurrence(sub({ renewalDate: "2024-12-20", interval: "quarterly" }), TODAY)?.date).toBe("2025-06-20");
    expect(nextOccurrence(sub({ renewalDate: "2024-12-09", interval: "semiannual" }), TODAY)?.date).toBe("2025-12-09");
  });

  it("returns a far-future anchor instead of nothing", () => {
    expect(nextOccurrence(sub({ renewalDate: "2030-01-15" }), TODAY)).toMatchObject({ date: "2030-01-15", kind: "renewal" });
    expect(nextOccurrence(sub({ renewalDate: "2030-01-15", status: "cancelled" }), TODAY)).toBeNull();
  });

  it("treats today as due today", () => {
    expect(nextOccurrence(sub({ renewalDate: TODAY }), TODAY)).toMatchObject({ date: TODAY, daysUntil: 0 });
  });

  it("uses the trial end as the first charge while a trial runs", () => {
    const trial = sub({ status: "trial", trialEnd: "2025-06-13", renewalDate: "2025-06-13" });
    expect(effectiveAnchor(trial)).toBe("2025-06-13");
    expect(nextOccurrence(trial, TODAY)).toMatchObject({ date: "2025-06-13", kind: "trial-end" });
    const list = occurrencesBetween(trial, TODAY, "2025-07-31", TODAY);
    expect(list.map((o) => [o.date, o.kind])).toEqual([
      ["2025-06-13", "trial-end"],
      ["2025-07-13", "renewal"],
    ]);
  });

  it("treats an expired trial as a normal subscription", () => {
    const ended = sub({ status: "trial", trialEnd: "2025-06-01", renewalDate: "2025-06-01" });
    expect(nextOccurrence(ended, TODAY)).toMatchObject({ date: "2025-07-01", kind: "renewal" });
  });

  it("returns nothing for paused and cancelled subscriptions", () => {
    expect(nextOccurrence(sub({ status: "paused" }), TODAY)).toBeNull();
    expect(nextOccurrence(sub({ status: "cancelled" }), TODAY)).toBeNull();
  });

  it("lists every weekly charge inside the window and sorts across subscriptions", () => {
    const weekly = sub({ id: "w", merchant: "Weekly", interval: "weekly", renewalDate: "2025-06-11" });
    const monthly = sub({ id: "m", merchant: "Monthly", renewalDate: "2025-06-20" });
    const list = upcoming([monthly, weekly], TODAY, 14);
    expect(list.map((o) => `${o.date} ${o.merchant}`)).toEqual([
      "2025-06-11 Weekly",
      "2025-06-18 Weekly",
      "2025-06-20 Monthly",
    ]);
  });
});
