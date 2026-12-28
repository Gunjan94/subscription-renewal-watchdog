# Renewal Watchdog

A local-only subscription and renewal tracker. Paste a receipt or upload `.eml` / `.txt` files, review what the app extracted, and get monthly burn, a renewal timeline, trial-end reminders, and exports for your calendar and spreadsheet.

![Command centre](docs/screenshots/overview.png)

## What it does

- **Reads receipts you give it.** Upload `.eml` or `.txt` files (several at once) or paste email text. One receipt per paste, not bank statements. Nothing is sent anywhere.
- **Extracts and explains.** Merchant, amount, currency, billing interval, charge date, renewal date, trial end, category and status. Each field shows a confidence level and the exact text it came from. Every field is editable before saving.
- **Warns instead of guessing silently.** Ambiguous `$`, numeric dates like `03/04/2025`, conflicting billing periods, several competing totals, several charge lines, refunds and credits, `1.299`-style numbers, year-less dates, derived renewal dates, trials without end dates, cancellation wording and likely duplicates all raise a visible warning.
- **Tracks subscriptions.** Add, edit, delete; search; filter by category and status; sort by next renewal, name or monthly cost.
- **Calculates spend.** Monthly and annual equivalents (weekly, monthly, quarterly, 6-monthly, yearly), combined monthly burn in a base currency, per-currency totals, and spend by category. Running trials are kept out of the burn and shown separately.
- **Shows what is coming.** A 30-day strip, upcoming lists for 7, 30 and 90 days, a month-grouped timeline up to 365 days, and a trial-end countdown panel.
- **Exports.**
  - `.ics` calendar: one all-day event per renewal and trial end (3 to 24 months ahead) with optional display alarms at 0, 1, 3, 7 and 14 days before, firing at 09:00 local time.
  - `.csv` of all subscriptions with monthly and annual equivalents and next renewal date.
  - Standalone `.html` report with no scripts or external requests.
  - `.json` backup that can be loaded back (merge or replace).
- **Persists locally.** State is kept in the browser's `localStorage`. First run starts with sample subscriptions that can be removed in one click.

| Timeline | Import and review |
| --- | --- |
| ![Timeline](docs/screenshots/timeline.png) | ![Import review](docs/screenshots/import-review.png) |

More screenshots are in [docs/screenshots](docs/screenshots): subscriptions list, editor drawer, export page.

## What it does not do

- It does **not** connect to an email account, read an inbox, or fetch anything automatically. You supply the text or files.
- It makes **no network requests** at runtime, including for exchange rates. Currency conversion uses rates you enter in Settings.
- It does not cancel subscriptions, talk to merchants, or confirm that a date is correct. Extraction is heuristic; check the review card.
- It does not read bank statements or CSV exports: one receipt per paste, and a pasted list of charges reads only the first one and warns. It does not read `.msg`, PDF or image receipts. See [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Run it

Requires Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check and production build into dist/
npm run preview    # serve the build on 127.0.0.1
```

## Test it

```bash
npm run lint         # tsc --noEmit
npm test             # Vitest unit tests (parsing, renewals, burn, ICS, CSV, report, storage)
npm run test:e2e     # Playwright browser tests (builds, then serves the production bundle on 127.0.0.1:5184)
npm run check        # all of the above plus the build
npm run screenshots  # regenerate docs/screenshots
```

First-time browser tests need Chromium: `npx playwright install chromium`.

The unit tests cover MIME and `.eml` decoding, amount, date, interval and merchant heuristics, month-end renewal rolling, burn and currency totals, ICS structure, escaping, folding and alarm triggers, CSV quoting and formula guarding, HTML report escaping, and backup validation. The browser tests cover paste and upload extraction, review editing and saving, duplicate handling, editing from the list, filters, and CSV / HTML / ICS / JSON downloads and restore.

## Project layout

```
src/lib/       parsing, renewal maths, burn, ICS, CSV, report, storage (no React)
src/views/     Overview, Timeline, Subscriptions, ImportView, ExportView, SettingsView
src/components Editor drawer and shared UI pieces
tests/         Vitest unit tests
e2e/           Playwright tests and screenshot script
fixtures/      sample .eml / .txt receipts used by tests
docs/          ARCHITECTURE.md, LIMITATIONS.md, screenshots
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how extraction and renewal calculation work.

## Privacy

Everything runs in the browser tab. Files are read with the File API and never uploaded. A Content-Security-Policy in `index.html` (and in the exported HTML report) blocks any request to another origin, so the no-network claim is enforced by the browser, not only by the code. Data is stored only in this browser's `localStorage` under one key; clear it from Settings or via the browser. Exported files contain your subscription data, so store them accordingly.

## License

MIT, see [LICENSE](LICENSE).
