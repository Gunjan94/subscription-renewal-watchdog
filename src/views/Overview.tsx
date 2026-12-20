import { useMemo, useState } from "react";
import { Avatar, Card, Empty, Money, Icon } from "../components/ui";
import { computeBurn, formatMoney, upcomingTotal } from "../lib/burn";
import { describeDays, diffDays, formatDate, formatShort, MONTH_NAMES, parseISO, weekday, addDays } from "../lib/dates";
import { isTrialActive, upcoming, type Occurrence } from "../lib/renewal";
import type { ISODate, Settings, Subscription } from "../lib/types";

interface Props {
  subs: Subscription[];
  settings: Settings;
  today: ISODate;
  onEdit: (id: string) => void;
  onNavigate: (view: "import" | "subscriptions" | "settings") => void;
}

const STRIP_DAYS = 30;

function Strip({ occurrences, today, onEdit }: { occurrences: Occurrence[]; today: ISODate; onEdit: (id: string) => void }) {
  // Greedy lane assignment so neighbouring markers do not overlap.
  const lanes: number[] = [];
  const placed = occurrences.map((o) => {
    const pos = (o.daysUntil / STRIP_DAYS) * 100;
    let lane = lanes.findIndex((last) => pos - last >= 4.2);
    if (lane === -1) {
      lane = lanes.length;
      lanes.push(pos);
    } else lanes[lane] = pos;
    return { o, pos, lane };
  });
  const laneCount = Math.max(1, lanes.length);
  const ticks = [0, 7, 14, 21, 28].map((d) => ({ d, date: addDays(today, d) }));
  return (
    <div className="strip" data-testid="strip">
      <div className="strip-track" style={{ height: 22 + laneCount * 34 }}>
        <div className="strip-today" style={{ left: "0%" }}><span>Today</span></div>
        {ticks.slice(1).map((t) => (
          <div key={t.d} className="strip-tick" style={{ left: `${(t.d / STRIP_DAYS) * 100}%` }} />
        ))}
        {placed.map(({ o, pos, lane }) => (
          <button
            key={`${o.subscriptionId}-${o.date}`}
            className={`strip-dot ${o.kind === "trial-end" ? "is-trial" : ""} ${o.daysUntil <= 3 ? "is-soon" : ""}`}
            style={{ left: `${Math.min(pos, 97)}%`, top: 22 + lane * 34 }}
            onClick={() => onEdit(o.subscriptionId)}
            title={`${o.merchant}: ${formatMoney(o.amount, o.currency)} on ${formatDate(o.date)} (${describeDays(o.daysUntil)})`}
            aria-label={`${o.merchant} ${formatMoney(o.amount, o.currency)} ${formatDate(o.date)}`}
          >
            {o.merchant.trim()[0]?.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="strip-axis">
        {ticks.map((t) => (
          <span key={t.d} style={{ left: `${(t.d / STRIP_DAYS) * 100}%` }}>
            {formatShort(t.date)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Overview({ subs, settings, today, onEdit, onNavigate }: Props) {
  const [range, setRange] = useState<7 | 30 | 90>(30);
  const burn = useMemo(() => computeBurn(subs, settings, today), [subs, settings, today]);
  const d7 = useMemo(() => upcomingTotal(subs, settings, today, 7), [subs, settings, today]);
  const d30 = useMemo(() => upcomingTotal(subs, settings, today, 30), [subs, settings, today]);
  const list = useMemo(() => upcoming(subs, today, range), [subs, today, range]);
  const stripItems = useMemo(() => upcoming(subs, today, STRIP_DAYS - 1), [subs, today]);
  const trials = useMemo(
    () => subs.filter((s) => isTrialActive(s, today)).sort((a, b) => (a.trialEnd ?? "").localeCompare(b.trialEnd ?? "")),
    [subs, today],
  );
  const base = settings.baseCurrency;
  const maxCat = Math.max(1, ...burn.byCategory.map((c) => c.monthly));
  const nothing = subs.length === 0;

  const excludedNote = (codes: string[]) =>
    codes.length > 0 ? (
      <button className="link" onClick={() => onNavigate("settings")}>
        No rate for {codes.join(", ")}: left out. Set rates.
      </button>
    ) : null;

  if (nothing) {
    return (
      <Card>
        <Empty title="No subscriptions yet">
          Paste a receipt or upload an .eml file in <button className="link" onClick={() => onNavigate("import")}>Import</button>, or add one by hand.
        </Empty>
      </Card>
    );
  }

  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi kpi-hero" data-testid="kpi-burn">
          <span className="kpi-label">Monthly burn</span>
          <strong className="kpi-value">{formatMoney(burn.combined.monthly, base)}</strong>
          <span className="kpi-sub">{formatMoney(burn.combined.annual, base)} per year · {burn.combined.count} paying</span>
          {excludedNote(burn.combined.excluded)}
        </div>
        <div className="kpi" data-testid="kpi-7">
          <span className="kpi-label">Due in 7 days</span>
          <strong className="kpi-value">{formatMoney(d7.total, base)}</strong>
          <span className="kpi-sub">{d7.count} charge{d7.count === 1 ? "" : "s"}</span>
          {excludedNote(d7.excluded)}
        </div>
        <div className="kpi" data-testid="kpi-30">
          <span className="kpi-label">Due in 30 days</span>
          <strong className="kpi-value">{formatMoney(d30.total, base)}</strong>
          <span className="kpi-sub">{d30.count} charge{d30.count === 1 ? "" : "s"}</span>
          {excludedNote(d30.excluded)}
        </div>
        <div className="kpi kpi-trial" data-testid="kpi-trials">
          <span className="kpi-label">Trials running</span>
          <strong className="kpi-value">{burn.trialPending.count}</strong>
          <span className="kpi-sub">
            {burn.trialPending.count > 0 ? `+${formatMoney(burn.trialPending.monthly, base)}/mo if kept` : "No free trials to watch"}
          </span>
        </div>
      </div>

      <Card title="Next 30 days" aside={<span className="muted">Click a marker to open it</span>}>
        {stripItems.length > 0 ? <Strip occurrences={stripItems} today={today} onEdit={onEdit} /> : <Empty title="Nothing due in the next 30 days" />}
      </Card>

      <div className="grid-2">
        <Card
          title="Upcoming renewals"
          aside={
            <div className="seg" role="tablist" aria-label="Range">
              {([7, 30, 90] as const).map((r) => (
                <button key={r} role="tab" aria-selected={range === r} className={range === r ? "on" : ""} onClick={() => setRange(r)}>
                  {r} days
                </button>
              ))}
            </div>
          }
        >
          {list.length === 0 ? (
            <Empty title={`Nothing due in ${range} days`} />
          ) : (
            <ul className="upcoming" data-testid="upcoming-list">
              {list.map((o) => {
                const p = parseISO(o.date);
                return (
                  <li key={`${o.subscriptionId}-${o.date}`}>
                    <button className="row-btn" onClick={() => onEdit(o.subscriptionId)}>
                      <span className="datebadge">
                        <b>{p?.d}</b>
                        <i>{p ? MONTH_NAMES[p.m - 1] : ""}</i>
                      </span>
                      <Avatar name={o.merchant} />
                      <span className="grow">
                        <strong>{o.merchant}</strong>
                        <small>
                          {weekday(o.date)} · {o.kind === "trial-end" ? "trial ends, first charge" : o.interval}
                        </small>
                      </span>
                      <span className="right">
                        <Money amount={o.amount} currency={o.currency} />
                        <small className={o.daysUntil <= 3 ? "hot" : ""}>{describeDays(o.daysUntil)}</small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <div className="stack">
          <Card title="Trial end reminders">
            {trials.length === 0 ? (
              <Empty title="No trials running">Trials you add show up here with a countdown.</Empty>
            ) : (
              <ul className="trials" data-testid="trial-list">
                {trials.map((s) => {
                  const days = diffDays(today, s.trialEnd ?? today);
                  return (
                    <li key={s.id}>
                      <button className="row-btn" onClick={() => onEdit(s.id)}>
                        <Icon name="alert" />
                        <span className="grow">
                          <strong>{s.merchant}</strong>
                          <small>Ends {formatDate(s.trialEnd ?? today)}, then <Money amount={s.amount} currency={s.currency} /></small>
                        </span>
                        <span className={`chip ${days <= 3 ? "chip-hot" : "chip-warn"}`}>{describeDays(days)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Monthly spend by category">
            {burn.byCategory.length === 0 ? (
              <Empty title="No paying subscriptions" />
            ) : (
              <ul className="cats">
                {burn.byCategory.map((c) => (
                  <li key={c.category}>
                    <div className="cat-line">
                      <span>{c.category}</span>
                      <span className="money">{formatMoney(c.monthly, base)}</span>
                    </div>
                    <div className="bar"><i style={{ width: `${Math.max(3, (c.monthly / maxCat) * 100)}%` }} /></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
