import { MONTH_NAMES, isValidParts, toISO } from "./dates";
import type { ISODate } from "./types";

export interface ParsedMessage {
  /** True when the input looked like an RFC 822 / .eml message with headers. */
  isEml: boolean;
  subject: string;
  from: string;
  /** Calendar date from the Date header, as written (timezone ignored). */
  date: ISODate | null;
  body: string;
  bodyKind: "plain" | "html" | "raw";
}

const KNOWN_HEADERS = [
  "from",
  "to",
  "subject",
  "date",
  "mime-version",
  "content-type",
  "content-transfer-encoding",
  "content-disposition",
  "received",
  "message-id",
  "return-path",
  "reply-to",
  "delivered-to",
];

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function decodeBytes(bytes: Uint8Array, charset: string | undefined): string {
  const label = (charset ?? "utf-8").trim().replace(/^"|"$/g, "").toLowerCase() || "utf-8";
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

function base64ToBytes(input: string): Uint8Array {
  try {
    const bin = atob(input.replace(/[^A-Za-z0-9+/=]/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return new Uint8Array();
  }
}

/** Decode quoted-printable text to bytes. `headerMode` also maps underscores to spaces (RFC 2047 Q). */
function quotedPrintableToBytes(input: string, headerMode = false): Uint8Array {
  const text = headerMode ? input.replace(/_/g, " ") : input.replace(/=\n/g, "");
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      out.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = text.charCodeAt(i);
      if (code < 128) out.push(code);
      else out.push(...new TextEncoder().encode(ch));
    }
  }
  return Uint8Array.from(out);
}

/** Decode RFC 2047 encoded words such as =?UTF-8?B?...?= in a header value. */
export function decodeEncodedWords(value: string): string {
  const joined = value.replace(/(\?=)\s+(=\?)/g, "$1$2");
  return joined.replace(
    /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
    (_m, charset: string, enc: string, data: string) => {
      const bytes =
        enc.toLowerCase() === "b" ? base64ToBytes(data) : quotedPrintableToBytes(data, true);
      return decodeBytes(bytes, charset.split("*")[0]);
    },
  );
}

interface RawHeaders {
  map: Map<string, string>;
}

function parseHeaderBlock(block: string): RawHeaders {
  const map = new Map<string, string>();
  const unfolded = block.replace(/\n[ \t]+/g, " ");
  for (const line of unfolded.split("\n")) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const name = line.slice(0, idx).trim().toLowerCase();
    if (!map.has(name)) map.set(name, line.slice(idx + 1).trim());
  }
  return { map };
}

function splitEntity(text: string): { headers: RawHeaders; body: string } | null {
  const trimmed = text.replace(/^\n+/, "");
  const sep = trimmed.indexOf("\n\n");
  const block = sep === -1 ? trimmed : trimmed.slice(0, sep);
  const lines = block.split("\n");
  const first = lines[0] ?? "";
  if (!/^[A-Za-z][A-Za-z0-9-]*:/.test(first)) return null;
  const headers = parseHeaderBlock(block);
  const hasKnown = KNOWN_HEADERS.some((h) => headers.map.has(h));
  if (!hasKnown) return null;
  return { headers, body: sep === -1 ? "" : trimmed.slice(sep + 2) };
}

function headerParam(value: string, name: string): string | undefined {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i");
  const m = re.exec(value);
  return m ? (m[1] ?? m[2]) : undefined;
}

interface Collected {
  plain: string[];
  html: string[];
}

function decodeBody(body: string, encoding: string, charset: string | undefined): string {
  const enc = encoding.toLowerCase();
  if (enc === "base64") return decodeBytes(base64ToBytes(body), charset);
  if (enc === "quoted-printable") return decodeBytes(quotedPrintableToBytes(body), charset);
  return body;
}

function collectParts(headers: RawHeaders, body: string, into: Collected, depth = 0): void {
  if (depth > 6) return;
  const ctype = headers.map.get("content-type") ?? "text/plain";
  const lower = ctype.toLowerCase();
  const disposition = (headers.map.get("content-disposition") ?? "").toLowerCase();
  if (disposition.startsWith("attachment")) return;

  if (lower.startsWith("multipart/")) {
    const boundary = headerParam(ctype, "boundary");
    if (!boundary) return;
    const marker = `--${boundary}`;
    const chunks = body.split(marker).slice(1);
    for (const chunk of chunks) {
      if (chunk.startsWith("--")) break;
      const part = splitEntity(chunk.replace(/^\n/, ""));
      if (part) {
        collectParts(part.headers, part.body, into, depth + 1);
      } else {
        // A part without headers is plain text.
        const sepIdx = chunk.indexOf("\n\n");
        const raw = sepIdx === -1 ? chunk : chunk.slice(sepIdx + 2);
        if (raw.trim()) into.plain.push(raw.trim());
      }
    }
    return;
  }

  const charset = headerParam(ctype, "charset");
  const encoding = headers.map.get("content-transfer-encoding") ?? "7bit";
  if (lower.startsWith("text/html")) {
    into.html.push(decodeBody(body, encoding, charset));
  } else if (lower.startsWith("text/plain") || lower.startsWith("text/")) {
    into.plain.push(decodeBody(body, encoding, charset));
  }
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  copy: "©",
  reg: "®",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  middot: "·",
  bull: "•",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** Turn receipt HTML into readable text. Table cells stay on one line so "Total | $9.99" keeps its label. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const MONTH_INDEX: Record<string, number> = Object.fromEntries(
  MONTH_NAMES.map((m, i) => [m.toLowerCase(), i + 1]),
);

/** Read the calendar date of an RFC 822 Date header without applying timezone conversion. */
export function parseHeaderDate(value: string): ISODate | null {
  const m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(value);
  if (!m) {
    const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (iso && isValidParts(+iso[1], +iso[2], +iso[3])) return toISO(+iso[1], +iso[2], +iso[3]);
    return null;
  }
  const month = MONTH_INDEX[m[2].toLowerCase()];
  const day = Number(m[1]);
  const year = Number(m[3]);
  return month && isValidParts(year, month, day) ? toISO(year, month, day) : null;
}

/** Parse pasted text or an .eml file into subject, sender, date and readable body text. */
export function parseMessage(input: string): ParsedMessage {
  const text = normalizeNewlines(input);
  const entity = splitEntity(text);
  if (!entity) {
    return { isEml: false, subject: "", from: "", date: null, body: text.trim(), bodyKind: "raw" };
  }
  const { headers, body } = entity;
  const collected: Collected = { plain: [], html: [] };
  collectParts(headers, body, collected);

  const plain = collected.plain.join("\n\n").trim();
  const html = collected.html.join("\n\n");
  let bodyText: string;
  let bodyKind: ParsedMessage["bodyKind"];
  if (plain.length >= 20) {
    bodyText = plain;
    bodyKind = "plain";
  } else if (html.trim()) {
    bodyText = htmlToText(html);
    bodyKind = "html";
  } else {
    bodyText = plain || body.trim();
    bodyKind = "raw";
  }

  const dateHeader = headers.map.get("date");
  return {
    isEml: true,
    subject: decodeEncodedWords(headers.map.get("subject") ?? ""),
    from: decodeEncodedWords(headers.map.get("from") ?? ""),
    date: dateHeader ? parseHeaderDate(dateHeader) : null,
    body: bodyText.trim(),
    bodyKind,
  };
}
