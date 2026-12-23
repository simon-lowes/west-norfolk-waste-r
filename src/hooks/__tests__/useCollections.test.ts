import { renderHook, act } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { BinType, type Property } from '../../types';
import { getMsUntilNextRefreshBoundary, useCollections } from '../useCollections';

const TEST_PROPERTY: Property = {
  id: 'prop-test',
  address: '1 High Street',
  postcode: 'PE30 1HQ',
  rubbishDayOfWeek: 1, // Monday
  recyclingDayOfWeek: 1, // Monday
  gardenDayOfWeek: 3, // Wednesday
  foodDayOfWeek: 1, // Monday
};

describe('useCollections', () => {
  let appStateListeners: ((state: AppStateStatus) => void)[];
  let removeMocks: jest.Mock[];
  let addEventListenerSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    appStateListeners = [];
    removeMocks = [];
    addEventListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        const typedListener = listener as (state: AppStateStatus) => void;
        appStateListeners.push(typedListener);
        const remove = jest.fn(() => {
          appStateListeners = appStateListeners.filter((fn) => fn !== typedListener);
        });
        removeMocks.push(remove);
        return { remove } as ReturnType<typeof AppState.addEventListener>;
      });
  });

  afterEach(() => {
    addEventListenerSpy.mockRestore();
    jest.useRealTimers();
  });

  describe('getMsUntilNextRefreshBoundary', () => {
    it('targets 07:01:00 today when before 07:01 AM', () => {
      const morning = new Date(2026, 1, 9, 6, 55, 0, 0); // Mon 06:55
      expect(getMsUntilNextRefreshBoundary(morning)).toBe(6 * 60 * 1000);
    });

    it('targets 00:00:00 tomorrow when at or after 07:01 AM', () => {
      const atCutoff = new Date(2026, 1, 9, 7, 1, 0, 0); // Mon 07:01
      const expected = (16 * 60 + 59) * 60 * 1000; // 16h 59m until Tuesday 00:00
      expect(getMsUntilNextRefreshBoundary(atCutoff)).toBe(expected);

      const lateNight = new Date(2026, 1, 9, 23, 59, 0, 0); // Mon 23:59
      expect(getMsUntilNextRefreshBoundary(lateNight)).toBe(60 * 1000);
    });
  });

  it('returns empty collections when property is null', async () => {
    jest.setSystemTime(new Date(2026, 1, 9, 6, 30, 0));
    const { result } = await renderHook(() => useCollections(null));
    expect(result.current.collections).toEqual([]);
    expect(result.current.nextCollection).toBeNull();
  });

  it('refreshes collection dates automatically across midnight', async () => {
    // Sunday Feb 8 2026 at 23:59:00 -> Monday collection is tomorrow (daysUntil = 1)
    jest.setSystemTime(new Date(2026, 1, 8, 23, 59, 0, 0));
    const { result } = await renderHook(() => useCollections(TEST_PROPERTY));

    expect(result.current.nextCollection?.binType).toBe(BinType.GENERAL);
    expect(result.current.nextCollection?.daysUntil).toBe(1);
    expect(result.current.nextCollection?.date.getDate()).toBe(9);

    // Advance 60 seconds across midnight -> Monday Feb 9 00:00:00 (daysUntil = 0)
    await act(async () => {
      jest.advanceTimersByTime(60 * 1000);
    });

    expect(result.current.nextCollection?.daysUntil).toBe(0);
    expect(result.current.nextCollection?.date.getDate()).toBe(9);
  });

  it('rolls collection day over to next week automatically at the 7:01 AM cutoff', async () => {
    // Monday Feb 9 2026 at 07:00:00 -> Monday collection is still today (daysUntil = 0)
    jest.setSystemTime(new Date(2026, 1, 9, 7, 0, 0, 0));
    const { result } = await renderHook(() => useCollections(TEST_PROPERTY));

    const generalBefore = result.current.collections.find((c) => c.binType === BinType.GENERAL);
    expect(generalBefore?.daysUntil).toBe(0);
    expect(generalBefore?.date.getDate()).toBe(9);

    // Advance 60 seconds to 07:01:00 -> Monday bins collected, next collection is Wednesday (daysUntil = 2) and Monday rolls to Feb 16 (daysUntil = 7)
    await act(async () => {
      jest.advanceTimersByTime(60 * 1000);
    });

    const generalAfter = result.current.collections.find((c) => c.binType === BinType.GENERAL);
    expect(generalAfter?.daysUntil).toBe(7);
    expect(generalAfter?.date.getDate()).toBe(16);
    expect(result.current.nextCollection?.binType).toBe(BinType.GARDEN);
    expect(result.current.nextCollection?.daysUntil).toBe(2);
  });

  it('refreshes when AppState transitions to active after backgrounding across cutoff', async () => {
    // Monday Feb 9 06:30 -> Monday collection is today
    jest.setSystemTime(new Date(2026, 1, 9, 6, 30, 0, 0));
    const { result } = await renderHook(() => useCollections(TEST_PROPERTY));

    expect(result.current.nextCollection?.daysUntil).toBe(0);

    // Simulate OS pausing JS timers while backgrounded until Monday 08:00
    jest.setSystemTime(new Date(2026, 1, 9, 8, 0, 0, 0));

    // Going to background should not trigger refresh
    await act(async () => {
      appStateListeners.forEach((fn) => fn('background'));
    });
    expect(result.current.nextCollection?.daysUntil).toBe(0);

    // Returning to foreground refreshes immediately
    await act(async () => {
      appStateListeners.forEach((fn) => fn('active'));
    });

    const generalAfter = result.current.collections.find((c) => c.binType === BinType.GENERAL);
    expect(generalAfter?.daysUntil).toBe(7);
    expect(result.current.nextCollection?.binType).toBe(BinType.GARDEN);
  });

  it('cleans up boundary timer and AppState subscription on unmount', async () => {
    jest.setSystemTime(new Date(2026, 1, 9, 6, 30, 0, 0));
    const clearTimeoutSpy = jest.spyOn(globalThis, 'clearTimeout');

    const { unmount } = await renderHook(() => useCollections(TEST_PROPERTY));
    expect(appStateListeners).toHaveLength(1);

    await unmount();

    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(removeMocks[0]).toHaveBeenCalledTimes(1);
    expect(appStateListeners).toHaveLength(0);

    clearTimeoutSpy.mockRestore();
  });
});
