/**
 * Zero-dependency 5-field Cron parser & IANA timezone-aware schedule evaluator
 * for Scheduled Board Briefings (e.g. "0 8 * * 1" in "America/New_York").
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export function isValidIanaTimezone(tz: string): boolean {
  if (!tz || typeof tz !== "string" || tz.length > 80) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function parseCronField(field: string, min: number, max: number, allowSevenAsSunday = false): Set<number> | null {
  const result = new Set<number>();
  const trimmed = field.trim();
  if (!trimmed) return null;

  const segments = trimmed.split(",");
  for (const seg of segments) {
    const part = seg.trim();
    if (!part) return null;

    let rangePart = part;
    let step = 1;
    if (part.includes("/")) {
      const slashParts = part.split("/");
      if (slashParts.length !== 2) return null;
      rangePart = slashParts[0];
      step = Number(slashParts[1]);
      if (!Number.isInteger(step) || step <= 0 || step > max - min + 1) return null;
    }

    let start = min;
    let end = max;
    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2) return null;
      start = Number(bounds[0]);
      end = Number(bounds[1]);
      if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
    } else {
      const single = Number(rangePart);
      if (!Number.isInteger(single)) return null;
      start = single;
      end = part.includes("/") ? max : single;
    }

    const effectiveMax = allowSevenAsSunday ? 7 : max;
    if (start < min || end > effectiveMax || start > end) return null;

    for (let v = start; v <= end; v += step) {
      result.add(allowSevenAsSunday && v === 7 ? 0 : v);
    }
  }

  return result.size > 0 ? result : null;
}

export interface ParsedCronExpression {
  minutes: Set<number>;
  hours: Set<number>;
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
}

export function parseCronExpression(expr: string): ParsedCronExpression | null {
  if (!expr || typeof expr !== "string") return null;
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) return null;

  const minutes = parseCronField(fields[0], 0, 59);
  const hours = parseCronField(fields[1], 0, 23);
  const daysOfMonth = parseCronField(fields[2], 1, 31);
  const months = parseCronField(fields[3], 1, 12);
  const daysOfWeek = parseCronField(fields[4], 0, 6, true);

  if (!minutes || !hours || !daysOfMonth || !months || !daysOfWeek) return null;
  return { minutes, hours, daysOfMonth, months, daysOfWeek };
}

export function isValidCronExpression(expr: string): boolean {
  return parseCronExpression(expr) !== null;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getZonedDateParts(timestampMs: number, timezone: string): {
  minute: number;
  hour: number;
  day: number;
  month: number;
  dayOfWeek: number;
} {
  const tz = isValidIanaTimezone(timezone) ? timezone : "UTC";
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    weekday: "short",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  });
  const parts = dtf.formatToParts(new Date(timestampMs));
  const lookup: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") lookup[p.type] = p.value;
  }

  const rawHour = Number(lookup.hour || 0);
  return {
    minute: Number(lookup.minute || 0),
    hour: rawHour === 24 ? 0 : rawHour,
    day: Number(lookup.day || 1),
    month: Number(lookup.month || 1),
    dayOfWeek: WEEKDAY_MAP[lookup.weekday || "Sun"] ?? 0,
  };
}

export function matchesCronAtTimestamp(
  cronExpression: string,
  timestampMs: number,
  timezone: string = "UTC"
): boolean {
  const parsed = parseCronExpression(cronExpression);
  if (!parsed) return false;
  const zoned = getZonedDateParts(timestampMs, timezone);
  return (
    parsed.minutes.has(zoned.minute) &&
    parsed.hours.has(zoned.hour) &&
    parsed.daysOfMonth.has(zoned.day) &&
    parsed.months.has(zoned.month) &&
    parsed.daysOfWeek.has(zoned.dayOfWeek)
  );
}

/**
 * Evaluates whether a scheduled briefing is due at `nowMs`.
 * - If a valid 5-field `cron_expression` is present, checks whether any minute in
 *   the lookback window (up to 15 minutes since last sweep, or since `last_run_at`)
 *   matched the cron schedule in the briefing's IANA `timezone` and has not already run.
 * - Otherwise falls back to cadence (`daily` / `weekly`).
 */
export function isBriefingDueWithCron(
  briefing: {
    schedule_cadence: "manual" | "daily" | "weekly";
    cron_expression?: string | null;
    timezone?: string | null;
    last_run_at?: string | null;
  },
  nowMs: number = Date.now(),
  sweepWindowMinutes: number = 10
): boolean {
  const cronExpr = (briefing.cron_expression || "").trim();
  if (cronExpr) {
    const parsed = parseCronExpression(cronExpr);
    if (!parsed) return false;

    const tz = briefing.timezone && isValidIanaTimezone(briefing.timezone) ? briefing.timezone : "UTC";
    const lastRunMs = briefing.last_run_at ? Date.parse(briefing.last_run_at) : NaN;
    const nowMinute = Math.floor(nowMs / 60_000) * 60_000;
    const lookback = Math.max(1, Math.min(60, Math.floor(sweepWindowMinutes)));

    for (let offset = 0; offset < lookback; offset++) {
      const candidateMs = nowMinute - offset * 60_000;
      if (Number.isFinite(lastRunMs) && candidateMs <= lastRunMs) {
        break;
      }
      if (matchesCronAtTimestamp(cronExpr, candidateMs, tz)) {
        return true;
      }
    }
    return false;
  }

  if (briefing.schedule_cadence === "manual") return false;
  if (!briefing.last_run_at) return true;
  const lastMs = Date.parse(briefing.last_run_at);
  if (!Number.isFinite(lastMs)) return true;
  const interval = briefing.schedule_cadence === "weekly" ? WEEK_MS : DAY_MS;
  return nowMs - lastMs >= interval;
}
