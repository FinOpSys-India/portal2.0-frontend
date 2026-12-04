<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# UI copy

One style for the whole portal: admin, manager, specialist, client and the
sign-in and onboarding screens alike.

## Voice and labels

**Sentence case everywhere**: headings, buttons, links, nav items, tabs, table
column headers, field and stat labels, badges and status labels, notices,
toasts, empty states, placeholders, `aria-label`s and browser titles. So "Add
company", "Monthly total", "Reset all", "Rows per page". This replaces the old
Title Case rule (CU-21).

Capitals stay only where English keeps them: the first word, proper nouns and
product names (FinOpSys, QuickBooks, Stripe), acronyms and form names (FP&A,
EIN, CSV, W-2, 1099), and the names of days and months.

- "Sign in" is the verb ("Sign in", "Sign in again"); "sign-in" is the noun or
  adjective ("Back to sign-in", "sign-in code"). Never "log in" or "login" in
  copy.
- "Canceled" and "canceling", one L.
- The audience is the **client** in copy. When a label says "customer", change
  every connected label together (the nav item, its page title, its heading and
  its breadcrumb) so one screen never names them both ways. Routes, code names,
  API fields and role values stay `customer`.

Table CELL content is data, not chrome: shown as the backend names it, tidied
only where the backend's wording is wrong (see `planLabel` in `lib/billing`).

## Dates and times

Format for display only. Stored values and API payloads keep their own format.

- Full text: "December 2, 2026" (`longDate` in `lib/dates`).
- Compact views (cards, lists, chat dividers): "Dec 2, 2026" (`shortDate`).
- Numeric date fields, date pickers and table date columns: "12/02/2026",
  MM/DD/YYYY (`usDate`).
- 12-hour clock: "2:30 PM". Meetings and timed deadlines name the zone ("2:30
  PM EST"; `formatClock` and `formatWhen` in `lib/meetings`).
- A timestamp deliberately shown in UTC (a security email's audit time) says
  "UTC" after it.

## Money, counts and phone numbers

- US dollars: "$1,249.50", always with cents (`money` in `lib/portal`). Other
  currencies show their ISO code and amount: "INR 1,249.50".
- Sizes and counts: "25 MB", "2,000 characters" (a space before the unit, a
  comma in thousands).
- Singular and plural differ: "1 document", "2 documents" (`plural` in
  `lib/utils`). Never "document(s)".
- US phones: "(215) 555-0123". International numbers keep their country code:
  "+91 88875 02268" (`displayPhone` in `lib/phone`).
