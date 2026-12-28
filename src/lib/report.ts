import { computeBurn, formatMoney, monthlyEquivalent, annualEquivalent, upcomingTotal } from "./burn";
import { describeDays, formatDate } from "./dates";
import { nextOccurrence } from "./renewal";
import { INTERVAL_LABELS, type ISODate, type Settings, type Subscription } from "./types";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STYLE = `
:root{--violet:#6d28d9;--teal:#0d9488;--ink:#1e1b2e;--muted:#6b6880;--line:#e4e0f0;--bg:#f7f5fc}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:980px;margin:0 auto;padding:40px 24px 64px}
header{border-left:6px solid var(--violet);padding-left:16px;margin-bottom:28px}
h1{margin:0;font-size:28px}h2{margin:36px 0 12px;font-size:18px;color:var(--violet)}
.sub{color:var(--muted);margin:4px 0 0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.kpi{background:#fff;border:1px solid var(--line);border-top:4px solid var(--teal);border-radius:10px;padding:14px 16px}
.kpi b{display:block;font-size:24px}.kpi span{color:var(--muted);font-size:13px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid var(--line);border-radius:10px;overflow:hidden}
th,td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--line);font-size:14px}
th{background:#efeafb;color:var(--violet);font-size:12px;text-transform:uppercase;letter-spacing:.04em}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
.bar{height:10px;border-radius:5px;background:linear-gradient(90deg,var(--violet),var(--teal))}
.tag{display:inline-block;border-radius:99px;padding:1px 9px;font-size:12px;background:#e6f7f5;color:#0f766e}
.tag.trial{background:#fef3c7;color:#92400e}.tag.cancelled,.tag.paused{background:#eee;color:#555}
.note{color:var(--muted);font-size:13px}
footer{margin-top:40px;color:var(--muted);font-size:12px}
@media print{body{background:#fff}main{padding:0}}
`;

/** Standalone HTML report: no scripts, no external requests. All user text is escaped. */
export function generateReport(
  subs: Subscription[],
  settings: Settings,
  today: ISODate,
): string {
  const burn = computeBurn(subs, settings, today);
  const base = settings.baseCurrency;
  const d7 = upcomingTotal(subs, settings, today, 7);
  const d30 = upcomingTotal(subs, settings, today, 30);
  const maxCat = Math.max(1, ...burn.byCategory.map((c) => c.monthly));

  const kpi = (label: string, value: string, note = "") =>
    `<div class="kpi"><b>${escapeHtml(value)}</b><span>${escapeHtml(label)}${note ? ` · ${escapeHtml(note)}` : ""}</span></div>`;

  const upcomingRows = d30.occurrences
    .map((o) => {
      const sub = subs.find((s) => s.id === o.subscriptionId);
      return `<tr><td>${escapeHtml(formatDate(o.date))}</td><td>${escapeHtml(o.merchant)}${
        o.kind === "trial-end" ? ' <span class="tag trial">trial ends</span>' : ""
      }</td><td>${escapeHtml(sub?.category ?? "")}</td><td class="num">${escapeHtml(formatMoney(o.amount, o.currency))}</td><td>${escapeHtml(describeDays(o.daysUntil))}</td></tr>`;
    })
    .join("");

  const categoryRows = burn.byCategory
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.category)}</td><td class="num">${c.count}</td><td class="num">${escapeHtml(formatMoney(c.monthly, base))}</td><td style="width:35%"><div class="bar" style="width:${Math.max(2, Math.round((c.monthly / maxCat) * 100))}%"></div></td></tr>`,
    )
    .join("");

  const sorted = [...subs].sort((a, b) => a.merchant.localeCompare(b.merchant));
  const subRows = sorted
    .map((s) => {
      const next = nextOccurrence(s, today);
      return `<tr><td>${escapeHtml(s.merchant)}</td><td>${escapeHtml(s.category)}</td><td><span class="tag ${escapeHtml(s.status)}">${escapeHtml(s.status)}</span></td><td class="num">${escapeHtml(formatMoney(s.amount, s.currency))}</td><td>${escapeHtml(INTERVAL_LABELS[s.interval])}</td><td class="num">${escapeHtml(formatMoney(monthlyEquivalent(s.amount, s.interval), s.currency))}</td><td class="num">${escapeHtml(formatMoney(annualEquivalent(s.amount, s.interval), s.currency))}</td><td>${next ? escapeHtml(formatDate(next.date)) : "-"}</td></tr>`;
    })
    .join("");

  const currencyNote =
    burn.combined.excluded.length > 0
      ? `<p class="note">No manual exchange rate for ${escapeHtml(burn.combined.excluded.join(", "))}. Those subscriptions are shown per currency but left out of the ${escapeHtml(base)} totals.</p>`
      : "";

  const perCurrency = burn.byCurrency
    .map(
      (c) =>
        `<tr><td>${escapeHtml(c.currency)}</td><td class="num">${c.count}</td><td class="num">${escapeHtml(formatMoney(c.monthly, c.currency))}</td><td class="num">${escapeHtml(formatMoney(c.annual, c.currency))}</td></tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Subscription report ${escapeHtml(today)}</title><style>${STYLE}</style></head>
<body><main>
<header><h1>Subscription report</h1><p class="sub">Generated ${escapeHtml(formatDate(today))} from local data. Totals in ${escapeHtml(base)} use manually entered exchange rates.</p></header>
<section class="kpis">
${kpi("Monthly burn", formatMoney(burn.combined.monthly, base), `${burn.combined.count} paying`)}
${kpi("Annual equivalent", formatMoney(burn.combined.annual, base))}
${kpi("Due in 7 days", formatMoney(d7.total, base), `${d7.count} charge${d7.count === 1 ? "" : "s"}`)}
${kpi("Due in 30 days", formatMoney(d30.total, base), `${d30.count} charge${d30.count === 1 ? "" : "s"}`)}
${kpi("Trials running", String(burn.trialPending.count), burn.trialPending.count ? `adds ${formatMoney(burn.trialPending.monthly, base)}/mo if kept` : "")}
</section>
${currencyNote}
<h2>Upcoming in the next 30 days</h2>
${d30.occurrences.length ? `<table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th class="num">Amount</th><th>When</th></tr></thead><tbody>${upcomingRows}</tbody></table>` : '<p class="note">Nothing is due in the next 30 days.</p>'}
<h2>Monthly spend by category</h2>
${burn.byCategory.length ? `<table><thead><tr><th>Category</th><th class="num">Subscriptions</th><th class="num">Per month</th><th></th></tr></thead><tbody>${categoryRows}</tbody></table>` : '<p class="note">No paying subscriptions.</p>'}
<h2>Spend by currency</h2>
${burn.byCurrency.length ? `<table><thead><tr><th>Currency</th><th class="num">Subscriptions</th><th class="num">Per month</th><th class="num">Per year</th></tr></thead><tbody>${perCurrency}</tbody></table>` : '<p class="note">No paying subscriptions.</p>'}
<h2>All subscriptions (${subs.length})</h2>
${subs.length ? `<table><thead><tr><th>Merchant</th><th>Category</th><th>Status</th><th class="num">Amount</th><th>Billing</th><th class="num">Monthly</th><th class="num">Annual</th><th>Next renewal</th></tr></thead><tbody>${subRows}</tbody></table>` : '<p class="note">No subscriptions recorded.</p>'}
<footer>Renewal dates are estimates from the data entered or extracted locally. Check the provider before relying on a date.</footer>
</main></body></html>
`;
}
