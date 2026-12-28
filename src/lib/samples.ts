import { MONTH_LONG, MONTH_NAMES, addDays, parseISO, weekday } from "./dates";
import type { Category, ISODate, Interval, Settings, Status, Subscription } from "./types";

interface SampleRow {
  merchant: string;
  amount: number;
  currency: string;
  interval: Interval;
  category: Category;
  /** Days from today until the next charge (or trial end). */
  inDays: number;
  status?: Status;
  trialDays?: number;
  notes?: string;
}

const ROWS: SampleRow[] = [
  { merchant: "Netflix", amount: 15.49, currency: "USD", interval: "monthly", category: "Streaming", inDays: 2 },
  { merchant: "Spotify Premium", amount: 10.99, currency: "USD", interval: "monthly", category: "Music", inDays: 5 },
  { merchant: "iCloud+ 200GB", amount: 2.99, currency: "USD", interval: "monthly", category: "Cloud & Storage", inDays: 6 },
  { merchant: "ChatGPT Plus", amount: 20, currency: "USD", interval: "monthly", category: "Software", inDays: 9 },
  { merchant: "Gym membership", amount: 62, currency: "SGD", interval: "monthly", category: "Fitness & Health", inDays: 13, notes: "Annual fee waived if kept 12 months" },
  { merchant: "Notion Plus", amount: 96, currency: "USD", interval: "yearly", category: "Software", inDays: 17 },
  { merchant: "The Economist", amount: 189, currency: "EUR", interval: "yearly", category: "News & Reading", inDays: 28 },
  { merchant: "Duolingo Super", amount: 83.99, currency: "USD", interval: "yearly", category: "Education", inDays: 41 },
  { merchant: "NordVPN", amount: 59.4, currency: "USD", interval: "semiannual", category: "Software", inDays: 75 },
  { merchant: "Microsoft 365 Family", amount: 99.99, currency: "USD", interval: "yearly", category: "Software", inDays: 160 },
  { merchant: "Disney+", amount: 9.99, currency: "USD", interval: "monthly", category: "Streaming", inDays: 3, status: "trial", trialDays: 3, notes: "7-day free trial. Cancel before it ends." },
  { merchant: "Headspace", amount: 69.99, currency: "USD", interval: "yearly", category: "Fitness & Health", inDays: 11, status: "trial", trialDays: 11 },
  { merchant: "Xbox Game Pass", amount: 14.99, currency: "USD", interval: "monthly", category: "Gaming", inDays: 20, status: "paused" },
  { merchant: "Audible", amount: 14.95, currency: "USD", interval: "monthly", category: "News & Reading", inDays: 8, status: "cancelled", notes: "Cancelled, access until period end" },
];

export const SAMPLE_SETTINGS: Settings = {
  baseCurrency: "USD",
  rates: { SGD: 0.74, EUR: 1.08 },
  numericDateOrder: "DMY",
};

/** Sample subscriptions with dates relative to `today`, so the app always shows live upcoming renewals. */
export function sampleSubscriptions(today: ISODate): Subscription[] {
  return ROWS.map((row, i) => {
    const date = addDays(today, row.inDays);
    return {
      id: `sample-${i + 1}`,
      merchant: row.merchant,
      amount: row.amount,
      currency: row.currency,
      interval: row.interval,
      category: row.category,
      status: row.status ?? "active",
      renewalDate: date,
      trialEnd: row.status === "trial" ? addDays(today, row.trialDays ?? row.inDays) : null,
      notes: row.notes ?? "",
      source: "sample",
      createdAt: new Date().toISOString(),
    };
  });
}

/** Example receipts for the Import view. */
export const EXAMPLE_RECEIPT = `From: Netflix <billing@mailer.netflix.com>
Subject: Your Netflix receipt
Date: Tue, 3 Jun 2025 09:14:22 +0800

Hi there,

Thanks for being a member. Here is your receipt.

Plan: Premium (monthly)
Amount charged: S$ 22.98
Tax included: S$ 1.90

Your next billing date is 3 July 2025.
You can cancel any time from Account settings.`;

/** A free-trial email sent today, so the example never shows dates in the past. */
export function exampleTrial(today: ISODate): string {
  const sent = parseISO(today)!;
  const end = parseISO(addDays(today, 14))!;
  return `Subject: Welcome to Headspace - your free trial has started
From: Headspace <hello@headspace.com>
Date: ${weekday(today)}, ${sent.d} ${MONTH_NAMES[sent.m - 1]} ${sent.y} 18:02:00 +0000

Your 14-day free trial ends on ${end.d} ${MONTH_LONG[end.m - 1]} ${end.y}.
After the trial you will be charged $69.99 per year, renewing every 12 months.
Total due today: $0.00`;
}
