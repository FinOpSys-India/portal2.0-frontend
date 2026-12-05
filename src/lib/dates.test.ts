/**
 * The deadline floor. Run: npx tsx src/lib/dates.test.ts
 *
 * `tomorrow()` is what stops a deadline being set in the past, so the day it
 * names has to be the READER'S tomorrow. The version this replaced called
 * `toISOString()` on a local date, which converts to UTC first — east of
 * Greenwich late in the day that lands on the day after tomorrow, and west of
 * it in the morning on today, which is the one day the rule exists to exclude.
 */
import assert from "node:assert/strict";

import { isoDate, longDate, shortDate, tomorrow, usDate } from "./dates";

const value = tomorrow();

/* The shape a date input's `min` requires. */
assert.match(value, /^\d{4}-\d{2}-\d{2}$/);

/* It is the local calendar's tomorrow, built the same way from scratch. */
const expected = new Date();
expected.setDate(expected.getDate() + 1);
assert.equal(
  value,
  `${expected.getFullYear()}-${String(expected.getMonth() + 1).padStart(2, "0")}-${String(expected.getDate()).padStart(2, "0")}`,
);

/* Strictly after today, whatever the timezone — the property that matters. */
const today = new Date();
const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
assert.ok(value > todayKey, "tomorrow must sort after today");

console.log("dates: all checks passed");

/* Edit Project pre-fills the date input from the table's M/D/YYYY. */
assert.equal(isoDate("11/27/2026"), "2026-11-27");
assert.equal(isoDate("3/5/2026"), "2026-03-05");
assert.equal(isoDate("09/30/2026"), "2026-09-30");
assert.equal(isoDate(""), "");

// The three display shapes. A date-only string is a calendar day, never UTC
// midnight, so none of them can slip to the day before west of Greenwich.
assert.equal(usDate("2026-12-02"), "12/02/2026");
assert.equal(usDate("2026-09-30"), "09/30/2026");
assert.equal(shortDate("2026-12-02"), "Dec 2, 2026");
assert.equal(longDate("2026-12-02"), "December 2, 2026");
assert.equal(longDate(new Date(2026, 0, 5)), "January 5, 2026");
