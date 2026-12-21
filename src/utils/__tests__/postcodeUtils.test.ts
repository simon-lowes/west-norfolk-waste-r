import {
  normalizePostcode,
  compactPostcode,
  postcodeMatchesFilter,
  matchesPropertySearch,
} from '../postcodeUtils';
import { alertAffectsPostcode, AlertSeverity, type ServiceAlert } from '../../types/serviceAlert';

function makeAlert(affectedPostcodes: string[]): ServiceAlert {
  return {
    id: 'test-alert',
    title: 'Test alert',
    message: 'Test message',
    affectedPostcodes,
    startDate: '2026-04-01T00:00:00.000Z',
    endDate: '2026-04-30T00:00:00.000Z',
    severity: AlertSeverity.WARNING,
  };
}

describe('postcodeUtils & alertAffectsPostcode', () => {
  describe('normalizePostcode', () => {
    it('normalizes space-free full UK postcodes into canonical outward + inward format', () => {
      expect(normalizePostcode('PE301HQ')).toBe('PE30 1HQ');
      expect(normalizePostcode('pe301hq')).toBe('PE30 1HQ');
      expect(normalizePostcode('  pe30   1hq  ')).toBe('PE30 1HQ');
      expect(normalizePostcode('PE30 1HQ')).toBe('PE30 1HQ');
      expect(normalizePostcode('NR218EH')).toBe('NR21 8EH');
      expect(normalizePostcode('SW1A1AA')).toBe('SW1A 1AA');
      expect(normalizePostcode('PE31HQ')).toBe('PE3 1HQ');
    });

    it('normalizes outward codes and sector prefixes cleanly', () => {
      expect(normalizePostcode('pe3')).toBe('PE3');
      expect(normalizePostcode('  pe30  ')).toBe('PE30');
      expect(normalizePostcode('pe30   1')).toBe('PE30 1');
      expect(normalizePostcode('   ')).toBe('');
    });
  });

  describe('compactPostcode', () => {
    it('removes all whitespace and uppercases', () => {
      expect(compactPostcode('PE30 1HQ')).toBe('PE301HQ');
      expect(compactPostcode('  pe30  1hq ')).toBe('PE301HQ');
    });
  });

  describe('postcodeMatchesFilter & alertAffectsPostcode boundary matching', () => {
    it('does NOT allow outward code PE3 to falsely match PE30 1HQ or PE301HQ', () => {
      expect(postcodeMatchesFilter('PE30 1HQ', 'PE3')).toBe(false);
      expect(postcodeMatchesFilter('PE301HQ', 'PE3')).toBe(false);

      const pe3Alert = makeAlert(['PE3']);
      expect(alertAffectsPostcode(pe3Alert, 'PE30 1HQ')).toBe(false);
      expect(alertAffectsPostcode(pe3Alert, 'PE301HQ')).toBe(false);
    });

    it('matches outward code PE3 against PE3 1HQ and PE31HQ', () => {
      expect(postcodeMatchesFilter('PE3 1HQ', 'PE3')).toBe(true);
      expect(postcodeMatchesFilter('PE31HQ', 'PE3')).toBe(true);

      const pe3Alert = makeAlert(['PE3']);
      expect(alertAffectsPostcode(pe3Alert, 'PE3 1HQ')).toBe(true);
      expect(alertAffectsPostcode(pe3Alert, 'PE31HQ')).toBe(true);
    });

    it('matches outward code PE30 against PE30 1HQ and PE301HQ without matching PE31', () => {
      const pe30Alert = makeAlert(['PE30']);
      expect(alertAffectsPostcode(pe30Alert, 'PE30 1HQ')).toBe(true);
      expect(alertAffectsPostcode(pe30Alert, 'PE301HQ')).toBe(true);
      expect(alertAffectsPostcode(pe30Alert, 'PE31 6HP')).toBe(false);
    });

    it('matches full postcodes regardless of spacing or casing', () => {
      const spacedAlert = makeAlert(['PE30 1HQ']);
      expect(alertAffectsPostcode(spacedAlert, 'PE301HQ')).toBe(true);
      expect(alertAffectsPostcode(spacedAlert, ' pe30   1hq ')).toBe(true);
      expect(alertAffectsPostcode(spacedAlert, 'PE30 1HL')).toBe(false);

      const unspacedAlert = makeAlert(['PE301HQ']);
      expect(alertAffectsPostcode(unspacedAlert, 'PE30 1HQ')).toBe(true);
    });

    it('matches sector prefixes (outward + sector digit) accurately', () => {
      const sectorAlert = makeAlert(['PE30 1']);
      expect(alertAffectsPostcode(sectorAlert, 'PE30 1HQ')).toBe(true);
      expect(alertAffectsPostcode(sectorAlert, 'PE301HQ')).toBe(true);
      expect(alertAffectsPostcode(sectorAlert, 'PE30 2AB')).toBe(false);
      expect(alertAffectsPostcode(sectorAlert, 'PE3 1HQ')).toBe(false);
    });

    it('treats empty affectedPostcodes as borough-wide (matches all)', () => {
      const allAlert = makeAlert([]);
      expect(alertAffectsPostcode(allAlert, 'PE30 1HQ')).toBe(true);
      expect(alertAffectsPostcode(allAlert, 'NR21 8EH')).toBe(true);
    });
  });

  describe('matchesPropertySearch (SettingsScreen property lookup)', () => {
    const kingStreet = {
      address: "12 King Street, King's Lynn",
      postcode: 'PE30 1HQ',
    };

    it('matches space-free and irregularly spaced UK postcodes', () => {
      expect(matchesPropertySearch(kingStreet, 'PE301HQ')).toBe(true);
      expect(matchesPropertySearch(kingStreet, 'pe301hq')).toBe(true);
      expect(matchesPropertySearch(kingStreet, '  PE30   1HQ  ')).toBe(true);
      expect(matchesPropertySearch(kingStreet, 'PE301')).toBe(true);
      expect(matchesPropertySearch(kingStreet, 'PE30')).toBe(true);
    });

    it('matches addresses and ignores blank queries', () => {
      expect(matchesPropertySearch(kingStreet, 'King Street')).toBe(true);
      expect(matchesPropertySearch(kingStreet, '   ')).toBe(true);
      expect(matchesPropertySearch(kingStreet, 'PE31 6HP')).toBe(false);
    });
  });
});
