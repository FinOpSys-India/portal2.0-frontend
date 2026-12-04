"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { AuthHeading, BackLink } from "@/components/auth/auth-shell";
import { SubmitButton } from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, landingPathFor } from "@/lib/api";
import { ApiError } from "@/lib/http";
import type { PlanCatalog } from "@/lib/billing";
import { formatMoney, payrollTotal } from "@/lib/plans";
import { cn } from "@/lib/utils";

type Selection = {
  bookkeeping: string | null;
  taxes: string | null;
  payroll: { employees: number; contractors: number } | null;
};

export function PlanPicker({
  accountEmail,
  companyId,
  catalog,
}: {
  accountEmail: string;
  companyId: string;
  /**
   * Priced by `GET /billing/plans`, fetched by the page above. Prices are not
   * imported here anymore: the option ids this form posts resolve to Stripe
   * prices server-side, and a screen that quotes its own numbers is a screen
   * that can disagree with the invoice.
   */
  catalog: PlanCatalog;
}) {
  const [selection, setSelection] = React.useState<Selection>({
    bookkeeping: null,
    taxes: null,
    payroll: null,
  });
  const [employees, setEmployees] = React.useState("0");
  const [contractors, setContractors] = React.useState("0");
  const [failure, setFailure] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  const bookkeeping = catalog.bookkeeping.find(
    (t) => t.id === selection.bookkeeping,
  );
  const taxes = catalog.taxes.find((t) => t.id === selection.taxes);
  const payrollPrice = selection.payroll
    ? payrollTotal(
        selection.payroll.employees,
        selection.payroll.contractors,
        catalog.payroll,
      )
    : 0;

  const total =
    (bookkeeping?.priceMinor ?? 0) + payrollPrice + (taxes?.priceMinor ?? 0);
  // Nothing selected. NOT "the total is zero": a catalog that priced everything
  // at nothing would otherwise disable the button on a valid selection.
  const empty = !bookkeeping && !taxes && !selection.payroll;

  // Live preview of what Add payroll would cost, before it is added.
  const previewPayroll = payrollTotal(
    Number(employees) || 0,
    Number(contractors) || 0,
    catalog.payroll,
  );

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (empty) return;

    setFailure(null);
    setPending(true);
    try {
      // Option IDS, not prices and not tier ids: the server resolves each one
      // to a plan code and then to a Stripe price, so a client that could name
      // a price could name its own.
      const { checkoutUrl } = await api.createCheckout({
        companyId: Number(companyId),
        bookkeepingOptionId: bookkeeping?.optionId ?? null,
        taxOptionId: taxes?.optionId ?? null,
        payroll: selection.payroll
          ? {
              employeeCount: selection.payroll.employees,
              contractorCount: selection.payroll.contractors,
            }
          : null,
      });
      // Payment is hosted by Stripe; the app hands off here.
      window.location.assign(checkoutUrl);
    } catch (err) {
      /*
       * 409 SUBSCRIPTION_ALREADY_ACTIVE means this screen is open on a company
       * that is already paid for — a stale link, or the back button after
       * checkout. There is nothing to buy and nothing the user can do about the
       * message, so it is not shown: ask where this session belongs now and go
       * there. That is the next unpaid company if one is left and the portal if
       * none is, which is the answer this screen was reached instead of.
       */
      if (err instanceof ApiError && err.code === "SUBSCRIPTION_ALREADY_ACTIVE") {
        const user = await api.me();
        window.location.assign(await landingPathFor({ user, role: user.role }));
        return;
      }

      console.error(err);
      // 503 STRIPE_NOT_CONFIGURED: billing is switched off on the server, so
      // trying again now will not help.
      setFailure(
        err instanceof ApiError && err.code === "STRIPE_NOT_CONFIGURED"
          ? "Payment is temporarily unavailable. Try again later."
          : "We couldn’t start checkout. Try again.",
      );
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-8">
      {/* Carries the company, so the step it returns to EDITS this one rather
          than opening a blank form that would create a second. */}
      <div className="mb-6">
        <BackLink
          href={`/on_boarding_form_part_1?email=${encodeURIComponent(accountEmail)}&compID=${encodeURIComponent(companyId)}`}
        >
          Back
        </BackLink>
      </div>

      <AuthHeading title="Your plan">
        Choose the services you need. You can change them later.
      </AuthHeading>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-8">
          <Section
            title="Bookkeeping"
            description="Priced on how many transactions you run each month."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {catalog.bookkeeping.map((tier) => (
                <OptionCard
                  key={tier.id}
                  selected={selection.bookkeeping === tier.id}
                  title={tier.name}
                  detail={tier.detail}
                  price={`${formatMoney(tier.priceMinor, catalog.currency)}/mo`}
                  onSelect={() =>
                    setSelection((s) => ({
                      ...s,
                      bookkeeping: s.bookkeeping === tier.id ? null : tier.id,
                    }))
                  }
                />
              ))}
            </div>
          </Section>

          <Section
            title="Payroll"
            description={`${formatMoney(catalog.payroll.baseMinor, catalog.currency)}/mo base, plus ${formatMoney(catalog.payroll.perEmployeeMinor, catalog.currency)} per W-2 employee and ${formatMoney(catalog.payroll.perContractorMinor, catalog.currency)} per 1099 contractor.`}
          >
            <div className="rounded-xl border border-border p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid grid-cols-1 gap-2">
                  <Label htmlFor="employees">W-2 employees</Label>
                  <Input
                    id="employees"
                    inputMode="numeric"
                    value={employees}
                    onChange={(e) =>
                      setEmployees(e.target.value.replace(/\D/g, ""))
                    }
                    className="h-11 rounded-lg border-input bg-card px-3.5 text-sm shadow-none hover:border-primary/35 focus-visible:border-primary focus-visible:ring-0"
                  />
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <Label htmlFor="contractors">1099 contractors</Label>
                  <Input
                    id="contractors"
                    inputMode="numeric"
                    value={contractors}
                    onChange={(e) =>
                      setContractors(e.target.value.replace(/\D/g, ""))
                    }
                    className="h-11 rounded-lg border-input bg-card px-3.5 text-sm shadow-none hover:border-primary/35 focus-visible:border-primary focus-visible:ring-0"
                  />
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-4 border-t border-border pt-4">
                <p className="text-sm text-muted-foreground">
                  {formatMoney(previewPayroll, catalog.currency)}
                  <span className="text-muted-foreground">/mo</span>
                </p>

                <button
                  type="button"
                  onClick={() =>
                    setSelection((s) => ({
                      ...s,
                      payroll: s.payroll
                        ? null
                        : {
                            employees: Number(employees) || 0,
                            contractors: Number(contractors) || 0,
                          },
                    }))
                  }
                  className={cn(
                    "h-9 rounded-full border px-4 text-sm font-medium transition-colors duration-150",
                    // Brand-filled while it is an offer, tinted once taken: the
                    // two tiers this section has to say apart are "add this" and
                    // "added", and the gray outline read as neither.
                    selection.payroll
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
                  )}
                >
                  {selection.payroll ? "Added" : "Add payroll"}
                </button>
              </div>
            </div>
          </Section>

          <Section
            title="Tax"
            description="Federal plus one state is included in every tier."
          >
            <div className="grid gap-3 sm:grid-cols-3">
              {catalog.taxes.map((tier) => (
                <OptionCard
                  key={tier.id}
                  selected={selection.taxes === tier.id}
                  title={tier.name}
                  detail={
                    tier.additionalStateMinor
                      ? `Additional state ${formatMoney(tier.additionalStateMinor, catalog.currency)}`
                      : ""
                  }
                  price={`${formatMoney(tier.priceMinor, catalog.currency)}/mo`}
                  onSelect={() =>
                    setSelection((s) => ({
                      ...s,
                      taxes: s.taxes === tier.id ? null : tier.id,
                    }))
                  }
                />
              ))}
            </div>
            {/* 1.0 has the same gap: the company form offers a $10M+ band with
                no tax tier to match. Said out loud rather than hidden — and it
                files the same sales request the sidebar card does, rather than
                opening a mail client and hoping someone reads it. */}
            <TalkToUs companyId={companyId} />
          </Section>
        </div>

        <aside className="lg:sticky lg:top-8">
          <div className="rounded-xl border border-border p-5">
            <h2 className="text-sm font-semibold">Order summary</h2>

            {empty ? (
              <p className="mt-4 text-sm text-muted-foreground">
                Select a service to see your monthly total.
              </p>
            ) : (
              <dl className="mt-4 space-y-3 text-sm">
                {bookkeeping ? (
                  <SummaryRow
                    label="Bookkeeping"
                    detail={bookkeeping.name}
                    amount={bookkeeping.priceMinor}
                    currency={catalog.currency}
                  />
                ) : null}
                {selection.payroll ? (
                  <SummaryRow
                    label="Payroll"
                    detail={`${selection.payroll.employees} W-2 · ${selection.payroll.contractors} contractor${selection.payroll.contractors === 1 ? "" : "s"}`}
                    amount={payrollPrice}
                    currency={catalog.currency}
                  />
                ) : null}
                {taxes ? (
                  <SummaryRow
                    label="Tax"
                    detail={taxes.name}
                    amount={taxes.priceMinor}
                    currency={catalog.currency}
                  />
                ) : null}
              </dl>
            )}

            <div className="mt-5 flex items-baseline justify-between border-t border-border pt-4">
              <span className="text-sm font-medium">Monthly total</span>
              <span className="text-xl font-bold tabular-nums">
                {formatMoney(total, catalog.currency)}
                <span className="text-sm font-normal text-muted-foreground">
                  /mo
                </span>
              </span>
            </div>

            <FormAlert>{failure}</FormAlert>

            <div className="mt-4">
              <SubmitButton pending={pending} disabled={empty}>
                Get started
              </SubmitButton>
            </div>

            <p className="mt-3 text-xs text-muted-foreground">
              You’ll confirm your payment on the next screen.
            </p>
          </div>

          <CustomPlanCard companyId={companyId} />
        </aside>
      </div>
    </form>
  );
}

/**
 * The custom-plan request, shared by the two places that file one: the sidebar
 * card and the "Ask about custom pricing." link under the tax tiers.
 *
 * One request, one confirmation, one failure — a screen where the same ask has
 * two behaviors depending on which sentence it was asked from is a screen
 * nobody can support. Each trigger holds its own instance, so the dialog opens
 * over the button that was pressed and no state has to be threaded between them.
 */
function useCustomPlanRequest(companyId: string) {
  const [open, setOpen] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function send() {
    setFailure(null);
    setPending(true);
    try {
      await api.requestCustomPlan(Number(companyId));
      setOpen(true);
    } catch (err) {
      console.error(err);
      setFailure("We couldn’t send your custom plan request. Try again.");
    } finally {
      setPending(false);
    }
  }

  return { open, setOpen, failure, pending, send };
}

/** The success state. Controlled — there is no trigger, the POST opens it. */
function CustomPlanDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Custom plan request sent</DialogTitle>
          <DialogDescription>
            We received your request. The FinOpSys team will contact you to
            discuss your custom plan.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <DialogClose asChild>
            <Button>Back to plans</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The custom-plan escape hatch, carried over from 1.0.
 *
 * 1.0's own "Connect with us" only opened a confirmation — there was no
 * endpoint behind it. There is one now: `POST /billing/custom-plan-request`
 * files the company with sales, and the dialog is its success state rather
 * than the whole feature. Nothing is priced and nothing is selected here, so
 * the company id is the entire request.
 */
function CustomPlanCard({ companyId }: { companyId: string }) {
  const { open, setOpen, failure, pending, send } =
    useCustomPlanRequest(companyId);

  return (
    <div className="mt-4 rounded-xl border border-border p-5">
      <h2 className="text-sm font-semibold">Custom plan</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Tell us which services you need, and we’ll discuss options and pricing
        for your business.
      </p>

      <FormAlert>{failure}</FormAlert>

      {/* type="button" is not decoration: this card sits inside the checkout
          <form>, and a default-type button here submits it. Radix's
          DialogTrigger used to set it; the dialog is opened from code now. */}
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="mt-4 w-full"
        onClick={send}
        disabled={pending}
      >
        {pending ? "Sending…" : "Request a custom plan"}
      </Button>

      <CustomPlanDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

/**
 * The same request, offered where the gap is felt: a company over $10M has no
 * tax tier to pick. Rendered as the text link it has always been rather than a
 * second button — it is an aside inside a sentence, not a call to action.
 */
function TalkToUs({ companyId }: { companyId: string }) {
  const { open, setOpen, failure, pending, send } =
    useCustomPlanRequest(companyId);

  return (
    <>
      <p className="mt-3 text-sm text-muted-foreground">
        More than $10 million in annual revenue?{" "}
        <button
          type="button"
          onClick={send}
          disabled={pending}
          className="rounded-xs font-medium text-primary underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:opacity-60"
        >
          {pending ? "Sending…" : "Ask about custom pricing."}
        </button>
      </p>

      {/* Inline rather than in the sidebar's alert: the person who pressed this
          is reading this paragraph, and a failure they cannot see is a request
          they will think they made. */}
      {failure ? (
        <p className="mt-1 text-sm text-destructive">{failure}</p>
      ) : null}

      <CustomPlanDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">{description}</p>
      {children}
    </section>
  );
}

/**
 * Selectable tier. A button rather than a radio because every group here is
 * optional and re-clicking clears it — a radio group cannot be un-picked.
 */
function OptionCard({
  selected,
  title,
  detail,
  price,
  onSelect,
}: {
  selected: boolean;
  title: string;
  detail: string;
  price: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "relative rounded-xl border p-4 text-left transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
        "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30",
        selected
          ? "border-primary bg-primary/5"
          : "border-border hover:border-primary/35 hover:bg-accent",
      )}
    >
      {selected ? (
        <span className="absolute top-3 right-3 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Check className="size-3" aria-hidden />
        </span>
      ) : null}
      <span className="block pr-6 text-sm font-semibold">{title}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground">
        {detail}
      </span>
      <span className="mt-3 block text-lg font-bold tabular-nums">{price}</span>
    </button>
  );
}

function SummaryRow({
  label,
  detail,
  amount,
  currency,
}: {
  label: string;
  detail: string;
  /** Minor units, as everything priced by the catalog is. */
  amount: number;
  currency: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </dt>
      <dd className="font-medium tabular-nums">{formatMoney(amount, currency)}</dd>
    </div>
  );
}
