# Architecture

Renewal Watchdog is a React + TypeScript + Vite single-page app with no backend. All logic that decides anything lives in `src/lib` as pure functions with no React or DOM dependency (except `download.ts`), so it is covered by plain Vitest tests.

## Data model

`Subscription` (`src/lib/types.ts`):

| Field | Meaning |
| --- | --- |
| `amount`, `currency` | Price per billing period, 3-letter code |
| `interval` | `weekly`, `monthly`, `quarterly`, `semiannual`, `yearly` |
| `renewalDate` | Any known charge or renewal date. It is an anchor; past anchors are rolled forward |
| `trialEnd` | Last day of a free trial, or null |
| `status` | `active`, `trial`, `paused`, `cancelled` |
| `category`, `notes`, `source` | Organisation and provenance (`sample`, `email`, `manual`, `import`) |

Dates are plain `YYYY-MM-DD` strings. All date arithmetic goes through `dates.ts`, which uses UTC internally so daylight-saving changes cannot shift a date. "Today" is the browser's local date.

## Data flow

```
paste / .eml / .txt
   -> mime.ts        parseMessage: headers, multipart, quoted-printable, base64, charset, HTML to text
   -> extract.ts     extractReceipt: fields + confidence + evidence + warnings
   -> toDraft        editable Subscription draft
   -> ImportView     review card; user edits; add or update existing
   -> useStore       React state, mirrored to localStorage on every change
   -> views / lib    renewal.ts, burn.ts, ics.ts, csv.ts, report.ts
```

## Extraction (`mime.ts`, `extract.ts`)

`parseMessage` treats input as an email only if it starts with a header block containing a recognised header (`From`, `Subject`, `Date`, `Content-Type`, ...). Otherwise the whole input is body text. It decodes RFC 2047 words in `Subject`/`From`, walks multipart bodies (depth-limited), skips attachments, decodes quoted-printable and base64 using the declared charset, prefers `text/plain`, and falls back to HTML converted to text. Table cells stay on one line so `Total | $9.99` keeps its label.

`extractReceipt` runs independent heuristics over `Subject + body`. Each returns a `Field` with `value`, `confidence` (`high` / `medium` / `low` / `none`), `evidence` (the source line) and `rule` (a plain-language name for the heuristic). The UI shows all three.

- **Amount.** Finds numbers with a currency symbol or ISO code, in prefix or suffix form, with European and US separators. Scores each by the label before it: payment labels (5), totals (4), price or plan labels (3), per-period suffix (+2), unlabelled (1). Subtotal, tax, VAT, GST, discount, refund, fee, "was" and similar lines are excluded, as is any amount with a minus sign, or in brackets on a line that says credit, refund, reversal or CR (a credit, with a warning unless a labelled line already excluded it and a total was chosen). When the best amount is unlabelled and other lines carry a different amount, the input is a list of charges rather than one receipt: confidence drops to low and a "several charges" warning is raised. A number such as `1.299` warns with both readings. Zero amounts are ignored unless nothing else exists, so a trial's `$0.00 due today` does not beat the post-trial price. If different amounts tie, confidence drops to low and a warning lists them.
- **Currency.** Explicit codes win. `$` becomes USD with a warning unless the text mentions SGD, AUD, CAD, NZD or HKD. `¥` becomes JPY with a warning.
- **Interval.** Phrase patterns (`per month`, `/yr`, `billed annually`, `every 3 months`, `semi-annual`). If several different intervals appear, the one nearest to the chosen amount is used and a warning is raised. If none appears, it is inferred from the gap between charge and renewal dates when both exist.
- **Dates.** ISO, `15 March 2025`, `March 15, 2025`, year-less forms and numeric forms. Each is classified by the words before it as trial end, renewal, or charge date. Numeric ambiguity (`03/04/2025`) follows the DMY/MDY setting and warns. Year-less dates take the next occurrence and warn. Relative trial lengths (`14-day free trial`) are counted from the email date.
- **Renewal date.** Explicit renewal date, else trial end, else charge date plus one interval (with a warning), else missing. A derived date is only a preview: `ExtractionResult.renewalAnchor` carries the charge date and the import view stores that as the anchor unless the user edits the date, so a 31 January charge keeps billing on the 31st.
- **Merchant.** Built-in known-merchant list in sender, then subject or first line, then phrases such as `receipt from X`, then known names in the body, then sender display name, then sender domain. Payment processors (PayPal, Stripe, Paddle ...) are not accepted as merchants without a warning.
- **Status and category.** Cancellation phrases set `cancelled`; a trial end today or later sets `trial`. Category comes from the known-merchant list, else keyword matching, else `Other`.

`findDuplicate` matches on normalised merchant name; the review card then offers "Update existing" next to "Add".

## Renewal calculation (`renewal.ts`)

The k-th billing date is computed from the anchor, never from the previous result: `anchor + k * interval`, with month-end clamping. Jan 31 monthly gives Jan 31, Feb 28, Mar 31, Apr 30. Computing from the anchor avoids drift to the 28th.

- `firstIndexOnOrAfter` jumps close to the target and then steps, so very old anchors stay cheap.
- While a trial is running (`status = trial` and `trialEnd >= today`) the trial end is the anchor and the first event is `trial-end`. An expired trial behaves as a normal subscription.
- Paused and cancelled subscriptions produce no events. `nextOccurrence` looks 400 days ahead, or as far as the anchor when it lies further in the future.
- `occurrencesBetween` returns every event in a range (weekly subscriptions can have several); `upcoming` merges and sorts them.

## Burn (`burn.ts`)

Monthly equivalent: weekly = amount x 52 / 12, monthly = amount, quarterly = /3, semiannual = /6, yearly = /12. Annual = monthly x 12.

`computeBurn` counts active subscriptions and trials that have already ended. Running trials are reported as `trialPending`. Totals are kept per currency, and combined into the base currency only with manually entered rates; currencies without a rate are listed in `excluded` and the UI says so.

## Exports

- `ics.ts`: RFC 5545 output with CRLF line endings, 75-octet folding that never splits a UTF-8 character, escaped text, stable UIDs (`<id>-<date>-<kind>@subscription-renewal-watchdog`), all-day `DTSTART;VALUE=DATE`, and `VALARM` blocks with `ACTION:DISPLAY`. For an alarm N days before, the trigger is `-P(N-1)DT15H` so it fires at 09:00 on that day (`PT9H` for the morning of the event).
- `csv.ts`: RFC 4180 quoting. Text starting with `=`, `+`, `-`, `@`, tab or CR gets a leading apostrophe so spreadsheets do not execute it. The app adds a UTF-8 BOM to the downloaded file for Excel.
- `report.ts`: one HTML string with inline CSS, no scripts, no external requests, and its own `default-src 'none'` Content-Security-Policy meta. All user text is HTML-escaped.
- `storage.ts`: `localStorage` state plus the JSON backup. Every record read from storage or a file is validated and repaired by `sanitizeSubscription`; unusable records are dropped and counted. A backup with repeated ids gives the later records fresh ids so calendar UIDs stay unique.

## UI

`App.tsx` holds the current view and the editor drawer. `useStore` owns state and writes it to `localStorage` in an effect. Views receive data and callbacks as props and compute derived values with `useMemo`. Styling is one hand-written stylesheet (`src/styles.css`) using CSS variables; there are no UI libraries and no runtime dependencies beyond React. `index.html` carries a Content-Security-Policy meta (`default-src 'self'`), so the page cannot contact another origin; e2e checks it on the production build.
