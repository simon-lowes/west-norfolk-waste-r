import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DismissedAlertsProvider, useDismissedAlerts } from '../DismissedAlertsContext';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const mockedStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const strictWrapper = ({ children }: { children: React.ReactNode }) => (
  <React.StrictMode>
    <DismissedAlertsProvider>{children}</DismissedAlertsProvider>
  </React.StrictMode>
);

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <DismissedAlertsProvider>{children}</DismissedAlertsProvider>
);

describe('DismissedAlertsContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedStorage.getItem.mockResolvedValue(null);
    mockedStorage.setItem.mockResolvedValue();
    mockedStorage.removeItem.mockResolvedValue();
  });

  it('hydrates saved alert ids on mount and ignores non-string entries', async () => {
    mockedStorage.getItem.mockResolvedValueOnce(JSON.stringify(['alert-1', 42, null, 'alert-2']));

    const { result } = await renderHook(() => useDismissedAlerts(), { wrapper });

    await waitFor(() => {
      expect(result.current.isAlertDismissed('alert-1')).toBe(true);
    });
    expect(result.current.isAlertDismissed('alert-2')).toBe(true);
    expect(result.current.dismissedAlertIds.size).toBe(2);
  });

  it('persists dismiss and undo outside React state updaters (single AsyncStorage write under StrictMode)', async () => {
    const { result } = await renderHook(() => useDismissedAlerts(), { wrapper: strictWrapper });

    await waitFor(() => {
      expect(mockedStorage.getItem).toHaveBeenCalled();
    });

    await act(async () => {
      result.current.dismissAlert('alert-a');
    });

    await waitFor(() => {
      expect(mockedStorage.setItem).toHaveBeenCalledTimes(1);
    });
    expect(mockedStorage.setItem).toHaveBeenCalledWith(
      '@west_norfolk_waste_dismissed_alerts',
      JSON.stringify(['alert-a'])
    );
    expect(result.current.isAlertDismissed('alert-a')).toBe(true);

    await act(async () => {
      result.current.undoDismiss('alert-a');
    });

    await waitFor(() => {
      expect(mockedStorage.setItem).toHaveBeenCalledTimes(2);
    });
    expect(mockedStorage.setItem).toHaveBeenLastCalledWith(
      '@west_norfolk_waste_dismissed_alerts',
      JSON.stringify([])
    );
    expect(result.current.isAlertDismissed('alert-a')).toBe(false);
  });

  it('prevents slow mount hydration from overwriting user dismissals made before load completes', async () => {
    const pendingLoad = createDeferred<string | null>();
    mockedStorage.getItem.mockReturnValueOnce(pendingLoad.promise);

    const { result } = await renderHook(() => useDismissedAlerts(), { wrapper });

    await act(async () => {
      result.current.dismissAlert('user-dismissed');
    });
    expect(result.current.isAlertDismissed('user-dismissed')).toBe(true);

    await act(async () => {
      pendingLoad.resolve(JSON.stringify(['stale-saved-alert']));
      await pendingLoad.promise;
    });

    expect(result.current.isAlertDismissed('user-dismissed')).toBe(true);
    expect(result.current.isAlertDismissed('stale-saved-alert')).toBe(false);
  });

  it('prevents slow mount hydration from restoring alerts after clearDismissed', async () => {
    const pendingLoad = createDeferred<string | null>();
    mockedStorage.getItem.mockReturnValueOnce(pendingLoad.promise);

    const { result } = await renderHook(() => useDismissedAlerts(), { wrapper });

    await act(async () => {
      result.current.clearDismissed();
    });

    await act(async () => {
      pendingLoad.resolve(JSON.stringify(['stale-saved-alert']));
      await pendingLoad.promise;
    });

    expect(result.current.dismissedAlertIds.size).toBe(0);
    await waitFor(() => {
      expect(mockedStorage.removeItem).toHaveBeenCalledWith('@west_norfolk_waste_dismissed_alerts');
    });
  });

  it('serializes rapid sequential persistence writes in strict FIFO order', async () => {
    const firstWrite = createDeferred<void>();
    const writeOrder: string[] = [];

    mockedStorage.setItem
      .mockImplementationOnce(async (_key, value) => {
        writeOrder.push(`start:${value}`);
        await firstWrite.promise;
        writeOrder.push(`end:${value}`);
      })
      .mockImplementationOnce(async (_key, value) => {
        writeOrder.push(`start:${value}`);
        writeOrder.push(`end:${value}`);
      });

    const { result } = await renderHook(() => useDismissedAlerts(), { wrapper });
    await waitFor(() => {
      expect(mockedStorage.getItem).toHaveBeenCalled();
    });

    await act(async () => {
      result.current.dismissAlert('a');
      result.current.dismissAlert('b');
    });

    // Wait for first write to begin; second write must wait until first resolves
    await waitFor(() => {
      expect(writeOrder).toEqual(['start:["a"]']);
    });
    expect(mockedStorage.setItem).toHaveBeenCalledTimes(1);

    await act(async () => {
      firstWrite.resolve();
      await firstWrite.promise;
    });

    await waitFor(() => {
      expect(mockedStorage.setItem).toHaveBeenCalledTimes(2);
    });
    expect(writeOrder).toEqual([
      'start:["a"]',
      'end:["a"]',
      'start:["a","b"]',
      'end:["a","b"]',
    ]);
  });

  it('ignores hydration result if unmounted before AsyncStorage.getItem resolves', async () => {
    const pendingLoad = createDeferred<string | null>();
    mockedStorage.getItem.mockReturnValueOnce(pendingLoad.promise);

    const { unmount } = await renderHook(() => useDismissedAlerts(), { wrapper });
    await unmount();

    await act(async () => {
      pendingLoad.resolve(JSON.stringify(['after-unmount']));
      await pendingLoad.promise;
    });

    expect(mockedStorage.setItem).not.toHaveBeenCalled();
  });
});
