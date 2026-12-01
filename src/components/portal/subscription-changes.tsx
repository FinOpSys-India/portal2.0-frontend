"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreditCard, Users } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { SubmitButton, TextField } from "@/components/auth/fields";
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
  billingPortal,
  updatePayroll,
  type SubscriptionLine,
} from "@/lib/billing";
import { formatMoney } from "@/lib/plans";

const COUNT = /^\d{1,4}$/;
const COUNT_MESSAGE = "Enter a whole number, 0 or more.";

/**
 * Who pays, for the review step's wording: the customer on their own Billing
 * page, or the company an admin is acting for.
 */
type Payer = { you: true } | { you: false; company: string };

/**
 * Change a live subscription (Dec 1). Only payroll's head counts for now, with
 * a review step that says what changes and when it's billed. Adding a service
 * to an existing customer comes later, designed separately; a custom offer is
 * for new companies only.
 */
export function SubscriptionChanges({
  companyId,
  lines,
  renewsOn,
  payer,
}: {
  companyId: string;
  lines: SubscriptionLine[];
  /** M/D/YYYY, when the next invoice goes out. */
  renewsOn: string;
  payer: Payer;
}) {
  return lines.some((l) => l.service === "payroll") ? (
    <ChangePayroll companyId={companyId} lines={lines} renewsOn={renewsOn} payer={payer} />
  ) : null;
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
