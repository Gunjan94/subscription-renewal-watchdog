import { annualEquivalent, monthlyEquivalent } from "./burn";
import { nextOccurrence } from "./renewal";
import type { ISODate, Subscription } from "./types";

export const CSV_COLUMNS = [
  "merchant",
  "category",
  "status",
  "amount",
  "currency",
  "interval",
  "monthly_equivalent",
  "annual_equivalent",
  "next_renewal",
  "trial_end",
  "stored_renewal_date",
  "source",
  "notes",
] as const;

/**
 * Quote a field per RFC 4180. Text that starts with = + - @ tab or CR gets a leading
 * apostrophe so spreadsheets do not run it as a formula.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function generateCsv(subs: Subscription[], today: ISODate): string {
  const rows = subs.map((s) => {
    const next = nextOccurrence(s, today);
    return [
      s.merchant,
      s.category,
      s.status,
      s.amount.toFixed(2),
      s.currency,
      s.interval,
      monthlyEquivalent(s.amount, s.interval).toFixed(2),
      annualEquivalent(s.amount, s.interval).toFixed(2),
      next?.date ?? "",
      s.trialEnd ?? "",
      s.renewalDate,
      s.source,
      s.notes,
    ];
  });
  return [CSV_COLUMNS.join(","), ...rows.map((r) => r.map((c) => csvCell(c)).join(","))].join("\r\n") + "\r\n";
}
