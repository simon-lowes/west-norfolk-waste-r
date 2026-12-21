// UK postcode normalization and matching utilities

const FULL_UK_POSTCODE_REGEX = /^([A-Z]{1,2}\d[A-Z\d]?)(\d[A-Z]{2})$/;

/**
 * Normalize a UK postcode or postcode prefix:
 * - Trims leading/trailing whitespace and uppercases
 * - Collapses internal whitespace
 * - Inserts canonical single space between outward and inward codes for full UK postcodes
 *   (e.g. "pe301hq" -> "PE30 1HQ", "  PE30   1HQ " -> "PE30 1HQ")
 */
export function normalizePostcode(value: string): string {
  const collapsed = value.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!collapsed) {
    return '';
  }

  const compact = collapsed.replace(/\s+/g, '');
  const fullMatch = FULL_UK_POSTCODE_REGEX.exec(compact);
  if (fullMatch) {
    return `${fullMatch[1]} ${fullMatch[2]}`;
  }

  return collapsed;
}

/**
 * Strip all whitespace and uppercase a postcode for compact comparison
 * (e.g. "PE30 1HQ" -> "PE301HQ")
 */
export function compactPostcode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Check whether a resident postcode matches an alert's target postcode / outward / sector filter.
 *
 * Rules:
 * - Full postcodes match regardless of spacing/casing ("PE301HQ" matches "PE30 1HQ").
 * - Outward-code filters (no space, e.g. "PE3" or "PE30") require an exact outward-code
 *   match or a space boundary, so "PE3" does NOT match "PE30 1HQ".
 * - Sector/inward prefix filters (contains space, e.g. "PE30 1") require exact outward
 *   code plus inward prefix match.
 */
export function postcodeMatchesFilter(postcode: string, filter: string): boolean {
  const normalizedPostcode = normalizePostcode(postcode);
  const normalizedFilter = normalizePostcode(filter);

  if (!normalizedPostcode || !normalizedFilter) {
    return false;
  }

  if (normalizedPostcode === normalizedFilter) {
    return true;
  }

  // Filter contains a space (sector or full postcode): outward code must match up to the space
  // and inward portion must match as a prefix.
  if (normalizedFilter.includes(' ')) {
    return normalizedPostcode.startsWith(normalizedFilter);
  }

  // Outward-code-only filter (e.g. "PE3" or "PE30"): require a space boundary so
  // "PE3" matches "PE3 1HQ" but NEVER matches "PE30 1HQ".
  return normalizedPostcode.startsWith(`${normalizedFilter} `);
}

/**
 * Match a property's address or postcode against a user search query.
 * Handles trimmed queries, case-insensitivity, extra whitespace, and space-free UK postcodes
 * (e.g. "PE301HQ" matches "PE30 1HQ").
 */
export function matchesPropertySearch(
  property: { address: string; postcode: string },
  searchQuery: string
): boolean {
  const trimmed = searchQuery.trim();
  if (!trimmed) {
    return true;
  }

  const lowerQuery = trimmed.toLowerCase();
  if (property.address.toLowerCase().includes(lowerQuery)) {
    return true;
  }

  const normalizedPropertyPostcode = normalizePostcode(property.postcode);
  const normalizedQuery = normalizePostcode(trimmed);
  if (normalizedPropertyPostcode.includes(normalizedQuery)) {
    return true;
  }

  const compactPropertyPostcode = compactPostcode(property.postcode);
  const compactQuery = compactPostcode(trimmed);
  return compactPropertyPostcode.includes(compactQuery);
}
