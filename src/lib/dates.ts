import type { ISODate } from "./types";

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const MONTH_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidParts(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

export function toISO(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function parseISO(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  return isValidParts(y, m, d) ? { y, m, d } : null;
}

export function isISODate(value: unknown): value is ISODate {
  return typeof value === "string" && parseISO(value) !== null;
}

/** Today's date in the browser's local timezone. */
export function todayISO(now: Date = new Date()): ISODate {
  return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function toUTC(iso: ISODate): number {
  const p = parseISO(iso);
  if (!p) throw new Error(`Invalid date: ${iso}`);
  return Date.UTC(p.y, p.m - 1, p.d);
}

export function addDays(iso: ISODate, days: number): ISODate {
  const t = new Date(toUTC(iso) + days * 86_400_000);
  return toISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / 86_400_000);
}

/** Add months and clamp to the month end (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(iso: ISODate, months: number): ISODate {
  const p = parseISO(iso);
  if (!p) throw new Error(`Invalid date: ${iso}`);
  const total = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return toISO(y, m, Math.min(p.d, daysInMonth(y, m)));
}

/** Calendar month difference ignoring days: (2025-03-31) - (2025-01-01) = 2. */
export function monthsBetween(a: ISODate, b: ISODate): number {
  const pa = parseISO(a);
  const pb = parseISO(b);
  if (!pa || !pb) throw new Error("Invalid date");
  return (pb.y - pa.y) * 12 + (pb.m - pa.m);
}

export function formatDate(iso: ISODate): string {
  const p = parseISO(iso);
  if (!p) return iso;
  return `${p.d} ${MONTH_NAMES[p.m - 1]} ${p.y}`;
}

export function formatShort(iso: ISODate): string {
  const p = parseISO(iso);
  if (!p) return iso;
  return `${p.d} ${MONTH_NAMES[p.m - 1]}`;
}

export function weekday(iso: ISODate): string {
  const p = parseISO(iso);
  if (!p) return "";
  return WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay()];
}

export function monthKey(iso: ISODate): string {
  return iso.slice(0, 7);
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_LONG[m - 1]} ${y}`;
}

export function describeDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (days < 0) return `${-days} days ago`;
  return `in ${days} days`;
}

/** Compact UTC timestamp for ICS: 20250315T093000Z. */
export function icsTimestamp(now: Date): string {
  return (
    `${pad(now.getUTCFullYear(), 4)}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`
  );
}
