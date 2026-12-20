import { useCallback, useEffect, useState } from "react";
import { Editor } from "./components/Editor";
import { Icon } from "./components/ui";
import { formatDate } from "./lib/dates";
import { newId } from "./lib/storage";
import type { Subscription } from "./lib/types";
import { useStore, useToday } from "./state/useStore";
import { ExportView } from "./views/ExportView";
import { ImportView } from "./views/ImportView";
import { Overview } from "./views/Overview";
import { SettingsView } from "./views/SettingsView";
import { Subscriptions } from "./views/Subscriptions";
import { Timeline } from "./views/Timeline";

type View = "overview" | "timeline" | "subscriptions" | "import" | "export" | "settings";

const NAV: { id: View; label: string; icon: "overview" | "timeline" | "list" | "import" | "export" | "settings" }[] = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "timeline", label: "Timeline", icon: "timeline" },
  { id: "subscriptions", label: "Subscriptions", icon: "list" },
  { id: "import", label: "Import receipts", icon: "import" },
  { id: "export", label: "Export & backup", icon: "export" },
  { id: "settings", label: "Settings", icon: "settings" },
];

const TITLES: Record<View, string> = {
  overview: "Command centre",
  timeline: "Renewal timeline",
  subscriptions: "Subscriptions",
  import: "Import receipts",
  export: "Export & backup",
  settings: "Settings",
};

export default function App() {
  const store = useStore();
  const today = useToday();
  const { subscriptions, settings } = store.state;
  const [view, setView] = useState<View>("overview");
  const [editing, setEditing] = useState<{ sub: Subscription | null } | null>(null);
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const openEdit = useCallback(
    (id: string) => {
      const sub = subscriptions.find((s) => s.id === id);
      if (sub) setEditing({ sub });
    },
    [subscriptions],
  );

  const hasSamples = subscriptions.some((s) => s.source === "sample");
  const closeEditor = useCallback(() => setEditing(null), []);

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <span className="brand-mark"><Icon name="brand" size={22} /></span>
          <div>
            <strong>Renewal Watchdog</strong>
            <small>Subscription command centre</small>
          </div>
        </div>
        <nav aria-label="Main">
          {NAV.map((n) => (
            <button key={n.id} className={`nav-item ${view === n.id ? "active" : ""}`} aria-current={view === n.id ? "page" : undefined} onClick={() => setView(n.id)}>
              <Icon name={n.icon} />
              {n.label}
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <span className="privacy"><Icon name="lock" size={14} /> Local only. No account, no network.</span>
          <small>Data stays in this browser. Use Export & backup to keep a copy.</small>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{TITLES[view]}</h1>
            <p className="muted">{formatDate(today)}</p>
          </div>
          <button className="btn btn-primary" data-testid="add-btn" onClick={() => setEditing({ sub: null })}>
            <Icon name="plus" /> Add subscription
          </button>
        </header>

        {hasSamples && view !== "settings" && (
          <div className="banner" data-testid="sample-banner">
            <Icon name="info" />
            <span>You are looking at sample subscriptions. Dates are relative to today.</span>
            <button className="link" onClick={() => { store.removeSamples(); setToast("Sample subscriptions removed"); }}>
              Remove samples
            </button>
          </div>
        )}

        {view === "overview" && (
          <Overview subs={subscriptions} settings={settings} today={today} onEdit={openEdit} onNavigate={setView} />
        )}
        {view === "timeline" && <Timeline subs={subscriptions} settings={settings} today={today} onEdit={openEdit} />}
        {view === "subscriptions" && (
          <Subscriptions subs={subscriptions} settings={settings} today={today} onEdit={openEdit} onAdd={() => setEditing({ sub: null })} />
        )}
        {view === "import" && (
          <ImportView
            subs={subscriptions}
            settings={settings}
            today={today}
            onAdd={(s) => {
              store.upsert({ ...s, id: newId() });
              setToast(`Added ${s.merchant}`);
            }}
            onUpdate={(s) => {
              store.upsert(s);
              setToast(`Updated ${s.merchant}`);
            }}
            onOpenList={() => setView("subscriptions")}
          />
        )}
        {view === "export" && (
          <ExportView
            subs={subscriptions}
            settings={settings}
            today={today}
            onImport={(subs, s, mode) => store.importSubscriptions(subs, s, mode)}
          />
        )}
        {view === "settings" && (
          <SettingsView
            subs={subscriptions}
            settings={settings}
            today={today}
            onChange={store.updateSettings}
            onLoadSamples={() => { store.loadSamples(today); setToast("Sample subscriptions loaded"); }}
            onRemoveSamples={() => { store.removeSamples(); setToast("Sample subscriptions removed"); }}
            onClearAll={() => { store.clearAll(); setToast("All data cleared"); }}
          />
        )}
      </main>

      {editing && (
        <Editor
          key={editing.sub?.id ?? "new"}
          sub={editing.sub}
          today={today}
          baseCurrency={settings.baseCurrency}
          onClose={closeEditor}
          onSave={(s) => {
            store.upsert(s);
            setEditing(null);
            setToast(`Saved ${s.merchant}`);
          }}
          onDelete={(id) => {
            store.remove(id);
            setEditing(null);
            setToast("Subscription deleted");
          }}
        />
      )}

      <div className="toast-region" aria-live="polite" data-testid="toast">
        {toast && <div className="toast">{toast}</div>}
      </div>
    </div>
  );
}
