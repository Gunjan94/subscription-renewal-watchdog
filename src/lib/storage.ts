import { isISODate } from "./dates";
import {
  CATEGORIES,
  DEFAULT_SETTINGS,
  INTERVALS,
  SOURCES,
  STATUSES,
  type AppState,
  type Category,
  type Interval,
  type Settings,
  type Source,
  type Status,
  type Subscription,
} from "./types";

export const STORAGE_KEY = "subscription-renewal-watchdog.v1";
export const EXPORT_FORMAT = "subscription-renewal-watchdog";

export class ImportError extends Error {}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/** Validate one record from storage or an imported file. Returns null when it cannot be repaired. */
export function sanitizeSubscription(value: unknown): Subscription | null {
  if (!isRecord(value)) return null;
  const merchant = typeof value.merchant === "string" ? value.merchant.trim().slice(0, 120) : "";
  const amount = typeof value.amount === "number" ? value.amount : Number(value.amount);
  const currency = typeof value.currency === "string" ? value.currency.trim().toUpperCase() : "";
  if (!merchant || !Number.isFinite(amount) || amount < 0 || !/^[A-Z]{3}$/.test(currency)) return null;
  if (!isISODate(value.renewalDate)) return null;
  const trialEnd = isISODate(value.trialEnd) ? value.trialEnd : null;
  const id = typeof value.id === "string" && value.id ? value.id.slice(0, 80) : newId();
  return {
    id,
    merchant,
    amount: Math.round(amount * 100) / 100,
    currency,
    interval: oneOf<Interval>(INTERVALS, value.interval) ? value.interval : "monthly",
    category: oneOf<Category>(CATEGORIES, value.category) ? value.category : "Other",
    status: oneOf<Status>(STATUSES, value.status) ? value.status : "active",
    renewalDate: value.renewalDate,
    trialEnd,
    notes: typeof value.notes === "string" ? value.notes.slice(0, 2000) : "",
    source: oneOf<Source>(SOURCES, value.source) ? value.source : "import",
    createdAt: typeof value.createdAt === "string" ? value.createdAt : new Date().toISOString(),
  };
}

export function sanitizeSettings(value: unknown): Settings {
  if (!isRecord(value)) return { ...DEFAULT_SETTINGS, rates: {} };
  const base = typeof value.baseCurrency === "string" && /^[A-Za-z]{3}$/.test(value.baseCurrency) ? value.baseCurrency.toUpperCase() : DEFAULT_SETTINGS.baseCurrency;
  const rates: Record<string, number> = {};
  if (isRecord(value.rates)) {
    for (const [k, v] of Object.entries(value.rates)) {
      if (/^[A-Z]{3}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v > 0) rates[k] = v;
    }
  }
  return {
    baseCurrency: base,
    rates,
    numericDateOrder: value.numericDateOrder === "MDY" ? "MDY" : "DMY",
  };
}

export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function emptyState(): AppState {
  return { version: 1, subscriptions: [], settings: { ...DEFAULT_SETTINGS, rates: {} }, seeded: false };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function loadState(storage: StorageLike | null): AppState {
  if (!storage) return emptyState();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return emptyState();
    const subs = Array.isArray(parsed.subscriptions)
      ? parsed.subscriptions.map(sanitizeSubscription).filter((s): s is Subscription => s !== null)
      : [];
    return {
      version: 1,
      subscriptions: subs,
      settings: sanitizeSettings(parsed.settings),
      seeded: parsed.seeded === true,
    };
  } catch {
    return emptyState();
  }
}

export function saveState(storage: StorageLike | null, state: AppState): void {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage may be full or blocked. The in-memory state stays usable.
  }
}

/** JSON backup file contents. */
export function serializeBackup(state: Pick<AppState, "subscriptions" | "settings">, now = new Date()): string {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: 1,
      exportedAt: now.toISOString(),
      settings: state.settings,
      subscriptions: state.subscriptions,
    },
    null,
    2,
  );
}

export interface ParsedBackup {
  subscriptions: Subscription[];
  settings: Settings | null;
  skipped: number;
}

/** Read a backup file. Throws ImportError with a readable message when the file is not usable. */
export function parseBackup(text: string): ParsedBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError("The file is not valid JSON.");
  }
  if (!isRecord(data) || data.format !== EXPORT_FORMAT) {
    throw new ImportError("This is not a Renewal Watchdog backup file.");
  }
  if (data.version !== 1) throw new ImportError(`Unsupported backup version: ${String(data.version)}.`);
  if (!Array.isArray(data.subscriptions)) throw new ImportError("The backup has no subscriptions list.");
  const seen = new Set<string>();
  const subscriptions = data.subscriptions
    .map(sanitizeSubscription)
    .filter((s): s is Subscription => s !== null)
    // Calendar UIDs and merge-by-id rely on unique ids, so a repeated id gets a fresh one.
    .map((s) => {
      const unique = seen.has(s.id) ? { ...s, id: newId() } : s;
      seen.add(unique.id);
      return unique;
    });
  return {
    subscriptions,
    settings: isRecord(data.settings) ? sanitizeSettings(data.settings) : null,
    skipped: data.subscriptions.length - subscriptions.length,
  };
}
