import {
  decideSnap,
  getJevProxyUrl,
  JEV_MAX_IMAGE_BASE64_BYTES,
  snapToBin,
} from '../jevSnap';
import { BinType } from '../../types';

const ans = (
  o: unknown,
  f: unknown,
  probs: unknown,
  box?: unknown,
) => ({
  one_item: { noul: o },
  any_fits: { noul: f },
  bin: { choice: 'x', probabilities: probs },
  ...(box !== undefined ? { item: { box } } : {}),
});

describe('jevSnap', () => {
  const originalProxyUrl = process.env.EXPO_PUBLIC_JEV_PROXY_URL;
  const originalDev = (globalThis as { __DEV__?: boolean }).__DEV__;

  afterEach(() => {
    if (originalProxyUrl === undefined) {
      delete process.env.EXPO_PUBLIC_JEV_PROXY_URL;
    } else {
      process.env.EXPO_PUBLIC_JEV_PROXY_URL = originalProxyUrl;
    }
    (globalThis as { __DEV__?: boolean }).__DEV__ = originalDev;
  });

  it('asks for a retake when not one item', () => {
    expect(decideSnap(ans(0.3, 0.9, { recycling: 0.9 }))).toEqual({ kind: 'retake' });
  });

  it('is unsure when nothing fits or low confidence', () => {
    expect(decideSnap(ans(0.9, 0.2, { recycling: 0.9, general: 0.1 }))?.kind).toBe('unsure');
    expect(decideSnap(ans(0.9, 0.9, { recycling: 0.6, general: 0.4 }))).toEqual({
      kind: 'unsure',
      top: [BinType.RECYCLING, BinType.GENERAL],
    });
  });

  it('picks the bin when confident', () => {
    expect(decideSnap(ans(0.9, 0.9, { recycling: 0.95 }))?.kind).toBe('bin');
  });

  it('includes a valid finite bounding box and ignores malformed boxes', () => {
    const validBox = { top: 0.1, bottom: 0.9, left: 0.2, right: 0.8 };
    expect(decideSnap(ans(0.9, 0.9, { recycling: 0.95 }, validBox))).toEqual({
      kind: 'bin',
      bin: BinType.RECYCLING,
      box: validBox,
    });

    const nanBox = { top: NaN, bottom: 0.9, left: 0.2, right: 0.8 };
    expect(decideSnap(ans(0.9, 0.9, { recycling: 0.95 }, nanBox))).toEqual({
      kind: 'bin',
      bin: BinType.RECYCLING,
    });
  });

  it('returns null on malformed answers', () => {
    expect(decideSnap({})).toBeNull();
    expect(decideSnap(null)).toBeNull();
    expect(decideSnap([])).toBeNull();
  });

  it('fails closed on NaN, Infinity, non-numeric, or out-of-range probabilities', () => {
    // NaN in one_item or any_fits must never fall through to confident bin
    expect(decideSnap(ans(NaN, 0.9, { recycling: 0.95 }))).toBeNull();
    expect(decideSnap(ans(0.9, NaN, { recycling: 0.95 }))).toBeNull();
    expect(decideSnap(ans(Infinity, 0.9, { recycling: 0.95 }))).toBeNull();
    expect(decideSnap(ans(-0.1, 0.9, { recycling: 0.95 }))).toBeNull();
    expect(decideSnap(ans(1.1, 0.9, { recycling: 0.95 }))).toBeNull();
    expect(decideSnap(ans(0.9, 1.5, { recycling: 0.95 }))).toBeNull();

    // NaN / non-numeric / out-of-range in bin probabilities
    expect(decideSnap(ans(0.9, 0.9, { general: NaN }))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, { general: undefined }))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, { general: 'bad' }))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, { general: Infinity }))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, { general: -0.2 }))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, { general: 1.2 }))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, { recycling: 0.95, general: NaN }))).toBeNull();

    // Non-object / array probabilities
    expect(decideSnap(ans(0.9, 0.9, [0.95]))).toBeNull();
    expect(decideSnap(ans(0.9, 0.9, 'invalid'))).toBeNull();
  });

  describe('getJevProxyUrl URL validation', () => {
    it('accepts https URLs', () => {
      process.env.EXPO_PUBLIC_JEV_PROXY_URL = '  https://proxy.example/snap  ';
      expect(getJevProxyUrl()).toBe('https://proxy.example/snap');
    });

    it('rejects plain http URLs for remote hosts', () => {
      (globalThis as { __DEV__?: boolean }).__DEV__ = true;
      process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'http://proxy.example/snap';
      expect(getJevProxyUrl()).toBeNull();
    });

    it('allows http localhost only in __DEV__ mode', () => {
      process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'http://localhost:8787/snap';
      (globalThis as { __DEV__?: boolean }).__DEV__ = true;
      expect(getJevProxyUrl()).toBe('http://localhost:8787/snap');

      (globalThis as { __DEV__?: boolean }).__DEV__ = false;
      expect(getJevProxyUrl()).toBeNull();
    });

    it('rejects non-http schemes and malformed URLs', () => {
      process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'javascript:alert(1)';
      expect(getJevProxyUrl()).toBeNull();

      process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'file:///etc/passwd';
      expect(getJevProxyUrl()).toBeNull();

      process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'not a url';
      expect(getJevProxyUrl()).toBeNull();
    });
  });

  it('is off without a proxy url', async () => {
    delete process.env.EXPO_PUBLIC_JEV_PROXY_URL;
    const f = jest.fn();
    expect(await snapToBin('x', 'jpg', [], f as any)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('rejects empty or oversized base64 payloads without fetching', async () => {
    process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'https://proxy.example';
    const f = jest.fn();
    expect(await snapToBin('', 'jpg', [], f as any)).toBeNull();
    expect(await snapToBin('a'.repeat(JEV_MAX_IMAGE_BASE64_BYTES + 1), 'jpg', [], f as any)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('falls back on fetch failure', async () => {
    process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'https://proxy.example';
    const f = jest.fn().mockRejectedValue(new Error('down'));
    expect(await snapToBin('x', 'jpg', [], f as any)).toBeNull();
  });

  it('aborts hung requests after timeout and returns null', async () => {
    process.env.EXPO_PUBLIC_JEV_PROXY_URL = 'https://proxy.example';
    let capturedSignal: AbortSignal | undefined;
    const hangingFetch = jest.fn((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        capturedSignal?.addEventListener('abort', () => {
          reject(new Error('Aborted'));
        });
      });
    });

    const result = await snapToBin('x', 'jpg', [], hangingFetch as any, 20);
    expect(result).toBeNull();
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
