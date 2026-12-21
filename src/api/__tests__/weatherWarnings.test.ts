import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MET_OFFICE_WARNINGS_URL,
  parseMetOfficeRss,
  isRelevantToWestNorfolk,
  fetchWeatherWarnings,
  getActiveWeatherWarnings,
  hasSevereWarnings,
} from '../weatherWarnings';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

const SAMPLE_EAST_OF_ENGLAND_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Met Office Weather Warnings for East of England</title>
    <link>https://weather.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings</link>
    <description>Weather warnings for East of England</description>
    <item>
      <title><![CDATA[Amber warning of snow &amp; ice affecting East of England: Norfolk]]></title>
      <link>https://weather.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings#?id=warn-norfolk-1</link>
      <description><![CDATA[<p>Amber warning of snow &amp; ice affecting East of England: Norfolk, Cambridgeshire valid from 0600 Mon 20 Apr to 2100 Mon 20 Apr. Expect travel disruption &amp;lt;severe&amp;gt;.</p>]]></description>
      <guid isPermaLink="false">met-ee-norfolk-001</guid>
      <pubDate>Sun, 19 Apr 2026 10:15:00 +0000</pubDate>
    </item>
    <item>
      <title>Yellow warning of rain affecting East of England: Essex, Hertfordshire, Thurrock</title>
      <link>https://weather.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings#?id=warn-essex-2</link>
      <description>Yellow warning of rain affecting East of England: Essex, Hertfordshire, Thurrock valid from 0800 Mon 20 Apr to 1800 Mon 20 Apr</description>
      <guid isPermaLink="false">met-ee-essex-002</guid>
      <pubDate>Sun, 19 Apr 2026 11:00:00 +0000</pubDate>
    </item>
    <item>
      <title>Red warning of wind affecting East of England</title>
      <link>https://weather.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings#?id=warn-ee-3</link>
      <description>Red warning of wind affecting East of England valid from 1200 UTC Mon 20 Apr to 2359 UTC Mon 20 Apr</description>
      <guid isPermaLink="false">met-ee-broad-003</guid>
      <pubDate>Sun, 19 Apr 2026 12:00:00 +0000</pubDate>
    </item>
  </channel>
</rss>`;

const EMPTY_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Met Office Weather Warnings for East of England</title>
    <description>No warnings currently in force</description>
  </channel>
</rss>`;

describe('weatherWarnings (Met Office East of England RSS)', () => {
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

  describe('MET_OFFICE_WARNINGS_URL', () => {
    it('targets the East of England (ee) RSS feed rather than West Midlands (wm)', () => {
      expect(MET_OFFICE_WARNINGS_URL).toContain('/WarningsRSS/Region/ee');
      expect(MET_OFFICE_WARNINGS_URL).not.toContain('/Region/wm');
      expect(MET_OFFICE_WARNINGS_URL.startsWith('https://')).toBe(true);
    });
  });

  describe('isRelevantToWestNorfolk', () => {
    it('matches warnings explicitly mentioning Norfolk or West Norfolk towns', () => {
      expect(
        isRelevantToWestNorfolk(
          'Yellow warning of rain affecting East of England: Norfolk, Suffolk',
          'Heavy rain expected'
        )
      ).toBe(true);
      expect(
        isRelevantToWestNorfolk(
          "Amber warning of wind affecting King's Lynn and West Norfolk",
          'Strong gusts'
        )
      ).toBe(true);
    });

    it('matches broad East of England warnings with no county restriction', () => {
      expect(
        isRelevantToWestNorfolk(
          'Yellow warning of ice affecting East of England',
          'Widespread icy patches across East of England valid from 0000 Tue 21 Apr to 1000 Tue 21 Apr'
        )
      ).toBe(true);
    });

    it('excludes East of England warnings scoped only to other counties', () => {
      expect(
        isRelevantToWestNorfolk(
          'Yellow warning of rain affecting East of England: Essex, Hertfordshire',
          'Yellow warning of rain affecting East of England: Essex, Hertfordshire valid from 0600 Mon 20 Apr to 1800 Mon 20 Apr'
        )
      ).toBe(false);
    });

    it('excludes warnings for unrelated UK regions such as West Midlands', () => {
      expect(
        isRelevantToWestNorfolk(
          'Amber warning of snow affecting West Midlands: Staffordshire',
          'Heavy snow across West Midlands'
        )
      ).toBe(false);
    });
  });

  describe('parseMetOfficeRss', () => {
    it('parses East of England RSS XML, unwraps CDATA/entities safely, and filters to West Norfolk', () => {
      const refDate = new Date('2026-04-19T12:00:00.000Z');
      const warnings = parseMetOfficeRss(SAMPLE_EAST_OF_ENGLAND_RSS, refDate);

      expect(warnings).toHaveLength(2);

      // First item: Norfolk CDATA + entity decoding (single-pass: &amp;lt; -> &lt;, NOT <)
      expect(warnings[0]).toEqual({
        id: 'met-ee-norfolk-001',
        title: 'Amber warning of snow & ice affecting East of England: Norfolk',
        description:
          'Amber warning of snow & ice affecting East of England: Norfolk, Cambridgeshire valid from 0600 Mon 20 Apr to 2100 Mon 20 Apr. Expect travel disruption &lt;severe&gt;.',
        severity: 'amber',
        validFrom: '2026-04-20T06:00:00.000Z',
        validTo: '2026-04-20T21:00:00.000Z',
        affectsArea: true,
      });

      // Second item: broad East of England warning (Essex-only item was filtered out)
      expect(warnings[1]).toEqual({
        id: 'met-ee-broad-003',
        title: 'Red warning of wind affecting East of England',
        description:
          'Red warning of wind affecting East of England valid from 1200 UTC Mon 20 Apr to 2359 UTC Mon 20 Apr',
        severity: 'red',
        validFrom: '2026-04-20T12:00:00.000Z',
        validTo: '2026-04-20T23:59:00.000Z',
        affectsArea: true,
      });
    });

    it('handles year rollover across Dec 31 to Jan 1', () => {
      const rolloverRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0"><channel>
        <item>
          <title>Yellow warning of ice affecting East of England: Norfolk</title>
          <description>Yellow warning of ice affecting East of England: Norfolk valid from 2200 Thu 31 Dec to 1000 Fri 01 Jan</description>
          <guid>met-rollover</guid>
          <pubDate>Thu, 31 Dec 2026 15:00:00 +0000</pubDate>
        </item>
      </channel></rss>`;

      const warnings = parseMetOfficeRss(rolloverRss, new Date('2026-12-31T15:00:00.000Z'));
      expect(warnings).toHaveLength(1);
      expect(warnings[0].validFrom).toBe('2026-12-31T22:00:00.000Z');
      expect(warnings[0].validTo).toBe('2027-01-01T10:00:00.000Z');
    });

    it('returns an empty array for a valid RSS feed with zero items', () => {
      expect(parseMetOfficeRss(EMPTY_RSS)).toEqual([]);
    });

    it('throws on HTML error pages, empty bodies, or truncated XML', () => {
      expect(() => parseMetOfficeRss('')).toThrow();
      expect(() => parseMetOfficeRss('<html><body>503 Service Unavailable</body></html>')).toThrow();
      expect(() => parseMetOfficeRss('{"error": "unexpected json"}')).toThrow();
      expect(() =>
        parseMetOfficeRss('<rss><channel><item><title>Truncated</title></channel></rss>')
      ).toThrow();
    });
  });

  describe('fetchWeatherWarnings caching & error handling', () => {
    it('fetches East of England RSS XML with an AbortSignal and caches parsed warnings', async () => {
      const fetchMock = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => SAMPLE_EAST_OF_ENGLAND_RSS,
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const warnings = await fetchWeatherWarnings();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        MET_OFFICE_WARNINGS_URL,
        expect.objectContaining({
          signal: expect.any(AbortSignal),
        })
      );
      expect(warnings).toHaveLength(2);
      expect(mockedStorage.setItem).toHaveBeenCalledTimes(1);
    });

    it('caches [] when the feed returns a valid empty RSS channel', async () => {
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => EMPTY_RSS,
      }) as unknown as typeof fetch;

      const warnings = await fetchWeatherWarnings();

      expect(warnings).toEqual([]);
      expect(mockedStorage.setItem).toHaveBeenCalledTimes(1);
    });

    it('does NOT cache [] on HTTP error status', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: async () => 'Service Unavailable',
      }) as unknown as typeof fetch;

      const warnings = await fetchWeatherWarnings();

      expect(warnings).toEqual([]);
      expect(mockedStorage.setItem).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('does NOT cache [] on malformed / non-RSS HTTP 200 payload', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => '<html><body>Maintenance page</body></html>',
      }) as unknown as typeof fetch;

      const warnings = await fetchWeatherWarnings();

      expect(warnings).toEqual([]);
      expect(mockedStorage.setItem).not.toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('does NOT cache [] on network / timeout failure so subsequent calls retry', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const fetchMock = jest
        .fn()
        .mockRejectedValueOnce(new Error('Network timeout'))
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => SAMPLE_EAST_OF_ENGLAND_RSS,
        });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const first = await fetchWeatherWarnings();
      expect(first).toEqual([]);
      expect(mockedStorage.setItem).not.toHaveBeenCalled();

      const second = await fetchWeatherWarnings();
      expect(second).toHaveLength(2);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(mockedStorage.setItem).toHaveBeenCalledTimes(1);
      warnSpy.mockRestore();
    });
  });

  describe('getActiveWeatherWarnings and hasSevereWarnings', () => {
    it('filters warnings by active validity window and detects amber/red severity', async () => {
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => SAMPLE_EAST_OF_ENGLAND_RSS,
      }) as unknown as typeof fetch;

      // 2026-04-20 10:00 UTC -> amber Norfolk warning active (06:00-21:00), red broad not yet active (12:00-23:59)
      const morning = new Date('2026-04-20T10:00:00.000Z');
      const activeMorning = await getActiveWeatherWarnings(morning);
      expect(activeMorning).toHaveLength(1);
      expect(activeMorning[0].id).toBe('met-ee-norfolk-001');

      expect(await hasSevereWarnings(morning)).toBe(true);

      // Next day -> no active warnings
      const nextDay = new Date('2026-04-21T10:00:00.000Z');
      expect(await getActiveWeatherWarnings(nextDay)).toEqual([]);
      expect(await hasSevereWarnings(nextDay)).toBe(false);
    });
  });
});
