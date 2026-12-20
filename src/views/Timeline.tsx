import { useMemo, useState } from "react";
import { Avatar, Card, Empty, Money } from "../components/ui";
import { toBase, formatMoney } from "../lib/burn";
import { describeDays, formatDate, monthKey, monthLabel, weekday } from "../lib/dates";
import { upcoming, type Occurrence } from "../lib/renewal";
import type { ISODate, Settings, Subscription } from "../lib/types";

interface Props {
  subs: Subscription[];
  settings: Settings;
  today: ISODate;
  onEdit: (id: string) => void;
}

const MAX_EVENTS = 400;

export function Timeline({ subs, settings, today, onEdit }: Props) {
  const [days, setDays] = useState(90);
  const events = useMemo(() => upcoming(subs, today, days), [subs, today, days]);
  const shown = events.slice(0, MAX_EVENTS);

  const months = useMemo(() => {
    const groups = new Map<string, Occurrence[]>();
    for (const o of shown) {
      const key = monthKey(o.date);
      groups.set(key, [...(groups.get(key) ?? []), o]);
    }
    return [...groups.entries()].map(([key, items]) => {
      let total = 0;
      for (const o of items) total += toBase(o.amount, o.currency, settings) ?? 0;
      const byDate = new Map<string, Occurrence[]>();
      for (const o of items) byDate.set(o.date, [...(byDate.get(o.date) ?? []), o]);
      return { key, total, days: [...byDate.entries()] };
    });
  }, [shown, settings]);

  return (
    <Card
      title="Renewal timeline"
      aside={
        <div className="seg" role="tablist" aria-label="Timeline range">
          {[30, 90, 180, 365].map((d) => (
            <button key={d} role="tab" aria-selected={days === d} className={days === d ? "on" : ""} onClick={() => setDays(d)}>
              {d} days
            </button>
          ))}
        </div>
      }
    >
      {events.length === 0 ? (
        <Empty title={`Nothing due in the next ${days} days`} />
      ) : (
        <div className="timeline" data-testid="timeline">
          {months.map((m) => (
            <section key={m.key} className="tl-month">
              <h3>
                {monthLabel(m.key)}
                <span className="muted">{formatMoney(m.total, settings.baseCurrency)} in {settings.baseCurrency}</span>
              </h3>
              {m.days.map(([date, items]) => (
                <div key={date} className="tl-day">
                  <div className="tl-node" aria-hidden="true" />
                  <div className="tl-date">
                    <strong>
                      {weekday(date)} {formatDate(date)}
                    </strong>
                    <small>{describeDays(items[0].daysUntil)}</small>
                  </div>
                  <div className="tl-items">
                    {items.map((o) => (
                      <button key={`${o.subscriptionId}-${o.date}`} className={`tl-card ${o.kind === "trial-end" ? "is-trial" : ""}`} onClick={() => onEdit(o.subscriptionId)}>
                        <Avatar name={o.merchant} />
                        <span className="grow">
                          <strong>{o.merchant}</strong>
                          <small>{o.kind === "trial-end" ? "Trial ends, first charge" : o.interval}</small>
                        </span>
                        <Money amount={o.amount} currency={o.currency} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
          {events.length > MAX_EVENTS && <p className="muted">Showing the first {MAX_EVENTS} of {events.length} events.</p>}
        </div>
      )}
    </Card>
  );
}
