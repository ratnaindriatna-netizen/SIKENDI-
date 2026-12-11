/**
 * Centralized WIB (Asia/Jakarta, UTC+7) Timezone & Formatting Utilities.
 *
 * Design rules:
 * - All newly recorded event timestamps are stored in UTC ISO 8601 (`nowUtcIso()`).
 * - Conversion to WIB (UTC+7) happens strictly at display / calendar-day calculation time.
 * - Pure date-only values (`YYYY-MM-DD`) NEVER undergo timezone conversion so dates
 *   like `effectiveDate` or `expiryDate` never shift by +/- 1 day.
 * - Expiry windows (H-6, H-3, H-1, Expired) and annual review calculations use WIB
 *   calendar dates (day rolls over at 00:00:00 WIB).
 */

export const WIB_TIME_ZONE = 'Asia/Jakarta';
export const WIB_OFFSET_HOURS = 7;
export const WIB_OFFSET_MS = WIB_OFFSET_HOURS * 60 * 60 * 1000;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export const ID_DAYS_LONG = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const;

export const ID_MONTHS_LONG = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const ID_MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export type WibGreeting =
  | 'Selamat pagi'
  | 'Selamat siang'
  | 'Selamat sore'
  | 'Selamat malam';

export interface WibDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 (Minggu) - 6 (Sabtu)
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Extracts deterministic calendar & clock parts in Asia/Jakarta (UTC+7).
 * Asia/Jakarta has no daylight saving time, so adding +7h to UTC epoch is exact.
 */
export function getWibParts(date: Date = new Date()): WibDateParts {
  const shifted = new Date(date.getTime() + WIB_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

/**
 * Standardized UTC ISO string for storing new event timestamps.
 */
export function nowUtcIso(referenceDate: Date = new Date()): string {
  return referenceDate.toISOString();
}

/**
 * Returns today's calendar date key `YYYY-MM-DD` in WIB (rolls over at 00:00 WIB).
 */
export function getWibDateKey(date: Date = new Date()): string {
  const p = getWibParts(date);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/**
 * Returns WIB month key `YYYY-MM` for a given Date.
 */
export function getWibMonthKey(date: Date = new Date()): string {
  const p = getWibParts(date);
  return `${p.year}-${pad2(p.month)}`;
}

/**
 * Time-aware Indonesian greeting strictly based on WIB hour:
 * - 04.00–10.59: Selamat pagi
 * - 11.00–14.59: Selamat siang
 * - 15.00–17.59: Selamat sore
 * - 18.00–03.59: Selamat malam
 */
export function getWibGreeting(date: Date = new Date()): WibGreeting {
  const { hour } = getWibParts(date);
  if (hour >= 4 && hour <= 10) return 'Selamat pagi';
  if (hour >= 11 && hour <= 14) return 'Selamat siang';
  if (hour >= 15 && hour <= 17) return 'Selamat sore';
  return 'Selamat malam';
}

/**
 * Formats full Indonesian date for top bar, e.g. "Selasa, 8 Desember 2026".
 */
export function formatWibFullDate(date: Date = new Date()): string {
  const p = getWibParts(date);
  const dayName = ID_DAYS_LONG[p.dayOfWeek];
  const monthName = ID_MONTHS_LONG[p.month - 1];
  return `${dayName}, ${p.day} ${monthName} ${p.year}`;
}

/**
 * Formats compact Indonesian date for mobile top bar, e.g. "08 Des 2026".
 */
export function formatWibShortDate(date: Date = new Date()): string {
  const p = getWibParts(date);
  const monthShort = ID_MONTHS_SHORT[p.month - 1];
  return `${pad2(p.day)} ${monthShort} ${p.year}`;
}

/**
 * Formats live 24-hour clock with seconds & WIB label, e.g. "15.41.30 WIB".
 */
export function formatWibLiveClock(date: Date = new Date()): string {
  const p = getWibParts(date);
  return `${pad2(p.hour)}.${pad2(p.minute)}.${pad2(p.second)} WIB`;
}

/**
 * Formats compact 24-hour clock without seconds for ultra-narrow mobile screens, e.g. "15.41 WIB".
 */
export function formatWibCompactClock(date: Date = new Date()): string {
  const p = getWibParts(date);
  return `${pad2(p.hour)}.${pad2(p.minute)} WIB`;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const LEGACY_UTC_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Checks whether a string is a pure calendar date (`YYYY-MM-DD`) without time.
 */
export function isDateOnlyString(value?: string | null): boolean {
  if (!value) return false;
  return DATE_ONLY_REGEX.test(value.trim());
}

/**
 * Parses a stored UTC ISO timestamp (`...Z`), offset ISO timestamp, or legacy
 * UTC `'YYYY-MM-DD HH:mm[:ss]'` timestamp into UTC epoch milliseconds.
 * Returns null for pure date-only strings or invalid values.
 */
export function parseTimestampToEpochMs(value?: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-' || DATE_ONLY_REGEX.test(trimmed)) return null;

  // Legacy stored format "YYYY-MM-DD HH:mm" or "YYYY-MM-DD HH:mm:ss" (stored from UTC ISO)
  const legacyMatch = LEGACY_UTC_DATETIME_REGEX.exec(trimmed);
  if (legacyMatch) {
    const [, y, m, d, hh, mm, ss = '00'] = legacyMatch;
    return Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss)
    );
  }

  // Standard ISO 8601 (with Z or timezone offset)
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Formats a pure calendar date (`YYYY-MM-DD`) OR a timestamp into a date-only
 * Indonesian label (`"08 Des 2026"`). Pure date-only values NEVER shift days.
 */
export function formatWibDateOnly(value?: string | null, fallback = '-'): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return fallback;

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${pad2(day)} ${ID_MONTHS_SHORT[month - 1]} ${year}`;
    }
    return trimmed;
  }

  const epochMs = parseTimestampToEpochMs(trimmed);
  if (epochMs !== null) {
    const p = getWibParts(new Date(epochMs));
    return `${pad2(p.day)} ${ID_MONTHS_SHORT[p.month - 1]} ${p.year}`;
  }

  return trimmed;
}

/**
 * Formats any stored UTC timestamp into the uniform WIB format:
 *   "08 Des 2026, 15.41 WIB"
 *
 * If the value is a date-only string (`YYYY-MM-DD`), formats cleanly as `"08 Des 2026"`
 * without shifting days or fabricating a clock time.
 */
export function formatWibDateTime(value?: string | null, fallback = '-'): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return fallback;

  if (DATE_ONLY_REGEX.test(trimmed)) {
    return formatWibDateOnly(trimmed, fallback);
  }

  const epochMs = parseTimestampToEpochMs(trimmed);
  if (epochMs !== null) {
    const p = getWibParts(new Date(epochMs));
    return `${pad2(p.day)} ${ID_MONTHS_SHORT[p.month - 1]} ${p.year}, ${pad2(p.hour)}.${pad2(p.minute)} WIB`;
  }

  return trimmed;
}

/**
 * Extracts the WIB calendar date key (`YYYY-MM-DD`) from a date-only string or UTC timestamp.
 * Used for WIB-accurate date filters (`dateFrom` / `dateTo`) and monthly grouping.
 */
export function toWibDateKeyFromValue(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return '';
  if (DATE_ONLY_REGEX.test(trimmed)) return trimmed;

  const epochMs = parseTimestampToEpochMs(trimmed);
  if (epochMs !== null) {
    return getWibDateKey(new Date(epochMs));
  }

  return trimmed.slice(0, 10);
}

/**
 * Converts a stored timestamp or date-only string into a sortable numeric epoch.
 * Date-only values map to 00:00:00 WIB of that date.
 */
export function toSortableEpochMs(value?: string | null): number {
  if (!value) return 0;
  const trimmed = value.trim();
  if (!trimmed || trimmed === '-') return 0;

  const dateOnlyMatch = DATE_ONLY_REGEX.exec(trimmed);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    return Date.UTC(Number(y), Number(m) - 1, Number(d), 0, 0, 0) - WIB_OFFSET_MS;
  }

  const epochMs = parseTimestampToEpochMs(trimmed);
  return epochMs ?? 0;
}

/**
 * Compares two stored timestamps/dates chronologically ascending (oldest first).
 */
export function compareTimestampsAsc(a?: string | null, b?: string | null): number {
  return toSortableEpochMs(a) - toSortableEpochMs(b);
}

/**
 * Compares two stored timestamps/dates chronologically descending (newest first).
 */
export function compareTimestampsDesc(a?: string | null, b?: string | null): number {
  return toSortableEpochMs(b) - toSortableEpochMs(a);
}

/**
 * Computes exact whole calendar day difference (`targetDate - referenceDate`)
 * using WIB calendar dates (day boundary at 00:00:00 WIB).
 *
 * Pure `YYYY-MM-DD` target strings NEVER shift due to browser/server timezone.
 */
export function diffInWibCalendarDays(
  targetIso: string,
  referenceDate: Date = new Date()
): number {
  if (!targetIso || !targetIso.trim()) return 9999;

  const targetKey = toWibDateKeyFromValue(targetIso);
  const targetMatch = DATE_ONLY_REGEX.exec(targetKey);
  if (!targetMatch) return 9999;

  const refKey = getWibDateKey(referenceDate);
  const refMatch = DATE_ONLY_REGEX.exec(refKey);
  if (!refMatch) return 9999;

  const targetUtcMidnight = Date.UTC(
    Number(targetMatch[1]),
    Number(targetMatch[2]) - 1,
    Number(targetMatch[3])
  );
  const refUtcMidnight = Date.UTC(
    Number(refMatch[1]),
    Number(refMatch[2]) - 1,
    Number(refMatch[3])
  );

  return Math.round((targetUtcMidnight - refUtcMidnight) / MS_PER_DAY);
}
