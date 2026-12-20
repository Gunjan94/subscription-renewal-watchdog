import type { Settings, Subscription } from "../src/lib/types";

export const TODAY = "2025-06-10";

export function sub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: "s1",
    merchant: "Netflix",
    amount: 10,
    currency: "USD",
    interval: "monthly",
    category: "Streaming",
    status: "active",
    renewalDate: "2025-06-15",
    trialEnd: null,
    notes: "",
    source: "manual",
    createdAt: "2025-01-01T00:00:00.000Z",
    ...overrides,
  };
}

export const SETTINGS: Settings = { baseCurrency: "USD", rates: { SGD: 0.75, EUR: 1.1 }, numericDateOrder: "DMY" };
