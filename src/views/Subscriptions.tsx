import { useMemo, useState } from "react";
import { Avatar, Card, Empty, Icon, Money, StatusChip } from "../components/ui";
import { annualEquivalent, computeBurn, formatMoney, monthlyEquivalent } from "../lib/burn";
import { describeDays, formatDate } from "../lib/dates";
import { isTrialActive, nextOccurrence } from "../lib/renewal";
import { CATEGORIES, INTERVAL_LABELS, STATUSES, type ISODate, type Settings, type Subscription } from "../lib/types";

interface Props {
  subs: Subscription[];
  settings: Settings;
  today: ISODate;
  onEdit: (id: string) => void;
  onAdd: () => void;
}

type SortKey = "next" | "name" | "monthly";

export function Subscriptions({ subs, settings, today, onEdit, onAdd }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState<SortKey>("next");

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = subs.filter(
      (s) =>
        (category === "all" || s.category === category) &&
        (status === "all" || s.status === status) &&
        (!q || `${s.merchant} ${s.notes} ${s.category}`.toLowerCase().includes(q)),
    );
    const decorated = filtered.map((s) => ({ s, next: nextOccurrence(s, today) }));
    decorated.sort((a, b) => {
      if (sort === "name") return a.s.merchant.localeCompare(b.s.merchant);
      if (sort === "monthly") return monthlyEquivalent(b.s.amount, b.s.interval) - monthlyEquivalent(a.s.amount, a.s.interval);
      return (a.next?.date ?? "9999").localeCompare(b.next?.date ?? "9999") || a.s.merchant.localeCompare(b.s.merchant);
    });
    return decorated;
  }, [subs, query, category, status, sort, today]);

  const filteredBurn = useMemo(() => computeBurn(rows.map((r) => r.s), settings, today), [rows, settings, today]);

  return (
    <Card
      title="All subscriptions"
      aside={
        <button className="btn btn-primary" onClick={onAdd}>
          <Icon name="plus" /> Add subscription
        </button>
      }
    >
      <div className="toolbar">
        <label className="search">
          <Icon name="search" />
          <input type="search" placeholder="Search merchant, notes, category" aria-label="Search subscriptions" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="next">Sort: next renewal</option>
          <option value="name">Sort: name</option>
          <option value="monthly">Sort: monthly cost</option>
        </select>
      </div>

      <p className="muted" data-testid="result-count">
        {rows.length} of {subs.length} shown · {formatMoney(filteredBurn.combined.monthly, settings.baseCurrency)} per month for paying subscriptions in this list
      </p>

      {rows.length === 0 ? (
        <Empty title={subs.length === 0 ? "No subscriptions yet" : "No subscriptions match these filters"} />
      ) : (
        <div className="table-wrap">
          <table className="table" data-testid="sub-table">
            <thead>
              <tr>
                <th>Merchant</th>
                <th>Category</th>
                <th className="num">Amount</th>
                <th className="num">Per month</th>
                <th className="num">Per year</th>
                <th>Next renewal</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ s, next }) => (
                <tr key={s.id} data-testid="sub-row" data-merchant={s.merchant} tabIndex={0} onClick={() => onEdit(s.id)} onKeyDown={(e) => e.key === "Enter" && onEdit(s.id)}>
                  <td>
                    <span className="merchant">
                      <Avatar name={s.merchant} />
                      <span>
                        <strong>{s.merchant}</strong>
                        {s.source === "sample" && <small>sample</small>}
                      </span>
                    </span>
                  </td>
                  <td>{s.category}</td>
                  <td className="num">
                    <Money amount={s.amount} currency={s.currency} />
                    <small className="block">{INTERVAL_LABELS[s.interval]}</small>
                  </td>
                  <td className="num"><Money amount={monthlyEquivalent(s.amount, s.interval)} currency={s.currency} /></td>
                  <td className="num"><Money amount={annualEquivalent(s.amount, s.interval)} currency={s.currency} /></td>
                  <td>
                    {next ? (
                      <>
                        {formatDate(next.date)}
                        <small className="block">{describeDays(next.daysUntil)}{next.kind === "trial-end" ? " · trial ends" : ""}</small>
                      </>
                    ) : (
                      <span className="muted">none</span>
                    )}
                  </td>
                  <td><StatusChip status={s.status} label={isTrialActive(s, today) ? "trial" : s.status === "trial" ? "trial ended" : s.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted scroll-hint">Scroll sideways to see more columns.</p>
        </div>
      )}
    </Card>
  );
}
