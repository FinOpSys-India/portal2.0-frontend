/**
 * The backend-row adapters. Run: npx tsx src/lib/portal.test.ts
 *
 * These are the whole risk of the integration. Nothing in this repo issues a
 * request, so a field renamed on one side would surface as `undefined` in a
 * table cell and nowhere else. Asserted here against rows shaped exactly as the
 * DTOs in Portal-backend/src/dto build them.
 */
import assert from "node:assert/strict";

import {
  cannotSendText,
  inactiveSpecialists,
  billingDate,
  isOpenProject,
  lockInactive,
  personName,
  reassignmentNotifications,
  taskMoves,
  taskStatusCode,
  teamPeople,
  toAddressFields,
  toAddressPayload,
  documentsMessage,
  parseProjectTab,
  projectTab,
  parseServiceTab,
  serviceTab,
  serviceHref,
  serviceGroups,
  newSince,
  onServiceTab,
  tabHref,
  documentPath,
  personAvatarUrl,
  personId,
  toPortalPerson,
  toChatMessage,
  toClientCompany,
  toManagerDocument,
  usDate,
  withService,
  toManagedProject,
  toPlans,
  toProjectStatus,
  toProjectTask,
  toSpecialistTask,
  toTaskStatus,
  money,
  type BackendCompany,
  type BackendProject,
  type BackendTask,
} from "./portal";

/* --------------------------------------------------------------- statuses -- */

// Four states, two vocabularies. Projects and tasks name them differently and
// always have — the map is the only place that knows both.
assert.equal(toProjectStatus("TODO"), "Not started");
assert.equal(toProjectStatus("ACTIVE"), "In progress");
assert.equal(toProjectStatus("COMPLETED"), "Completed");
assert.equal(toProjectStatus("IN_REVIEW"), "In review");
assert.equal(toTaskStatus("TODO"), "Not started");
assert.equal(toTaskStatus("ACTIVE"), "In progress");
assert.equal(toTaskStatus("IN_REVIEW"), "In review");

// An unknown code must not render blank: a status cell with nothing in it reads
// as a data problem, and "Not started" is the column's own default.
assert.equal(toProjectStatus("SOMETHING_NEW"), "Not started");
assert.equal(toTaskStatus("SOMETHING_NEW"), "Not started");

// And back. PATCH /tasks/:id/status takes the code, never the label — sending
// "In progress" is a 400 from the enum check.
assert.equal(taskStatusCode("Not started"), "TODO");
assert.equal(taskStatusCode("In progress"), "ACTIVE");
assert.equal(taskStatusCode("Completed"), "COMPLETED");
assert.equal(taskStatusCode("In review"), "IN_REVIEW");

// Round trip, every state.
for (const code of ["TODO", "ACTIVE", "IN_REVIEW", "COMPLETED"]) {
  assert.equal(taskStatusCode(toTaskStatus(code)), code);
}

/* ----------------------------------------------------------------- people -- */

assert.equal(personName({ firstName: "Maya", lastName: "Reyes" }), "Maya Reyes");
assert.equal(personName(null), "");
// An unassigned service line is null, not a missing key — the column renders a
// placeholder rather than the word "null".
assert.equal(personName(undefined), "");

/* --------------------------------------------------------------- projects -- */

const project: BackendProject = {
  id: 12,
  projectName: "Q3 Bookkeeping",
  deadlineDate: "2026-09-30",
  description: null,
  companyId: 18,
  companyName: "Harbor Coffee Roasters",
  service: {
    serviceName: "Bookkeeping",
    serviceCode: "BOOKKEEPING",
    servicePlanId: 4,
  },
  specialist: { firstName: "Nadia", lastName: "Haddad" },
  createdBy: { id: 7, firstName: "Priya", lastName: "Nair" },
  status: "ACTIVE",
  progressBar: 40,
  createdAt: "2026-07-01T09:00:00.000Z",
};

const mapped = toManagedProject(project);
assert.equal(mapped.id, "12", "ids are strings on this side — they are route params");
assert.equal(mapped.companyId, "18");
assert.equal(mapped.name, "Q3 Bookkeeping");
// "Service" is the SPECIALIZATION, not the plan tier. Sending planName
// here would put "Starter" in a column that should read "Bookkeeping".
assert.equal(mapped.service, "Bookkeeping");
assert.equal(mapped.status, "In progress");
assert.equal(mapped.specialist, "Nadia Haddad");
assert.equal(mapped.progress, 40);
// M/D/YYYY on screen, everywhere — a date-only deadline built local, an instant
// through the same `usDate` as every other timestamp.
assert.equal(mapped.deadline, "09/30/2026");
assert.equal(mapped.createdOn, usDate(project.createdAt));
// Only the creator may delete a project (Sir, Q2), so the page compares this
// to the viewer's id. A creator whose account is gone owns nothing.
assert.equal(mapped.creatorId, "7");
assert.equal(toManagedProject({ ...project, createdBy: null }).creatorId, null);
assert.equal(usDate("2026-09-30"), "09/30/2026");

// An unstaffed line stays null so the column can say so, rather than "".
assert.equal(toManagedProject({ ...project, specialist: null }).specialist, null);

// A project with no deadline renders empty, never "null".
assert.equal(toManagedProject({ ...project, deadlineDate: null }).deadline, "");
assert.equal(toManagedProject({ ...project, service: null }).service, "");

/* ------------------------------------------------------------------ tasks -- */

const task: BackendTask = {
  id: 7,
  projectId: 12,
  project: { id: 12, projectName: "Q3 Bookkeeping" },
  companyId: 18,
  companyName: "Harbor Coffee Roasters",
  taskName: "Reconcile July",
  description: "Match the bank feed against the ledger.",
  status: "TODO",
  deadlineDate: "2026-08-15",
};

assert.deepEqual(toProjectTask(task), {
  id: "7",
  projectId: "12",
  name: "Reconcile July",
  description: "Match the bank feed against the ledger.",
  status: "Not started",
  deadline: "08/15/2026",
  reviewNote: null,
});

// The manager's note on the latest review move, with who and when. An
// approval with no note has nothing to show.
assert.deepEqual(
  toProjectTask({
    ...task,
    status: "ACTIVE",
    review: {
      note: "Two entries are unmatched.",
      reviewedAt: "2026-11-20T07:15:38.384Z",
      reviewedBy: { firstName: "AM", lastName: "user" },
    },
  }).reviewNote,
  { note: "Two entries are unmatched.", by: "AM user", on: "11/20/2026" },
);
assert.equal(
  toProjectTask({
    ...task,
    review: { note: null, reviewedAt: "2026-11-20T07:15:38.384Z", reviewedBy: null },
  }).reviewNote,
  null,
);

// The review flow (Nov 25), as PATCH /tasks/:id/status enforces it. The
// specialist sends work for review and can't complete it or touch it again
// until the manager has; the manager approves or sends back (note required)
// and reopens completed work (note required).
const moves = (from: "manager" | "specialist", status: Parameters<typeof taskMoves>[1]) =>
  taskMoves(from, status).map((m) => `${m.label}>${m.to}${m.note ? `:${m.note}` : ""}`);
assert.deepEqual(moves("specialist", "Not started"), ["In progress>In progress"]);
assert.deepEqual(moves("specialist", "In progress"), [
  "Not started>Not started",
  "Send for review>In review",
]);
assert.deepEqual(moves("specialist", "In review"), []);
assert.deepEqual(moves("specialist", "Completed"), []);
assert.deepEqual(moves("manager", "Not started"), ["In progress>In progress"]);
assert.deepEqual(moves("manager", "In progress"), ["Not started>Not started"]);
assert.deepEqual(moves("manager", "In review"), [
  "Approve>Completed:optional",
  "Send back>In progress:required",
]);
assert.deepEqual(moves("manager", "Completed"), ["Reopen>In progress:required"]);

// Across projects the task name alone says nothing, so the project rides along.
assert.equal(toSpecialistTask(task).project, "Q3 Bookkeeping");
assert.equal(toSpecialistTask({ ...task, project: null }).project, "");

/* ------------------------------------------------------------------- chat -- */

const message = {
  id: 91,
  conversationId: 3,
  sender: { firstName: "Alex", lastName: "Morgan" },
  body: "Payroll register is ready.",
  attachments: [],
  createdAt: "2026-08-20T10:00:00.000Z",
  mine: true,
};

assert.equal(toChatMessage(message).id, "91");
assert.equal(toChatMessage(message).mine, true);
assert.deepEqual(toChatMessage(message).attachments, []);
assert.deepEqual(toChatMessage(message).reactions, []);

// `deleted` is a BOOLEAN off a TIMESTAMP, and both absent and null mean alive.
// A truthiness slip here would tombstone every message in the thread, which is
// the loudest possible failure and therefore the one worth pinning.
assert.equal(toChatMessage(message).deleted, false);
assert.equal(toChatMessage({ ...message, deletedAt: null }).deleted, false);
assert.equal(
  toChatMessage({ ...message, deletedAt: "2026-08-20T11:00:00.000Z" }).deleted,
  true,
);

// An attachment-only message has a NULL body. Rendering that as "null" is the
// bug this guards; the composer wants an empty string and the file.
const withFile = toChatMessage({
  ...message,
  body: null,
  attachments: [{ id: 5, fileName: "register.pdf", sizeBytes: 2048 }],
});
assert.equal(withFile.body, "");
// The ID SURVIVES. It is the only handle on bytes that sit in a private bucket,
// and dropping it — which the singular shape did — made every attachment in the
// app unopenable.
assert.deepEqual(withFile.attachments, [
  { id: 5, name: "register.pdf", size: 2048, reactions: [] },
]);

/*
 * REACTIONS ARE PARTITIONED BY TARGET. A file and the message carrying it are
 * separate targets on the API (`attachmentId` narrows the same route), so a
 * flat list carrying both must not put a chip meant for a spreadsheet under the
 * sentence above it. The two shapes below are both live: nested per attachment,
 * and flat with an `attachmentId` on the row.
 */
const nestedReactions = toChatMessage({
  ...message,
  reactions: [{ reaction: "like", count: 2, mine: false }],
  attachments: [
    {
      id: 5,
      fileName: "register.pdf",
      sizeBytes: 2048,
      reactions: [{ reaction: "love", count: 1, mine: true }],
    },
  ],
});
assert.deepEqual(nestedReactions.reactions, [{ emoji: "👍", count: 2, mine: false }]);
assert.deepEqual(nestedReactions.attachments[0].reactions, [
  { emoji: "❤️", count: 1, mine: true },
]);

const flatReactions = toChatMessage({
  ...message,
  reactions: [
    { reaction: "like", count: 2, mine: false },
    { reaction: "love", count: 1, mine: true, attachmentId: 5 },
  ],
  attachments: [{ id: 5, fileName: "register.pdf", sizeBytes: 2048 }],
});
// The file's row is NOT among the message's own.
assert.deepEqual(flatReactions.reactions, [{ emoji: "👍", count: 2, mine: false }]);
assert.deepEqual(flatReactions.attachments[0].reactions, [
  { emoji: "❤️", count: 1, mine: true },
]);

// A row for a file that is not on this message belongs to neither list.
const orphan = toChatMessage({
  ...message,
  reactions: [{ reaction: "love", count: 1, mine: true, attachmentId: 99 }],
  attachments: [{ id: 5, fileName: "register.pdf", sizeBytes: 2048 }],
});
assert.deepEqual(orphan.reactions, []);
assert.deepEqual(orphan.attachments[0].reactions, []);

// Several files on one message: the backend accepts them and the old shape
// silently kept only the first.
assert.equal(
  toChatMessage({
    ...message,
    attachments: [
      { id: 5, fileName: "a.pdf", sizeBytes: 1 },
      { id: 6, fileName: "b.pdf", sizeBytes: 2 },
    ],
  }).attachments.length,
  2,
);

/* -------------------------------------------------------------- companies -- */

const company: BackendCompany = {
  id: 18,
  companyName: "Harbor Coffee Roasters",
  companyEmail: "billing@harbor.example.com",
  owner: { firstName: "Priya", lastName: "Nair" },
  accountingManager: { firstName: "Alex", lastName: "Morgan" },
  primaryAddress: {
    addressLine1: "1 Dock St",
    city: "Austin",
    state: "TX",
    postalCode: "73301",
    country: "United States of America",
  },
  activeServices: [
    { specializationName: "Bookkeeping" },
    { specializationName: "Payroll" },
  ],
  billing: { currentPeriodEnd: "2026-09-06T00:00:00.000Z" },
  teamMembers: {
    // Priya has uploaded a picture; the other two have not, and draw initials.
    owner: {
      firstName: "Priya",
      lastName: "Nair",
      avatarUrl: "https://cdn/priya.png",
    },
    accountingManager: { firstName: "Alex", lastName: "Morgan" },
    specialists: [{ firstName: "Nadia", lastName: "Haddad" }],
  },
};

const account = toClientCompany(company);
assert.equal(account.id, "18");
assert.deepEqual(account.activeServices, ["Bookkeeping", "Payroll"]);
// Name AND picture per person: the stacks these feed draw a face when there is
// one and initials when there is not, which they cannot do from a name alone.
assert.deepEqual(account.teamMembers, [
  { name: "Priya Nair", avatarUrl: "https://cdn/priya.png" },
  { name: "Alex Morgan", avatarUrl: null },
  { name: "Nadia Haddad", avatarUrl: null },
]);
assert.equal(account.ownerAvatarUrl, null);
// Specialists alone — the Assigned Specialists cell names who is staffed, and the owner and
// the manager are not that.
assert.deepEqual(account.specialists, ["Nadia Haddad"]);

// No subscription is a REAL state — onboarded but never checked out. The cell
// reads blank; it must not invent a date.
assert.equal(billingDate({ ...company, billing: null }), null);
assert.ok(billingDate(company)?.includes("2026"));

// The manager's own view names the same block `members` rather than
// `teamMembers`. Both must produce the same roster.
assert.deepEqual(
  teamPeople({
    ...company,
    teamMembers: undefined,
    members: company.teamMembers,
  }).map((p) => p.name),
  ["Priya Nair", "Alex Morgan", "Nadia Haddad"],
);
// A company with nobody staffed is an empty list, never a crash.
assert.deepEqual(teamPeople({ ...company, teamMembers: undefined }), []);

/* -------------------------------------------------------------- addresses -- */

// `postalCode` on the wire, `zip` on every form here.
//
// The street line is `addressLine1` on BOTH sides — this fixture used to say
// `line1`, matching the type rather than the payload, so the adapter and the
// test agreed with each other and disagreed with the server. The field rendered
// blank in every portal and nothing here failed.
assert.deepEqual(toAddressFields(company.primaryAddress), {
  addressLine1: "1 Dock St",
  city: "Austin",
  state: "TX",
  zip: "73301",
  country: "United States of America",
});

// Null until onboarding collects one, which is common — every key stays present
// so a form binds to strings rather than to undefined.
assert.deepEqual(toAddressFields(null), {
  addressLine1: "",
  city: "",
  state: "",
  zip: "",
  country: "",
});

/* ------------------------------------------------------------------ money -- */

// Minor units throughout the API. Dividing by 100 in a template would print
// "$2.49" for a $249 plan.
assert.equal(money(24900, "USD"), "$249.00");
assert.equal(money(12550, "USD"), "$125.50");
assert.equal(money(124950, "USD"), "$1,249.50");
// Any other currency by its code, not a symbol several currencies share.
assert.match(money(124950, "INR"), /^INR\s1,249\.50$/);

/* ------------------------------------------------------------------ plans -- */

// The detail route (`GET /companies/:id`) sends `activeServices` and no prices.
// Reading only `servicePlans` left Current Plans EMPTY on every company page.
assert.deepEqual(toPlans(company), [
  { service: "Bookkeeping", plan: "—", amount: "—" },
  { service: "Payroll", plan: "—", amount: "—" },
]);

// A plan name without a price still names the tier.
assert.deepEqual(
  toPlans({
    ...company,
    activeServices: [{ specializationName: "Payroll", planName: "Growth" }],
  }),
  [{ service: "Payroll", plan: "Growth", amount: "—" }],
);

// Priced wins wherever the manager's own list supplied it.
assert.deepEqual(
  toPlans({
    ...company,
    servicePlans: [
      {
        specializationName: "Bookkeeping",
        planName: "Standard",
        totalAmountMinor: 24900,
        currency: "USD",
      },
    ],
  }),
  [{ service: "Bookkeeping", plan: "Standard", amount: "$249.00/month" }],
);

// No subscription at all is a real state, and an empty table is the honest one.
assert.deepEqual(toPlans({ ...company, activeServices: [] }), []);

console.log("portal adapters: all checks passed");

/* -------------------------------------------------------------- documents -- */

// The company-wide list nests the project; the upload's confirm names it flat.
// Both have to yield the same handle, because that id is half of the only URL
// the bytes can be read from.
const nested = toManagerDocument(
  {
    id: 7,
    projectId: null,
    fileName: "payroll.pdf",
    sizeBytes: 2048,
    uploadedBy: null,
    createdAt: "2026-08-20T10:00:00.000Z",
    project: { id: 42, projectName: "Q3 Payroll" },
  },
  { companyId: "3", companyName: "Northwind" },
);
assert.equal(nested.projectId, "42");
// M/D/YYYY on screen, never the backend's ISO instant and never the reader's
// locale. Day-of-month is left to the runner's timezone; the shape is not.
assert.match(nested.uploadedAt, /^\d{1,2}\/\d{1,2}\/2026$/);
assert.equal(usDate("2026-08-20T10:00:00.000Z"), nested.uploadedAt);
assert.equal(documentPath(nested), "/api/projects/42/documents/7/download");

const flat = toManagerDocument(
  {
    id: 7,
    projectId: 42,
    fileName: "payroll.pdf",
    sizeBytes: 2048,
    uploadedBy: null,
    createdAt: "2026-08-20T10:00:00.000Z",
  },
  { companyId: "3", companyName: "Northwind" },
);
assert.equal(documentPath(flat), documentPath(nested));

// No project, no URL — the route checks the document against the project in its
// path, so there is nothing to point a preview or a download at. Null rather
// than a "/api/projects/null/..." that 400s on click.
assert.equal(documentPath({ id: "7", projectId: null }), null);

// Owner id, both spellings. `projectDto.toPerson` — which every uploader on a
// document is built by — names it `id`; the directory rows name it `userId`.
// Reading only one is how the delete button disappears for everybody, since
// `undefined === "12"` is false on every row.
assert.equal(personId({ id: 12, firstName: "Ada", lastName: "Byron" }), "12");
assert.equal(personId({ userId: 12, firstName: "Ada", lastName: "Byron" }), "12");
// The FK is SET NULL, so a file outlives its uploader's account. Nobody owns
// such a row — and nobody may delete it from the list.
assert.equal(personId(null), null);

// The picture, where the row carries one. Directory rows do not — they are
// built by `toDirectoryUser`, which selects no avatar — so the absent field
// reads as "no picture" rather than throwing, and those tables draw initials.
assert.equal(
  personAvatarUrl({ id: 12, firstName: "Ada", lastName: "Byron", avatarUrl: "https://cdn/a.png" }),
  "https://cdn/a.png",
);
assert.equal(personAvatarUrl({ userId: 12, firstName: "Ada", lastName: "Byron" }), null);
assert.equal(personAvatarUrl(null), null);

// The pair every avatar in the portal is drawn from. A person with no picture
// still has a name, which is what the initials are made of.
assert.deepEqual(toPortalPerson({ id: 12, firstName: "Ada", lastName: "Byron" }), {
  name: "Ada Byron",
  avatarUrl: null,
});
assert.deepEqual(
  toPortalPerson({
    id: 12,
    firstName: "Ada",
    lastName: "Byron",
    avatarUrl: "https://cdn/a.png",
  }),
  { name: "Ada Byron", avatarUrl: "https://cdn/a.png" },
);
assert.equal(
  toManagerDocument(
    {
      id: 7,
      projectId: 42,
      fileName: "payroll.pdf",
      sizeBytes: 2048,
      uploadedBy: { id: 12, firstName: "Ada", lastName: "Byron" },
      createdAt: "2026-08-20T10:00:00.000Z",
    },
    { companyId: "3", companyName: "Northwind" },
  ).ownerId,
  "12",
);

/* ------------------------------------------------------- profile payload -- */

// The round trip a saved profile makes: the form's `zip` is the backend's
// `postalCode`, and the country goes out as a name AND a code (the address
// validator rejects it otherwise). Read the field names the other way round and
// the save 400s with the page still showing what the user typed.
assert.deepEqual(
  toAddressPayload({
    phone: "5551234567",
    addressLine1: "100 Test Street",
    city: "Austin",
    state: "TX",
    zip: "73301",
    country: "United States of America",
  }),
  {
    addressLine1: "100 Test Street",
    city: "Austin",
    state: "TX",
    postalCode: "73301",
    country: "United States of America",
    countryCode: "US",
  },
);

// What `toAddressFields` reads back is what the form last sent — the two are
// each other's inverse, and a rename on either side breaks this line first.
assert.deepEqual(
  toAddressFields(
    toAddressPayload({
      phone: "5551234567",
      addressLine1: "100 Test Street",
      city: "Austin",
      state: "TX",
      zip: "73301",
      country: "United States of America",
    }),
  ),
  {
    addressLine1: "100 Test Street",
    city: "Austin",
    state: "TX",
    zip: "73301",
    country: "United States of America",
  },
);

/* --------------------------------------------------- withService ---------- */

// The join the file lists render their Service column off. Keyed on the project
// ID, so a file lands on ITS company's project rather than a namesake on
// another account.
assert.deepEqual(
  withService(
    [
      { id: "1", projectId: "10" },
      { id: "2", projectId: "20" },
      // No project, so no service.
      { id: "3", projectId: null },
      // A project the caller's list does not hold — a colleague's, on the
      // specialist portal.
      { id: "4", projectId: "99" },
      // Attached to a project whose service line came back unnamed.
      { id: "5", projectId: "30" },
    ],
    [
      { id: "10", service: "Bookkeeping" },
      { id: "20", service: "Tax" },
      { id: "30", service: "" },
    ],
  ),
  [
    { id: "1", projectId: "10", service: "Bookkeeping" },
    { id: "2", projectId: "20", service: "Tax" },
    { id: "3", projectId: null, service: null },
    { id: "4", projectId: "99", service: null },
    { id: "5", projectId: "30", service: null },
  ],
);

/* ------------------------------------------------------ documentsMessage -- */

assert.equal(documentsMessage("deleted", ["Q3.pdf"], []), "Q3.pdf deleted.");
assert.equal(documentsMessage("deleted", ["a", "b", "c"], []), "3 documents deleted.");
assert.equal(
  documentsMessage("deleted", ["a", "b"], ["W-2.pdf"]),
  "2 documents deleted. 1 document couldn't be deleted: W-2.pdf.",
);
assert.equal(
  documentsMessage("archived", [], ["a", "b", "c", "d"]),
  "4 documents couldn't be archived.",
);

/* -------------------------------------------------------- project tabs -- */

// Inactive wins over status: a completed project switched off is on Inactive.
assert.equal(projectTab({ status: "In progress", inactive: false }), "active");
assert.equal(projectTab({ status: "Not started", inactive: false }), "active");
assert.equal(projectTab({ status: "Completed", inactive: false }), "completed");
assert.equal(projectTab({ status: "Completed", inactive: true }), "inactive");
// Anything off the URL that isn't a tab is the default one.
assert.equal(parseProjectTab("completed"), "completed");
assert.equal(parseProjectTab(undefined), "active");
assert.equal(parseProjectTab("bogus"), "active");
// Service tabs: the backend's name picks the tab; a service with no tab of its
// own, an unnamed one and a document on no project all sit on Other.
assert.equal(serviceTab("Bookkeeping"), "bookkeeping");
assert.equal(serviceTab("Tax"), "tax");
assert.equal(serviceTab("Accounts Payable"), "accounts-payable");
assert.equal(serviceTab(" accounts receivable "), "accounts-receivable");
assert.equal(serviceTab("Analytics"), "analytics");
assert.deepEqual(
  serviceGroups(["Analytics", "Bookkeeping", "Accounts Payable"], []),
  ["bookkeeping", "accounts-payable", "analytics"],
);
assert.equal(serviceTab("FP&A"), "other");
assert.equal(serviceTab(""), "other");
assert.equal(serviceTab(null), "other");
assert.equal(onServiceTab({ service: "Payroll" }, "all"), true);
assert.equal(onServiceTab({ service: "Payroll" }, "tax"), false);
assert.equal(parseServiceTab("payroll"), "payroll");
assert.equal(parseServiceTab("bogus"), "all");
// The two tab rows share one address: each link keeps the other row's pick.
assert.equal(serviceHref(tabHref("/p", "completed"), "tax"), "/p?tab=completed&service=tax");
assert.equal(serviceHref(tabHref("/p", "active"), "all"), "/p");
// The sidebar's service groups: what the company pays for plus what it still
// has projects on, in the order the app names services, never in the order
// they arrive. Other only when something sits on it; nothing at all is no
// groups, which leaves the flat Projects and Documents rows.
assert.deepEqual(
  serviceGroups(["Tax", "Bookkeeping"], [{ service: "Payroll" }]),
  ["bookkeeping", "payroll", "tax"],
);
assert.deepEqual(serviceGroups(["Bookkeeping"], [{ service: "FP&A" }]), [
  "bookkeeping",
  "other",
]);
assert.deepEqual(serviceGroups([], []), []);
// The number beside a sidebar row: what someone else added after the reader
// last opened the list. Their own upload is not news, and neither is anything
// from before that visit; a row with no known author counts as someone else's.
assert.equal(
  newSince(
    [
      { createdAt: "2026-11-18T09:00:00.000Z", by: "8" },
      { createdAt: "2026-11-18T09:00:00.000Z", by: "10" },
      { createdAt: "2026-11-18T09:00:00.000Z", by: null },
      { createdAt: "2026-11-17T09:00:00.000Z", by: "10" },
    ],
    "2026-11-18T00:00:00.000Z",
    "8",
  ),
  2,
);
// `isActive` is the switch; absent reads as active.
assert.equal(mapped.inactive, false);
assert.equal(toManagedProject({ ...project, isActive: true }).inactive, false);
assert.equal(toManagedProject({ ...project, isActive: false }).inactive, true);

// Read-only (Nov 25): an inactive project leaves the pickers, and its rows
// stay in every list, locked. A row with no project, or one not in the list,
// stays open.
assert.equal(isOpenProject({ status: "In progress", inactive: true }), false);
assert.equal(isOpenProject({ status: "In progress", inactive: false }), true);
assert.deepEqual(
  lockInactive(
    [{ projectId: "1" }, { projectId: "2" }, { projectId: null }, { projectId: "9" }],
    [
      { id: "1", inactive: true },
      { id: "2", inactive: false },
    ],
  ),
  [
    { projectId: "1", locked: true },
    { projectId: "2", locked: false },
    { projectId: null, locked: false },
    { projectId: "9", locked: false },
  ],
);

// Staff Inactive (Nov 17): "Name (inactive)", never "former employee", and the
// line a company that Needs Reassignment shows for each Inactive specialist.
assert.equal(personName({ firstName: "Jane", lastName: "Doe" }), "Jane Doe");
assert.equal(
  personName({ firstName: "Jane", lastName: "Doe", status: "HIBERNATED" }),
  "Jane Doe (inactive)",
);
assert.deepEqual(
  inactiveSpecialists({
    id: 1,
    companyName: "Acme",
    companyEmail: "a@acme.com",
    owner: null,
    accountingManager: null,
    primaryAddress: null,
    activeServices: [],
    billing: null,
    teamMembers: {
      owner: null,
      accountingManager: null,
      specialists: [
        { firstName: "Al", lastName: "Bo", status: "ACTIVE" },
        {
          firstName: "Jane",
          lastName: "Doe",
          status: "HIBERNATED",
          specializations: [
            { specializationCode: "BOOKKEEPING", specializationName: "Bookkeeping" },
            { specializationCode: "PAYROLL", specializationName: "Payroll" },
          ],
        },
      ],
    },
  }),
  ["Bookkeeping, Payroll · Jane Doe (inactive)"],
);

// Every company that Needs Reassignment is ONE bell row that reopens the popup,
// not a row per company; none means no row at all.
{
  const pending = ["Acme", "Beta", "Gamma"].map((company, i) => ({
    companyId: String(i),
    company,
    detail: "AM user (inactive)",
    people: [],
  }));
  const rows = reassignmentNotifications(pending, "accounting manager");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].unread, 3);
  assert.equal(rows[0].event, "reassign:open");
  assert.equal(rows[0].company, "Acme, Beta, Gamma");
  assert.equal(rows[0].preview, "3 companies need a new accounting manager.");
  assert.equal(
    reassignmentNotifications(pending.slice(0, 1), "specialist")[0].preview,
    "1 company needs a new specialist.",
  );
  assert.deepEqual(reassignmentNotifications([], "specialist"), []);
}

// Chat send state (Nov 30): every code the backend's chatService sends as
// `cannotSendReason` has a line for the read-only footer; anything else is
// sendable, so a code it adds later never hides the composer by accident.
{
  for (const code of [
    "CONVERSATION_ARCHIVED",
    "ACCOUNTING_MANAGER_INACTIVE",
    "PARTICIPANT_INACTIVE",
  ]) {
    assert.ok(cannotSendText(code), code);
  }
  assert.equal(cannotSendText(null), null);
  assert.equal(cannotSendText("NO_ACCOUNTING_MANAGER"), null);
}
