import { describe, expect, it } from "vitest";
import { alarmTrigger, escapeIcsText, foldLine, generateIcs } from "../src/lib/ics";
import { TODAY, sub } from "./helpers";

const NOW = new Date(Date.UTC(2025, 5, 10, 1, 2, 3));
const unfold = (ics: string) => ics.replace(/\r\n /g, "");

describe("ICS generation", () => {
  const subs = [
    sub({ id: "n1", merchant: "Net;flix, Inc", amount: 15.49, renewalDate: "2025-06-15", notes: "line one\nline two" }),
    sub({ id: "t1", merchant: "Headspace", amount: 69.99, interval: "yearly", status: "trial", trialEnd: "2025-06-12", renewalDate: "2025-06-12" }),
    sub({ id: "x1", merchant: "Cancelled Co", status: "cancelled" }),
  ];

  it("produces a valid calendar envelope with CRLF line endings", () => {
    const ics = generateIcs(subs, { today: TODAY, alarmDays: [3], horizonMonths: 2, now: NOW });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).not.toMatch(/[^\r]\n/);
    expect(ics).toContain("PRODID:-//Subscription Renewal Watchdog//EN");
  });

  it("creates all-day events for renewals and trial ends within the horizon and skips cancelled items", () => {
    const ics = unfold(generateIcs(subs, { today: TODAY, alarmDays: [3], horizonMonths: 2, now: NOW }));
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3); // Headspace trial end, Netflix 06-15 and 07-15 (08-15 is past the 2-month horizon)
    expect(ics).toContain("DTSTART;VALUE=DATE:20250612");
    expect(ics).toContain("DTEND;VALUE=DATE:20250613");
    expect(ics).toContain("SUMMARY:Trial ends: Headspace (first charge USD 69.99)");
    expect(ics).toContain("DTSTART;VALUE=DATE:20250615");
    expect(ics).toContain("DTSTART;VALUE=DATE:20250715");
    expect(ics).toContain("DTSTAMP:20250610T010203Z");
    expect(ics).not.toContain("Cancelled Co");
  });

  it("gives every event a unique, stable UID", () => {
    const a = generateIcs(subs, { today: TODAY, alarmDays: [], horizonMonths: 3, now: NOW });
    const b = generateIcs(subs, { today: TODAY, alarmDays: [], horizonMonths: 3, now: new Date() });
    const uids = (s: string) => [...s.matchAll(/^UID:(.+)$/gm)].map((m) => m[1]);
    expect(new Set(uids(a)).size).toBe(uids(a).length);
    expect(uids(a)).toEqual(uids(b));
  });

  it("adds one VALARM per requested lead time with morning triggers", () => {
    const ics = generateIcs([subs[0]], { today: TODAY, alarmDays: [7, 1, 0], horizonMonths: 1, now: NOW });
    const events = ics.split("BEGIN:VEVENT").length - 1;
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(events * 3);
    expect(ics).toContain("TRIGGER:-P6DT15H");
    expect(ics).toContain("TRIGGER:-PT15H");
    expect(ics).toContain("TRIGGER:PT9H");
    expect(ics).toContain("ACTION:DISPLAY");
  });

  it("omits alarms when none are requested", () => {
    expect(generateIcs(subs, { today: TODAY, alarmDays: [], horizonMonths: 1, now: NOW })).not.toContain("VALARM");
  });

  it("escapes text and keeps lines within 75 octets", () => {
    const ics = generateIcs(subs, { today: TODAY, alarmDays: [1], horizonMonths: 1, now: NOW });
    expect(ics).toContain("Net\\;flix\\, Inc");
    expect(unfold(ics)).toContain("Notes: line one\\nline two");
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("returns an empty calendar when nothing is due", () => {
    const ics = generateIcs([], { today: TODAY, alarmDays: [1], horizonMonths: 12, now: NOW });
    expect(ics).not.toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VCALENDAR");
  });
});

describe("ICS helpers", () => {
  it("escapes backslashes, semicolons, commas and newlines", () => {
    expect(escapeIcsText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
  });

  it("escapes a lone carriage return and CRLF as one newline", () => {
    expect(escapeIcsText("a\rb")).toBe("a\\nb");
    expect(escapeIcsText("a\r\nb")).toBe("a\\nb");
  });

  it("folds long lines without splitting multi-byte characters", () => {
    const line = "SUMMARY:" + "é".repeat(60);
    const folded = foldLine(line);
    expect(folded).toContain("\r\n ");
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
  });

  it("computes alarm triggers for a 09:00 reminder", () => {
    expect(alarmTrigger(3)).toBe("-P2DT15H");
    expect(alarmTrigger(0)).toBe("PT9H");
    expect(alarmTrigger(0, 0)).toBe("PT0S");
    expect(alarmTrigger(2, 0)).toBe("-P2D");
  });
});
