// Weather Warnings API
// Primary: Met Office Public Weather Service (PWS) Warnings RSS feed for East of England (Region/ee)

import { WeatherWarning, WeatherSeverity, getCachedData, setCachedData } from './types';

// Met Office public warnings RSS feed for East of England (includes West Norfolk)
// Note: In production web builds, this URL may require a CORS proxy.
export const MET_OFFICE_WARNINGS_URL =
  'https://weather.metoffice.gov.uk/public/data/PWSCache/WarningsRSS/Region/ee';

const CACHE_KEY = '@west_norfolk_waste_weather_warnings';
const CACHE_DURATION_MS = 60 * 60 * 1000; // 1 hour
const FETCH_TIMEOUT_MS = 10_000; // 10 seconds
const DEFAULT_WARNING_DURATION_MS = 24 * 60 * 60 * 1000; // 24 hours fallback when validity window is omitted
const HALF_YEAR_MS = 180 * 24 * 60 * 60 * 1000;

const WEST_NORFOLK_KEYWORDS = [
  'norfolk',
  'west norfolk',
  "king's lynn",
  'kings lynn',
  'hunstanton',
  'downham market',
  'swaffham',
  'fakenham',
  'east anglia',
];

const MONTH_INDEX_MAP = new Map<string, number>([
  ['jan', 0],
  ['feb', 1],
  ['mar', 2],
  ['apr', 3],
  ['may', 4],
  ['jun', 5],
  ['jul', 6],
  ['aug', 7],
  ['sep', 8],
  ['oct', 9],
  ['nov', 10],
  ['dec', 11],
]);

const NAMED_HTML_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

const VALID_WINDOW_REGEX =
  /valid\s+from\s+(\d{2}):?(\d{2})(?:\s+(UTC|GMT|BST))?(?:\s+[A-Za-z]{3,9})?\s+(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?\s+to\s+(\d{2}):?(\d{2})(?:\s+(UTC|GMT|BST))?(?:\s+[A-Za-z]{3,9})?\s+(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?/i;

/**
 * Unwrap all <![CDATA[...]]> sections in an XML fragment without regex backtracking
 */
function unwrapCdata(input: string): string {
  let result = '';
  let cursor = 0;

  while (cursor < input.length) {
    const start = input.indexOf('<![CDATA[', cursor);
    if (start === -1) {
      result += input.slice(cursor);
      break;
    }

    result += input.slice(cursor, start);
    const contentStart = start + 9;
    const end = input.indexOf(']]>', contentStart);
    if (end === -1) {
      result += input.slice(contentStart);
      break;
    }

    result += input.slice(contentStart, end);
    cursor = end + 3;
  }

  return result;
}

/**
 * Decode XML/HTML entities in a single pass so double-encoded entities (e.g. &amp;lt;)
 * are never double-unescaped.
 */
function decodeHtmlEntities(input: string): string {
  return input.replace(/&([a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/g, (full, entity: string) => {
    const lower = entity.toLowerCase();
    const named = NAMED_HTML_ENTITIES.get(lower);
    if (named !== undefined) {
      return named;
    }

    if (lower.startsWith('#x')) {
      const codePoint = Number.parseInt(lower.slice(2), 16);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return full;
    }

    if (lower.startsWith('#')) {
      const codePoint = Number.parseInt(lower.slice(1), 10);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return full;
    }

    return full;
  });
}

/**
 * Strip embedded HTML markup safely from a CDATA/RSS text field
 */
function stripHtmlTags(input: string): string {
  let result = '';
  let inTag = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charAt(i);
    if (ch === '<') {
      inTag = true;
      continue;
    }
    if (ch === '>') {
      inTag = false;
      result += ' ';
      continue;
    }
    if (!inTag) {
      result += ch;
    }
  }

  return result;
}

function cleanXmlText(raw: string): string {
  const withoutCdata = unwrapCdata(raw);
  const withoutTags = stripHtmlTags(withoutCdata);
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

function isTagDelimiter(ch: string): boolean {
  return ch === '>' || ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '/';
}

/**
 * Find the inner text of the first matching XML tag in a block using linear indexOf scanning.
 */
function extractTagContent(block: string, tagName: string): string {
  const lowerBlock = block.toLowerCase();
  const openPrefix = `<${tagName.toLowerCase()}`;
  const closeTag = `</${tagName.toLowerCase()}>`;

  let searchFrom = 0;
  while (searchFrom < lowerBlock.length) {
    const startIdx = lowerBlock.indexOf(openPrefix, searchFrom);
    if (startIdx === -1) {
      return '';
    }

    const nextChar = lowerBlock.charAt(startIdx + openPrefix.length);
    if (nextChar && !isTagDelimiter(nextChar)) {
      searchFrom = startIdx + openPrefix.length;
      continue;
    }

    const openEnd = block.indexOf('>', startIdx + openPrefix.length);
    if (openEnd === -1) {
      return '';
    }

    // Self-closing tag like <description/>
    if (block.charAt(openEnd - 1) === '/') {
      return '';
    }

    const closeIdx = lowerBlock.indexOf(closeTag, openEnd + 1);
    if (closeIdx === -1) {
      return '';
    }

    return cleanXmlText(block.slice(openEnd + 1, closeIdx));
  }

  return '';
}

/**
 * Extract all <item>...</item> blocks from an RSS XML string.
 * Throws if an <item> element is truncated / unclosed.
 */
function extractItemBlocks(xml: string): string[] {
  const lowerXml = xml.toLowerCase();
  const items: string[] = [];
  let cursor = 0;

  while (cursor < lowerXml.length) {
    const startIdx = lowerXml.indexOf('<item', cursor);
    if (startIdx === -1) {
      break;
    }

    const nextChar = lowerXml.charAt(startIdx + 5);
    if (nextChar && !isTagDelimiter(nextChar)) {
      cursor = startIdx + 5;
      continue;
    }

    const openEnd = xml.indexOf('>', startIdx + 5);
    if (openEnd === -1) {
      throw new Error('Malformed Met Office RSS XML: unclosed <item> start tag');
    }

    if (xml.charAt(openEnd - 1) === '/') {
      cursor = openEnd + 1;
      continue;
    }

    const closeIdx = lowerXml.indexOf('</item>', openEnd + 1);
    if (closeIdx === -1) {
      throw new Error('Malformed Met Office RSS XML: unclosed <item> element');
    }

    items.push(xml.slice(openEnd + 1, closeIdx));
    cursor = closeIdx + 7;
  }

  return items;
}

/**
 * Map warning title/description to our severity type
 */
function detectSeverity(title: string, description: string): WeatherSeverity {
  for (const text of [title, description]) {
    if (/\bred\b/i.test(text)) return 'red';
    if (/\bamber\b/i.test(text)) return 'amber';
    if (/\byellow\b/i.test(text)) return 'yellow';
  }
  return 'yellow';
}

/**
 * Determine whether a Met Office RSS warning item is relevant to West Norfolk / East of England.
 *
 * - Matches explicitly if Norfolk / West Norfolk / local West Norfolk towns are mentioned.
 * - If the warning lists specific counties after "East of England:" without Norfolk
 *   (e.g. "affecting East of England: Essex, Hertfordshire"), returns false.
 * - If the warning applies broadly to "East of England" without a county restriction, returns true.
 * - Warnings targeting unrelated UK regions (e.g. West Midlands, Scotland) return false.
 */
export function isRelevantToWestNorfolk(title: string, description: string): boolean {
  const combined = `${title} ${description}`.toLowerCase();

  if (WEST_NORFOLK_KEYWORDS.some((keyword) => combined.includes(keyword))) {
    return true;
  }

  const eastOfEnglandIdx = combined.indexOf('east of england');
  if (eastOfEnglandIdx === -1) {
    return false;
  }

  const afterRegion = combined.slice(eastOfEnglandIdx + 'east of england'.length);
  if (afterRegion.startsWith(':')) {
    const validFromIdx = afterRegion.indexOf('valid from');
    const areaList = (validFromIdx === -1 ? afterRegion.slice(1) : afterRegion.slice(1, validFromIdx)).trim();
    if (areaList.length > 0) {
      // Specific sub-areas were listed for East of England, and none matched West Norfolk / Norfolk.
      return false;
    }
  }

  return true;
}

function buildUtcTimestamp(
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
  tz?: string
): number {
  let ms = Date.UTC(year, monthIndex, day, hour, minute, 0, 0);
  if (tz && tz.toUpperCase() === 'BST') {
    ms -= 60 * 60 * 1000;
  }
  return ms;
}

/**
 * Parse Met Office "valid from HHMM [TZ] [Day] DD Mon [YYYY] to HHMM [TZ] [Day] DD Mon [YYYY]"
 * windows into ISO 8601 UTC strings, falling back cleanly to pubDate or referenceDate.
 */
function parseValidWindow(
  description: string,
  pubDateStr: string,
  referenceDate: Date
): { validFrom: string; validTo: string } {
  const parsedPubDate = pubDateStr ? new Date(pubDateStr) : null;
  const baseDate =
    parsedPubDate && !Number.isNaN(parsedPubDate.getTime()) ? parsedPubDate : referenceDate;

  const match = VALID_WINDOW_REGEX.exec(description);
  if (match) {
    const startHour = Number.parseInt(match[1], 10);
    const startMin = Number.parseInt(match[2], 10);
    const startTz = match[3];
    const startDay = Number.parseInt(match[4], 10);
    const startMonthIdx = MONTH_INDEX_MAP.get(match[5].slice(0, 3).toLowerCase());
    const explicitStartYear = match[6] ? Number.parseInt(match[6], 10) : null;

    const endHour = Number.parseInt(match[7], 10);
    const endMin = Number.parseInt(match[8], 10);
    const endTz = match[9];
    const endDay = Number.parseInt(match[10], 10);
    const endMonthIdx = MONTH_INDEX_MAP.get(match[11].slice(0, 3).toLowerCase());
    const explicitEndYear = match[12] ? Number.parseInt(match[12], 10) : null;

    if (
      startMonthIdx !== undefined &&
      endMonthIdx !== undefined &&
      startHour <= 24 &&
      startMin <= 59 &&
      endHour <= 24 &&
      endMin <= 59 &&
      startDay >= 1 &&
      startDay <= 31 &&
      endDay >= 1 &&
      endDay <= 31
    ) {
      let startYear = explicitStartYear ?? baseDate.getUTCFullYear();
      let fromMs = buildUtcTimestamp(startYear, startMonthIdx, startDay, startHour, startMin, startTz);

      if (explicitStartYear === null) {
        const delta = fromMs - baseDate.getTime();
        if (delta < -HALF_YEAR_MS) {
          startYear += 1;
          fromMs = buildUtcTimestamp(startYear, startMonthIdx, startDay, startHour, startMin, startTz);
        } else if (delta > HALF_YEAR_MS) {
          startYear -= 1;
          fromMs = buildUtcTimestamp(startYear, startMonthIdx, startDay, startHour, startMin, startTz);
        }
      }

      let endYear = explicitEndYear ?? startYear;
      let toMs = buildUtcTimestamp(endYear, endMonthIdx, endDay, endHour, endMin, endTz);
      if (explicitEndYear === null && toMs < fromMs) {
        endYear += 1;
        toMs = buildUtcTimestamp(endYear, endMonthIdx, endDay, endHour, endMin, endTz);
      }

      if (!Number.isNaN(fromMs) && !Number.isNaN(toMs)) {
        return {
          validFrom: new Date(fromMs).toISOString(),
          validTo: new Date(toMs).toISOString(),
        };
      }
    }
  }

  return {
    validFrom: baseDate.toISOString(),
    validTo: new Date(baseDate.getTime() + DEFAULT_WARNING_DURATION_MS).toISOString(),
  };
}

/**
 * Parse a Met Office Warnings RSS XML document into West Norfolk WeatherWarning entries.
 * Throws on non-RSS / malformed XML so upstream error payloads are never cached as [].
 */
export function parseMetOfficeRss(xml: string, referenceDate: Date = new Date()): WeatherWarning[] {
  if (typeof xml !== 'string' || !xml.trim()) {
    throw new Error('Empty Met Office RSS response');
  }

  const lowerXml = xml.toLowerCase();
  if (!lowerXml.includes('<rss') || !lowerXml.includes('<channel') || !lowerXml.includes('</channel>')) {
    throw new Error('Invalid Met Office RSS XML payload');
  }

  const itemBlocks = extractItemBlocks(xml);
  const warnings: WeatherWarning[] = [];

  for (const block of itemBlocks) {
    const title = extractTagContent(block, 'title');
    const description = extractTagContent(block, 'description');

    if (!title || !description) {
      continue;
    }

    if (!isRelevantToWestNorfolk(title, description)) {
      continue;
    }

    const guid = extractTagContent(block, 'guid');
    const link = extractTagContent(block, 'link');
    const pubDate = extractTagContent(block, 'pubDate');
    const severity = detectSeverity(title, description);
    const { validFrom, validTo } = parseValidWindow(description, pubDate, referenceDate);

    const id = guid || link || `met-warning-${severity}-${title}-${validFrom}-${validTo}`;

    warnings.push({
      id,
      title,
      description,
      severity,
      validFrom,
      validTo,
      affectsArea: true,
    });
  }

  return warnings;
}

/**
 * Fetch weather warnings from the Met Office East of England RSS feed.
 * Caches valid responses for 1 hour. Never caches [] on HTTP, network, timeout, or parse errors.
 */
export async function fetchWeatherWarnings(): Promise<WeatherWarning[]> {
  // Check cache first
  const cached = await getCachedData<WeatherWarning[]>(CACHE_KEY, CACHE_DURATION_MS);
  if (cached) {
    return cached;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(MET_OFFICE_WARNINGS_URL, {
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Weather warnings HTTP ${response.status}`);
    }

    const xml = await response.text();
    const warnings = parseMetOfficeRss(xml);

    // Cache only verified, successfully parsed RSS responses
    await setCachedData(CACHE_KEY, warnings);

    return warnings;
  } catch (error) {
    console.warn('Weather warnings fetch skipped:', error);
    // Do NOT cache the empty fallback: caching [] with a fresh timestamp would
    // suppress warnings and block refetch for the full cache window. Returning
    // [] without caching lets the next mount / refetch retry.
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Get currently active weather warnings
 */
export async function getActiveWeatherWarnings(now: Date = new Date()): Promise<WeatherWarning[]> {
  const warnings = await fetchWeatherWarnings();

  return warnings.filter((warning) => {
    const validFrom = new Date(warning.validFrom);
    const validTo = new Date(warning.validTo);
    if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime())) {
      return false;
    }
    return now >= validFrom && now <= validTo;
  });
}

/**
 * Check if there are any severe (amber/red) warnings
 */
export async function hasSevereWarnings(now: Date = new Date()): Promise<boolean> {
  const warnings = await getActiveWeatherWarnings(now);
  return warnings.some((w) => w.severity === 'amber' || w.severity === 'red');
}
