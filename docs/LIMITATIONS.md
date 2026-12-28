# Limitations

## Scope

- **No email access.** The app never connects to Gmail, Outlook, IMAP or any other account. You paste text or choose files yourself.
- **No network at runtime.** There is no exchange-rate lookup, no merchant lookup and no sync between devices.
- **Single browser profile.** Data lives in `localStorage` for one browser on one device. Clearing site data deletes it. Use Export & backup to keep a copy.
- **Not a billing source of truth.** Dates and amounts are estimates from text you supplied. Always check the provider before relying on a date.

## Input formats

- Supported: `.eml`, `.txt`, pasted text. Multipart messages, quoted-printable, base64, RFC 2047 headers and HTML-only bodies are handled.
- Not supported: Outlook `.msg`, PDF, images, Word documents, `.mbox` bundles with several messages in one file. These are rejected with a message. Files over 2 MB are skipped.
- A file or paste is treated as one receipt. Bank statements, card exports and CSV files are not supported. When several lines each carry an amount, only the first is read and a "several charges found" warning says so. A thread containing several receipts is analysed as one message and may produce an ambiguity warning.
- Non-UTF-8 text files are read as UTF-8 by the browser, so unusual encodings in a raw `.txt` can garble characters. `.eml` parts with a declared charset are decoded with it.
- Text inside images or HTML attachments is not read. Remote images are never fetched.

## Extraction accuracy

The extractor is rule-based and English-only.

- Receipts that put the total far from its label (for example, in a separate column in plain text) may pick the wrong amount. A warning appears when two equally likely totals disagree or when several different unlabelled amounts appear on different lines, but not when the wrong one is the only candidate.
- Amounts need a currency symbol or ISO code. A bare `15.99` is ignored. Currencies written as words ("dollars") or with unlisted symbols ("kr") are not recognised.
- `$` is assumed USD and `¥` JPY unless the text says otherwise. Both raise a warning.
- A number written like `1.299` is read as a decimal and raises a warning naming both readings (1.299 or 1299). `1,299` is read as 1299 without a warning. Dot-separated thousands without decimals (`1.299.000`) and prices with more than three digits after the point are not read correctly.
- Refund wording (refund, refunded, refunds) and minus signs mark a credit, which is excluded with a warning. A bracketed amount counts as a credit only on a line that says credit, refund, reversal or CR.
- Billing periods are limited to weekly, monthly, every 3 months, every 6 months and yearly. Other periods (for example every 2 months, or 4-weekly) are flagged and need manual handling in the notes.
- Plans with intro pricing, proration, add-ons, seats, usage charges or multiple line items are reduced to one amount. Check the evidence line.
- Date wording in other languages is not parsed. Month names are English only.
- Year-less dates assume the next occurrence. Two-digit years are read as 20xx.
- Tax inclusive or exclusive pricing is not modelled; the chosen total is used as it appears.
- The known-merchant list is small (about 50 names). Unknown merchants fall back to the subject, sender name or domain and may need a manual fix.
- Cancellation detection looks for a few common phrases and can miss others.

## Calculations

- Weekly spend uses 52 weeks per year. Every monthly figure for other intervals is the plain ratio of months.
- A renewal that lands on a day missing from a month (the 31st) moves to the month's last day, then returns to the 31st the next month. A provider that bills on a different rule may differ.
- Paused and cancelled subscriptions are excluded from burn and calendar events. The app does not track the end of paid-up access after a cancellation.
- Combined totals depend on manual exchange rates. Currencies without a rate are excluded from combined totals and flagged. Sample data ships with illustrative rates only.
- All dates are calendar dates in the browser's local time zone. Calendar alarms fire at 09:00 in the time zone of the calendar app that imports the file.

## Calendar export

- Events are generated as individual all-day events for a fixed look-ahead (3 to 24 months), not as recurring events. Re-export and re-import after changing subscriptions.
- Re-importing an updated file into some calendar apps creates duplicates of events that changed date; UIDs are stable per subscription, date and kind, so a changed date is a new event.
- Alarm behaviour depends on the calendar app. Some apps ignore `VALARM` on imported files.

## Security and privacy notes

- Exported CSV, HTML, ICS and JSON files contain your subscription data and notes in plain text.
- Backup files are validated on load, but loading a file from an untrusted source still lets it add entries to your list.
- `localStorage` is readable by any script on the same origin. Serve the app from its own origin and do not host other apps next to it.

## Testing

Unit and browser tests use fixed fixtures. Sample data and the browser tests use dates relative to the current date. There is no test coverage for non-English receipts, real provider receipts beyond the fixtures, or browsers other than Chromium.
