import { z } from "zod";


/**
 * Auth form schemas. One file so the same rule is never written twice with
 * two different messages — which is how 1.0 ended up rejecting input on the
 * server that the client had already accepted.
 */

// Deliberately permissive. Address validity is the mail server's job; this
// only catches obvious typos before a pointless round trip.
//
// Trimmed first: addresses arrive pasted, often with a trailing space, and
// without this a stray space is reported as "invalid email" — which sends the
// user hunting for a typo that is not there.
const email = z
  .string()
  .trim()
  .min(1, "Enter your email address.")
  .email("Enter a valid email address.");

/**
 * A first or last name, wherever one is typed. 50 sits under the backend's
 * 100 (`LIMITS.firstName`/`lastName`) and close to Google Workspace's 60, so a
 * real name fits and a pasted paragraph doesn't.
 */
export const NAME_MAX = 50;

export const personName = (empty: string) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(NAME_MAX, `Use at most ${NAME_MAX} characters.`);

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password."),
});

/**
 * Identity is part of this form now, not just the password.
 *
 * `POST /auth/signup` requires email, firstName and lastName alongside the
 * password, and the invitation email the backend sends carries only the token
 * (`invitationService.deliver`). When the link supplies the rest they are shown
 * read-only; when it does not, they have to be typed, so they are validated
 * either way rather than submitted blank.
 */
/*
 * The backend's own policy (`validatePassword`), mirrored so it is reported on
 * the field: the server's 400 for it is not shown, so without this a password
 * it refuses would end at the screen's generic failure. 72 is bcrypt's limit,
 * in bytes.
 */
const newPassword = z
  .string()
  .min(8, "Use at least 8 characters.")
  .refine((v) => new TextEncoder().encode(v).length <= 72, "Use a shorter password.")
  .refine(
    (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v),
    "Include an uppercase letter, a lowercase letter, and a number.",
  );

export const signupSchema = z
  .object({
    email,
    firstName: personName("Enter your first name."),
    lastName: personName("Enter your last name."),
    password: newPassword,
    confirm: z.string().min(1, "Re-enter your password."),
  })
  .refine((v) => v.password === v.confirm, {
    message: "Passwords don’t match.",
    path: ["confirm"],
  });

export const forgotPasswordSchema = z.object({ email });

/**
 * Phone, on every form that collects one.
 *
 * PRESENT, AND THAT IS THE WHOLE RULE. This used to be paired with a
 * country-aware digit count (`linkPhoneToCountry`, reading libphonenumber's
 * length tables through `phoneIssue`); it was removed because the country it
 * checked against was the form's default far more often than the user's own,
 * so correct numbers were refused and wrong ones waved through. The backend's
 * `common.phone` — 7 to 15 digits — is now the only length rule, and the field
 * itself still accepts digits only.
 */
const phone = z.string().min(1, "Enter your phone number.");

/*
 * ZIP: digits, at most seven. Written once because the company form and the
 * profile form hold the same field under the same name, and the two drifting
 * apart is how one portal accepts what another refuses. The fields themselves
 * carry `numeric` and `maxLength`, so this catches what the keyboard cannot —
 * a value restored into the form, or a paste the browser lets through.
 */
const ZIP_MESSAGE = "A ZIP code is up to seven digits.";
const isZip = (v: string) => /^\d{1,7}$/.test(v);

/**
 * Onboarding step 1. Only phone and country are enterable — name, email and
 * job title arrive with the invite and are shown read-only, exactly as in 1.0.
 */
export const userInfoSchema = z.object({
  phone,
  // 1.0 asks for a country here and this port dropped it, because `PUT
  // /onboarding/profile` takes firstName, lastName, phone and jobTitle and
  // rejects anything else. It is back for the dialing code alone — it is not
  // sent anywhere, and no longer decides how many digits the number may have.
  // The address country is still the company form's job, one screen later.
  phoneCountry: z.string().min(1, "Select a country."),
  jobTitle: z.string().min(1, "Enter your job title."),
});

/**
 * Onboarding step 2.
 *
 * The company email must differ from the account email. 1.0 enforces this too
 * — but silently: the form simply refuses to advance with no message anywhere,
 * which is what made it look broken. Here it says so.
 */
export function companySchema(accountEmail: string) {
  return z.object({
    name: z.string().min(1, "Enter your company name."),
    type: z.string().min(1, "Select your company type."),
    /*
     * 1.0's EIN, under 1.0's name for it. REQUIRED, because the API requires
     * it: `enNumber` is in the onboarding validator's field list, so a submit
     * without one comes back 400 "Required fields are missing." — which is the
     * failure this form shipped with before anything asked for the number.
     *
     * Nine digits, which is what an EIN has.
     */
    enNumber: z
      .string()
      .min(1, "Enter your EIN.")
      .refine((v) => /^\d{9}$/.test(v), {
        message: "An EIN is nine digits.",
      }),
    addressLine1: z.string().min(1, "Enter your address."),
    city: z.string().min(1, "Enter your city."),
    zip: z.string().min(1, "Enter your ZIP code.").refine(isZip, {
      message: ZIP_MESSAGE,
    }),
    state: z.string().min(1, "Enter your state."),
    country: z.string().min(1, "Select your country."),
    email: email.refine(
      (v) => v.trim().toLowerCase() !== accountEmail.trim().toLowerCase(),
      { message: "Use a different address from your personal sign-in email." },
    ),
    phone: z.string().min(1, "Enter your company phone number."),
    employees: z
      .string()
      .min(1, "Enter your number of employees.")
      .refine((v) => Number(v) >= 0, { message: "Enter a valid number." }),
    revenue: z.string().min(1, "Select your revenue."),
  });
}

export type CompanyValues = z.infer<ReturnType<typeof companySchema>>;

/**
 * New project. The deadline must be strictly in the future — 1.0 disables
 * today as well as the past in its date picker, without ever saying why.
 */
export const newProjectSchema = z.object({
  name: z.string().min(1, "Enter a project name."),
  service: z.string().min(1, "Select a service."),
  deadline: z
    .string()
    .min(1, "Select a due date.")
    .refine((value) => value > new Date().toISOString().slice(0, 10), {
      message: "Pick a date after today.",
    }),
});

export type NewProjectValues = z.infer<typeof newProjectSchema>;

/**
 * The manager's version of the same form, plus the company.
 *
 * A customer opens a project inside one workspace and the URL already names it.
 * A manager holds several, so which account the project lands on is a decision
 * the form has to collect — and getting it wrong files a client's work under
 * somebody else's company.
 */
export const managerProjectSchema = newProjectSchema.extend({
  companyId: z.string().min(1, "Pick a company."),
});

export type ManagerProjectValues = z.infer<typeof managerProjectSchema>;

/**
 * Edit Project. No after-today rule on the deadline: an overdue project keeps
 * its date when only the name changes, and the picker's `min` stops a new one
 * being set in the past.
 */
export const editProjectSchema = z.object({
  name: z.string().trim().min(1, "Enter a project name."),
  deadline: z.string().min(1, "Select a due date."),
});

export type EditProjectValues = z.infer<typeof editProjectSchema>;

/**
 * Add Task, on the manager's project detail.
 *
 * All three fields are required in 1.0. No assignee — 1.0's modal has no such
 * field, so a task cannot be routed to anyone from here.
 */
export const newTaskSchema = z.object({
  name: z.string().min(1, "Enter a task name."),
  description: z.string().min(1, "Describe the task."),
  // Unlike a project deadline, a task may legitimately be due today.
  deadline: z.string().min(1, "Select a due date."),
  // Fixed on a project page, chosen on the specialist's, so it is always part
  // of the form rather than a second shape for the second caller.
  projectId: z.string().min(1, "Pick a project."),
});

export type NewTaskValues = z.infer<typeof newTaskSchema>;

/**
 * The accounting manager's note on a reviewed task: required to send it back
 * or reopen it, optional to approve it. 2,000 is the server's own cap.
 */
const reviewNote = z.string().trim().max(2000, "Use at most 2,000 characters.");

export const reviewNoteSchema = z.object({ note: reviewNote });

export const requiredReviewNoteSchema = z.object({
  note: reviewNote.min(1, "Add a note saying what needs to change."),
});

export type ReviewNoteValues = z.infer<typeof reviewNoteSchema>;

/**
 * Editing a task is the two text fields and nothing else — the deadline is
 * bounded by the project's and the project decides the assignee, so neither
 * belongs in a dialog whose job is fixing what a task says.
 */
/*
 * No schema for the specialist-assignment dialog. Which services it must fill
 * and who is eligible for each are the server's to state — see
 * `managerApi.staffing` — so there is no fixed shape here to validate.
 */

/**
 * Invite for a teammate on the customer side.
 *
 * `companyIds` is a LIST because one invitation can name several companies —
 * `POST /invitations/teammates` has always taken an array, and the form used to
 * hard-code the open workspace into it, so an owner holding three accounts had
 * to invite the same person three times. The floor of one is the server's own
 * rule ("Select at least one company."), stated here so the dialog says it
 * without a round trip.
 */
export const inviteTeammateSchema = z.object({
  email,
  firstName: personName("Enter a first name."),
  lastName: personName("Enter a last name."),
  jobTitle: z.string().min(1, "Enter a job title."),
  // 50 is the server's own ceiling (MAX_COMPANIES_PER_INVITATION), mirrored so
  // an over-long list is refused here rather than as an opaque 400.
  companyIds: z
    .array(z.string())
    .min(1, "Select at least one company.")
    .max(50, "Select at most 50 companies."),
});

export type InviteTeammateValues = z.infer<typeof inviteTeammateSchema>;

/** Profile: name and email are set at signup and shown read-only. */
export const profileSchema = z.object({
  phone,
  addressLine1: z.string(),
  city: z.string(),
  state: z.string(),
  // Optional here, unlike the company form — but still a ZIP code when given.
  zip: z.string().refine((v) => v === "" || isZip(v), { message: ZIP_MESSAGE }),
  country: z.string().min(1, "Select your country."),
});

export type ProfileValues = z.infer<typeof profileSchema>;

/**
 * The new password, at the end of a reset.
 *
 * Same eight-character floor and same confirmation as signup — a reset that
 * accepted a weaker password than the account was created with would be the way
 * around the rule rather than a recovery from it.
 */
export const newPasswordSchema = z
  .object({
    password: newPassword,
    confirm: z.string().min(1, "Re-enter your password."),
  })
  .refine((v) => v.password === v.confirm, {
    message: "Passwords don’t match.",
    path: ["confirm"],
  });

export type NewPasswordValues = z.infer<typeof newPasswordSchema>;

export const otpSchema = z.object({
  code: z
    .string()
    .min(1, "Enter the code from your email.")
    .regex(/^\d{6}$/, "The code is 6 digits."),
});

/**
 * Meetings (backend list #13). The view builds these from its own controls —
 * calendar days and time buttons are not inputs — and checks them on submit.
 */
const meetingTitle = z.string().trim().min(1, "Enter a title.").max(200, "Use at most 200 characters.");
const meetingDescription = z.string().trim().max(5000, "Use at most 5,000 characters.");

/** Every meeting is a Teams meeting the server creates (Siddharth, Nov 23): no link field. */
export const scheduleMeetingSchema = z.object({
  companyId: z.string().min(1, "Choose who the meeting is with."),
  participantEmail: z.string().trim().min(1, "Choose who the meeting is with."),
  title: meetingTitle,
  description: meetingDescription,
  durationMinutes: z.number().refine((n) => [15, 30, 45, 60].includes(n), "Choose a duration."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Choose a time."),
});

export const requestMeetingSchema = z.object({
  title: meetingTitle,
  description: meetingDescription,
  durationMinutes: z.number().refine((n) => n === 30 || n === 60, "Choose 30 or 60 minutes."),
  startAt: z.string().min(1, "Choose a time."),
});


/** The AI document finder (backend list #10). Both caps are the ones we asked for. */
export const assistantQuestionSchema = z
  .string()
  .trim()
  .min(1, "Describe the document you need.")
  .max(500, "Enter 500 characters or fewer.");

export const chatTitleSchema = z
  .string()
  .trim()
  .min(1, "Enter a name for this chat.")
  .max(80, "Enter 80 characters or fewer.");

export type UserInfoValues = z.infer<typeof userInfoSchema>;
export type LoginValues = z.infer<typeof loginSchema>;
export type SignupValues = z.infer<typeof signupSchema>;
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;
export type OtpValues = z.infer<typeof otpSchema>;
