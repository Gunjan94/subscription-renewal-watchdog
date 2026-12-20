export const INTERVALS = ["weekly", "monthly", "quarterly", "semiannual", "yearly"] as const;
export type Interval = (typeof INTERVALS)[number];

export const INTERVAL_LABELS: Record<Interval, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  quarterly: "Every 3 months",
  semiannual: "Every 6 months",
  yearly: "Yearly",
};

export const STATUSES = ["active", "trial", "paused", "cancelled"] as const;
export type Status = (typeof STATUSES)[number];

export const CATEGORIES = [
  "Streaming",
  "Music",
  "Software",
  "Cloud & Storage",
  "News & Reading",
  "Fitness & Health",
  "Gaming",
  "Education",
  "Shopping & Membership",
  "Utilities & Telecom",
  "Finance",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export const SOURCES = ["sample", "email", "manual", "import"] as const;
export type Source = (typeof SOURCES)[number];

/** ISO calendar date, YYYY-MM-DD, no timezone. */
export type ISODate = string;

export interface Subscription {
  id: string;
  merchant: string;
  amount: number;
  currency: string;
  interval: Interval;
  category: Category;
  status: Status;
  /** Any known charge or renewal date. Future renewals are rolled forward from it. */
  renewalDate: ISODate;
  /** Last day of a free trial. While the trial is running it is the anchor for renewals. */
  trialEnd: ISODate | null;
  notes: string;
  source: Source;
  createdAt: string;
}

export interface Settings {
  baseCurrency: string;
  /** Manual exchange rates: units of baseCurrency per 1 unit of the key currency. */
  rates: Record<string, number>;
  /** How to read ambiguous numeric dates such as 03/04/2025. */
  numericDateOrder: "DMY" | "MDY";
}

export interface AppState {
  version: 1;
  subscriptions: Subscription[];
  settings: Settings;
  seeded: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  baseCurrency: "USD",
  rates: {},
  numericDateOrder: "DMY",
};
