import { addDays, diffDays, isValidParts, parseISO, toISO } from "./dates";
import { CATEGORY_KEYWORDS, KNOWN_MERCHANTS, PROCESSOR_DOMAINS } from "./merchants";
import { parseMessage } from "./mime";
import { occurrenceAt } from "./renewal";
import type { Category, ISODate, Interval, Settings, Status, Subscription } from "./types";

export type Confidence = "high" | "medium" | "low" | "none";

export interface Field<T> {
  value: T | null;
  confidence: Confidence;
  /** The text the value was read from. */
  evidence: string;
  /** Plain-language name of the heuristic that produced the value. */
  rule: string;
}

export interface Warning {
  code: string;
  severity: "info" | "warn";
  message: string;
  field?: string;
}

export interface ExtractionOptions {
  today: ISODate;
  numericDateOrder: Settings["numericDateOrder"];
}

export interface ExtractionResult {
  subject: string;
  from: string;
  emailDate: ISODate | null;
  merchant: Field<string>;
  amount: Field<number>;
  currency: Field<string>;
  interval: Field<Interval>;
  chargeDate: Field<ISODate>;
  renewalDate: Field<ISODate>;
  trialEnd: Field<ISODate>;
  category: Field<Category>;
  status: Field<Status>;
  /**
   * Charge date to store as the billing anchor when `renewalDate` was only derived from it.
   * Counting from the real charge date keeps month-end billing days right (31 Jan, 28 Feb, 31 Mar).
   */
  renewalAnchor: ISODate | null;
  warnings: Warning[];
}

function empty<T>(rule: string): Field<T> {
  return { value: null, confidence: "none", evidence: "", rule };
}

function field<T>(value: T, confidence: Confidence, evidence: string, rule: string): Field<T> {
  return { value, confidence, evidence: evidence.trim().slice(0, 140), rule };
}

/** The line of text that contains `index`, trimmed. */
function lineAt(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const endIdx = text.indexOf("\n", index);
  return text.slice(start, endIdx === -1 ? text.length : endIdx).trim();
}

// ---------------------------------------------------------------------------
// Amounts and currency
// ---------------------------------------------------------------------------

const CUR_SYMBOLS = String.raw`US\$|S\$|A\$|C\$|NZ\$|HK\$|R\$|\$|€|£|¥|₹|₩|₱|฿|RM|Rs\.?`;
const CUR_CODES = "USD|SGD|AUD|CAD|NZD|HKD|EUR|GBP|JPY|CNY|INR|MYR|CHF|SEK|NOK|DKK|KRW|PHP|THB|BRL";
const CUR = `(?:${CUR_SYMBOLS}|${CUR_CODES})`;
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+,\d{1,2}|\d{1,3}\.\d{3}(?!\d|[.,]\d)|\d+(?:[.,]\d{1,2})?(?!\d)`;

const SYMBOL_TO_CODE: Record<string, string> = {
  "US$": "USD",
  "S$": "SGD",
  "A$": "AUD",
  "C$": "CAD",
  "NZ$": "NZD",
  "HK$": "HKD",
  "R$": "BRL",
  "€": "EUR",
  "£": "GBP",
  "₹": "INR",
  "₩": "KRW",
  "₱": "PHP",
  "฿": "THB",
  RM: "MYR",
  "Rs": "INR",
  "Rs.": "INR",
};

/** Parse "1,299.00", "1.299,00", "15,99" or "15.99". */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (hasComma) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  }
  const value = Number(s);
  return Number.isFinite(value) ? value : null;
}

interface AmountCandidate {
  value: number;
  token: string;
  numberIndex: number;
  score: number;
  label: string;
  line: string;
  /** Written like 1.299: a decimal (1.299) or a thousands separator (1299). */
  thousandsAmbiguous: boolean;
  /** Written with a minus sign, or in brackets on a line with credit wording. */
  credit: boolean;
  /** The line label (subtotal, tax, discount, refund...) already excludes it. */
  labelExcluded: boolean;
}

const NEGATIVE_LABEL =
  /\b(sub-?total|tax|vat|gst|discount|saving|savings|save|credit|refund(?:ed|s)?|balance|originally|regular price|list price|shipping|tip|fee)\b|\bwas\b|\boff\b/i;

const CREDIT_WORDING = /\b(credit|refund(?:ed|s)?|reversal|reversed|cr)\b/i;

function scoreAmount(text: string, matchIndex: number, matchEnd: number): { score: number; label: string } {
  const lineStart = text.lastIndexOf("\n", matchIndex - 1) + 1;
  let before = text.slice(lineStart, matchIndex);
  if (before.trim().length < 3) {
    const prevStart = text.lastIndexOf("\n", lineStart - 2) + 1;
    before = text.slice(prevStart, matchIndex);
  }
  before = before.slice(-120).toLowerCase();
  const afterEnd = text.indexOf("\n", matchEnd);
  const after = text.slice(matchEnd, afterEnd === -1 ? undefined : afterEnd).slice(0, 40).toLowerCase();

  if (NEGATIVE_LABEL.test(before) && !/\btotal\b/.test(before.replace(/sub-?total/g, ""))) {
    return { score: -3, label: "ignored: subtotal, tax, discount or fee line" };
  }
  let score = 1;
  let label = "unlabelled amount";
  if (/(amount|total)\s+(charged|paid|billed)|you\s+(paid|were\s+charged)|charged\s+to|payment\s+(amount|received)|amount\s+paid/.test(before)) {
    score = 5;
    label = "payment label";
  } else if (/\b(order|grand|invoice|net)?\s*total\b|amount\s+due|total\s+due|due\s+today/.test(before.replace(/sub-?total/g, ""))) {
    score = 4;
    label = "total label";
  } else if (/\b(price|plan|subscription|renews?|renewal|recurring|billed|charge|payment|then)\b/.test(before)) {
    score = 3;
    label = "price/plan label";
  } else if (/\b(amount)\b/.test(before)) {
    score = 3;
    label = "amount label";
  }
  if (/^\s*(\/|per\s|a\s|every\s|each\s)\s?(mo|month|yr|year|wk|week|quarter)/.test(after) || /^\s*\/\s?(mo|yr)/.test(after)) {
    score += 2;
    label += " + per-period suffix";
  }
  return { score, label };
}

function findAmountCandidates(text: string): AmountCandidate[] {
  const byNumberIndex = new Map<number, AmountCandidate>();
  // Spaces and tabs only: a newline must not join a code at the end of one line to a number on the next.
  const prefix = new RegExp(`(?<![A-Za-z0-9])(${CUR})[ \\t]?([-\u2212]?)(${NUM})`, "g");
  const suffix = new RegExp(`(?<![\\w.,])(${NUM})[ \\t]?(${CUR_CODES}|€|£|¥|₹|₩|₱|฿)(?![A-Za-z])`, "g");

  const add = (token: string, numRaw: string, numberIndex: number, matchStart: number, matchEnd: number, signed = false) => {
    // Letter codes need a clean boundary after the token ("USD15.99" is fine, "USDX" is not).
    const value = parseAmount(numRaw);
    if (value === null) return;
    const line = lineAt(text, matchStart);
    // A bracketed amount is a credit only with credit wording on its line; "Standard (S$15.98)" is a price.
    const bracketed = text[matchStart - 1] === "(" && text[matchEnd] === ")" && CREDIT_WORDING.test(line);
    const credit = signed || /(?:^|[^A-Za-z0-9])[-\u2212]$/.test(text.slice(Math.max(0, matchStart - 2), matchStart)) || bracketed;
    const scored = scoreAmount(text, matchStart, matchEnd);
    const candidate: AmountCandidate = {
      value,
      token,
      numberIndex,
      score: credit ? -3 : scored.score,
      label: credit ? "ignored: negative or bracketed amount (credit)" : scored.label,
      line,
      labelExcluded: scored.score < 0,
      thousandsAmbiguous: /^\d{1,3}\.\d{3}$/.test(numRaw),
      credit,
    };
    const existing = byNumberIndex.get(numberIndex);
    // Prefer an explicit ISO code over a bare symbol for the same number.
    if (!existing || (/^[A-Z]{3}$/.test(token) && !/^[A-Z]{3}$/.test(existing.token))) {
      byNumberIndex.set(numberIndex, candidate);
    }
  };

  for (const m of text.matchAll(prefix)) {
    const idx = m.index ?? 0;
    add(m[1], m[3], idx + m[0].length - m[3].length, idx, idx + m[0].length, m[2] !== "");
  }
  for (const m of text.matchAll(suffix)) {
    const idx = m.index ?? 0;
    add(m[2], m[1], idx, idx, idx + m[0].length);
  }
  return [...byNumberIndex.values()].sort((a, b) => a.numberIndex - b.numberIndex);
}

function resolveCurrency(token: string, fullText: string, warnings: Warning[]): Field<string> {
  const upper = token.toUpperCase();
  if (/^[A-Z]{3}$/.test(upper)) return field(upper, "high", token, "explicit ISO currency code");
  if (SYMBOL_TO_CODE[token]) {
    return field(SYMBOL_TO_CODE[token], "high", token, "currency prefix symbol");
  }
  if (token === "$") {
    const hint = /\b(SGD|AUD|CAD|NZD|HKD)\b/.exec(fullText);
    if (hint) {
      warnings.push({
        code: "currency-from-hint",
        severity: "info",
        field: "currency",
        message: `"$" was read as ${hint[1]} because the text also mentions ${hint[1]}.`,
      });
      return field(hint[1], "medium", hint[0], "'$' plus a nearby currency code");
    }
    warnings.push({
      code: "currency-ambiguous",
      severity: "warn",
      field: "currency",
      message: 'The symbol "$" is used by USD, SGD, AUD, CAD and others. USD was assumed; change it if the receipt is in another currency.',
    });
    return field("USD", "low", "$", "'$' symbol assumed to be USD");
  }
  if (token === "¥") {
    warnings.push({
      code: "currency-ambiguous",
      severity: "warn",
      field: "currency",
      message: 'The symbol "¥" is used by JPY and CNY. JPY was assumed.',
    });
    return field("JPY", "low", "¥", "'¥' symbol assumed to be JPY");
  }
  return empty("no currency found");
}

// ---------------------------------------------------------------------------
// Billing interval
// ---------------------------------------------------------------------------

interface IntervalMatch {
  interval: Interval;
  index: number;
  text: string;
}

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, six: 6, twelve: 12 };

function monthsToInterval(n: number): Interval | null {
  if (n === 1) return "monthly";
  if (n === 3) return "quarterly";
  if (n === 6) return "semiannual";
  if (n === 12) return "yearly";
  return null;
}

function findIntervals(text: string, warnings: Warning[]): IntervalMatch[] {
  const matches: IntervalMatch[] = [];
  const push = (interval: Interval, m: RegExpMatchArray) =>
    matches.push({ interval, index: m.index ?? 0, text: m[0] });

  // Semi-annual first so "semi-annual" is not also read as "annual".
  const semi: Array<[number, number]> = [];
  for (const m of text.matchAll(/\b(?:semi|bi)[- ]?annual(?:ly)?\b|\bhalf[- ]yearly\b|\bevery\s+(?:6|six)\s+months\b|\b6[- ]month(?:ly)?\b/gi)) {
    push("semiannual", m);
    semi.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  }
  const overlapsSemi = (i: number) => semi.some(([a, b]) => i >= a - 2 && i <= b);

  for (const m of text.matchAll(/\b(?:every|each)\s+(\d{1,2}|one|two|three|six|twelve)\s+months?\b|\b(\d{1,2})[- ]months?\s+(?:plan|subscription|membership|billing|term)\b/gi)) {
    const raw = (m[1] ?? m[2]).toLowerCase();
    const n = WORD_NUMBERS[raw] ?? Number(raw);
    const interval = monthsToInterval(n);
    if (interval && interval !== "semiannual") push(interval, m);
    else if (!interval) {
      warnings.push({
        code: "interval-unsupported",
        severity: "warn",
        field: "interval",
        message: `A billing period of ${n} months is not supported. Pick the closest interval and note the real period in the notes field.`,
      });
    }
  }
  for (const m of text.matchAll(/\b(?:per|a|each|every)\s+week\b|\bweekly\b|\/\s?(?:wk|week)\b/gi)) push("weekly", m);
  for (const m of text.matchAll(/\b(?:per|a|each|every)\s+month\b|\bmonthly\b|\/\s?(?:mo|mth|month)\b|\bmonth[- ]to[- ]month\b|\b1[- ]month\b/gi)) push("monthly", m);
  for (const m of text.matchAll(/\bquarterly\b|\bper\s+quarter\b|\bevery\s+(?:3|three)\s+months\b|\b3[- ]month(?:ly)?\b/gi)) push("quarterly", m);
  for (const m of text.matchAll(/\b(?:per|a|each|every)\s+year\b|\byearly\b|\bannual(?:ly)?\b|\/\s?(?:yr|year)\b|\b12[- ]month\b|\bevery\s+12\s+months\b|\b1[- ]year\b/gi)) {
    if (!overlapsSemi(m.index ?? 0)) push("yearly", m);
  }
  return matches.sort((a, b) => a.index - b.index);
}

function inferIntervalFromGap(days: number): Interval | null {
  if (days >= 6 && days <= 8) return "weekly";
  if (days >= 27 && days <= 32) return "monthly";
  if (days >= 87 && days <= 94) return "quarterly";
  if (days >= 178 && days <= 188) return "semiannual";
  if (days >= 358 && days <= 372) return "yearly";
  return null;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const MON =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const MON_NUM: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
const monthOf = (name: string) => MON_NUM[name.slice(0, 3).toLowerCase()];

interface DateMention {
  iso: ISODate;
  index: number;
  end: number;
  text: string;
  note?: "ambiguous-numeric" | "year-inferred" | "two-digit-year";
}

function inferYear(month: number, day: number, ref: ISODate): number {
  const refParts = parseISO(ref);
  const year = refParts?.y ?? new Date().getFullYear();
  const same = isValidParts(year, month, day) ? toISO(year, month, day) : null;
  if (same && diffDays(ref, same) >= -30) return year;
  return year + 1;
}

function findDates(text: string, ref: ISODate, order: "DMY" | "MDY"): DateMention[] {
  const found: DateMention[] = [];
  const add = (iso: ISODate | null, m: RegExpMatchArray, note?: DateMention["note"]) => {
    if (!iso) return;
    found.push({ iso, index: m.index ?? 0, end: (m.index ?? 0) + m[0].length, text: m[0], note });
  };
  const build = (y: number, mo: number, d: number): ISODate | null => (isValidParts(y, mo, d) ? toISO(y, mo, d) : null);

  for (const m of text.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) add(build(+m[1], +m[2], +m[3]), m);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\.?,?\\s+(\\d{4})\\b`, "gi")))
    add(build(+m[3], monthOf(m[2]), +m[1]), m);
  for (const m of text.matchAll(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi")))
    add(build(+m[3], monthOf(m[1]), +m[2]), m);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\b(?!\\.?,?\\s*\\d{4})`, "gi"))) {
    const mo = monthOf(m[2]);
    add(build(inferYear(mo, +m[1], ref), mo, +m[1]), m, "year-inferred");
  }
  for (const m of text.matchAll(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!,?\\s*\\d{4})(?!:)`, "gi"))) {
    const mo = monthOf(m[1]);
    add(build(inferYear(mo, +m[2], ref), mo, +m[2]), m, "year-inferred");
  }
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/g)) {
    const a = +m[1];
    const b = +m[2];
    const twoDigit = m[3].length === 2;
    const y = twoDigit ? 2000 + +m[3] : +m[3];
    let day: number;
    let month: number;
    let ambiguous = false;
    if (a > 12) {
      day = a;
      month = b;
    } else if (b > 12) {
      month = a;
      day = b;
    } else {
      ambiguous = a !== b;
      if (order === "DMY") {
        day = a;
        month = b;
      } else {
        month = a;
        day = b;
      }
    }
    add(build(y, month, day), m, ambiguous ? "ambiguous-numeric" : twoDigit ? "two-digit-year" : undefined);
  }

  // Drop overlaps, preferring longer matches.
  found.sort((a, b) => a.index - b.index || b.end - a.end);
  const kept: DateMention[] = [];
  for (const d of found) {
    const last = kept[kept.length - 1];
    if (last && d.index < last.end) continue;
    kept.push(d);
  }
  return kept;
}

type DateLabel = "trial" | "renewal" | "charge" | null;

function labelDate(text: string, index: number): DateLabel {
  const lineStart = text.lastIndexOf("\n", index - 1) + 1;
  let prefix = text.slice(lineStart, index);
  if (prefix.trim().length < 3) {
    const prevStart = text.lastIndexOf("\n", lineStart - 2) + 1;
    prefix = text.slice(prevStart, index);
  }
  prefix = prefix.slice(-110).toLowerCase();

  if (/trial/.test(prefix) && /(end|ends|ending|expire|expires|until|through|over|convert|first\s+(charge|payment|bill)|billed|charged)/.test(prefix)) {
    return "trial";
  }
  if (/(was|has\s+been|been)\s+(renewed|charged|billed)|renewed\s+on|charged\s+on|billed\s+on|paid\s+on|purchased\s+on/.test(prefix)) {
    return "charge";
  }
  if (
    /(next\s+(billing|payment|charge|bill|renewal|invoice|cycle|period)|renews?\b|renewing|renewal\s+date|will\s+(be\s+)?(charged|billed|renew)|upcoming\s+(payment|charge|bill)|due\s+(date|on)|auto-?renew|valid\s+(until|through)|expires?\s+on)/.test(prefix)
  ) {
    return "renewal";
  }
  if (/(invoice|receipt|order|payment|purchase|transaction|billing|statement|issue|issued)\s+date|date\s+(paid|of\s+(purchase|payment))|\bdate\b\s*[:\-]|paid\s+on|\bissued\b/.test(prefix)) {
    return "charge";
  }
  return null;
}

const TRIAL_MENTION = /free\s+trial|trial\s+(period|subscription|ends?|expires?|has\s+started)|\bin\s+(?:your\s+)?trial\b|start(?:ed)?\s+your\s+trial/i;

function findRelativeTrialDays(text: string): { days: number; text: string; index: number } | null {
  const patterns: RegExp[] = [
    /(\d{1,3})[- ]days?\s+(?:free\s+)?trial/i,
    /free\s+(?:trial\s+)?for\s+(\d{1,3})\s+days?/i,
    /first\s+(\d{1,3})\s+days?\s+free/i,
    /trial\s+(?:ends?|expires?)\s+in\s+(\d{1,3})\s+days?/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) return { days: Number(m[1]), text: m[0], index: m.index };
  }
  const month = /(\d{1,2})[- ]months?\s+(?:free\s+)?trial/i.exec(text);
  if (month) return { days: Number(month[1]) * 30, text: month[0], index: month.index };
  return null;
}

// ---------------------------------------------------------------------------
// Merchant
// ---------------------------------------------------------------------------

const GENERIC_SENDER = /^(billing|receipts?|support|no-?reply|noreply|team|payments?|invoice|invoices|customer service|accounts?|orders?|info|hello|help|notifications?|mail|service|store)$/i;
const NAME_STOPWORDS = new Set([
  "receipt", "invoice", "subscription", "payment", "order", "monthly", "annual", "yearly", "free", "trial",
  "account", "plan", "membership", "bill", "purchase", "renewal", "confirmation", "premium", "the", "a", "an",
  "your", "you", "thank", "thanks", "from", "to", "for", "of", "is", "has", "been", "was", "will",
]);

function cleanName(raw: string): string {
  let name = raw.replace(/["<>]/g, "").replace(/\s+/g, " ").trim();
  name = name.replace(/[\s,.:;!-]+$/g, "");
  const words = name.split(" ");
  while (words.length > 1 && NAME_STOPWORDS.has(words[words.length - 1].toLowerCase())) words.pop();
  while (words.length > 1 && NAME_STOPWORDS.has(words[0].toLowerCase())) words.shift();
  return words.join(" ");
}

function parseSender(from: string): { display: string; email: string; domainLabel: string; domain: string } {
  const angle = /^(.*?)<([^>]+)>/.exec(from);
  const email = (angle ? angle[2] : /[\w.+-]+@[\w.-]+/.exec(from)?.[0] ?? "").trim();
  const display = (angle ? angle[1] : email ? "" : from).replace(/["']/g, "").trim();
  const domain = email.includes("@") ? email.split("@")[1].toLowerCase() : "";
  const parts = domain.split(".").filter(Boolean);
  let label = parts.length >= 2 ? parts[parts.length - 2] : (parts[0] ?? "");
  if (parts.length >= 3 && ["co", "com", "org", "net", "gov"].includes(label)) label = parts[parts.length - 3];
  return { display, email, domainLabel: label, domain };
}

function titleCase(s: string): string {
  return s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function findKnown(haystack: string) {
  const lower = haystack.toLowerCase();
  let best: { merchant: (typeof KNOWN_MERCHANTS)[number]; index: number; needle: string } | null = null;
  for (const merchant of KNOWN_MERCHANTS) {
    for (const needle of merchant.match) {
      const re = new RegExp(`(?<![a-z0-9])${needle.replace(/[.+*?^${}()|[\]\\]/g, "\\$&")}`, "i");
      const m = re.exec(lower);
      if (m && (best === null || m.index < best.index)) best = { merchant, index: m.index, needle };
    }
  }
  return best;
}

interface MerchantResult {
  merchant: Field<string>;
  knownCategory: Category | null;
}

function detectMerchant(from: string, subject: string, body: string, warnings: Warning[]): MerchantResult {
  const sender = parseSender(from);
  const senderText = `${sender.display} ${sender.domain}`;

  const fromKnown = findKnown(senderText);
  if (fromKnown) {
    return {
      merchant: field(fromKnown.merchant.name, "high", from, "known merchant in sender"),
      knownCategory: fromKnown.merchant.category,
    };
  }
  // Pasted text has no Subject header, so its first line plays that role.
  const head = subject || (body.split("\n").find((l) => l.trim()) ?? "").trim();
  const subjectKnown = findKnown(head);
  if (subjectKnown) {
    return {
      merchant: field(subjectKnown.merchant.name, "high", head, subject ? "known merchant in subject" : "known merchant in first line"),
      knownCategory: subjectKnown.merchant.category,
    };
  }

  const subjectPattern =
    /(?:[Ss]ubscription to|[Ss]ubscribing to|[Ww]elcome to|[Rr]eceipt from|[Ii]nvoice from|[Pp]ayment to|[Oo]rder from|[Tt]hanks for (?:subscribing to|joining)|[Yy]our)\s+([A-Z0-9][\w&+.'’-]*(?:\s+[A-Z0-9][\w&+.'’-]*){0,3})/g;
  for (const m of head.matchAll(subjectPattern)) {
    const name = cleanName(m[1]);
    if (name && !NAME_STOPWORDS.has(name.toLowerCase()) && name.length > 1) {
      return { merchant: field(name, "medium", head, "name after 'your' / 'receipt from' in subject or first line"), knownCategory: null };
    }
  }

  const bodyKnown = findKnown(body);
  if (bodyKnown) {
    return {
      merchant: field(bodyKnown.merchant.name, "medium", lineAt(body, bodyKnown.index), "known merchant in body"),
      knownCategory: bodyKnown.merchant.category,
    };
  }

  const bodyPattern =
    /(?:[Tt]hank you for (?:subscribing to|joining|your (?:subscription|purchase|payment) (?:to|of|with|at))|[Yy]ou(?:'|’)ve subscribed to|[Yy]ou have subscribed to|[Ww]elcome to|(?:[Mm]erchant|[Ss]old by|[Bb]illed by|[Ss]eller|[Vv]endor|[Cc]ompany)\s*[:-])\s*([A-Z0-9][\w&+.'’-]*(?:\s+[A-Z0-9][\w&+.'’-]*){0,3})/g;
  for (const m of body.matchAll(bodyPattern)) {
    const name = cleanName(m[1]);
    if (name && !NAME_STOPWORDS.has(name.toLowerCase()) && name.length > 1) {
      return { merchant: field(name, "medium", lineAt(body, m.index ?? 0), "name after 'subscribed to' / 'sold by' in body"), knownCategory: null };
    }
  }

  const isProcessor = PROCESSOR_DOMAINS.some((p) => sender.domain.includes(p));
  const display = cleanName(sender.display);
  if (display && !GENERIC_SENDER.test(display) && !/^[\w.+-]+@/.test(display)) {
    if (isProcessor) {
      warnings.push({
        code: "merchant-via-processor",
        severity: "warn",
        field: "merchant",
        message: `The receipt was sent through ${sender.domain}. Check that "${display}" is the merchant rather than the payment service.`,
      });
    }
    return { merchant: field(display, isProcessor ? "low" : "medium", from, "sender display name"), knownCategory: null };
  }
  if (sender.domainLabel && !isProcessor) {
    return { merchant: field(titleCase(sender.domainLabel), "low", from, "sender domain"), knownCategory: null };
  }
  warnings.push({
    code: "merchant-missing",
    severity: "warn",
    field: "merchant",
    message: "No merchant name could be found. Enter it manually.",
  });
  return { merchant: empty("no merchant found"), knownCategory: null };
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

const CANCELLED = /(has|have)\s+been\s+(cancel+ed|terminated)|cancel+ation\s+(confirmation|confirmed|complete)|will\s+not\s+(auto-?)?renew|(subscription|membership|plan)\s+(was\s+|is\s+)?(cancel+ed|ended|terminated)|you\s+(have\s+)?cancel+ed|auto-?renew(al)?\s+(is\s+)?(turned\s+)?off/i;

export function extractReceipt(raw: string, options: ExtractionOptions): ExtractionResult {
  const message = parseMessage(raw);
  const warnings: Warning[] = [];
  const subject = message.subject;
  const text = subject ? `${subject}\n${message.body}` : message.body;
  const ref = message.date ?? options.today;

  if (!text.trim()) {
    warnings.push({ code: "empty", severity: "warn", message: "The input is empty." });
  } else if (message.bodyKind === "html") {
    warnings.push({ code: "html-only", severity: "info", message: "The message only had an HTML part, so its text was extracted from the markup." });
  }

  // Merchant and category
  const { merchant, knownCategory } = detectMerchant(message.from, subject, message.body, warnings);

  // Amount
  const candidates = findAmountCandidates(text);
  const nonZero = candidates.filter((c) => c.value > 0);
  const pool = nonZero.length > 0 ? nonZero : candidates;
  const usable = pool.filter((c) => c.score >= 0);
  let amount: Field<number> = empty("no amount found");
  let currency: Field<string> = empty("no currency found");
  let chosen: AmountCandidate | null = null;
  if (usable.length > 0) {
    chosen = usable.reduce((best, c) => (c.score > best.score ? c : best), usable[0]);
    const confidence: Confidence = chosen.score >= 4 ? "high" : chosen.score >= 2 ? "medium" : "low";
    amount = field(chosen.value, confidence, chosen.line, chosen.label);
    currency = resolveCurrency(chosen.token, text, warnings);
    const others = usable.filter((c) => c.value !== chosen!.value || c.token !== chosen!.token);
    const distinctOthers = [...new Map(others.filter((c) => c.score >= 2).map((c) => [c.value, c])).values()];
    const sameTier = distinctOthers.filter((c) => c.score >= chosen!.score && c.value !== chosen!.value);
    // Unlabelled amounts all score 1, so several different ones is a list of charges, not one receipt.
    const otherAmounts = new Set(usable.filter((c) => c.score === chosen!.score && c.line !== chosen!.line && c.value !== chosen!.value).map((c) => c.value));
    if (chosen.score < 2 && otherAmounts.size > 0) {
      amount.confidence = "low";
      warnings.push({
        code: "several-charges",
        severity: "warn",
        field: "amount",
        message: `Several charges found (${otherAmounts.size + 1} different amounts), only the first was read; paste one receipt at a time.`,
      });
    } else if (sameTier.length > 0) {
      amount.confidence = "low";
      warnings.push({
        code: "amount-ambiguous",
        severity: "warn",
        field: "amount",
        message: `Several amounts look equally likely (${[chosen.value, ...sameTier.map((c) => c.value)].join(", ")}). ${chosen.value} was used; check it.`,
      });
    } else if (distinctOthers.length > 0) {
      warnings.push({
        code: "amount-others",
        severity: "info",
        field: "amount",
        message: `Other amounts in the text: ${distinctOthers.slice(0, 4).map((c) => c.value).join(", ")}.`,
      });
    }
    if (chosen.thousandsAmbiguous) {
      amount.confidence = "low";
      const digits = chosen.line.match(/\d{1,3}\.\d{3}/)?.[0] ?? "";
      warnings.push({
        code: "amount-format-ambiguous",
        severity: "warn",
        field: "amount",
        message: `"${digits}" could be ${digits} (decimal point) or ${digits.replace(".", "")} (thousands separator). ${chosen.value} was used; check it.`,
      });
    }
    if (chosen.value === 0) {
      warnings.push({ code: "amount-zero", severity: "warn", field: "amount", message: "Only a zero amount was found (free trial?). Enter the price that applies after the trial." });
    }
  } else {
    warnings.push({ code: "amount-missing", severity: "warn", field: "amount", message: "No amount with a currency symbol or code was found." });
  }
  // A credit on a labelled discount or refund line is already excluded; only warn when it could have been the amount.
  if (candidates.some((c) => c.credit && !(c.labelExcluded && chosen))) {
    warnings.push({
      code: "amount-credit",
      severity: "warn",
      field: "amount",
      message: "A negative or bracketed amount was ignored because it looks like a refund or credit.",
    });
  }
  if (candidates.length > 0 && usable.length === 0) {
    warnings.push({ code: "amount-only-excluded", severity: "info", field: "amount", message: "Only subtotal, tax, discount, refund or credit amounts were found." });
  }

  // Interval
  let interval: Field<Interval> = empty("no billing interval found");
  const intervalMatches = findIntervals(text, warnings);
  if (intervalMatches.length > 0) {
    const anchorIndex = chosen ? chosen.numberIndex : 0;
    const nearest = intervalMatches.reduce((best, m) =>
      Math.abs(m.index - anchorIndex) < Math.abs(best.index - anchorIndex) ? m : best,
    );
    const distinct = [...new Set(intervalMatches.map((m) => m.interval))];
    const conflict = distinct.length > 1;
    interval = field(
      nearest.interval,
      conflict ? "medium" : "high",
      lineAt(text, nearest.index),
      conflict ? "nearest billing-period phrase to the amount" : "billing-period phrase",
    );
    if (conflict) {
      warnings.push({
        code: "interval-conflict",
        severity: "warn",
        field: "interval",
        message: `Different billing periods appear in the text (${distinct.join(", ")}). "${nearest.interval}" was used because it is closest to the amount.`,
      });
    }
  }

  // Dates
  const mentions = findDates(text, ref, options.numericDateOrder);
  const labelled = mentions.map((d) => ({ ...d, label: labelDate(text, d.index) }));
  const pick = (label: DateLabel) => labelled.filter((d) => d.label === label);
  const trialDates = pick("trial");
  const renewalDates = pick("renewal");
  const chargeDates = pick("charge");

  const dateWarnings = (d: DateMention, name: string) => {
    if (d.note === "ambiguous-numeric") {
      warnings.push({
        code: "date-ambiguous",
        severity: "warn",
        field: name,
        message: `"${d.text}" could be day/month or month/day. It was read as ${d.iso} using your ${options.numericDateOrder} setting.`,
      });
    } else if (d.note === "year-inferred") {
      warnings.push({
        code: "date-year-inferred",
        severity: "warn",
        field: name,
        message: `"${d.text}" has no year. ${d.iso} was assumed.`,
      });
    } else if (d.note === "two-digit-year") {
      warnings.push({ code: "date-two-digit-year", severity: "info", field: name, message: `"${d.text}" has a two-digit year, read as ${d.iso}.` });
    }
  };
  const mentionField = (d: DateMention & { label: DateLabel }, rule: string, name: string): Field<ISODate> => {
    dateWarnings(d, name);
    const confidence: Confidence = d.note ? "medium" : "high";
    return field(d.iso, confidence, lineAt(text, d.index), rule);
  };
  const distinctWarn = (list: DateMention[], name: string) => {
    const distinct = [...new Set(list.map((d) => d.iso))];
    if (distinct.length > 1) {
      warnings.push({
        code: "date-conflict",
        severity: "warn",
        field: name,
        message: `Several ${name === "trialEnd" ? "trial end" : name === "renewalDate" ? "renewal" : "charge"} dates were found (${distinct.join(", ")}). ${distinct[0]} was used.`,
      });
    }
  };

  let chargeDate: Field<ISODate> = empty("no charge date found");
  if (chargeDates.length > 0) {
    chargeDate = mentionField(chargeDates[0], "date next to a receipt/payment date label", "chargeDate");
    distinctWarn(chargeDates, "chargeDate");
  } else if (message.date) {
    chargeDate = field(message.date, "medium", "Date header", "email Date header used as charge date");
  }

  let trialEnd: Field<ISODate> = empty("no trial end found");
  if (trialDates.length > 0) {
    trialEnd = mentionField(trialDates[0], "date next to a trial-end phrase", "trialEnd");
    distinctWarn(trialDates, "trialEnd");
  } else {
    const rel = findRelativeTrialDays(text);
    if (rel) {
      trialEnd = field(addDays(ref, rel.days), "medium", rel.text, `"${rel.days} days" counted from ${message.date ? "the email date" : "today"}`);
      warnings.push({
        code: "trial-relative",
        severity: "info",
        field: "trialEnd",
        message: `Trial end was calculated as ${rel.days} days from ${ref}. Check it against the provider's own date.`,
      });
    } else if (TRIAL_MENTION.test(text)) {
      warnings.push({ code: "trial-no-date", severity: "warn", field: "trialEnd", message: "The text mentions a trial but no end date. Set the trial end manually." });
    }
  }

  let renewalDate: Field<ISODate> = empty("no renewal date found");
  if (renewalDates.length > 0) {
    renewalDate = mentionField(renewalDates[0], "date next to a renewal / next-billing phrase", "renewalDate");
    distinctWarn(renewalDates, "renewalDate");
  }

  // Interval fallback from the gap between charge and renewal.
  if (interval.value === null && chargeDate.value && renewalDate.value) {
    const gap = diffDays(chargeDate.value, renewalDate.value);
    const inferred = inferIntervalFromGap(gap);
    if (inferred) {
      interval = field(inferred, "medium", `${chargeDate.value} to ${renewalDate.value} (${gap} days)`, "gap between charge and renewal dates");
    }
  }
  if (interval.value === null) {
    warnings.push({ code: "interval-missing", severity: "warn", field: "interval", message: "No billing interval was found. Monthly is preselected; change it if needed." });
  }

  // Renewal date fallbacks
  let renewalAnchor: ISODate | null = null;
  if (renewalDate.value === null) {
    if (trialEnd.value) {
      renewalDate = field(trialEnd.value, "medium", trialEnd.evidence, "first charge happens when the trial ends");
    } else if (chargeDate.value && interval.value) {
      renewalDate = field(
        occurrenceAt(chargeDate.value, interval.value, 1),
        "medium",
        `${chargeDate.value} + 1 ${interval.value} period`,
        "derived: charge date plus one billing period",
      );
      // A charge date of today or later is no anchor: it would count as a renewal today.
      if (chargeDate.value < options.today) renewalAnchor = chargeDate.value;
      warnings.push({
        code: "renewal-derived",
        severity: "warn",
        field: "renewalDate",
        message: `No explicit renewal date. ${renewalDate.value} was calculated from the charge date and the ${interval.value} interval.`,
      });
    } else {
      warnings.push({ code: "renewal-missing", severity: "warn", field: "renewalDate", message: "No renewal date could be found or derived. Enter it manually." });
    }
  }
  if (renewalDate.value && renewalDate.value < options.today && renewalDate.rule !== "derived: charge date plus one billing period") {
    warnings.push({
      code: "renewal-past",
      severity: "info",
      field: "renewalDate",
      message: `${renewalDate.value} is in the past. The next renewal will be rolled forward using the billing interval.`,
    });
  }

  // Status
  let status: Field<Status> = field("active", "low", "", "default status");
  if (CANCELLED.test(text)) {
    const m = CANCELLED.exec(text);
    status = field("cancelled", "medium", lineAt(text, m?.index ?? 0), "cancellation phrase");
    warnings.push({ code: "cancelled", severity: "warn", field: "status", message: "The text says the subscription is cancelled or will not renew. It is saved as cancelled and left out of burn totals." });
  } else if (trialEnd.value) {
    if (trialEnd.value >= options.today) {
      status = field("trial", "high", trialEnd.evidence, "trial end date in the future");
    } else {
      warnings.push({ code: "trial-past", severity: "info", field: "trialEnd", message: `The trial ended on ${trialEnd.value}, so the subscription is treated as active.` });
    }
  }

  // Category
  let category: Field<Category> = empty("no category found");
  if (knownCategory) {
    category = field(knownCategory, "high", merchant.value ?? "", "category of known merchant");
  } else {
    for (const entry of CATEGORY_KEYWORDS) {
      const m = entry.words.exec(text);
      if (m) {
        category = field(entry.category, "low", lineAt(text, m.index), `keyword "${m[0]}"`);
        break;
      }
    }
    if (category.value === null) category = field("Other", "low", "", "no category keyword found");
  }

  return {
    subject,
    from: message.from,
    emailDate: message.date,
    merchant,
    amount,
    currency,
    interval,
    chargeDate,
    renewalDate,
    trialEnd,
    category,
    status,
    renewalAnchor,
    warnings,
  };
}

/** Build an editable subscription draft from an extraction. Missing values get visible defaults. */
export function toDraft(result: ExtractionResult, today: ISODate, id: string): Subscription {
  return {
    id,
    merchant: result.merchant.value ?? "",
    amount: result.amount.value ?? 0,
    currency: result.currency.value ?? "USD",
    interval: result.interval.value ?? "monthly",
    category: result.category.value ?? "Other",
    status: result.status.value ?? "active",
    renewalDate: result.renewalDate.value ?? result.chargeDate.value ?? today,
    trialEnd: result.trialEnd.value,
    notes: result.subject ? `Imported from: ${result.subject}` : "",
    source: "email",
    createdAt: new Date().toISOString(),
  };
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** An existing subscription for the same merchant, if any. `sameAmount` marks a likely duplicate. */
export function findDuplicate(
  draft: Pick<Subscription, "merchant" | "amount" | "currency">,
  existing: Subscription[],
): { subscription: Subscription; sameAmount: boolean } | null {
  const key = normalizeName(draft.merchant);
  if (!key) return null;
  const matches = existing.filter((s) => normalizeName(s.merchant) === key);
  if (matches.length === 0) return null;
  const exact = matches.find((s) => s.amount === draft.amount && s.currency === draft.currency);
  return { subscription: exact ?? matches[0], sameAmount: Boolean(exact) };
}
