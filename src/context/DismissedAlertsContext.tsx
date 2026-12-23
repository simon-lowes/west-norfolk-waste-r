import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const DISMISSED_ALERTS_KEY = '@west_norfolk_waste_dismissed_alerts';

interface DismissedAlertsContextType {
  dismissedAlertIds: Set<string>;
  dismissAlert: (alertId: string) => void;
  undoDismiss: (alertId: string) => void;
  isAlertDismissed: (alertId: string) => boolean;
  clearDismissed: () => void;
}

const DismissedAlertsContext = createContext<DismissedAlertsContextType | undefined>(undefined);

interface DismissedAlertsProviderProps {
  children: ReactNode;
}

export function DismissedAlertsProvider({ children }: DismissedAlertsProviderProps) {
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(() => new Set());
  const dismissedRef = useRef<Set<string>>(new Set());
  const hasMutatedRef = useRef(false);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());

  const enqueueWrite = useCallback((operation: () => Promise<void>, errorLabel: string) => {
    writeQueueRef.current = writeQueueRef.current
      .catch(() => {})
      .then(operation)
      .catch((error) => {
        console.error(errorLabel, error);
      });
  }, []);

  // Load dismissed alerts on mount, ignoring stale responses if unmounted or already mutated
  useEffect(() => {
    let isMounted = true;

    const loadDismissed = async () => {
      try {
        const saved = await AsyncStorage.getItem(DISMISSED_ALERTS_KEY);
        if (!isMounted || hasMutatedRef.current) {
          return;
        }
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const validIds = parsed.filter((id): id is string => typeof id === 'string');
            const loaded = new Set(validIds);
            dismissedRef.current = loaded;
            setDismissedAlertIds(loaded);
          }
        }
      } catch (error) {
        if (isMounted) {
          console.warn('Failed to load dismissed alerts:', error);
        }
      }
    };

    loadDismissed();

    return () => {
      isMounted = false;
    };
  }, []);

  const dismissAlert = useCallback(
    (alertId: string) => {
      hasMutatedRef.current = true;
      if (dismissedRef.current.has(alertId)) {
        return;
      }
      const next = new Set(dismissedRef.current);
      next.add(alertId);
      dismissedRef.current = next;
      setDismissedAlertIds(next);

      const payload = JSON.stringify(Array.from(next));
      enqueueWrite(
        () => AsyncStorage.setItem(DISMISSED_ALERTS_KEY, payload),
        'Failed to save dismissed alerts:'
      );
    },
    [enqueueWrite]
  );

  const undoDismiss = useCallback(
    (alertId: string) => {
      hasMutatedRef.current = true;
      if (!dismissedRef.current.has(alertId)) {
        return;
      }
      const next = new Set(dismissedRef.current);
      next.delete(alertId);
      dismissedRef.current = next;
      setDismissedAlertIds(next);

      const payload = JSON.stringify(Array.from(next));
      enqueueWrite(
        () => AsyncStorage.setItem(DISMISSED_ALERTS_KEY, payload),
        'Failed to save dismissed alerts:'
      );
    },
    [enqueueWrite]
  );

  const isAlertDismissed = useCallback(
    (alertId: string) => dismissedAlertIds.has(alertId),
    [dismissedAlertIds]
  );

  const clearDismissed = useCallback(() => {
    hasMutatedRef.current = true;
    const next = new Set<string>();
    dismissedRef.current = next;
    setDismissedAlertIds(next);

    enqueueWrite(
      () => AsyncStorage.removeItem(DISMISSED_ALERTS_KEY),
      'Failed to clear dismissed alerts:'
    );
  }, [enqueueWrite]);

  const value = useMemo<DismissedAlertsContextType>(
    () => ({
      dismissedAlertIds,
      dismissAlert,
      undoDismiss,
      isAlertDismissed,
      clearDismissed,
    }),
    [dismissedAlertIds, dismissAlert, undoDismiss, isAlertDismissed, clearDismissed]
  );

  return (
    <DismissedAlertsContext.Provider value={value}>{children}</DismissedAlertsContext.Provider>
  );
}

export function useDismissedAlerts(): DismissedAlertsContextType {
  const context = useContext(DismissedAlertsContext);
  if (context === undefined) {
    throw new Error('useDismissedAlerts must be used within a DismissedAlertsProvider');
  }
  return context;
}
