/**
 * Date helpers shared by the forms. Pure, and free of any import that would
 * drag the API layer into a client bundle.
 */

/**
 * The first day a deadline may be set to, as the `yyyy-mm-dd` a date input
 * wants for `min`.
 *
 * TOMORROW, NOT TODAY, which is 1.0's rule: a deadline is something to work
 * toward, and one that expires the same evening is a data-entry mistake more
 * often than an intention.
 *
 * Built from the LOCAL date rather than `toISOString()` on a raw `new Date()`.
 * That call converts to UTC first, so for anyone east of Greenwich late in the
 * day it returns the day after tomorrow, and for anyone west of it in the
 * morning it returns today — the very day this is meant to exclude. Reading the
 * local parts and formatting them by hand is what keeps "tomorrow" the reader's
 * tomorrow.
 */
export function tomorrow(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);

  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** "11/27/2026" (the tables' M/D/YYYY) as the `yyyy-mm-dd` a date input holds. */
export function isoDate(us: string): string {
  const [month, day, year] = us.split("/");
  return year ? `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}` : "";
}

/**
 * A backend value as a Date. A date-only string (`deadlineDate`, "2026-09-30")
 * is a calendar day, not UTC midnight: built local, or it prints the previous
 * day west of Greenwich.
 */
function toDate(value: string | Date): Date {
  if (value instanceof Date) return value;
  const [year, month, day] =
    value.length === 10 ? value.split("-").map(Number) : [];
  return year && month && day ? new Date(year, month - 1, day) : new Date(value);
}

/**
 * A numeric date, "12/02/2026": table date columns, date pickers and any field
 * that holds a date as digits. Always US, never the reader's locale.
 *
 * The backend speaks ISO instants; rendering one raw put
 * `2026-08-20T10:00:00.000Z` in a table cell, and leaving the locale to the
 * runtime put 20/08/2026 there for anyone outside the US. Both are the same
 * bug — the format is a product decision, not the browser's.
 */
export function usDate(value: string | Date): string {
  return toDate(value).toLocaleDateString("en-US", {
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
  });
}

/** A date in a compact view (a card, a list, a chat divider): "Dec 2, 2026". */
export function shortDate(value: string | Date): string {
  return toDate(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** A date in running text: "December 2, 2026". */
export function longDate(value: string | Date): string {
  return toDate(value).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
