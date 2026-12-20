import { useMemo, useState } from "react";
import { Card, Icon } from "../components/ui";
import { generateCsv } from "../lib/csv";
import { downloadText, readTextFiles } from "../lib/download";
import { generateIcs } from "../lib/ics";
import { generateReport } from "../lib/report";
import { ImportError, parseBackup, serializeBackup } from "../lib/storage";
import type { ISODate, Settings, Subscription } from "../lib/types";
import { addMonths } from "../lib/dates";
import { occurrencesBetween } from "../lib/renewal";

interface Props {
  subs: Subscription[];
  settings: Settings;
  today: ISODate;
  onImport: (subs: Subscription[], settings: Settings | null, mode: "replace" | "merge") => void;
}

const ALARM_CHOICES = [
  { days: 0, label: "Morning of" },
  { days: 1, label: "1 day before" },
  { days: 3, label: "3 days before" },
  { days: 7, label: "7 days before" },
  { days: 14, label: "14 days before" },
];

export function ExportView({ subs, settings, today, onImport }: Props) {
  const [alarms, setAlarms] = useState<number[]>([1, 3, 7]);
  const [horizon, setHorizon] = useState(12);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [done, setDone] = useState<string>("");

  const eventCount = useMemo(
    () => subs.reduce((n, s) => n + occurrencesBetween(s, today, addMonths(today, horizon), today).length, 0),
    [subs, today, horizon],
  );

  const stamp = today;
  const act = (label: string, fn: () => void) => () => {
    fn();
    setDone(label);
  };

  async function loadBackup(files: File[]) {
    if (files.length === 0) return;
    const { read, errors } = await readTextFiles(files.slice(0, 1));
    if (errors.length > 0 || read.length === 0) {
      setMessage({ kind: "error", text: errors[0] ?? "The file could not be read." });
      return;
    }
    try {
      const parsed = parseBackup(read[0].text);
      onImport(parsed.subscriptions, parsed.settings, mode);
      setMessage({
        kind: "ok",
        text: `${mode === "replace" ? "Replaced data with" : "Merged"} ${parsed.subscriptions.length} subscription${parsed.subscriptions.length === 1 ? "" : "s"} from ${read[0].name}.${parsed.skipped ? ` ${parsed.skipped} invalid record${parsed.skipped === 1 ? " was" : "s were"} skipped.` : ""}`,
      });
    } catch (e) {
      setMessage({ kind: "error", text: e instanceof ImportError ? e.message : "The file could not be imported." });
    }
  }

  return (
    <div className="stack">
      <div className="grid-2">
        <Card title="Calendar reminders (.ics)">
          <p className="muted">
            One all-day event per renewal and trial end for the next {horizon} months. Import the file into Apple Calendar, Google Calendar or Outlook. Alarms fire at 09:00 local time.
          </p>
          <fieldset className="checks">
            <legend>Reminders</legend>
            {ALARM_CHOICES.map((a) => (
              <label key={a.days}>
                <input
                  type="checkbox"
                  checked={alarms.includes(a.days)}
                  onChange={(e) => setAlarms((prev) => (e.target.checked ? [...prev, a.days] : prev.filter((d) => d !== a.days)))}
                />
                {a.label}
              </label>
            ))}
          </fieldset>
          <label className="field inline">
            <span>Look ahead</span>
            <select value={horizon} onChange={(e) => setHorizon(Number(e.target.value))}>
              {[3, 6, 12, 24].map((m) => (
                <option key={m} value={m}>{m} months</option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-primary"
            data-testid="dl-ics"
            disabled={eventCount === 0}
            onClick={act("renewals.ics", () => downloadText(`renewals-${stamp}.ics`, generateIcs(subs, { today, alarmDays: alarms, horizonMonths: horizon }), "text/calendar;charset=utf-8"))}
          >
            <Icon name="export" /> Download calendar ({eventCount} event{eventCount === 1 ? "" : "s"})
          </button>
        </Card>

        <Card title="Spreadsheet and report">
          <p className="muted">CSV opens in Excel, Numbers or Sheets. The HTML report is a single file with no scripts that you can open, print or send.</p>
          <div className="btn-row col">
            <button className="btn btn-secondary" data-testid="dl-csv" onClick={act("subscriptions.csv", () => downloadText(`subscriptions-${stamp}.csv`, `\ufeff${generateCsv(subs, today)}`, "text/csv;charset=utf-8"))}>
              <Icon name="export" /> Download CSV
            </button>
            <button className="btn btn-secondary" data-testid="dl-report" onClick={act("report.html", () => downloadText(`subscription-report-${stamp}.html`, generateReport(subs, settings, today), "text/html;charset=utf-8"))}>
              <Icon name="export" /> Download HTML report
            </button>
          </div>
        </Card>
      </div>

      <Card title="Backup (JSON)">
        <p className="muted">Save everything to a file, or load a file saved earlier. Data otherwise lives only in this browser's localStorage.</p>
        <div className="btn-row">
          <button className="btn btn-secondary" data-testid="dl-json" onClick={act("backup.json", () => downloadText(`watchdog-backup-${stamp}.json`, serializeBackup({ subscriptions: subs, settings }), "application/json"))}>
            <Icon name="export" /> Save backup
          </button>
          <span className="spacer" />
          <label className="field inline">
            <span>When loading</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as "merge" | "replace")} aria-label="Load mode">
              <option value="merge">Merge with current data</option>
              <option value="replace">Replace current data</option>
            </select>
          </label>
          <label className="btn btn-secondary file-btn">
            <Icon name="import" /> Load backup
            <input
              data-testid="json-input"
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                void loadBackup([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        {message && (
          <p className={`notice notice-${message.kind}`} role="status" data-testid="backup-message">
            {message.text}
          </p>
        )}
      </Card>
      {done && <p className="sr-only" role="status">Downloaded {done}</p>}
    </div>
  );
}
