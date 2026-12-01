/**
 * Admin portal API boundary.
 *
 * Same contract as lib/api.ts: real shapes, real fetch calls, every row read
 * from the backend.
 */

import {
  ApiError,
  get,
  getOrNull,
  pageQuery,
  patch,
  post,
  put,
} from "@/lib/http";
import { subscription, type BillingView, type Subscription } from "@/lib/billing";
import {
  fullName,
  isInactive,
  roleIds,
  type DirectoryUser,
} from "@/lib/directory";
import { withDialCode } from "@/lib/phone";
import {
  money,
  teammatePeople,
  usDate,
  type PortalPerson,
  type Reassignment,
} from "@/lib/portal";

export type CustomerRole = "Owner" | "Team Member";

export interface Customer {
  name: string;
  role: CustomerRole;
  email: string;
  companies: string[];
  /** Their picture, when the row carries one. Null draws their initials. */
  avatarUrl: string | null;
  /** Switched off by their company's owner. */
  inactive: boolean;
}

export interface CustomerDetail extends Customer {
  position: string;
  phone: string;
  /**
   * Their picture. `companyDto.toCustomerDetail` carries it — the directory row
   * behind the list does not, which is why the table still draws initials.
   */
  avatarUrl: string | null;
  addressLine1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

/** Shown with the admin's Active switch, so `name` carries no "(inactive)". */
export interface Specialist {
  userId: number;
  name: string;
  speciality: string;
  email: string;
  avatarUrl: string | null;
  inactive: boolean;
  /** Invited, never signed up: there's no account to switch on or off yet. */
  invited: boolean;
}

export interface SpecialistDetail extends Specialist {
  companies: string[];
  /** Every service line they hold, which can be more than `speciality`. */
  specialities: string[];
  phone: string;
  joined: string | null;
  addressLine1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

export interface AccountingManagerDetail extends AccountingManager {
  phone: string;
  addressLine1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

export interface AccountingManager {
  userId: number;
  name: string;
  email: string;
  companies: string[];
  avatarUrl: string | null;
  inactive: boolean;
  /** See `Specialist.invited`. */
  invited: boolean;
}

export interface Company {
  id: string;
  name: string;
  owner: string;
  /** The owner's picture, when they have one. */
  ownerAvatarUrl: string | null;
  activeServices: string[];
  /** Absent until a subscription starts. */
  billingDate: string | null;
  /** What Delete Company would take. Null until the backend sends it (backend list #19). */
  counts: CompanyCounts | null;
  teamMembers: PortalPerson[];
  accountingManager: string | null;
  /** Its accounting manager was made Inactive: Needs Reassignment. */
  managerInactive: boolean;
  managerAvatarUrl: string | null;
  status: CompanyStatus;
  /** Switched off by the owner or an admin: frozen, nothing deleted. */
  inactive: boolean;
}

/**
 * The account's lifecycle, as the table renders it.
 *
 * `Active` means the company is PAID FOR — `activateCompanyOnPayment` flips the
 * backend's status to `ACTIVE` on the first successful payment and nothing else
 * does. Everything short of that is `Onboarded`: the company exists because
 * somebody walked at least part of the onboarding flow, but no payment has
 * landed.
 */
export type CompanyStatus = "Active" | "Onboarded" | "Inactive";

export interface CompanyCounts {
  projects: number;
  tasks: number;
  documents: number;
}

export interface CompanyPlan {
  service: string;
  plan: string;
  amount: string;
}

export interface CompanyDetail extends Company {
  email: string;
  enNumber: string;
  addressLine1: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  plans: CompanyPlan[];
  /** The live subscription, for Add Service and Change Payroll. Null without one. */
  subscription: Subscription | null;
}

export interface Page<T> {
  rows: T[];
  total: number;
}

/** An assignable accounting manager, named by the id the write actually takes. */
export interface ManagerOption {
  userId: number;
  name: string;
  avatarUrl: string | null;
}

/**
 * The companies page, plus the managers its assign dialog can choose from.
 *
 * They travel together because `GET /admin/company-accounts` returns both in
 * one response. The dropdown used to be filled from `managerOptions()` — a
 * hardcoded fixture — so against a live backend it listed one invented person
 * and never a real manager.
 */
export interface CompanyPage extends Page<Company> {
  managers: ManagerOption[];
}

export const PAGE_SIZE = 10;

/**
 * The counts the rows-per-page box offers: tens, all the way up.
 *
 * A list, not a limit — any number in range can still be typed into the box.
 * The top of it is the cap, because 100 is what `GET /customers` and friends
 * will serve (see `FILTER_SCAN`) and the client-side lists are capped there too
 * rather than rendering four hundred rows into one page.
 */
export const PAGE_SIZES = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

/**
 * `?size=`, clamped to a count the lists can actually serve.
 *
 * TEN IS THE FLOOR, not one. `?size=1` is a table showing a single row above a
 * pager forty pages long, which is a way of reading nothing slowly; it is also
 * what a half-typed number looks like on its way to 15.
 */
export function parsePageSize(raw?: string | number): number {
  const size = Math.floor(Number(raw));
  return size > PAGE_SIZE
    ? Math.min(size, Math.max(...PAGE_SIZES))
    : PAGE_SIZE;
}

/** `?page=`, which is 1 for anything that is not a page number. */
export function parsePage(raw?: string | number): number {
  return Math.max(1, Math.floor(Number(raw)) || 1);
}

/**
 * The most rows one request to `GET /customers` and friends will return.
 * 100 is the API's ceiling for all four admin lists.
 */
export const FILTER_SCAN = 100;

/**
 * Every row of a backend-paged list, read 100 at a time.
 *
 * The four admin lists are split into Active and Inactive tabs, and no list
 * route can serve "everything but the inactive": the people directories take
 * `includeInactive` (all or active only) and the companies route one `status`.
 * So the split happens here, over the whole list, and the table pages, sorts
 * and filters within the tab. The pages after the first are read in parallel.
 *
 * ponytail: the whole list on every view, one request per hundred rows. Fine
 * for a book of hundreds; a `status=INACTIVE` / `status!=INACTIVE` filter on
 * the backend is the fix past that (docs/pratibha-backend-list.md).
 */
export async function everyRow<P extends Page<unknown>>(
  read: (page: number, limit: number) => Promise<P>,
): Promise<P> {
  const first = await read(1, FILTER_SCAN);
  const pages = Math.ceil(first.total / FILTER_SCAN);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, pages - 1) }, (_, i) =>
      read(i + 2, FILTER_SCAN),
    ),
  );
  return {
    ...first,
    rows: [first, ...rest].flatMap((p) => p.rows) as P["rows"],
  };
}

/** The admin lists' two tabs, off `?tab=`. */
export type StatusTab = "active" | "inactive";

export function parseStatusTab(raw: string | undefined): StatusTab {
  return raw === "inactive" ? "inactive" : "active";
}

export interface InviteInput {
  email: string;
  firstName: string;
  lastName: string;
  role?: string;
}

/**
 * What an invite call reports back.
 *
 * `emailSent` is false when the record was created but the mail did not go —
 * a 201 either way, so the dialog has to be told the difference.
 */
export interface InviteResult {
  emailSent: boolean;
}

/** The six services a custom offer can carry, by the backend's own keys. */
export type OfferService =
  | "bookkeeping"
  | "payroll"
  | "taxes"
  | "accountsPayable"
  | "accountsReceivable"
  | "analytics";

export type OfferInterval = "month" | "year";

/**
 * One line of a custom offer, billed on its own interval: one offer can mix
 * monthly and yearly services. Payroll is priced from its head counts; every
 * other service by a dollar amount per interval ("249" or "249.50"). An amount
 * that matches a catalog price reuses it, any other becomes a new Stripe price.
 */
export type OfferItem = { interval: OfferInterval } & (
  | { service: "payroll"; employeeCount: number; contractorCount: number }
  | { service: Exclude<OfferService, "payroll">; amount: string }
);

export interface CustomOffer {
  /** What the backend priced, line by line: "Payroll (5 W-2 employees, …)". */
  items: { name: string; amount: string; interval: OfferInterval }[];
  currency: string;
  /** Where the customer pays. A backend URL that leads to checkout. */
  link: string;
  expiresAt: string;
  /** False when the offer was made but the email didn't go out. */
  emailed: boolean;
  emailedTo: string[];
}

/* ------------------------------------------------------------- adapters -- */

/**
 * The backend rows, and what the tables here have always rendered.
 *
 * There is no `/admin/customers`, `/admin/specialists` or `/admin/companies` —
 * those were invented before the Node service existed. The real API scopes ONE
 * directory per kind of person by the caller's role, so an admin calling
 * `GET /customers` gets every customer and an accounting manager calling the
 * same path gets one company's. The adapters below are the whole difference.
 */

interface CustomerRow extends DirectoryUser {
  fullName: string;
  specificRoleName: string | null;
  companies: { companyId: number; companyName: string }[];
}

interface SpecialistRow extends DirectoryUser {
  fullName: string;
  serviceSpeciality: string | null;
  companies?: { companyId: number; companyName: string }[];
}

/**
 * `companyDto.toSpecialistDetail`, the fields the detail pages read. The
 * manager read asked for in docs/pratibha-backend-list.md #15 returns the same.
 */
interface StaffProfile {
  phone: string | null;
  avatarUrl?: string | null;
  address: BackendAddress | null;
  specialities?: { code: string; name: string }[];
  createdAt?: string | null;
}

interface ManagerRow extends DirectoryUser {
  fullName: string;
  companies: { companyId: number; companyName: string }[];
}

interface AccountRow {
  id: number;
  companyName: string;
  companyEmail: string;
  /**
   * 1.0's EIN. Optional here for the same reason it is optional in
   * src/lib/portal.ts: onboarding requires one on the way in, but whether this
   * particular route sends it back has not been confirmed, and a detail page
   * that throws over a missing field is worse than one that prints a dash.
   */
  enNumber?: string | null;
  owner: Person | null;
  accountingManager: Person | null;
  primaryAddress: BackendAddress | null;
  // `planName` is the tier the company is on. There is no price here — see
  // `company()` below.
  activeServices: {
    specializationCode: string;
    specializationName: string;
    planName: string | null;
  }[];
  billing: { currentPeriodEnd: string | null } | null;
  /** Asked for, not yet sent (backend list #19). */
  counts?: CompanyCounts | null;
  /** `ONBOARDING` | `ACTIVE` | `SUSPENDED` | `ARCHIVED`, from the company row. */
  status?: string;
  teamMembers: {
    owner: Person | null;
    accountingManager: Person | null;
    specialists: Person[];
  };
}

interface Person {
  firstName: string;
  lastName: string;
  /** `UserStatus`, once `projectDto.toPerson` sends it (Pratibha #5). */
  status?: string | null;
  /** `projectDto.toPerson` builds one for everyone on a company's team. */
  avatarUrl?: string | null;
}

/** See lib/portal.ts — the field is `addressLine1`, not the column name. */
interface BackendAddress {
  addressLine1: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
}

const person = (p: Person | null): string => (p ? fullName(p) : "");

/**
 * The customer's own phone and address, for the admin detail screen.
 *
 * The admin page is a REFLECTION of what the customer entered — phone at
 * onboarding step 1, address later on their own profile page — so it has to
 * read the same record they write. The directory row an admin gets carries
 * neither field: `toCustomerRow` spreads `toDirectoryUser`, which stops at
 * name, email, job title and role.
 *
 * Only `GET /customers/:userId` carries them. It now admits ADMIN unscoped,
 * alongside the accounting manager of a named company.
 *
 * NO `?companyId=`, deliberately. The filter is optional for an admin and
 * sending it would narrow the answer for no gain: it is checked against the
 * companies a customer OWNS, and a CUSTOMER/TEAM user owns none — so the one
 * value this row could supply is exactly the one that turns a teammate's
 * profile into a 404. An admin's scope is every customer either way.
 *
 * The 403 fallback stays. The backend is a separate repo and its deployment is
 * not this one's to control, so a build of it that still refuses an admin must
 * render "—" rather than an error page. 404 falls back for the same reason:
 * a customer the admin may not see and one who does not exist answer alike.
 * Anything else still throws — a 500 must not be quietly rendered as "this
 * person has no phone number".
 */
async function customerProfile(row: CustomerRow): Promise<{
  phone: string | null;
  avatarUrl?: string | null;
  address: BackendAddress | null;
} | null> {
  try {
    const data = await get<{
      customer: {
        phone: string | null;
        avatarUrl?: string | null;
        address: BackendAddress | null;
      };
    }>(`/customers/${row.userId}`);
    return data.customer;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
      return null;
    }
    throw err;
  }
}

function toCustomer(row: CustomerRow): Customer {
  return {
    name: fullName(row),
    // OWNER / TEAM is the backend's own vocabulary; the table says Owner /
    // Teammate and has since 1.0.
    role: row.specificRole === "OWNER" ? "Owner" : "Team Member",
    email: row.email,
    avatarUrl: row.avatarUrl ?? null,
    companies: (row.companies ?? []).map((c) => c.companyName),
    inactive: isInactive(row),
  };
}

function toSpecialist(row: SpecialistRow): Specialist {
  return {
    userId: row.userId,
    name: fullName({ ...row, status: null }),
    speciality: row.serviceSpeciality ?? "",
    email: row.email,
    avatarUrl: row.avatarUrl ?? null,
    inactive: isInactive(row),
    invited: row.status === "INVITED",
  };
}

function toManager(row: ManagerRow): AccountingManager {
  return {
    userId: row.userId,
    name: fullName({ ...row, status: null }),
    avatarUrl: row.avatarUrl ?? null,
    email: row.email,
    companies: (row.companies ?? []).map((c) => c.companyName),
    inactive: isInactive(row),
    invited: row.status === "INVITED",
  };
}

function toCompany(row: AccountRow): Company {
  const team = row.teamMembers;
  return {
    // The route param. It was the company EMAIL in the fixtures, which is not
    // something any backend route accepts — every company endpoint is keyed by
    // the numeric id.
    id: String(row.id),
    name: row.companyName,
    owner: person(row.owner),
    ownerAvatarUrl: row.owner?.avatarUrl ?? null,
    activeServices: (row.activeServices ?? []).map((s) => s.specializationName),
    // `currentPeriodEnd` is when the next invoice is raised, which is what the
    // "Next Billing Date" column means. Null before the first checkout.
    billingDate: row.billing?.currentPeriodEnd
      ? usDate(row.billing.currentPeriodEnd)
      : null,
    counts: row.counts ?? null,
    teamMembers: [
      team?.owner,
      team?.accountingManager,
      ...(team?.specialists ?? []),
    ]
      .filter((p): p is Person => Boolean(p))
      .map((p) => ({ name: person(p), avatarUrl: p.avatarUrl ?? null })),
    accountingManager: row.accountingManager
      ? person(row.accountingManager)
      : null,
    managerInactive: row.accountingManager
      ? isInactive(row.accountingManager)
      : false,
    managerAvatarUrl: row.accountingManager?.avatarUrl ?? null,
    /*
     * Two states, not the backend's four. `ACTIVE` is the one the payment
     * webhook sets, so it is the only one that means "paid". `SUSPENDED` (paid
     * once, lapsed since) and `ARCHIVED` fold into `Onboarded` rather than
     * claiming an account is live — this column answers "has money arrived",
     * and for those two the answer today is no.
     */
    status:
      row.status === "ACTIVE"
        ? "Active"
        : row.status === "INACTIVE"
          ? "Inactive"
          : "Onboarded",
    inactive: row.status === "INACTIVE",
  };
}

/**
 * The billing catalog's service key for a specialization code.
 *
 * THE TWO SIDES SPELL TAX DIFFERENTLY: `specializations.specialization_code` is
 * TAX, while the catalog behind the subscription calls the same service `taxes`
 * (Portal-backend/src/config/serviceCatalog.js). Lowercasing the code gets
 * bookkeeping and payroll right and silently loses the tax line, which is why
 * this is a map and not a `toLowerCase()`.
 */
const BILLING_SERVICE: Record<string, string> = {
  BOOKKEEPING: "bookkeeping",
  PAYROLL: "payroll",
  TAX: "taxes",
};

/**
 * What each service costs a month, keyed by the specialization code the company
 * row names it with.
 *
 * ONE FIGURE PER SERVICE, SUMMED FROM ITS LINES. A subscription is priced per
 * line and payroll is three of them — the base plan, the W-2 employees and the
 * 1099 contractors — while the Current Plans table has always shown one amount
 * for the service ("Payroll / 2-employee , 3- Contractor / $89/month",
 * docs/admin-portal.md). Reading only the base line would under-report every
 * payroll account by the head counts.
 *
 * A line the catalog cannot name (`service: null`) is left out rather than
 * summed into someone else's row.
 */
export function serviceAmounts(sub: Subscription): Map<string, string> {
  const totals = new Map<string, { minor: number; currency: string }>();

  for (const line of sub.lines) {
    if (!line.service) continue;
    const running = totals.get(line.service) ?? {
      minor: 0,
      currency: line.currency || sub.currency,
    };
    running.minor += line.totalAmountMinor;
    totals.set(line.service, running);
  }

  const byCode = new Map<string, string>();
  for (const [code, service] of Object.entries(BILLING_SERVICE)) {
    const total = totals.get(service);
    if (total) byCode.set(code, `${money(total.minor, total.currency)}/month`);
  }
  return byCode;
}

const address = (a: BackendAddress | null) => ({
  addressLine1: a?.addressLine1 ?? "",
  city: a?.city ?? "",
  state: a?.state ?? "",
  zip: a?.postalCode ?? "",
  country: a?.country ?? "",
});

export const adminApi = {
  /**
   * `GET /customers` is NOT unpaginated for an admin. It defaults to
   * `limit: 25`, so requesting it bare returned the first 25 customers and
   * nothing said so — the table then sliced those 25 and reported them as the
   * total, hiding every customer past the 25th behind a pager that claimed
   * there was nothing more.
   */
  async customers(page: number, limit = PAGE_SIZE): Promise<Page<Customer>> {
    const data = await get<{
      customers: CustomerRow[];
      pagination: { total: number };
      // Inactive customers too, for the Inactive tab.
    }>(`/customers?${pageQuery(page, limit)}&includeInactive=true`);
    return {
      // `includeInactive` brings the invited along as well. The list has never
      // shown a customer who has not signed up, so it still does not. `total`
      // stays the backend's, which is what `everyRow` pages by.
      rows: data.customers
        .filter((row) => row.status !== "INVITED")
        .map(toCustomer),
      total: data.pagination.total,
    };
  },

  /**
   * `GET /customers/:userId` is keyed by user id while every link here carries
   * an email, so the row comes out of the directory the admin may already read
   * and the id comes off it.
   *
   * Narrowed by `?search=`, which the directory matches against email as well
   * as name. Fetching a page and scanning it would find only the customers who
   * happened to land in that page.
   */
  async customer(email: string): Promise<CustomerDetail | null> {
    const data = await get<{ customers: CustomerRow[] }>(
      `/customers?search=${encodeURIComponent(email)}&includeInactive=true&limit=${PAGE_SIZE}`,
    );
    // `search` is a substring match, so the exact address still has to be picked
    // out of what comes back.
    const found = data.customers.find((c) => c.email === email);
    if (!found) return null;

    const profile = await customerProfile(found);

    return {
      ...toCustomer(found),
      position: found.jobTitle ?? found.specificRoleName ?? "",
      // The customer's own phone (onboarding step 1) and address (their profile
      // page). Blank if the deployed backend predates the ADMIN gate.
      //
      // Shown with the dialing code of the country on the record: rows saved
      // before that was stored hold national digits alone, which nobody outside
      // the country can dial. Idempotent — see `withDialCode`.
      phone: withDialCode(profile?.phone ?? "", profile?.address?.country ?? ""),
      avatarUrl: profile?.avatarUrl ?? null,
      ...address(profile?.address ?? null),
    };
  },

  async specialists(
    page: number,
    limit = PAGE_SIZE,
  ): Promise<Page<Specialist>> {
    const data = await get<{
      specialists: SpecialistRow[];
      pagination: { total: number };
      // Inactive people too, or someone switched off leaves the list and can
      // never be switched back on. It brings the invited along as well.
    }>(`/specialists?${pageQuery(page, limit)}&includeInactive=true`);
    // `pagination.total`, not the page length — that counted the rows on screen,
    // so the pager always computed exactly one page.
    return {
      rows: data.specialists.map(toSpecialist),
      total: data.pagination.total,
    };
  },

  /**
   * Found the way `customer` is: links carry an email, `?search=` matches it,
   * and the exact address is picked out of what comes back. The row brings the
   * companies; `GET /specialists/:userId` brings phone, address and
   * specialities, which the row does not.
   */
  async specialist(email: string): Promise<SpecialistDetail | null> {
    const data = await get<{ specialists: SpecialistRow[] }>(
      `/specialists?search=${encodeURIComponent(email)}&includeInactive=true&limit=${PAGE_SIZE}`,
    );
    const found = data.specialists.find((s) => s.email === email);
    if (!found) return null;

    const profile = (
      await getOrNull<{ specialist: StaffProfile }>(`/specialists/${found.userId}`)
    )?.specialist;

    return {
      ...toSpecialist(found),
      companies: (found.companies ?? []).map((c) => c.companyName),
      specialities: (profile?.specialities ?? []).map((s) => s.name),
      phone: withDialCode(profile?.phone ?? "", profile?.address?.country ?? ""),
      avatarUrl: profile?.avatarUrl ?? found.avatarUrl ?? null,
      joined: profile?.createdAt ? usDate(profile.createdAt) : null,
      ...address(profile?.address ?? null),
    };
  },

  /**
   * The directory row found by email, as `specialist` does, plus phone and
   * address from `GET /admin/accounting-managers/:userId`. That read does not
   * exist yet (docs/pratibha-backend-list.md #15): it answers 404, which reads
   * as no profile, so the fields show a dash until it lands.
   */
  async accountingManager(email: string): Promise<AccountingManagerDetail | null> {
    const data = await get<{ accountingManagers: ManagerRow[] }>(
      `/admin/accounting-managers?search=${encodeURIComponent(email)}&includeInactive=true&limit=${PAGE_SIZE}`,
    );
    const found = data.accountingManagers.find((m) => m.email === email);
    if (!found) return null;

    const profile = (
      await getOrNull<{ accountingManager: StaffProfile }>(
        `/admin/accounting-managers/${found.userId}`,
      )
    )?.accountingManager;

    return {
      ...toManager(found),
      phone: withDialCode(profile?.phone ?? "", profile?.address?.country ?? ""),
      avatarUrl: profile?.avatarUrl ?? found.avatarUrl ?? null,
      ...address(profile?.address ?? null),
    };
  },

  async accountingManagers(
    page: number,
    limit = PAGE_SIZE,
  ): Promise<Page<AccountingManager>> {
    const data = await get<{
      accountingManagers: ManagerRow[];
      pagination: { total: number };
      // As on `specialists`: Inactive managers stay findable.
    }>(`/admin/accounting-managers?${pageQuery(page, limit)}&includeInactive=true`);
    return {
      rows: data.accountingManagers.map(toManager),
      total: data.pagination.total,
    };
  },

  /**
   * The eligible managers ride along on this response, so the assign control is
   * built from the same request as the rows it sits in. It used to be handed a
   * hardcoded fixture, which live meant a dropdown listing one invented person
   * and never an actual manager.
   */
  async companies(page: number, limit = PAGE_SIZE): Promise<CompanyPage> {
    const data = await get<{
      companies: AccountRow[];
      accountingManagers: ManagerRow[];
      pagination: { total: number };
    }>(`/admin/company-accounts?${pageQuery(page, limit)}`);
    return {
      rows: data.companies.map(toCompany),
      total: data.pagination.total,
      // An Inactive manager is never offered for a company (Nov 17).
      managers: data.accountingManagers
        .filter((m) => !isInactive(m))
        .map((m) => ({
          userId: m.userId,
          name: fullName(m),
          avatarUrl: m.avatarUrl ?? null,
        })),
    };
  },

  /**
   * THREE READS, because one company is three answers here.
   *
   * `GET /companies/:id` is the row itself, and it carries neither of the two
   * things this page was missing:
   *
   *   the AMOUNT — the row has `activeServices`, which names the plan per
   *     service and prices nothing. The priced `servicePlans` block is built
   *     only for the accounting manager's own book, and that route is gated
   *     `requireRole('ACCOUNTING_MANAGER')`, so an admin cannot borrow it the
   *     way `managerApi.company` does. `GET /billing/subscription` carries the
   *     same money — per line, from the amount captured at purchase — and
   *     `billingAccess.authorizeCompany` admits an ADMIN on any company.
   *
   *   the TEAMMATES — `teamMembers` on the row is owner + accounting manager +
   *     assigned specialists, built from `companies.owner_user_id` and the
   *     assignment table. The people the owner INVITED live in
   *     `company_members` and reach no company read at all; `GET /teammates`
   *     is the only route that lists them, and it is open to anyone who may
   *     read the company, an admin included.
   *
   * Both extras are swallowed on failure: a page that names the company, its
   * address and its plans beats no page at all because billing answered slowly.
   */
  async company(id: string): Promise<CompanyDetail | null> {
    // `data: { company }`, not the row itself. Read a level too high and every
    // field on the page is `undefined` — a company that renders entirely blank
    // rather than erroring.
    //
    // `getOrNull` because an unknown id is a 404 from the backend, and the page
    // above expects `null` so it can call `notFound()`.
    const [data, billing, teammates] = await Promise.all([
      getOrNull<{ company: AccountRow }>(`/companies/${encodeURIComponent(id)}`),
      subscription(id).catch(() => ({ state: "none" }) as BillingView),
      // ponytail: the endpoint's own default page — 25 teammates, the same
      // ceiling the customer's Team page reads at. Past that the stack's +N
      // undercounts; paginate here if a company ever runs bigger.
      teammatePeople(id),
    ]);
    const row = data?.company;
    if (!row) return null;

    const amounts =
      billing.state === "active"
        ? serviceAmounts(billing.subscription)
        : new Map<string, string>();
    const staff = toCompany(row);

    return {
      ...staff,
      // Staff first, then the customer's own people: the stack reads as the
      // account team before the account.
      teamMembers: [...staff.teamMembers, ...teammates],
      email: row.companyEmail,
      // 1.0's EIN column. Hard-coded blank here until the API grew the field —
      // which it has: onboarding REQUIRES `enNumber`, so a company that exists
      // has one, and the admin detail was the one page still printing a dash
      // over it. Read like every other optional field, so a route that does not
      // send it back still renders rather than throwing.
      enNumber: row.enNumber ?? "",
      ...address(row.primaryAddress),
      // Rows from `activeServices` — the services and plan names this endpoint
      // does carry — priced from the subscription. Still "—" for a service the
      // subscription has no line for, which is a real state rather than a gap.
      plans: (row.activeServices ?? []).map((s) => ({
        service: s.specializationName,
        plan: s.planName ?? "—",
        amount: amounts.get(s.specializationCode) ?? "—",
      })),
      subscription: billing.state === "active" ? billing.subscription : null,
    };
  },

  /**
   * All three invite calls are ONE endpoint. The per-role invite paths under
   * `/admin` never existed; `POST /invitations` takes a `roleId` pair from
   * `GET /roles`, which nothing used to fetch — the forms were posting a role
   * NAME where an id was required.
   */
  inviteCustomer(input: InviteInput): Promise<InviteResult> {
    return invite(input, "CUSTOMER", input.role ?? "OWNER");
  },

  inviteSpecialist(input: InviteInput): Promise<InviteResult> {
    return invite(input, "SPECIALIST", input.role);
  },

  inviteAccountingManager(input: InviteInput): Promise<InviteResult> {
    return invite(input, "ACCOUNTING_MANAGER", null);
  },

  /**
   * `PUT`, not `POST`, and it names a USER ID.
   *
   * The id comes straight from the dropdown, which is built from the
   * `accountingManagers` block on the companies response — so there is no
   * lookup here at all. It used to resolve a name to an email to an id through
   * two more requests, off a fixture that held neither.
   */
  /**
   * Companies whose accounting manager was made Inactive, for the Reassign
   * Accounting Managers popup, bell and banner.
   *
   * ponytail: the first 100 companies only, the same `FILTER_SCAN` ceiling
   * the tables filter within. A `?managerStatus=` filter on the backend is
   * the fix if the book outgrows it.
   */
  async reassignments(): Promise<Reassignment[]> {
    const { rows } = await adminApi.companies(1, FILTER_SCAN);
    return rows
      .filter((c) => c.managerInactive && !c.inactive)
      .map((c) => ({
        companyId: c.id,
        company: c.name,
        detail: c.accountingManager ?? "",
        people: [
          { name: c.accountingManager ?? "", avatarUrl: c.managerAvatarUrl },
        ],
      }));
  },

  /**
   * Make an accounting manager or specialist Inactive, or Active again (17
   * Nov). Admin only. Inactive signs them out at once, blocks sign-in and
   * drops them from every assignment list; nothing is deleted (Sir, Q17).
   * Their companies keep them until someone reassigns, so making them Active
   * again before that finds everything as it was.
   */
  async setStaffActive(
    userId: number,
    active: boolean,
    manager: boolean,
  ): Promise<void> {
    await patch(
      `/admin/${manager ? "accounting-managers" : "specialists"}/${userId}/status`,
      { status: active ? "ACTIVE" : "INACTIVE" },
    );
  },

  /**
   * Assign the company's accounting manager, or replace the one it has, in
   * one step. Replacing cancels the upcoming meetings the previous manager set
   * up on the company; how many comes back for the toast.
   */
  /**
   * Price a company's custom plan and email the owner a link to pay it. Any
   * offer still open for the company is closed by the new one.
   */
  async createCustomOffer(companyId: string, items: OfferItem[]): Promise<CustomOffer> {
    // The API requires one top-level `interval` and ignores each item's
    // (backend list #20); the form keeps every line on the same one.
    const data = await post<
      Omit<Partial<CustomOffer>, "items"> & {
        interval?: OfferInterval;
        items?: { name?: string; amount?: string; interval?: OfferInterval }[];
      }
    >(`/admin/companies/${encodeURIComponent(companyId)}/custom-offer`, {
      interval: items[0]?.interval,
      items,
    });
    return {
      // Each line's own interval, or the offer's when the line doesn't say.
      items: (data.items ?? []).map((item, i) => ({
        name: item.name ?? "",
        amount: item.amount ?? "",
        interval: item.interval ?? data.interval ?? items[i]?.interval ?? "month",
      })),
      currency: data.currency ?? "USD",
      link: data.link ?? "",
      expiresAt: data.expiresAt ?? "",
      emailed: data.emailed ?? false,
      emailedTo: data.emailedTo ?? [],
    };
  },

  async assignManager(
    companyId: string,
    managerUserId: number,
  ): Promise<{ canceledMeetings: number }> {
    const data = await put<{ cancelledMeetings?: unknown[] }>(
      `/companies/${encodeURIComponent(companyId)}/accounting-manager`,
      {
        accountingManagerUserId: managerUserId,
      },
    );
    return { canceledMeetings: data?.cancelledMeetings?.length ?? 0 };
  },
};

/**
 * Create an invitation, and report whether the invitee was actually emailed.
 *
 * `invitationService.deliver` catches a mail failure on purpose — the row is
 * already written and can be resent — so the request still answers 201 with
 * `emailSent: false` and the invitation left sitting at status PENDING. That
 * flag used to be discarded here, which meant the dialog closed on a success
 * message while nobody had been written to. The invite is only half done at
 * that point, and the admin is the only person who can tell anyone.
 */
async function invite(
  input: InviteInput,
  role: string,
  specific: string | null | undefined,
): Promise<InviteResult> {
  const ids = await roleIds(role, specific);
  const data = await post<{ emailSent?: boolean }>("/invitations", {
    email: input.email,
    firstName: input.firstName,
    lastName: input.lastName,
    ...ids,
  });
  // Absent is treated as sent: only the failure path states it explicitly, and
  // warning on every successful invite would train people to ignore it.
  return { emailSent: data.emailSent !== false };
}
