"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreditCard, Plus, Users } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { SelectField, SubmitButton, TextField } from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import {
  addServices,
  billingPortal,
  updatePayroll,
  type PlanCatalog,
  type SubscriptionLine,
} from "@/lib/billing";
import { formatMoney } from "@/lib/plans";

type Service = "bookkeeping" | "taxes" | "payroll";

const NAMES: Record<Service, string> = { bookkeeping: "Bookkeeping", taxes: "Tax", payroll: "Payroll" };

const COUNT = /^\d{1,4}$/;
const COUNT_MESSAGE = "Enter a whole number, 0 or more.";

/**
 * Who pays, for the review step's wording: the customer on their own Billing
 * page, or the company an admin is acting for.
 */
type Payer = { you: true } | { you: false; company: string };

/**
 * Change a live subscription the ways the API allows (Dec 1): add a catalog
 * service it doesn't have, or move payroll's head counts. Both go through a
 * review step that says what changes and when it's billed, since either one
 * changes what the customer is charged.
 *
 * Not offered, because the API has no route for them (backend list #21):
 * another tier of a service already on the plan, removing one service, and
 * custom prices. AR, AP and Analytics are sold by custom offer only.
 */
export function SubscriptionChanges({
  companyId,
  lines,
  catalog,
  renewsOn,
  payer,
}: {
  companyId: string;
  lines: SubscriptionLine[];
  catalog: PlanCatalog;
  /** M/D/YYYY, when the next invoice goes out. */
  renewsOn: string;
  payer: Payer;
}) {
  const has = new Set(lines.map((l) => l.service));
  const missing = (["bookkeeping", "taxes", "payroll"] as const).filter((s) => !has.has(s));
  return (
    <div className="flex flex-wrap gap-2">
      {missing.length ? (
        <AddService
          companyId={companyId}
          missing={missing}
          catalog={catalog}
          renewsOn={renewsOn}
          payer={payer}
        />
      ) : null}
      {has.has("payroll") ? (
        <ChangePayroll companyId={companyId} lines={lines} renewsOn={renewsOn} payer={payer} />
      ) : null}
    </div>
  );
}

/**
 * Payment Settings (Dec 1): Stripe's own page, where the owner updates the card
 * and sees or pays invoices. Owner-facing only: an admin opening it would be
 * changing the customer's card.
 */
export function PaymentSettings({ companyId }: { companyId: string }) {
  const [busy, setBusy] = React.useState(false);

  async function open() {
    setBusy(true);
    try {
      window.location.assign(await billingPortal(companyId));
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't open the billing page. Try again.");
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={open}>
      {busy ? <Spinner className="size-4" /> : <CreditCard aria-hidden />}
      Payment Settings
    </Button>
  );
}

/** "your next invoice" or "Acme's next invoice". */
function whose(payer: Payer) {
  return payer.you ? "your" : `${payer.company}’s`;
}

/* ------------------------------------------------------------ add service -- */

const addSchema = z
  .object({
    service: z.string().min(1, "Select a service."),
    plan: z.string(),
    employees: z.string(),
    contractors: z.string(),
  })
  .superRefine((v, ctx) => {
    if ((v.service === "bookkeeping" || v.service === "taxes") && !v.plan) {
      ctx.addIssue({ code: "custom", path: ["plan"], message: "Select a plan." });
    }
    if (v.service === "payroll") {
      for (const field of ["employees", "contractors"] as const) {
        if (!COUNT.test(v[field])) ctx.addIssue({ code: "custom", path: [field], message: COUNT_MESSAGE });
      }
      if (Number(v.employees) === 0 && Number(v.contractors) === 0) {
        ctx.addIssue({ code: "custom", path: ["employees"], message: "Enter at least one employee or contractor." });
      }
    }
  });

type AddValues = z.infer<typeof addSchema>;

function AddService({
  companyId,
  missing,
  catalog,
  renewsOn,
  payer,
}: {
  companyId: string;
  missing: Service[];
  catalog: PlanCatalog;
  renewsOn: string;
  payer: Payer;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [review, setReview] = React.useState<AddValues | null>(null);
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const blank: AddValues = {
    service: missing.length === 1 ? missing[0] : "",
    plan: "",
    employees: "",
    contractors: "0",
  };
  const form = useForm<AddValues>({ resolver: zodResolver(addSchema), defaultValues: blank });
  const watched = useWatch({ control: form.control }) as AddValues;
  const service = watched.service as Service | "";

  const tiers = service === "bookkeeping" ? catalog.bookkeeping : service === "taxes" ? catalog.taxes : [];

  /** What one month of the chosen service costs, or null until it's priced. */
  function price(v: AddValues): number | null {
    if (v.service === "payroll") {
      if (!COUNT.test(v.employees) || !COUNT.test(v.contractors)) return null;
      const p = catalog.payroll;
      return p.baseMinor + Number(v.employees) * p.perEmployeeMinor + Number(v.contractors) * p.perContractorMinor;
    }
    const list = v.service === "bookkeeping" ? catalog.bookkeeping : catalog.taxes;
    return list.find((t) => t.optionId === v.plan)?.priceMinor ?? null;
  }

  function planName(v: AddValues) {
    if (v.service === "payroll") return `${v.employees} W-2 employees, ${v.contractors} 1099 contractors`;
    const list = v.service === "bookkeeping" ? catalog.bookkeeping : catalog.taxes;
    return list.find((t) => t.optionId === v.plan)?.name ?? "";
  }

  async function confirm() {
    if (!review) return;
    setPending(true);
    setFailure(null);
    try {
      await addServices(companyId, {
        bookkeepingOptionId: review.service === "bookkeeping" ? review.plan : null,
        taxOptionId: review.service === "taxes" ? review.plan : null,
        payroll:
          review.service === "payroll"
            ? { employeeCount: Number(review.employees), contractorCount: Number(review.contractors) }
            : null,
      });
      toast.success(`${NAMES[review.service as Service]} added.`);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setFailure(err instanceof Error && err.message ? err.message : "Couldn't add the service. Try again.");
    }
    setPending(false);
  }

  const total = service ? price(watched) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          form.reset(blank);
          setReview(null);
          setFailure(null);
        }
      }}
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden />
        Add Service
      </Button>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{review ? "Review the Change" : "Add Service"}</DialogTitle>
          {review ? null : (
            <DialogDescription>
              Added to the current subscription, on the same renewal date.
            </DialogDescription>
          )}
        </DialogHeader>

        {review ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">
              <p className="font-medium">
                {/* Tax's tiers already say "Tax - …"; don't say it twice. */}
                {planName(review).startsWith(NAMES[review.service as Service])
                  ? planName(review)
                  : `${NAMES[review.service as Service]} · ${planName(review)}`}
              </p>
              <p className="mt-1 tabular-nums">
                {formatMoney(price(review) ?? 0, catalog.currency)} per month
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              The rest of this billing period is prorated and added to {whose(payer)} next
              invoice on {renewsOn}. After that, the new total renews every month.
            </p>
            <FormAlert>{failure}</FormAlert>
            <DialogFooter className="sm:grid sm:grid-cols-2">
              <Button variant="outline" autoFocus disabled={pending} onClick={() => setReview(null)}>
                Back
              </Button>
              <SubmitButton type="button" pending={pending} onClick={confirm} className="h-9 w-auto">
                Add {NAMES[review.service as Service]}
              </SubmitButton>
            </DialogFooter>
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit((v) => setReview(v))} noValidate className="space-y-4">
              {missing.length > 1 ? (
                <SelectField
                  control={form.control}
                  name="service"
                  label="Service"
                  required
                  placeholder="Select a service"
                  options={missing.map((s) => ({ value: s, label: NAMES[s] }))}
                />
              ) : (
                <p className="text-sm">
                  <span className="text-muted-foreground">Service:</span>{" "}
                  <span className="font-medium">{NAMES[missing[0]]}</span>
                </p>
              )}
              {service === "payroll" ? (
                <div className="grid grid-cols-2 gap-3">
                  <TextField
                    control={form.control}
                    name="employees"
                    label="W-2 Employees"
                    icon={Users}
                    required
                    inputMode="numeric"
                  />
                  <TextField
                    control={form.control}
                    name="contractors"
                    label="1099 Contractors"
                    icon={Users}
                    required
                    inputMode="numeric"
                  />
                </div>
              ) : tiers.length ? (
                <SelectField
                  control={form.control}
                  name="plan"
                  label="Plan"
                  required
                  placeholder="Select a plan"
                  options={tiers.map((t) => ({
                    value: t.optionId,
                    label: `${t.name} · ${formatMoney(t.priceMinor, catalog.currency)}`,
                  }))}
                />
              ) : null}
              {service && total !== null ? (
                <p className="text-right text-sm tabular-nums">
                  <span className="font-semibold">{formatMoney(total, catalog.currency)}</span>{" "}
                  <span className="text-muted-foreground">per month</span>
                </p>
              ) : null}
              <SubmitButton className="h-10">Review</SubmitButton>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------------------------------- change payroll -- */

const payrollSchema = z
  .object({ employees: z.string(), contractors: z.string() })
  .superRefine((v, ctx) => {
    for (const field of ["employees", "contractors"] as const) {
      if (!COUNT.test(v[field])) ctx.addIssue({ code: "custom", path: [field], message: COUNT_MESSAGE });
    }
    if (Number(v.employees) === 0 && Number(v.contractors) === 0) {
      ctx.addIssue({ code: "custom", path: ["employees"], message: "Enter at least one employee or contractor." });
    }
  });

type PayrollValues = z.infer<typeof payrollSchema>;

function ChangePayroll({
  companyId,
  lines,
  renewsOn,
  payer,
}: {
  companyId: string;
  lines: SubscriptionLine[];
  renewsOn: string;
  payer: Payer;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [review, setReview] = React.useState<PayrollValues | null>(null);
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);

  // Priced at what the company bought payroll at, not today's list price: the
  // API moves the quantities and keeps the captured prices.
  const line = (component: string) =>
    lines.find((l) => l.service === "payroll" && l.component === component);
  const base = line("base")?.totalAmountMinor ?? 0;
  const perEmployee = line("employees")?.unitAmountMinor ?? 0;
  const perContractor = line("contractors")?.unitAmountMinor ?? 0;
  const currency = lines[0]?.currency ?? "USD";
  const now = {
    employees: String(line("employees")?.quantity ?? 0),
    contractors: String(line("contractors")?.quantity ?? 0),
  };
  const monthly = (v: PayrollValues) =>
    base + Number(v.employees) * perEmployee + Number(v.contractors) * perContractor;

  const form = useForm<PayrollValues>({ resolver: zodResolver(payrollSchema), defaultValues: now });

  function toReview(v: PayrollValues) {
    if (Number(v.employees) === Number(now.employees) && Number(v.contractors) === Number(now.contractors)) {
      form.setError("employees", { message: "Change at least one count." }, { shouldFocus: true });
      return;
    }
    setReview(v);
  }

  async function confirm() {
    if (!review) return;
    setPending(true);
    setFailure(null);
    try {
      await updatePayroll(companyId, Number(review.employees), Number(review.contractors));
      toast.success("Payroll updated.");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setFailure(err instanceof Error && err.message ? err.message : "Couldn't update payroll. Try again.");
    }
    setPending(false);
  }

  const watched = useWatch({ control: form.control }) as PayrollValues;
  const valid = COUNT.test(watched.employees) && COUNT.test(watched.contractors);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (!next) {
          form.reset(now);
          setReview(null);
          setFailure(null);
        }
      }}
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Users aria-hidden />
        Change Payroll
      </Button>
      <DialogContent className="sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{review ? "Review the Change" : "Change Payroll"}</DialogTitle>
          {review ? null : (
            <DialogDescription>
              Currently {now.employees} W-2 employees and {now.contractors} 1099 contractors.
            </DialogDescription>
          )}
        </DialogHeader>

        {review ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted px-4 py-3 text-sm">
              <p className="font-medium">
                {review.employees} W-2 employees, {review.contractors} 1099 contractors
              </p>
              <p className="mt-1 tabular-nums">
                Payroll goes from {formatMoney(monthly(now), currency)} to{" "}
                {formatMoney(monthly(review), currency)} per month
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              The difference for the rest of this billing period is prorated on {whose(payer)} next
              invoice on {renewsOn}.
            </p>
            <FormAlert>{failure}</FormAlert>
            <DialogFooter className="sm:grid sm:grid-cols-2">
              <Button variant="outline" autoFocus disabled={pending} onClick={() => setReview(null)}>
                Back
              </Button>
              <SubmitButton type="button" pending={pending} onClick={confirm} className="h-9 w-auto">
                Update Payroll
              </SubmitButton>
            </DialogFooter>
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(toReview)} noValidate className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  control={form.control}
                  name="employees"
                  label="W-2 Employees"
                  icon={Users}
                  required
                  inputMode="numeric"
                />
                <TextField
                  control={form.control}
                  name="contractors"
                  label="1099 Contractors"
                  icon={Users}
                  required
                  inputMode="numeric"
                />
              </div>
              {valid ? (
                <p className="text-right text-sm tabular-nums">
                  <span className="font-semibold">{formatMoney(monthly(watched), currency)}</span>{" "}
                  <span className="text-muted-foreground">per month</span>
                </p>
              ) : null}
              <SubmitButton className="h-10">Review</SubmitButton>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
