// Jev "Snap it": photo of an item -> bin, with a 'none of these' companion check.
// Jev judges; code decides. All questions and thresholds live in this module.
//
// OFF unless EXPO_PUBLIC_JEV_PROXY_URL is set. The app never holds the TypeSafe
// key: the proxy (your own server/function) adds `Authorization: Bearer
// <TYPESAFE_API_KEY>` and the `TypeSafe-Danger-Zone-Images: true` header, then
// forwards the body to POST https://api.typesafe.ai/v1/systemone.
// Any failure returns null, so callers keep today's text search behaviour.
import { BinType, WasteItem, getBinTypeName } from '../types';

export const JEV_THRESHOLDS = {
  oneItemMin: 0.6,   // below: ask the user to photograph one thing
  anyFitsMin: 0.5,   // below: show top two + 'check the council A-Z'
  confidentBin: 0.8, // above: show the bin badge
} as const;

const BINS: BinType[] = [
  BinType.GENERAL,
  BinType.RECYCLING,
  BinType.GARDEN,
  BinType.FOOD,
  BinType.RECYCLING_CENTRE,
];

export const JEV_FETCH_TIMEOUT_MS = 15_000;
export const JEV_MAX_IMAGE_BASE64_BYTES = 10 * 1024 * 1024; // 10 MB

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function getJevProxyUrl(): string | null {
  const raw = process.env.EXPO_PUBLIC_JEV_PROXY_URL;
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return trimmed;
    }
    const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
    if (parsed.protocol === 'http:' && isDev && LOOPBACK_HOSTS.has(parsed.hostname)) {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildSnapRequest(imageBase64: string, format: 'png' | 'jpg', items: WasteItem[]) {
  const criteria = BINS.map((bin) => {
    const examples = items.filter((i) => i.binType === bin).slice(0, 12).map((i) => i.name);
    return `${bin}: ${getBinTypeName(bin)}. Examples: ${examples.join(', ') || 'none listed'}`;
  }).join('\n');
  return {
    model: process.env.EXPO_PUBLIC_JEV_MODEL || 'jev-latest',
    state: 'Photo of a household item in West Norfolk: {{photo}}',
    assets: { '{{photo}}': { type: 'image', format, data_base64: imageBase64 } },
    questions: {
      bin: {
        type: 'choice',
        instructions: 'Which West Norfolk bin or service should the main item in the photo go in?',
        criteria: { options: BINS, guidance: criteria },
      },
      any_fits: { type: 'noul', instructions: 'Does any listed option clearly fit the item in the photo?' },
      one_item: { type: 'noul', instructions: 'Does the photo show a single main item?' },
      item: { type: 'box', instructions: 'Draw a box around the main item you judged.' },
    },
  };
}

export interface SnapBox {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type SnapDecision =
  | { kind: 'retake' }
  | { kind: 'unsure'; top: BinType[] } // show top two + link to text search / council A-Z
  | { kind: 'bin'; bin: BinType; box?: SnapBox };

function isValidProbability(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function parseValidBox(value: unknown): SnapBox | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const candidate = value as Record<string, unknown>;
  const { top, bottom, left, right } = candidate;
  if (
    typeof top === 'number' &&
    Number.isFinite(top) &&
    typeof bottom === 'number' &&
    Number.isFinite(bottom) &&
    typeof left === 'number' &&
    Number.isFinite(left) &&
    typeof right === 'number' &&
    Number.isFinite(right)
  ) {
    return { top, bottom, left, right };
  }
  return undefined;
}

// Pure: maps Jev's answers to what the app shows. Returns null on malformed answers.
export function decideSnap(answers: any): SnapDecision | null {
  if (answers === null || typeof answers !== 'object' || Array.isArray(answers)) {
    return null;
  }
  const oneItem: unknown = answers?.one_item?.noul;
  const anyFits: unknown = answers?.any_fits?.noul;
  const probs: unknown = answers?.bin?.probabilities;
  if (
    !isValidProbability(oneItem) ||
    !isValidProbability(anyFits) ||
    probs === null ||
    typeof probs !== 'object' ||
    Array.isArray(probs)
  ) {
    return null;
  }
  if (oneItem < JEV_THRESHOLDS.oneItemMin) return { kind: 'retake' };

  const ranked: [BinType, number][] = [];
  for (const [binKey, rawProb] of Object.entries(probs as Record<string, unknown>)) {
    if (!BINS.includes(binKey as BinType)) {
      continue;
    }
    // Fail closed if any known bin carries NaN, non-numeric, or out-of-range probability
    if (!isValidProbability(rawProb)) {
      return null;
    }
    ranked.push([binKey as BinType, rawProb]);
  }
  ranked.sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return null;

  const [best, p] = ranked[0];
  if (anyFits < JEV_THRESHOLDS.anyFitsMin || p <= JEV_THRESHOLDS.confidentBin) {
    return { kind: 'unsure', top: ranked.slice(0, 2).map(([b]) => b) };
  }
  const box = parseValidBox(answers?.item?.box);
  return box ? { kind: 'bin', bin: best, box } : { kind: 'bin', bin: best };
}

export async function snapToBin(
  imageBase64: string,
  format: 'png' | 'jpg',
  items: WasteItem[],
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = JEV_FETCH_TIMEOUT_MS,
): Promise<SnapDecision | null> {
  const url = getJevProxyUrl();
  if (!url) return null;
  if (!imageBase64 || imageBase64.length > JEV_MAX_IMAGE_BASE64_BYTES) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSnapRequest(imageBase64, format, items)),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    const payload =
      json !== null && typeof json === 'object' && 'answers' in json
        ? (json as { answers?: unknown }).answers
        : json;
    return decideSnap(payload);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
