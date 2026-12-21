// API exports
export {
  fetchBankHolidays,
  getUpcomingBankHolidays,
  getNextBankHoliday,
  getDaysUntilHoliday,
  parseIsoDateParts,
  parseIsoLocalDate,
} from './bankHolidays';

export {
  MET_OFFICE_WARNINGS_URL,
  fetchWeatherWarnings,
  getActiveWeatherWarnings,
  hasSevereWarnings,
  parseMetOfficeRss,
  isRelevantToWestNorfolk,
} from './weatherWarnings';

export type {
  BankHoliday,
  BankHolidaysResponse,
  WeatherWarning,
  WeatherSeverity,
} from './types';
