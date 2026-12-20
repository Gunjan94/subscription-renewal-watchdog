import { useState } from "react";
import { Card } from "../components/ui";
import type { ISODate, Settings, Subscription } from "../lib/types";

interface Props {
  subs: Subscription[];
  settings: Settings;
  today: ISODate;
  onChange: (patch: Partial<Settings>) => void;
  onLoadSamples: () => void;
  onRemoveSamples: () => void;
  onClearAll: () => void;
}

export function SettingsView({ subs, settings, onChange, onLoadSamples, onRemoveSamples, onClearAll }: Props) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [text, setText] = useState<Record<string, string>>({});
  const [baseText, setBaseText] = useState(settings.baseCurrency);

  const currencies = [...new Set([...subs.map((s) => s.currency), ...Object.keys(settings.rates)])]
    .filter((c) => c !== settings.baseCurrency)
    .sort();
  const hasSamples = subs.some((s) => s.source === "sample");

  function setRate(currency: string, value: string) {
    setText((t) => ({ ...t, [currency]: value }));
    const n = Number(value);
    const rates = { ...settings.rates };
    if (value.trim() !== "" && Number.isFinite(n) && n > 0) rates[currency] = n;
    else delete rates[currency];
    onChange({ rates });
  }

  return (
    <div className="stack">
      <Card title="Currency">
        <p className="muted">
          The app makes no network calls, so it cannot look up exchange rates. Enter the rates you want to use. Subscriptions in a currency without a rate are listed per currency but left out of combined totals.
        </p>
        <label className="field narrow">
          <span>Base currency</span>
          <input
            value={baseText}
            maxLength={3}
            onChange={(e) => {
              const v = e.target.value.toUpperCase();
              setBaseText(v);
              if (/^[A-Z]{3}$/.test(v)) onChange({ baseCurrency: v });
            }}
          />
        </label>
        {currencies.length === 0 ? (
          <p className="muted">All subscriptions use the base currency.</p>
        ) : (
          <div className="rates">
            {currencies.map((c) => (
              <label className="field" key={c}>
                <span>1 {c} = ? {settings.baseCurrency}</span>
                <input
                  inputMode="decimal"
                  data-testid={`rate-${c}`}
                  value={text[c] ?? (settings.rates[c] === undefined ? "" : String(settings.rates[c]))}
                  placeholder="no rate"
                  onChange={(e) => setRate(c, e.target.value)}
                />
              </label>
            ))}
          </div>
        )}
      </Card>

      <Card title="Import behaviour">
        <label className="field narrow">
          <span>Read numeric dates like 03/04/2025 as</span>
          <select value={settings.numericDateOrder} onChange={(e) => onChange({ numericDateOrder: e.target.value as Settings["numericDateOrder"] })}>
            <option value="DMY">Day / month / year</option>
            <option value="MDY">Month / day / year</option>
          </select>
        </label>
      </Card>

      <Card title="Data">
        <p className="muted">{subs.length} subscription{subs.length === 1 ? "" : "s"} stored in this browser.</p>
        <div className="btn-row">
          <button className="btn btn-secondary" onClick={onLoadSamples}>Load sample subscriptions</button>
          <button className="btn btn-ghost" disabled={!hasSamples} onClick={onRemoveSamples}>Remove sample subscriptions</button>
          <span className="spacer" />
          <button
            className={`btn ${confirmClear ? "btn-danger" : "btn-ghost"}`}
            onClick={() => {
              if (confirmClear) {
                onClearAll();
                setConfirmClear(false);
              } else setConfirmClear(true);
            }}
          >
            {confirmClear ? "Confirm: delete everything" : "Clear all data"}
          </button>
        </div>
      </Card>
    </div>
  );
}
