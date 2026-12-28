import { addDays, addMonths, diffDays, monthsBetween } from "./dates";
import type { ISODate, Interval, Subscription } from "./types";

/** Months per billing interval. Weekly is handled in days. */
export const INTERVAL_MONTHS: Record<Interval, number | null> = {
  weekly: null,
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
};

export type OccurrenceKind = "renewal" | "trial-end";

export interface Occurrence {
  subscriptionId: string;
  merchant: string;
  amount: number;
  currency: string;
  interval: Interval;
  date: ISODate;
  kind: OccurrenceKind;
  daysUntil: number;
}

/** The k-th billing date counted from the anchor (k = 0 is the anchor itself). */
export function occurrenceAt(anchor: ISODate, interval: Interval, k: number): ISODate {
  const months = INTERVAL_MONTHS[interval];
  return months === null ? addDays(anchor, 7 * k) : addMonths(anchor, months * k);
}

/** Smallest k >= 0 whose billing date is on or after `date`. */
export function firstIndexOnOrAfter(anchor: ISODate, interval: Interval, date: ISODate): number {
  if (anchor >= date) return 0;
  const months = INTERVAL_MONTHS[interval];
  if (months === null) return Math.ceil(diffDays(anchor, date) / 7);
  let k = Math.max(0, Math.floor(monthsBetween(anchor, date) / months) - 1);
  while (occurrenceAt(anchor, interval, k) < date) k++;
  return k;
}

export function isTrialActive(sub: Subscription, today: ISODate): boolean {
  return sub.status === "trial" && sub.trialEnd !== null && sub.trialEnd >= today;
}

/** While a trial runs, the trial end is the first charge. Otherwise the stored renewal date. */
export function effectiveAnchor(sub: Subscription): ISODate {
  return sub.status === "trial" && sub.trialEnd ? sub.trialEnd : sub.renewalDate;
}

/** Active, or a trial whose end date has already passed (it has converted to paid). */
export function isPaying(sub: Subscription, today: ISODate): boolean {
  return sub.status === "active" || (sub.status === "trial" && !isTrialActive(sub, today));
}

/** All billing events in the inclusive range [from, to]. Paused and cancelled subscriptions have none. */
export function occurrencesBetween(
  sub: Subscription,
  from: ISODate,
  to: ISODate,
  today: ISODate = from,
): Occurrence[] {
  if (sub.status === "cancelled" || sub.status === "paused") return [];
  if (to < from) return [];
  const anchor = effectiveAnchor(sub);
  const trialRunning = isTrialActive(sub, today);
  const out: Occurrence[] = [];
  let k = firstIndexOnOrAfter(anchor, sub.interval, from);
  for (let guard = 0; guard < 800; guard++, k++) {
    const date = occurrenceAt(anchor, sub.interval, k);
    if (date > to) break;
    out.push({
      subscriptionId: sub.id,
      merchant: sub.merchant,
      amount: sub.amount,
      currency: sub.currency,
      interval: sub.interval,
      date,
      kind: k === 0 && trialRunning ? "trial-end" : "renewal",
      daysUntil: diffDays(today, date),
    });
  }
  return out;
}

export function nextOccurrence(sub: Subscription, today: ISODate): Occurrence | null {
  // Look a year ahead, or as far as a future anchor, which is itself the next date.
  const anchor = effectiveAnchor(sub);
  const horizon = addDays(today, 400);
  const found = occurrencesBetween(sub, today, anchor > horizon ? anchor : horizon, today);
  return found[0] ?? null;
}

/** Upcoming billing events for all subscriptions within `days` days of today, soonest first. */
export function upcoming(subs: Subscription[], today: ISODate, days: number): Occurrence[] {
  const to = addDays(today, days);
  return subs
    .flatMap((s) => occurrencesBetween(s, today, to, today))
    .sort((a, b) => a.date.localeCompare(b.date) || a.merchant.localeCompare(b.merchant));
}
