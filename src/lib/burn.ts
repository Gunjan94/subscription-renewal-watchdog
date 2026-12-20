import { isPaying, isTrialActive, upcoming, type Occurrence } from "./renewal";
import type { Category, ISODate, Interval, Settings, Subscription } from "./types";

const MONTHS_PER_YEAR = 12;

/** Monthly cost of one billing amount. Weekly uses 52 weeks per year. */
export function monthlyEquivalent(amount: number, interval: Interval): number {
  switch (interval) {
    case "weekly":
      return (amount * 52) / MONTHS_PER_YEAR;
    case "monthly":
      return amount;
    case "quarterly":
      return amount / 3;
    case "semiannual":
      return amount / 6;
    case "yearly":
      return amount / MONTHS_PER_YEAR;
  }
}

export function annualEquivalent(amount: number, interval: Interval): number {
  return monthlyEquivalent(amount, interval) * MONTHS_PER_YEAR;
}

/** Convert with the manual rate table. Returns null when no rate is known. */
export function toBase(amount: number, currency: string, settings: Settings): number | null {
  if (currency === settings.baseCurrency) return amount;
  const rate = settings.rates[currency];
  return typeof rate === "number" && rate > 0 ? amount * rate : null;
}

export interface CurrencyTotal {
  currency: string;
  monthly: number;
  annual: number;
  count: number;
}

export interface CategoryTotal {
  category: Category;
  monthly: number;
  count: number;
}

export interface BurnSummary {
  byCurrency: CurrencyTotal[];
  combined: {
    currency: string;
    monthly: number;
    annual: number;
    count: number;
    /** Currencies that have paying subscriptions but no manual rate, so they are left out of `combined`. */
    excluded: string[];
  };
  byCategory: CategoryTotal[];
  counts: { active: number; trial: number; paused: number; cancelled: number };
  /** Trials still running: what they add per month if they convert. */
  trialPending: { count: number; monthly: number };
}

export function computeBurn(subs: Subscription[], settings: Settings, today: ISODate): BurnSummary {
  const byCurrency = new Map<string, CurrencyTotal>();
  const byCategory = new Map<Category, CategoryTotal>();
  const excluded = new Set<string>();
  const counts = { active: 0, trial: 0, paused: 0, cancelled: 0 };
  let combinedMonthly = 0;
  let combinedCount = 0;
  let pendingCount = 0;
  let pendingMonthly = 0;

  for (const sub of subs) {
    const monthly = monthlyEquivalent(sub.amount, sub.interval);
    if (sub.status === "paused") counts.paused++;
    else if (sub.status === "cancelled") counts.cancelled++;
    else if (isTrialActive(sub, today)) counts.trial++;
    else counts.active++;

    if (isTrialActive(sub, today)) {
      const base = toBase(monthly, sub.currency, settings);
      pendingCount++;
      if (base !== null) pendingMonthly += base;
      continue;
    }
    if (!isPaying(sub, today)) continue;

    const entry = byCurrency.get(sub.currency) ?? {
      currency: sub.currency,
      monthly: 0,
      annual: 0,
      count: 0,
    };
    entry.monthly += monthly;
    entry.annual += monthly * MONTHS_PER_YEAR;
    entry.count += 1;
    byCurrency.set(sub.currency, entry);

    const base = toBase(monthly, sub.currency, settings);
    if (base === null) {
      excluded.add(sub.currency);
      continue;
    }
    combinedMonthly += base;
    combinedCount += 1;
    const cat = byCategory.get(sub.category) ?? { category: sub.category, monthly: 0, count: 0 };
    cat.monthly += base;
    cat.count += 1;
    byCategory.set(sub.category, cat);
  }

  return {
    byCurrency: [...byCurrency.values()].sort((a, b) => b.monthly - a.monthly),
    combined: {
      currency: settings.baseCurrency,
      monthly: combinedMonthly,
      annual: combinedMonthly * MONTHS_PER_YEAR,
      count: combinedCount,
      excluded: [...excluded].sort(),
    },
    byCategory: [...byCategory.values()].sort((a, b) => b.monthly - a.monthly),
    counts,
    trialPending: { count: pendingCount, monthly: pendingMonthly },
  };
}

export interface UpcomingTotal {
  days: number;
  count: number;
  /** Sum in the base currency of events that have a known rate. */
  total: number;
  currency: string;
  excluded: string[];
  occurrences: Occurrence[];
}

export function upcomingTotal(
  subs: Subscription[],
  settings: Settings,
  today: ISODate,
  days: number,
): UpcomingTotal {
  const occurrences = upcoming(subs, today, days);
  let total = 0;
  const excluded = new Set<string>();
  for (const o of occurrences) {
    const base = toBase(o.amount, o.currency, settings);
    if (base === null) excluded.add(o.currency);
    else total += base;
  }
  return {
    days,
    count: occurrences.length,
    total,
    currency: settings.baseCurrency,
    excluded: [...excluded].sort(),
    occurrences,
  };
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "code",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
      .format(amount)
      .replace(/\u00a0/g, " ");
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}
