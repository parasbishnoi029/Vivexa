/**
 * PII Detection & Redaction Utility for Outbound Cloud LLM Prompts.
 * Masks common sensitive identifiers (emails, phone numbers, SSNs, payment cards,
 * IPv4 addresses, API keys/tokens) before sample rows leave the host boundary.
 */

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;
const CARD_RE = /\b(?:\d[ -]*?){13,19}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}\b/g;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const SECRET_TOKEN_RE = /\b(?:sk-|pk_live_|sk_live_|vx_live_|ghp_|AKIA)[A-Za-z0-9_\-]{12,}\b/g;

const SENSITIVE_KEY_RE =
  /(^|[_\-.])(email|e_mail|phone|mobile|ssn|social_security|password|passwd|secret|token|api_key|card|credit_card|cc_num|iban|account_number|passport|tax_id|dob|birth_date|street|address|zip|postal)($|[_\-.])/i;

export interface PiiRedactionResult<T = unknown> {
  value: T;
  redactedFieldsCount: number;
}

export function isSampleRowsEnabledForCloudLlm(): boolean {
  const raw = (process.env.LLM_ALLOW_SAMPLE_ROWS || "true").trim().toLowerCase();
  return raw !== "false" && raw !== "0" && raw !== "off" && raw !== "no";
}

export function redactPiiString(input: string): { text: string; count: number } {
  let count = 0;
  const replaceWith = (pattern: RegExp, token: string, src: string): string =>
    src.replace(pattern, () => {
      count += 1;
      return token;
    });

  let text = input;
  text = replaceWith(SECRET_TOKEN_RE, "[REDACTED_TOKEN]", text);
  text = replaceWith(EMAIL_RE, "[REDACTED_EMAIL]", text);
  text = replaceWith(SSN_RE, "[REDACTED_SSN]", text);
  text = replaceWith(CARD_RE, "[REDACTED_CARD]", text);
  text = replaceWith(PHONE_RE, "[REDACTED_PHONE]", text);
  text = replaceWith(IPV4_RE, "[REDACTED_IP]", text);
  return { text, count };
}

export function redactPiiFromRows(
  rows: Record<string, any>[],
  maxRows = 5
): PiiRedactionResult<Record<string, any>[]> {
  let redactedFieldsCount = 0;
  const sanitized = rows.slice(0, maxRows).map((row) => {
    if (!row || typeof row !== "object") return row;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      if (SENSITIVE_KEY_RE.test(k) && v !== null && v !== undefined && String(v).trim() !== "") {
        out[k] = "[REDACTED_PII]";
        redactedFieldsCount += 1;
        continue;
      }
      if (typeof v === "string") {
        const res = redactPiiString(v);
        out[k] = res.text;
        redactedFieldsCount += res.count;
      } else {
        out[k] = v;
      }
    }
    return out;
  });

  return { value: sanitized, redactedFieldsCount };
}
