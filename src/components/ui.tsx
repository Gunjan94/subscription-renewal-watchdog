import type { ReactNode } from "react";
import { formatMoney } from "../lib/burn";
import type { Confidence } from "../lib/extract";
import type { Status } from "../lib/types";

type IconName =
  | "brand"
  | "overview"
  | "timeline"
  | "list"
  | "import"
  | "export"
  | "settings"
  | "plus"
  | "close"
  | "search"
  | "alert"
  | "info"
  | "check"
  | "trash"
  | "lock";

const PATHS: Record<IconName, ReactNode> = {
  brand: (
    <>
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  overview: <path d="M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6v-9h-6v9Zm0-16v5h6V4h-6Z" fill="currentColor" />,
  timeline: (
    <>
      <path d="M7 3v18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="7" cy="6" r="2.5" fill="currentColor" />
      <circle cx="7" cy="14" r="2.5" fill="currentColor" />
      <path d="M13 6h8M13 14h6M13 19h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  list: <path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  import: <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  export: <path d="M12 15V3m0 0L8 7m4-4 4 4M4 17v3h16v-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  settings: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="7" r="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="8" cy="17" r="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  close: <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  alert: <path d="M12 3 2 20h20L12 3Zm0 6v5m0 3v.01" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 11v6m0-9v.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  check: <path d="m5 12 5 5 9-10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />,
  trash: <path d="M5 7h14M10 7V4h4v3m-8 0 1 13h10l1-13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2" />
    </>
  ),
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

function hash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

export function Avatar({ name }: { name: string }) {
  const hue = 240 + (hash(name) % 7) * 20; // violet to teal range
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <span className="avatar" style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 50) % 360} 70% 42%))` }} aria-hidden="true">
      {initial}
    </span>
  );
}

export function Money({ amount, currency }: { amount: number; currency: string }) {
  return <span className="money">{formatMoney(amount, currency)}</span>;
}

export function StatusChip({ status, label }: { status: Status; label?: string }) {
  return <span className={`chip status-${status}`}>{label ?? status}</span>;
}

export function ConfidenceChip({ level }: { level: Confidence }) {
  const text: Record<Confidence, string> = { high: "high confidence", medium: "medium confidence", low: "low confidence", none: "not found" };
  return <span className={`conf conf-${level}`}>{text[level]}</span>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Card({ title, aside, children, className = "" }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || aside) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}
