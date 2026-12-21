import { useEffect, useMemo, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { Property, BinType } from '../types';
import { getNextCollectionDate, getDaysUntil } from '../utils';

export interface Collection {
  binType: BinType;
  date: Date;
  daysUntil: number;
}

interface UseCollectionsResult {
  collections: Collection[];
  nextCollection: Collection | null;
}

/**
 * Computes milliseconds until the next schedule boundary from `now`:
 * today's 07:01:00 collection cutoff if before 07:01, otherwise tomorrow's 00:00:00 midnight.
 */
export function getMsUntilNextRefreshBoundary(now: Date = new Date()): number {
  const cutoffToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    7,
    1,
    0,
    0
  );
  if (now.getTime() < cutoffToday.getTime()) {
    return Math.max(1, cutoffToday.getTime() - now.getTime());
  }

  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(1, nextMidnight.getTime() - now.getTime());
}

export function useCollections(property: Property | null): UseCollectionsResult {
  const [now, setNow] = useState<Date>(() => new Date());

  // Schedule a refresh at the next midnight or 07:01 AM collection cutoff boundary
  useEffect(() => {
    const delay = getMsUntilNextRefreshBoundary(now);
    const timer = setTimeout(() => {
      setNow(new Date());
    }, delay);

    return () => {
      clearTimeout(timer);
    };
  }, [now]);

  // Refresh when the app returns to the foreground (e.g. after being backgrounded overnight)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        setNow(new Date());
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);

  const collections = useMemo(() => {
    if (!property) {
      return [];
    }

    const today = now;

    const collectionsList: Collection[] = [
      {
        binType: BinType.GENERAL,
        date: getNextCollectionDate(property.rubbishDayOfWeek, today),
        daysUntil: 0,
      },
      {
        binType: BinType.RECYCLING,
        date: getNextCollectionDate(property.recyclingDayOfWeek, today),
        daysUntil: 0,
      },
      {
        binType: BinType.GARDEN,
        date: getNextCollectionDate(property.gardenDayOfWeek, today),
        daysUntil: 0,
      },
      {
        binType: BinType.FOOD,
        date: getNextCollectionDate(property.foodDayOfWeek, today),
        daysUntil: 0,
      },
    ];

    // Calculate days until for each collection
    collectionsList.forEach((collection) => {
      collection.daysUntil = getDaysUntil(collection.date, today);
    });

    // Sort by soonest first
    collectionsList.sort((a, b) => a.daysUntil - b.daysUntil);

    return collectionsList;
  }, [property, now]);

  const nextCollection = collections.length > 0 ? collections[0] : null;

  return {
    collections,
    nextCollection,
  };
}
