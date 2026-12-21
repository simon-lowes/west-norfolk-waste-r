// Bank Holidays API - GOV.UK
// https://www.gov.uk/bank-holidays.json
// Free, no auth required

import { BankHolidaysResponse, BankHoliday, getCachedData, setCachedData } from './types';

const BANK_HOLIDAYS_URL = 'https://www.gov.uk/bank-holidays.json';
const CACHE_KEY = '@west_norfolk_waste_bank_holidays';
const CACHE_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours
const FETCH_TIMEOUT_MS = 10_000; // 10 seconds
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface IsoDateParts {
  year: number;
  month: number; // 1-12
  day: number;   // 1-31
}

/**
 * Parse a GOV.UK date-only string ("YYYY-MM-DD") into validated calendar date parts.
 * Avoids `new Date("YYYY-MM-DD")` UTC-midnight parsing, which causes off-by-one-day bugs
 * under British Summer Time (UTC+1) and negative UTC offsets.
 */
export function parseIsoDateParts(dateStr: string): IsoDateParts | null {
  const match = ISO_DATE_REGEX.exec(dateStr.trim());
  if (!match) {
    return null;
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/**
 * Parse a "YYYY-MM-DD" string into a local-midnight Date object.
 */
export function parseIsoLocalDate(dateStr: string): Date {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) {
    return new Date(NaN);
  }
  return new Date(parts.year, parts.month - 1, parts.day);
}

/**
 * Fetch bank holidays from GOV.UK API
 * Caches results for 24 hours
 */
export async function fetchBankHolidays(): Promise<BankHoliday[]> {
  // Check cache first
  const cached = await getCachedData<BankHoliday[]>(CACHE_KEY, CACHE_DURATION_MS);
  if (cached) {
    return cached;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(BANK_HOLIDAYS_URL, {
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data: BankHolidaysResponse = await response.json();

    // We only care about England and Wales. Validate the shape before
    // dereferencing so a 200 with an unexpected body is treated as a failure
    // rather than throwing and being cached as a permanent empty result.
    const holidays = data?.['england-and-wales']?.events;
    if (!Array.isArray(holidays)) {
      throw new Error('Unexpected bank holidays payload');
    }

    // Cache the result
    await setCachedData(CACHE_KEY, holidays);

    return holidays;
  } catch (error) {
    console.warn('Bank holidays fetch skipped:', error);
    // Do NOT cache the empty fallback: caching [] with a fresh timestamp would
    // suppress alerts and block refetch for the full 24h cache window. Returning
    // [] without caching lets the next mount / refetch retry.
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Calculate whole calendar days until a bank holiday using pure UTC calendar-day math.
 * Immune to UK BST (+1h) and negative UTC offset timezone skew.
 */
export function getDaysUntilHoliday(
  holiday: BankHoliday,
  referenceDate: Date = new Date()
): number {
  const parts = parseIsoDateParts(holiday.date);
  if (!parts) {
    return NaN;
  }

  const holidayUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day);
  const todayUtcMs = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  return Math.round((holidayUtcMs - todayUtcMs) / MS_PER_DAY);
}

/**
 * Get upcoming bank holidays within a date range
 * @param daysAhead - Number of days to look ahead (default 14)
 * @param referenceDate - Reference date (defaults to now)
 * @returns Bank holidays happening soon
 */
export async function getUpcomingBankHolidays(
  daysAhead: number = 14,
  referenceDate: Date = new Date()
): Promise<BankHoliday[]> {
  const holidays = await fetchBankHolidays();

  return holidays.filter((holiday) => {
    const daysUntil = getDaysUntilHoliday(holiday, referenceDate);
    return Number.isFinite(daysUntil) && daysUntil >= 0 && daysUntil <= daysAhead;
  });
}

/**
 * Get the next bank holiday (if any within reasonable timeframe)
 * Returns null if no holiday within 14 days
 */
export async function getNextBankHoliday(
  referenceDate: Date = new Date()
): Promise<BankHoliday | null> {
  const upcoming = await getUpcomingBankHolidays(14, referenceDate);
  return upcoming.length > 0 ? upcoming[0] : null;
}
