import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Card, ConfidenceChip, Icon } from "../components/ui";
import { readTextFiles } from "../lib/download";
import { findDuplicate, extractReceipt, toDraft, type ExtractionResult, type Field } from "../lib/extract";
import { formatDate, isISODate } from "../lib/dates";
import { EXAMPLE_RECEIPT, exampleTrial } from "../lib/samples";
import { newId } from "../lib/storage";
import { CATEGORIES, INTERVALS, INTERVAL_LABELS, STATUSES, type ISODate, type Settings, type Subscription } from "../lib/types";

interface Props {
  subs: Subscription[];
  settings: Settings;
  today: ISODate;
  onAdd: (sub: Subscription) => void;
  onUpdate: (sub: Subscription) => void;
  onOpenList: () => void;
}

type FieldKey = "merchant" | "amount" | "currency" | "interval" | "renewalDate" | "trialEnd" | "category" | "status";

interface Item {
  key: string;
  source: string;
  result: ExtractionResult;
  draft: Subscription;
  amountText: string;
  edited: Set<FieldKey>;
  done: null | "added" | "updated";
  error: string;
}

const META: Record<FieldKey, (r: ExtractionResult) => Field<unknown>> = {
  merchant: (r) => r.merchant,
  amount: (r) => r.amount,
  currency: (r) => r.currency,
  interval: (r) => r.interval,
  renewalDate: (r) => r.renewalDate,
  trialEnd: (r) => r.trialEnd,
  category: (r) => r.category,
  status: (r) => r.status,
};

function FieldMeta({ item, name }: { item: Item; name: FieldKey }) {
  if (item.edited.has(name)) return <span className="meta"><span className="conf conf-edited">edited by you</span></span>;
  const f = META[name](item.result);
  return (
    <span className="meta">
      <ConfidenceChip level={f.confidence} />
      <span className="why" title={f.rule}>
        {f.value === null ? f.rule : `${f.rule}${f.evidence ? `: "${f.evidence}"` : ""}`}
      </span>
    </span>
  );
}

function Row({ item, name, label, children }: { item: Item; name: FieldKey; label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={`${item.key}-${name}`}>{label}</label>
      {children}
      <FieldMeta item={item} name={name} />
    </div>
  );
}

function ReviewCard({
  item,
  existing,
  onChange,
  onAdd,
  onUpdate,
  onDiscard,
  onOpenList,
}: {
  item: Item;
  existing: Subscription[];
  onChange: (patch: Partial<Subscription>, field: FieldKey, amountText?: string) => void;
  onAdd: () => void;
  onUpdate: (id: string) => void;
  onDiscard: () => void;
  onOpenList: () => void;
}) {
  const { draft, result } = item;
  const dup = findDuplicate(draft, existing);
  const warnings = result.warnings;

  return (
    <article className={`review ${item.done ? "is-done" : ""}`} data-testid="review-card">
      <header className="review-head">
        <div>
          <strong>{draft.merchant || "Unknown merchant"}</strong>
          <small>
            {item.source}
            {result.subject ? ` · ${result.subject}` : ""}
          </small>
        </div>
        {item.done && (
          <span className="chip status-active">
            <Icon name="check" size={14} /> {item.done === "added" ? "Added" : "Updated"}
          </span>
        )}
      </header>

      {warnings.length > 0 && (
        <ul className="warnings" aria-label="Extraction warnings">
          {warnings.map((w, i) => (
            <li key={`${w.code}-${i}`} className={`warning warning-${w.severity}`}>
              <Icon name={w.severity === "warn" ? "alert" : "info"} size={16} />
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      )}

      {dup && !item.done && (
        <p className="warning warning-warn dup" data-testid="dup-warning">
          <Icon name="alert" size={16} />
          <span>
            {dup.sameAmount ? "A subscription with the same merchant and amount already exists" : `A subscription for ${dup.subscription.merchant} already exists with a different amount`}. Update it instead of adding a duplicate.
          </span>
        </p>
      )}

      <fieldset className="review-grid plain" disabled={item.done !== null}>
        <Row item={item} name="merchant" label="Merchant">
          <input id={`${item.key}-merchant`} value={draft.merchant} onChange={(e) => onChange({ merchant: e.target.value }, "merchant")} />
        </Row>
        <Row item={item} name="amount" label="Amount">
          <input id={`${item.key}-amount`} inputMode="decimal" value={item.amountText} onChange={(e) => onChange({ amount: Number(e.target.value) }, "amount", e.target.value)} />
        </Row>
        <Row item={item} name="currency" label="Currency">
          <input id={`${item.key}-currency`} value={draft.currency} maxLength={3} onChange={(e) => onChange({ currency: e.target.value.toUpperCase() }, "currency")} />
        </Row>
        <Row item={item} name="interval" label="Billing interval">
          <select id={`${item.key}-interval`} value={draft.interval} onChange={(e) => onChange({ interval: e.target.value as Subscription["interval"] }, "interval")}>
            {INTERVALS.map((i) => (
              <option key={i} value={i}>{INTERVAL_LABELS[i]}</option>
            ))}
          </select>
        </Row>
        <Row item={item} name="renewalDate" label="Next renewal date">
          <input id={`${item.key}-renewalDate`} type="date" value={draft.renewalDate} onChange={(e) => onChange({ renewalDate: e.target.value }, "renewalDate")} />
        </Row>
        <Row item={item} name="trialEnd" label="Trial end">
          <input id={`${item.key}-trialEnd`} type="date" value={draft.trialEnd ?? ""} onChange={(e) => onChange({ trialEnd: e.target.value || null }, "trialEnd")} />
        </Row>
        <Row item={item} name="category" label="Category">
          <select id={`${item.key}-category`} value={draft.category} onChange={(e) => onChange({ category: e.target.value as Subscription["category"] }, "category")}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Row>
        <Row item={item} name="status" label="Status">
          <select id={`${item.key}-status`} value={draft.status} onChange={(e) => onChange({ status: e.target.value as Subscription["status"] }, "status")}>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Row>
      </fieldset>

      {item.error && <p className="field-error" role="alert">{item.error}</p>}

      <footer className="review-foot">
        {item.done ? (
          <button className="btn btn-ghost" onClick={onOpenList}>View in Subscriptions</button>
        ) : (
          <>
            <button className="btn btn-ghost" onClick={onDiscard}>Discard</button>
            <span className="spacer" />
            {dup && (
              <button className="btn btn-secondary" onClick={() => onUpdate(dup.subscription.id)}>
                Update existing {dup.subscription.merchant}
              </button>
            )}
            <button className="btn btn-primary" onClick={onAdd}>
              <Icon name="plus" /> Add subscription
            </button>
          </>
        )}
      </footer>
    </article>
  );
}

export function ImportView({ subs, settings, today, onAdd, onUpdate, onOpenList }: Props) {
  const [text, setText] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [messages, setMessages] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function analyse(raw: string, source: string): Item {
    const result = extractReceipt(raw, { today, numericDateOrder: settings.numericDateOrder });
    const draft = toDraft(result, today, newId());
    return { key: newId(), source, result, draft, amountText: result.amount.value === null ? "" : String(result.amount.value), edited: new Set(), done: null, error: "" };
  }

  function extractPasted() {
    if (!text.trim()) {
      setMessages(["Paste some email text first."]);
      return;
    }
    setMessages([]);
    setItems((prev) => [analyse(text, "Pasted text"), ...prev]);
  }

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;
    const { read, errors } = await readTextFiles(files);
    setMessages(errors);
    setItems((prev) => [...read.map((f) => analyse(f.text, f.name)), ...prev]);
  }

  function onDrop(ev: DragEvent) {
    ev.preventDefault();
    setDragging(false);
    void handleFiles([...ev.dataTransfer.files]);
  }

  const patchItem = (key: string, fn: (i: Item) => Item) => setItems((prev) => prev.map((i) => (i.key === key ? fn(i) : i)));

  function validate(item: Item): string {
    const d = item.draft;
    if (!d.merchant.trim()) return "Enter a merchant name before adding.";
    if (item.amountText.trim() === "" || !Number.isFinite(Number(item.amountText)) || Number(item.amountText) < 0) return "Enter a valid amount before adding.";
    if (!/^[A-Z]{3}$/.test(d.currency)) return "Currency must be a 3-letter code such as USD.";
    if (!isISODate(d.renewalDate)) return "Pick a valid renewal date before adding.";
    if (d.status === "trial" && !d.trialEnd) return "A trial needs an end date.";
    return "";
  }

  function finalize(item: Item): Subscription {
    const d = item.draft;
    // A derived renewal date is only a preview. Store the charge date it came from, so month-end days survive.
    const keepAnchor = item.result.renewalAnchor !== null && !item.edited.has("renewalDate");
    const renewalDate = d.status === "trial" && d.trialEnd ? d.trialEnd : keepAnchor ? item.result.renewalAnchor! : d.renewalDate;
    return {
      ...d,
      merchant: d.merchant.trim(),
      amount: Math.round(Number(item.amountText) * 100) / 100,
      renewalDate,
    };
  }

  function add(item: Item) {
    const error = validate(item);
    if (error) return patchItem(item.key, (i) => ({ ...i, error }));
    onAdd(finalize(item));
    patchItem(item.key, (i) => ({ ...i, done: "added", error: "" }));
  }

  function update(item: Item, id: string) {
    const error = validate(item);
    if (error) return patchItem(item.key, (i) => ({ ...i, error }));
    const old = subs.find((s) => s.id === id);
    if (!old) return;
    onUpdate({ ...finalize(item), id, createdAt: old.createdAt, notes: old.notes || item.draft.notes });
    patchItem(item.key, (i) => ({ ...i, done: "updated", error: "" }));
  }

  return (
    <div className="stack">
      <Card title="Add receipts" aside={<span className="privacy"><Icon name="lock" size={14} /> Read in your browser, never uploaded</span>}>
        <div className="import-grid">
          <div
            className={`dropzone ${dragging ? "is-over" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            data-testid="dropzone"
          >
            <Icon name="import" size={30} />
            <strong>Drop .eml or .txt receipts here</strong>
            <span className="muted">Several files at once are fine. One card per file.</span>
            <button className="btn btn-secondary" onClick={() => fileInput.current?.click()}>
              Choose files
            </button>
            <input
              ref={fileInput}
              data-testid="file-input"
              aria-label="Upload receipt files"
              type="file"
              accept=".eml,.txt,.text,message/rfc822,text/plain"
              multiple
              hidden
              onChange={(e) => {
                void handleFiles([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </div>

          <div className="paste">
            <label className="field">
              <span>Or paste the email text (headers optional). One receipt per paste, not bank statements.</span>
              <textarea
                data-testid="paste-input"
                rows={9}
                placeholder={"Subject: Your Netflix receipt\nTotal: $15.49 per month\nNext billing date: 3 July 2025"}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <div className="btn-row">
              <button className="btn btn-primary" data-testid="extract-btn" onClick={extractPasted}>
                Extract details
              </button>
              <button className="btn btn-ghost" onClick={() => setText(EXAMPLE_RECEIPT)}>Example receipt</button>
              <button className="btn btn-ghost" onClick={() => setText(exampleTrial(today))}>Example free trial</button>
            </div>
          </div>
        </div>
        {messages.length > 0 && (
          <ul className="warnings" role="alert">
            {messages.map((m) => (
              <li key={m} className="warning warning-warn"><Icon name="alert" size={16} /> {m}</li>
            ))}
          </ul>
        )}
        <p className="muted small">
          Heuristics read labelled totals, billing-period phrases and dates near words like "next billing date". Every field shows the text it came from. Numeric dates such as 03/04/2025 are read as {settings.numericDateOrder === "DMY" ? "day/month" : "month/day"} (change in Settings). Dates are shown like {formatDate(today)}.
        </p>
      </Card>

      {items.length > 0 && (
        <div className="stack" data-testid="review-list">
          <h2 className="section-title">Review extracted details</h2>
          {items.map((item) => (
            <ReviewCard
              key={item.key}
              item={item}
              existing={subs}
              onChange={(patch, field, amountText) =>
                patchItem(item.key, (i) => ({
                  ...i,
                  draft: { ...i.draft, ...patch },
                  amountText: amountText ?? i.amountText,
                  edited: new Set(i.edited).add(field),
                  error: "",
                }))
              }
              onAdd={() => add(item)}
              onUpdate={(id) => update(item, id)}
              onDiscard={() => setItems((prev) => prev.filter((i) => i.key !== item.key))}
              onOpenList={onOpenList}
            />
          ))}
        </div>
      )}
    </div>
  );
}
