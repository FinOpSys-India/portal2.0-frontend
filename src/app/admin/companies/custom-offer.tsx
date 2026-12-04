"use client";

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, DollarSign, Plus, Users } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { CopyText } from "@/components/admin/copy-text";
import {
  SearchSelectField,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import {
  adminApi,
  type CustomOffer as Offer,
  type OfferItem,
  type OfferService,
} from "@/lib/admin";
import type { PlanCatalog } from "@/lib/billing";
import { ApiError } from "@/lib/http";
import { formatMoney, payrollTotal } from "@/lib/plans";
import { longDate } from "@/lib/dates";
import { money } from "@/lib/portal";
import { cn } from "@/lib/utils";

/** Picked from the plan list when the agreed price is none of the catalog's. */
const CUSTOM = "custom";

/** "249" or "249.50": whole dollars, or dollars and cents. */
const DOLLARS = /^\d{1,6}(\.\d{1,2})?$/;

const COUNT = /^\d{1,4}$/;

const line = z.object({
  on: z.boolean(),
  plan: z.string(),
  amount: z.string(),
  employees: z.string(),
  contractors: z.string(),
});

type Line = z.infer<typeof line>;

const SERVICES: { key: OfferService; label: string }[] = [
  { key: "bookkeeping", label: "Bookkeeping" },
  { key: "payroll", label: "Payroll" },
  { key: "taxes", label: "Taxes" },
  { key: "accountsPayable", label: "Accounts Payable" },
  { key: "accountsReceivable", label: "Accounts Receivable" },
  { key: "analytics", label: "Analytics" },
];

const schema = z
  .object({
    companyId: z.string().min(1, "Select a company."),
    lines: z.object(
      Object.fromEntries(SERVICES.map(({ key }) => [key, line])) as Record<
        OfferService,
        typeof line
      >,
    ),
  })
  .superRefine(({ lines }, ctx) => {
    const on = SERVICES.filter(({ key }) => lines[key].on);
    if (on.length === 0) {
      ctx.addIssue({ code: "custom", path: ["lines"], message: "Select at least one service." });
    }
    for (const { key } of on) {
      const l = lines[key];
      if (key === "payroll") {
        for (const field of ["employees", "contractors"] as const) {
          if (!COUNT.test(l[field])) {
            ctx.addIssue({
              code: "custom",
              path: ["lines", key, field],
              message: "Enter a whole number of 0 or more.",
            });
          }
        }
        if (Number(l.employees) === 0 && Number(l.contractors) === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["lines", key, "employees"],
            message: "Enter at least one employee or contractor.",
          });
        }
        continue;
      }
      if (planned(key) && !l.plan) {
        ctx.addIssue({ code: "custom", path: ["lines", key, "plan"], message: "Select a plan." });
        continue;
      }
      if ((!planned(key) || l.plan === CUSTOM) && !(DOLLARS.test(l.amount) && Number(l.amount) > 0)) {
        ctx.addIssue({
          code: "custom",
          path: ["lines", key, "amount"],
          message: "Enter a dollar amount, such as 249.00 or 249.50.",
        });
      }
    }
  });

type Values = z.infer<typeof schema>;

/**
 * The message catalog's wording for the refusals `POST /custom-offers` can
 * name (customOfferService.js); anything else gets the fallback rather than
 * the server's own text.
 */
function offerFailure(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "SUBSCRIPTION_ALREADY_ACTIVE":
        return "This company already has an active subscription.";
      case "COMPANY_EMAIL_MISSING":
        return "Add a billing email address for this company before sending an offer.";
      case "PREVIOUS_OFFER_PAID":
        return "The company already paid for its previous offer.";
      case "PREVIOUS_OFFER_NOT_CLOSED":
        return "We couldn’t close the previous payment link. Try again.";
      case "AMOUNT_NOT_IN_STRIPE": {
        const service = SERVICES.find((s) => s.key === err.details?.service);
        if (service) return `Select an existing Stripe price for ${service.label}.`;
      }
    }
  }
  console.error(err);
  return "We couldn’t create the offer. Try again.";
}

/** The services sold as catalog plans, which get a plan list before an amount. */
function planned(key: OfferService): key is "bookkeeping" | "taxes" {
  return key === "bookkeeping" || key === "taxes";
}

const EMPTY: Line = {
  on: false,
  plan: "",
  amount: "",
  employees: "0",
  contractors: "0",
};

function blank(companyId = ""): Values {
  return {
    companyId,
    lines: Object.fromEntries(SERVICES.map(({ key }) => [key, EMPTY])) as Values["lines"],
  };
}


/**
 * Create Custom Offer (Nov 30).
 *
 * The customer asks for a custom plan from the plan step, the price is agreed
 * outside the portal, and the admin records it here: the company, then each
 * service with a catalog plan or any dollar amount, all billed monthly (Dec 1:
 * yearly comes later, if ever). For NEW companies only: the picker lists
 * companies with no subscription, and the button is gone from a subscribed
 * company's page. The backend emails the owner a link that leads to
 * checkout, and paying it activates the company.
 */
export function CustomOffer({
  companies,
  companyId,
  catalog,
  size = "default",
}: {
  /** Companies an offer can go to. One, pre-picked, on a company's own page. */
  companies: { id: string; name: string; owner: string }[];
  companyId?: string;
  catalog: PlanCatalog;
  size?: "default" | "sm";
}) {
  const [open, setOpen] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState<Offer | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: blank(companyId),
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const lines = useWatch({ control: form.control, name: "lines" });

  const plans = {
    bookkeeping: catalog.bookkeeping,
    taxes: catalog.taxes,
  };

  /**
   * A line's monthly price in cents, or null while incomplete.
   */
  function cents(key: OfferService, l: Line): number | null {
    if (key === "payroll") {
      return COUNT.test(l.employees) && COUNT.test(l.contractors)
        ? payrollTotal(Number(l.employees), Number(l.contractors), catalog.payroll)
        : null;
    }
    if (planned(key) && l.plan && l.plan !== CUSTOM) {
      const tier = plans[key].find((t) => t.optionId === l.plan);
      return tier ? tier.priceMinor : null;
    }
    return DOLLARS.test(l.amount) ? Math.round(Number(l.amount) * 100) : null;
  }

  let total = 0;
  for (const { key } of SERVICES) {
    if (lines[key].on) total += cents(key, lines[key]) ?? 0;
  }
  const picked = SERVICES.filter(({ key }) => lines[key].on);

  async function onSubmit(values: Values) {
    setFailure(null);
    const items = SERVICES.filter(({ key }) => values.lines[key].on).map(
      ({ key }): OfferItem => {
        const l = values.lines[key];
        if (key === "payroll") {
          return {
            service: key,
            employeeCount: Number(l.employees),
            contractorCount: Number(l.contractors),
          };
        }
        // A catalog plan goes as its own price, so the backend reuses it.
        const amount =
          planned(key) && l.plan !== CUSTOM ? String((cents(key, l) ?? 0) / 100) : l.amount;
        return { service: key, amount };
      },
    );
    try {
      setSent(await adminApi.createCustomOffer(values.companyId, items));
    } catch (err) {
      setFailure(offerFailure(err));
    }
  }

  function reset() {
    form.reset(blank(companyId));
    setFailure(null);
    setSent(null);
  }

  const noService = form.formState.errors.lines?.message;
  const company = sent
    ? companies.find((c) => c.id === form.getValues("companyId"))
    : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      {/* The trigger, so closing hands focus back to it. */}
      <DialogTrigger asChild>
        <Button size={size} variant={size === "sm" ? "outline" : "default"}>
          <Plus className="size-4" aria-hidden />
          Create custom offer
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {sent ? (sent.emailed ? "Custom offer sent" : "Custom offer created") : "Create a custom offer"}
          </DialogTitle>
        </DialogHeader>

        {sent ? (
          <Sent offer={sent} company={company?.name} onDone={() => setOpen(false)} />
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
              {companies.length === 0 ? (
                // The picker would only say "No matches." with no reason.
                <p role="status" className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
                  There are no eligible companies. You can create custom offers for
                  companies that haven’t subscribed yet.
                </p>
              ) : null}
              <SearchSelectField
                control={form.control}
                name="companyId"
                label="Company"
                icon={Building2}
                required
                placeholder="Select a company"
                searchPlaceholder="Search by company or client name"
                disabled={Boolean(companyId)}
                options={companies.map((c) => ({
                  value: c.id,
                  label: c.name,
                  detail: c.owner || undefined,
                }))}
              />

              <fieldset
                aria-invalid={noService ? true : undefined}
                aria-describedby={noService ? "offer-services-error" : undefined}
              >
                <legend className="mb-2 text-sm font-medium">
                  Services <span className="text-destructive">*</span>
                </legend>
                {noService ? (
                  <p id="offer-services-error" role="alert" className="mb-2 text-sm text-destructive">
                    {noService}
                  </p>
                ) : null}
                <div className="grid items-start gap-3 sm:grid-cols-2">
                  {SERVICES.map(({ key, label }) => {
                    const l = lines[key];
                    const price = l.on ? cents(key, l) : null;
                    return (
                      <div
                        key={key}
                        className={cn(
                          "rounded-xl border p-3 transition-colors",
                          l.on ? "border-primary/40 bg-primary/[0.03]" : "border-border",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <label className="flex flex-1 cursor-pointer items-center gap-3 text-sm font-medium">
                            <input
                              type="checkbox"
                              {...form.register(`lines.${key}.on`)}
                              className="size-4 accent-primary"
                            />
                            {label}
                          </label>
                        </div>

                        {l.on ? (
                          <div className="mt-3 space-y-3">
                            {key === "payroll" ? (
                              <div className="grid grid-cols-2 gap-3">
                                <TextField
                                  control={form.control}
                                  name={`lines.${key}.employees`}
                                  label="W-2 employees"
                                  icon={Users}
                                  required
                                  inputMode="numeric"
                                />
                                <TextField
                                  control={form.control}
                                  name={`lines.${key}.contractors`}
                                  label="1099 contractors"
                                  icon={Users}
                                  required
                                  inputMode="numeric"
                                />
                              </div>
                            ) : (
                              <>
                                {planned(key) ? (
                                  <SelectField
                                    control={form.control}
                                    name={`lines.${key}.plan`}
                                    label="Plan"
                                    required
                                    placeholder="Select a plan"
                                    options={[
                                      ...plans[key].map((t) => ({
                                        value: t.optionId,
                                        label: `${t.name}, ${formatMoney(t.priceMinor)} per month`,
                                      })),
                                      { value: CUSTOM, label: "Custom amount" },
                                    ]}
                                  />
                                ) : null}
                                {!planned(key) || l.plan === CUSTOM ? (
                                  <TextField
                                    control={form.control}
                                    name={`lines.${key}.amount`}
                                    label="Monthly amount"
                                    icon={DollarSign}
                                    required
                                    inputMode="decimal"
                                    placeholder="249.00"
                                  />
                                ) : null}
                              </>
                            )}
                            {price !== null ? (
                              <p className="text-right text-sm font-medium tabular-nums">
                                {formatMoney(price)}
                                <span className="font-normal text-muted-foreground">
                                  {" "}
                                  per month
                                </span>
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </fieldset>

              {picked.length > 0 ? (
                <p className="flex items-baseline justify-between border-t border-border pt-3 text-sm">
                  <span className="text-muted-foreground">Monthly total</span>
                  <span className="text-base font-semibold tabular-nums">{formatMoney(total)}</span>
                </p>
              ) : null}

              <FormAlert>{failure}</FormAlert>

              <SubmitButton pending={form.formState.isSubmitting}>Generate payment link</SubmitButton>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What went out: each line as priced, who was told, and the link to pass on. */
function Sent({
  offer,
  company,
  onDone,
}: {
  offer: Offer;
  company?: string;
  onDone: () => void;
}) {
  // A backend URL, but checked before it's shown as something to copy.
  const safe = /^https?:\/\//i.test(offer.link);
  return (
    <>
      <div className="space-y-3 rounded-xl border border-border bg-muted p-4 text-sm">
        {company ? <p className="font-medium">{company}</p> : null}
        <ul className="space-y-1.5">
          {offer.items.map((item, i) => (
            <li key={i} className="flex items-baseline justify-between gap-4">
              <span>{item.name}</span>
              <span className="shrink-0 tabular-nums">
                {/* Dollars as the backend sends them ("249.5"); shown with cents. */}
                {Number.isNaN(Number(item.amount))
                  ? item.amount
                  : money(Math.round(Number(item.amount) * 100), offer.currency)}
                <span className="text-muted-foreground"> per {item.interval}</span>
              </span>
            </li>
          ))}
        </ul>
        {offer.emailed ? (
          <p>
            Offer emailed to <span className="font-medium">{offer.emailedTo.join(", ")}</span>.
          </p>
        ) : (
          <p className="text-destructive">
            We created the offer but couldn’t send the email. Share the payment link below.
          </p>
        )}
        {offer.expiresAt ? (
          <p className="text-muted-foreground">This link expires on {longDate(offer.expiresAt)}.</p>
        ) : null}
      </div>

      {safe ? (
        <div className="space-y-1 text-sm">
          <p className="text-muted-foreground">Payment link</p>
          <p className="font-medium break-all">
            <CopyText value={offer.link} label="Copy payment link" />
          </p>
        </div>
      ) : null}

      <DialogFooter>
        <Button onClick={onDone}>Done</Button>
      </DialogFooter>
    </>
  );
}
