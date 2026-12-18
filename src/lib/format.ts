/**
 * Dates are printed in UTC, British order, everywhere. A publication that
 * prints the same date two ways on one page looks like it was assembled, not
 * edited.
 */

/** 8 Sept 2026 */
export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** 8 September 2026 */
export const formatDateLong = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** "1 article", "12 articles". */
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** True when two ISO dates fall on different calendar days (UTC). */
export const differentDay = (a: string, b: string) => a.slice(0, 10) !== b.slice(0, 10);

/**
 * Whole days between an ISO date and the moment the page is built. Pages are
 * static, so "now" is build time; the site is rebuilt whenever content or
 * tracker data changes.
 */
export const daysSince = (iso: string, now = Date.now()) =>
  Math.floor((now - Date.parse(iso)) / 86_400_000);
