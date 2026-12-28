import { addDays, formatDate, icsTimestamp, addMonths } from "./dates";
import { formatMoney, monthlyEquivalent } from "./burn";
import { INTERVAL_LABELS, type ISODate, type Subscription } from "./types";
import { occurrencesBetween } from "./renewal";

export interface IcsOptions {
  today: ISODate;
  /** Reminders, in whole days before the event. 0 means the morning of the event. */
  alarmDays: number[];
  /** How far ahead to generate events. */
  horizonMonths: number;
  /** Timestamp written to DTSTAMP. Injectable for tests. */
  now?: Date;
  /** Local time of day for alarms, in hours (0-23). */
  alarmHour?: number;
}

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n?|\n/g, "\\n");
}

/** Fold a content line at 75 octets, continuing with a leading space, without splitting a UTF-8 character. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = "";
      currentBytes = 0;
      limit = 74; // continuation lines carry a leading space
    }
    current += ch;
    currentBytes += bytes;
  }
  if (current) parts.push(current);
  return parts.join("\r\n ");
}

/**
 * VALARM trigger for an all-day event that starts at 00:00.
 * Alarm time is `alarmHour` on the day that is `daysBefore` days earlier.
 */
export function alarmTrigger(daysBefore: number, alarmHour = 9): string {
  if (daysBefore <= 0) return alarmHour === 0 ? "PT0S" : `PT${alarmHour}H`;
  if (alarmHour === 0) return `-P${daysBefore}D`;
  return daysBefore === 1 ? `-PT${24 - alarmHour}H` : `-P${daysBefore - 1}DT${24 - alarmHour}H`;
}

const compact = (iso: ISODate) => iso.replace(/-/g, "");

function eventLines(
  sub: Subscription,
  date: ISODate,
  kind: "renewal" | "trial-end",
  options: IcsOptions,
  stamp: string,
): string[] {
  const money = formatMoney(sub.amount, sub.currency);
  const summary =
    kind === "trial-end"
      ? `Trial ends: ${sub.merchant} (first charge ${money})`
      : `Renews: ${sub.merchant} (${money})`;
  const description = [
    kind === "trial-end"
      ? `The free trial for ${sub.merchant} ends on ${formatDate(date)}. Cancel before then to avoid the first charge of ${money}.`
      : `${sub.merchant} renews on ${formatDate(date)} for ${money}.`,
    `Billing: ${INTERVAL_LABELS[sub.interval]} (about ${formatMoney(monthlyEquivalent(sub.amount, sub.interval), sub.currency)} per month)`,
    `Category: ${sub.category}`,
    sub.notes ? `Notes: ${sub.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const lines = [
    "BEGIN:VEVENT",
    `UID:${sub.id}-${date}-${kind}@subscription-renewal-watchdog`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(date)}`,
    `DTEND;VALUE=DATE:${compact(addDays(date, 1))}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `CATEGORIES:${escapeIcsText(sub.category)}`,
    "TRANSP:TRANSPARENT",
  ];
  const days = [...new Set(options.alarmDays)].filter((d) => Number.isInteger(d) && d >= 0).sort((a, b) => b - a);
  for (const d of days) {
    lines.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(d === 0 ? `${summary} today` : `${summary} in ${d} day${d === 1 ? "" : "s"}`)}`,
      `TRIGGER:${alarmTrigger(d, options.alarmHour ?? 9)}`,
      "END:VALARM",
    );
  }
  lines.push("END:VEVENT");
  return lines;
}

/** Build an iCalendar file with one all-day event per upcoming renewal or trial end. */
export function generateIcs(subs: Subscription[], options: IcsOptions): string {
  const now = options.now ?? new Date();
  const stamp = icsTimestamp(now);
  const to = addMonths(options.today, options.horizonMonths);
  const events = subs
    .flatMap((s) =>
      occurrencesBetween(s, options.today, to, options.today).map((o) => ({ sub: s, occ: o })),
    )
    .sort((a, b) => a.occ.date.localeCompare(b.occ.date) || a.sub.merchant.localeCompare(b.sub.merchant));

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Subscription Renewal Watchdog//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Subscription renewals",
  ];
  for (const { sub, occ } of events) lines.push(...eventLines(sub, occ.date, occ.kind, options, stamp));
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
