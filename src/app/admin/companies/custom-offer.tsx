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
import { formatMoney, payrollTotal } from "@/lib/plans";
import { usDate } from "@/lib/portal";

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
    interval: z.enum(["month", "year"]),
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
              message: "Enter a whole number, 0 or more.",
            });
          }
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
          message: "Enter an amount in dollars, like 249 or 249.50.",
        });
      }
    }
  });

type Values = z.infer<typeof schema>;

/** The services sold as catalog plans, which get a plan list before an amount. */
function planned(key: OfferService): key is "bookkeeping" | "taxes" {
  return key === "bookkeeping" || key === "taxes";
}

const EMPTY: Line = { on: false, plan: "", amount: "", employees: "0", contractors: "0" };

function blank(companyId = ""): Values {
  return {
    companyId,
    interval: "month",
    lines: Object.fromEntries(SERVICES.map(({ key }) => [key, EMPTY])) as Values["lines"],
  };
}

/**
 * Create Custom Offer (Nov 30).
 *
 * The customer asks for a custom plan from the plan step, the price is agreed
 * outside the portal, and the admin records it here: the company, then each
 * service with a catalog plan or any dollar amount. The backend emails the
 * owner a link that leads to checkout, and paying it activates the company.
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
  const interval = useWatch({ control: form.control, name: "interval" });
  // Catalog prices are monthly. A yearly offer quotes them twelve times over;
  // any discount agreed for paying yearly goes in as a custom amount.
  const months = interval === "year" ? 12 : 1;
  const per = interval === "year" ? "Year" : "Month";

  const plans = {
    bookkeeping: catalog.bookkeeping,
    taxes: catalog.taxes,
  };

  /** A line's price in cents, or null while it's incomplete. */
  function cents(key: OfferService, l: Line): number | null {
    if (key === "payroll") {
      return COUNT.test(l.employees) && COUNT.test(l.contractors)
        ? payrollTotal(Number(l.employees), Number(l.contractors), catalog.payroll) * months
        : null;
    }
    if (planned(key) && l.plan && l.plan !== CUSTOM) {
      const tier = plans[key].find((t) => t.optionId === l.plan);
      return tier ? tier.priceMinor * months : null;
    }
    return DOLLARS.test(l.amount) ? Math.round(Number(l.amount) * 100) : null;
  }

  const total = SERVICES.filter(({ key }) => lines[key].on).reduce(
    (sum, { key }) => sum + (cents(key, lines[key]) ?? 0),
    0,
  );

  async function onSubmit(values: Values) {
    setFailure(null);
    const items: OfferItem[] = SERVICES.filter(({ key }) => values.lines[key].on).map(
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
          planned(key) && l.plan !== CUSTOM
            ? String((cents(key, l) ?? 0) / 100)
            : l.amount;
        return { service: key, amount };
      },
    );
    try {
      setSent(await adminApi.createCustomOffer(values.companyId, values.interval, items));
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Couldn't create the offer. Try again.");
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
          Create Custom Offer
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{sent ? "Custom Offer Sent" : "Create Custom Offer"}</DialogTitle>
        </DialogHeader>

        {sent ? (
          <Sent offer={sent} company={company?.name} onDone={() => setOpen(false)} />
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
              <SearchSelectField
                control={form.control}
                name="companyId"
                label="Company"
                icon={Building2}
                required
                placeholder="Select a company"
                searchPlaceholder="Search by company or customer name"
                disabled={Boolean(companyId)}
                options={companies.map((c) => ({
                  value: c.id,
                  label: c.name,
                  detail: c.owner || undefined,
                }))}
              />

              <fieldset>
                <legend className="mb-2 text-sm font-medium">Billing</legend>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                  {(["month", "year"] as const).map((value) => (
                    <label
                      key={value}
                      className="flex h-9 cursor-pointer items-center justify-center rounded-md text-sm font-medium text-muted-foreground transition-colors has-checked:bg-card has-checked:text-foreground has-checked:shadow-xs has-focus-visible:ring-2 has-focus-visible:ring-ring"
                    >
                      <input
                        type="radio"
                        value={value}
                        {...form.register("interval")}
                        className="sr-only"
                      />
                      {value === "month" ? "Monthly" : "Yearly"}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset
                className="space-y-2"
                aria-invalid={noService ? true : undefined}
                aria-describedby={noService ? "offer-services-error" : undefined}
              >
                <legend className="mb-2 text-sm font-medium">
                  Services <span className="text-destructive">*</span>
                </legend>
                {noService ? (
                  <p id="offer-services-error" role="alert" className="text-sm text-destructive">
                    {noService}
                  </p>
                ) : null}
                {SERVICES.map(({ key, label }) => {
                  const l = lines[key];
                  const price = l.on ? cents(key, l) : null;
                  return (
                    <div key={key} className="rounded-xl border border-border p-3">
                      <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
                        <input
                          type="checkbox"
                          {...form.register(`lines.${key}.on`)}
                          className="size-4 accent-primary"
                        />
                        <span className="flex-1">{label}</span>
                        {price !== null ? (
                          <span className="tabular-nums text-muted-foreground">
                            {formatMoney(price)}
                          </span>
                        ) : null}
                      </label>

                      {l.on ? (
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {key === "payroll" ? (
                            <>
                              <TextField
                                control={form.control}
                                name={`lines.${key}.employees`}
                                label="W-2 Employees"
                                icon={Users}
                                required
                                inputMode="numeric"
                              />
                              <TextField
                                control={form.control}
                                name={`lines.${key}.contractors`}
                                label="1099 Contractors"
                                icon={Users}
                                required
                                inputMode="numeric"
                              />
                            </>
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
                                      label: `${t.name} · ${formatMoney(t.priceMinor * months)}`,
                                    })),
                                    { value: CUSTOM, label: "Custom amount" },
                                  ]}
                                />
                              ) : null}
                              {!planned(key) || l.plan === CUSTOM ? (
                                <TextField
                                  control={form.control}
                                  name={`lines.${key}.amount`}
                                  label={`Amount per ${per}`}
                                  icon={DollarSign}
                                  required
                                  inputMode="decimal"
                                  placeholder="249"
                                />
                              ) : null}
                            </>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </fieldset>

              <p className="flex items-baseline justify-between border-t border-border pt-3 text-sm">
                <span className="text-muted-foreground">
                  {interval === "year" ? "Yearly" : "Monthly"} total
                </span>
                <span className="text-base font-semibold tabular-nums">{formatMoney(total)}</span>
              </p>

              <FormAlert>{failure}</FormAlert>

              <SubmitButton pending={form.formState.isSubmitting}>Generate Link</SubmitButton>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What went out: the total, who was told, and the link to pass on by hand. */
function Sent({
  offer,
  company,
  onDone,
}: {
  offer: Offer;
  company?: string;
  onDone: () => void;
}) {
  // A backend URL, but checked before it's shown as something to open.
  const safe = /^https?:\/\//i.test(offer.link);
  return (
    <>
      <div className="space-y-3 rounded-xl border border-border bg-muted p-4 text-sm">
        <p className="flex items-baseline justify-between">
          <span className="text-muted-foreground">{company ?? "Total"}</span>
          <span className="text-base font-semibold tabular-nums">
            ${offer.total} {offer.currency}/{offer.interval}
          </span>
        </p>
        {offer.emailed ? (
          <p>
            Emailed to <span className="font-medium">{offer.emailedTo.join(", ")}</span>.
          </p>
        ) : (
          <p className="text-destructive">
            The offer was created, but the email couldn’t be sent. Share the link below.
          </p>
        )}
        {offer.expiresAt ? (
          <p className="text-muted-foreground">Link expires {usDate(offer.expiresAt)}.</p>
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
