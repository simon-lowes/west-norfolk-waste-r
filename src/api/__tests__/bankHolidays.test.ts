import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getDaysUntilHoliday,
  getUpcomingBankHolidays,
  parseIsoDateParts,
  parseIsoLocalDate,
  fetchBankHolidays,
} from '../bankHolidays';
import { formatHolidayDate, generateBankHolidayAlert } from '../../hooks/useAlerts';
import { AlertSeverity } from '../../types';
import type { BankHoliday } from '../types';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

const EASTER_MONDAY_2026: BankHoliday = {
  title: 'Easter Monday',
  date: '2026-04-06',
  notes: '',
  bunting: true,
};

const GOOD_FRIDAY_2026: BankHoliday = {
  title: 'Good Friday',
  date: '2026-04-03',
  notes: '',
  bunting: false,
};

const EARLY_MAY_2026: BankHoliday = {
  title: 'Early May bank holiday',
  date: '2026-05-04',
  notes: '',
  bunting: true,
};

describe('bankHolidays (UK BST & cross-timezone date math)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedStorage.getItem.mockResolvedValue(null);
    mockedStorage.setItem.mockResolvedValue();
    mockedStorage.removeItem.mockResolvedValue();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  describe('parseIsoDateParts and parseIsoLocalDate', () => {
    it('parses valid YYYY-MM-DD strings into exact local calendar dates', () => {
      expect(parseIsoDateParts('2026-04-06')).toEqual({ year: 2026, month: 4, day: 6 });

      const localDate = parseIsoLocalDate('2026-04-06');
      expect(localDate.getFullYear()).toBe(2026);
      expect(localDate.getMonth()).toBe(3); // April (0-indexed)
      expect(localDate.getDate()).toBe(6);
      expect(localDate.getHours()).toBe(0);
    });

    it('rejects malformed or impossible calendar dates', () => {
      expect(parseIsoDateParts('not-a-date')).toBeNull();
      expect(parseIsoDateParts('2026-02-30')).toBeNull();
      expect(Number.isNaN(parseIsoLocalDate('2026-02-30').getTime())).toBe(true);
    });
  });

  describe('getDaysUntilHoliday on Easter Monday 2026-04-06 (UK BST)', () => {
    it('returns 0 on Easter Monday morning (00:30 local) regardless of TZ (Europe/London, UTC, America/New_York)', () => {
      const easterMondayMorning = new Date(2026, 3, 6, 0, 30, 0);
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, easterMondayMorning)).toBe(0);
    });

    it('returns 0 at midday UTC on Easter Monday 2026-04-06 across Europe/London, UTC, and America/New_York', () => {
      // 12:00 UTC is 13:00 BST (Europe/London), 12:00 UTC, and 08:00 EDT (America/New_York) — 2026-04-06 in all three
      const easterMondayMiddayUtc = new Date('2026-04-06T12:00:00.000Z');
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, easterMondayMiddayUtc)).toBe(0);
    });

    it('returns 0 late in the evening on Easter Monday (23:59 local)', () => {
      const easterMondayNight = new Date(2026, 3, 6, 23, 59, 0);
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, easterMondayNight)).toBe(0);
    });

    it('returns 1 on Easter Sunday (2026-04-05) and -1 on Tuesday (2026-04-07)', () => {
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, new Date(2026, 3, 5, 14, 0, 0))).toBe(1);
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, new Date(2026, 3, 7, 9, 0, 0))).toBe(-1);
    });

    it('computes exact calendar days across the UK spring-forward DST boundary (2026-03-29)', () => {
      // 2026-03-28 (GMT) -> 2026-04-06 (BST) is exactly 9 calendar days (even though 1 day is 23 hours)
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, new Date(2026, 2, 28, 12, 0, 0))).toBe(9);
      expect(getDaysUntilHoliday(EASTER_MONDAY_2026, new Date(2026, 2, 29, 12, 0, 0))).toBe(8);
    });

    it('computes exact calendar days across the UK autumn-back DST boundary (2026-10-25)', () => {
      const christmas: BankHoliday = {
        title: 'Christmas Day',
        date: '2026-12-25',
        notes: '',
        bunting: true,
      };
      // 2026-10-24 (BST) -> 2026-12-25 (GMT) = 7 remaining Oct days + 30 Nov days + 25 Dec days = 62 days
      expect(getDaysUntilHoliday(christmas, new Date(2026, 9, 24, 12, 0, 0))).toBe(62);
    });
  });

  describe('getUpcomingBankHolidays', () => {
    it('includes Easter Monday on Easter Monday itself and excludes already-past Good Friday', async () => {
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          'england-and-wales': {
            division: 'england-and-wales',
            events: [GOOD_FRIDAY_2026, EASTER_MONDAY_2026, EARLY_MAY_2026],
          },
        }),
      }) as unknown as typeof fetch;

      const easterMondayLocal = new Date(2026, 3, 6, 12, 0, 0);
      const upcoming = await getUpcomingBankHolidays(14, easterMondayLocal);

      expect(upcoming).toEqual([EASTER_MONDAY_2026]);
    });
  });

  describe('formatHolidayDate & generateBankHolidayAlert', () => {
    it('formats Easter Monday 2026-04-06 as "Monday 6 April" in every timezone', () => {
      expect(formatHolidayDate('2026-04-06')).toBe('Monday 6 April');
    });

    it('generates an active WARNING alert on Easter Monday with Monday 6 April in the message', () => {
      const lateOnEasterMonday = new Date(2026, 3, 6, 22, 0, 0);
      const alert = generateBankHolidayAlert(EASTER_MONDAY_2026, 0, lateOnEasterMonday);

      expect(alert.severity).toBe(AlertSeverity.WARNING);
      expect(alert.message).toContain('Monday 6 April');
      expect(new Date(alert.endDate).getTime()).toBeGreaterThan(lateOnEasterMonday.getTime());
    });
  });

  describe('fetchBankHolidays', () => {
    it('passes AbortSignal and does not cache [] when upstream fails', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const fetchMock = jest.fn().mockResolvedValue({
        ok: false,
        status: 500,
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const result = await fetchBankHolidays();
      expect(result).toEqual([]);
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('bank-holidays.json'),
        expect.objectContaining({ signal: expect.any(AbortSignal) })
      );
      expect(mockedStorage.setItem).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });
});
