import { useCallback, useEffect, useState } from "react";
import { todayISO } from "../lib/dates";
import { SAMPLE_SETTINGS, sampleSubscriptions } from "../lib/samples";
import { emptyState, loadState, saveState } from "../lib/storage";
import type { AppState, ISODate, Settings, Subscription } from "../lib/types";

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function initialState(): AppState {
  const loaded = loadState(browserStorage());
  if (!loaded.seeded && loaded.subscriptions.length === 0) {
    return {
      ...loaded,
      seeded: true,
      subscriptions: sampleSubscriptions(todayISO()),
      settings: { ...SAMPLE_SETTINGS, rates: { ...SAMPLE_SETTINGS.rates } },
    };
  }
  return loaded;
}

/** Today's local date, refreshed when the tab regains focus or the clock passes midnight. */
export function useToday(): ISODate {
  const [today, setToday] = useState<ISODate>(() => todayISO());
  useEffect(() => {
    const refresh = () => setToday(todayISO());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}

export function useStore() {
  const [state, setState] = useState<AppState>(initialState);

  useEffect(() => {
    saveState(browserStorage(), state);
  }, [state]);

  const upsert = useCallback((sub: Subscription) => {
    setState((s) => {
      const exists = s.subscriptions.some((x) => x.id === sub.id);
      return {
        ...s,
        subscriptions: exists ? s.subscriptions.map((x) => (x.id === sub.id ? sub : x)) : [...s.subscriptions, sub],
      };
    });
  }, []);

  const remove = useCallback((id: string) => {
    setState((s) => ({ ...s, subscriptions: s.subscriptions.filter((x) => x.id !== id) }));
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setState((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
  }, []);

  /** Replace everything (backup restore) or merge by id. */
  const importSubscriptions = useCallback((subs: Subscription[], settings: Settings | null, mode: "replace" | "merge") => {
    setState((s) => {
      if (mode === "replace") {
        return { ...s, seeded: true, subscriptions: subs, settings: settings ?? s.settings };
      }
      const byId = new Map(s.subscriptions.map((x) => [x.id, x]));
      for (const sub of subs) byId.set(sub.id, sub);
      return { ...s, subscriptions: [...byId.values()], settings: settings ?? s.settings };
    });
  }, []);

  const loadSamples = useCallback((today: ISODate) => {
    setState((s) => ({
      ...s,
      seeded: true,
      subscriptions: [...s.subscriptions.filter((x) => x.source !== "sample"), ...sampleSubscriptions(today)],
      settings: { ...s.settings, rates: { ...SAMPLE_SETTINGS.rates, ...s.settings.rates } },
    }));
  }, []);

  const removeSamples = useCallback(() => {
    setState((s) => ({ ...s, subscriptions: s.subscriptions.filter((x) => x.source !== "sample") }));
  }, []);

  const clearAll = useCallback(() => {
    setState({ ...emptyState(), seeded: true });
  }, []);

  return { state, upsert, remove, updateSettings, importSubscriptions, loadSamples, removeSamples, clearAll };
}

export type Store = ReturnType<typeof useStore>;
