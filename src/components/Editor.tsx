import { useEffect, useRef, useState, type FormEvent } from "react";
import { annualEquivalent, formatMoney, monthlyEquivalent } from "../lib/burn";
import { addDays, formatDate, isISODate } from "../lib/dates";
import { nextOccurrence } from "../lib/renewal";
import { newId } from "../lib/storage";
import { CATEGORIES, INTERVALS, INTERVAL_LABELS, STATUSES, type ISODate, type Subscription } from "../lib/types";
import { Icon } from "./ui";

interface Props {
  /** Existing subscription to edit, or null to create a new one. */
  sub: Subscription | null;
  today: ISODate;
  baseCurrency: string;
  onSave: (sub: Subscription) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

interface Form {
  merchant: string;
  amount: string;
  currency: string;
  interval: Subscription["interval"];
  category: Subscription["category"];
  status: Subscription["status"];
  renewalDate: string;
  trialEnd: string;
  notes: string;
}

function toForm(sub: Subscription | null, today: ISODate, baseCurrency: string): Form {
  if (!sub) {
    return { merchant: "", amount: "", currency: baseCurrency, interval: "monthly", category: "Other", status: "active", renewalDate: addDays(today, 30), trialEnd: "", notes: "" };
  }
  return {
    merchant: sub.merchant,
    amount: String(sub.amount),
    currency: sub.currency,
    interval: sub.interval,
    category: sub.category,
    status: sub.status,
    renewalDate: sub.renewalDate,
    trialEnd: sub.trialEnd ?? "",
    notes: sub.notes,
  };
}

export function Editor({ sub, today, baseCurrency, onSave, onDelete, onClose }: Props) {
  const [form, setForm] = useState<Form>(() => toForm(sub, today, baseCurrency));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const first = useRef<HTMLInputElement>(null);

  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));

  function build(): { sub?: Subscription; errors: Record<string, string> } {
    const e: Record<string, string> = {};
    const amount = Number(form.amount);
    if (!form.merchant.trim()) e.merchant = "Enter a merchant name.";
    if (form.amount.trim() === "" || !Number.isFinite(amount) || amount < 0) e.amount = "Enter an amount of 0 or more.";
    if (!/^[A-Za-z]{3}$/.test(form.currency.trim())) e.currency = "Use a 3-letter code such as USD.";
    if (!isISODate(form.renewalDate)) e.renewalDate = "Pick a valid date.";
    if (form.trialEnd && !isISODate(form.trialEnd)) e.trialEnd = "Pick a valid date or clear it.";
    if (form.status === "trial" && !form.trialEnd) e.trialEnd = "A trial needs an end date.";
    if (Object.keys(e).length > 0) return { errors: e };
    const trialEnd = form.trialEnd || null;
    return {
      errors: e,
      sub: {
        id: sub?.id ?? newId(),
        merchant: form.merchant.trim(),
        amount: Math.round(amount * 100) / 100,
        currency: form.currency.trim().toUpperCase(),
        interval: form.interval,
        category: form.category,
        status: form.status,
        renewalDate: form.status === "trial" && trialEnd ? trialEnd : form.renewalDate,
        trialEnd,
        notes: form.notes.trim(),
        source: sub?.source === "sample" ? "manual" : (sub?.source ?? "manual"),
        createdAt: sub?.createdAt ?? new Date().toISOString(),
      },
    };
  }

  function submit(ev: FormEvent) {
    ev.preventDefault();
    const result = build();
    setErrors(result.errors);
    if (result.sub) onSave(result.sub);
  }

  const preview = (() => {
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || !/^[A-Za-z]{3}$/.test(form.currency)) return null;
    const cur = form.currency.toUpperCase();
    const draft = build().sub;
    const next = draft ? nextOccurrence(draft, today) : null;
    return {
      monthly: formatMoney(monthlyEquivalent(amount, form.interval), cur),
      annual: formatMoney(annualEquivalent(amount, form.interval), cur),
      next: next ? `${formatDate(next.date)} (${next.kind === "trial-end" ? "trial ends, first charge" : "renewal"})` : "none while paused or cancelled",
    };
  })();

  const err = (key: string) => (errors[key] ? <span className="field-error" role="alert">{errors[key]}</span> : null);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="drawer" role="dialog" aria-modal="true" aria-label={sub ? `Edit ${sub.merchant}` : "Add subscription"} onSubmit={submit} noValidate>
        <header className="drawer-head">
          <h2>{sub ? "Edit subscription" : "Add subscription"}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <div className="drawer-body">
          <label className="field">
            <span>Merchant</span>
            <input ref={first} value={form.merchant} onChange={(e) => set("merchant", e.target.value)} aria-invalid={Boolean(errors.merchant)} />
            {err("merchant")}
          </label>

          <div className="row-2">
            <label className="field">
              <span>Amount per billing period</span>
              <input inputMode="decimal" value={form.amount} onChange={(e) => set("amount", e.target.value)} aria-invalid={Boolean(errors.amount)} />
              {err("amount")}
            </label>
            <label className="field">
              <span>Currency</span>
              <input value={form.currency} maxLength={3} onChange={(e) => set("currency", e.target.value.toUpperCase())} aria-invalid={Boolean(errors.currency)} />
              {err("currency")}
            </label>
          </div>

          <div className="row-2">
            <label className="field">
              <span>Billing interval</span>
              <select value={form.interval} onChange={(e) => set("interval", e.target.value as Form["interval"])}>
                {INTERVALS.map((i) => (
                  <option key={i} value={i}>
                    {INTERVAL_LABELS[i]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Category</span>
              <select value={form.category} onChange={(e) => set("category", e.target.value as Form["category"])}>
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="row-2">
            <label className="field">
              <span>Status</span>
              <select value={form.status} onChange={(e) => set("status", e.target.value as Form["status"])}>
                {STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Renewal date (any known charge date)</span>
              <input type="date" value={form.renewalDate} onChange={(e) => set("renewalDate", e.target.value)} aria-invalid={Boolean(errors.renewalDate)} />
              {err("renewalDate")}
            </label>
          </div>

          <label className="field">
            <span>Trial end date {form.status === "trial" ? "" : "(optional)"}</span>
            <input type="date" value={form.trialEnd} onChange={(e) => set("trialEnd", e.target.value)} aria-invalid={Boolean(errors.trialEnd)} />
            {err("trialEnd")}
          </label>

          <label className="field">
            <span>Notes</span>
            <textarea rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </label>

          {preview && (
            <dl className="preview" aria-label="Calculated values">
              <div><dt>Next charge</dt><dd>{preview.next}</dd></div>
              <div><dt>Per month</dt><dd>{preview.monthly}</dd></div>
              <div><dt>Per year</dt><dd>{preview.annual}</dd></div>
            </dl>
          )}
        </div>

        <footer className="drawer-foot">
          {sub && onDelete && (
            <button
              type="button"
              className={`btn ${confirmDelete ? "btn-danger" : "btn-ghost"}`}
              onClick={() => (confirmDelete ? onDelete(sub.id) : setConfirmDelete(true))}
            >
              <Icon name="trash" /> {confirmDelete ? "Confirm delete" : "Delete"}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save subscription
          </button>
        </footer>
      </form>
    </div>
  );
}
