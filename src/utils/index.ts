export {
  getNextCollectionDate,
  formatDate,
  formatDayName,
  getDaysUntil,
  formatDaysUntil,
  isToday,
  isTomorrow,
} from './dateUtils';

export { searchWasteItems, highlightMatch } from './searchUtils';

export {
  calculateDistance,
  formatDistance,
  formatDistanceMiles,
  sortByDistance,
} from './distanceUtils';

export {
  springConfigs,
  createPressAnimation,
  createPulseAnimation,
  createEntranceAnimation,
  createSwipeDismissAnimation,
  createBounceAnimation,
  hapticIntensity,
} from './animations';

export {
  normalizePostcode,
  compactPostcode,
  postcodeMatchesFilter,
  matchesPropertySearch,
} from './postcodeUtils';
