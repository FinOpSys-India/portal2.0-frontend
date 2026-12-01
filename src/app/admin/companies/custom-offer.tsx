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
  type OfferInterval,
  type OfferItem,
  type OfferService,
} from "@/lib/admin";
import type { PlanCatalog } from "@/lib/billing";
import { formatMoney, payrollTotal } from "@/lib/plans";
import { usDate } from "@/lib/portal";
import { cn } from "@/lib/utils";

/** Picked from the plan list when the agreed price is none of the catalog's. */
const CUSTOM = "custom";

/** "249" or "249.50": whole dollars, or dollars and cents. */
const DOLLARS = /^\d{1,6}(\.\d{1,2})?$/;

const COUNT = /^\d{1,4}$/;

const line = z.object({
  on: z.boolean(),
  interval: z.enum(["month", "year"]),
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
    // The API bills the whole offer on one interval (backend list #20), so a
    // mixed offer would charge some services at the wrong price.
    if (new Set(on.map(({ key }) => lines[key].interval)).size > 1) {
      ctx.addIssue({
        code: "custom",
        path: ["lines"],
        message: "Monthly and yearly services can't be mixed in one offer yet. Set them all to Monthly or all to Yearly.",
      });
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

const EMPTY: Line = {
  on: false,
  interval: "month",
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

const PER: Record<OfferInterval, string> = { month: "Month", year: "Year" };

/**
 * Create Custom Offer (Nov 30).
 *
 * The customer asks for a custom plan from the plan step, the price is agreed
 * outside the portal, and the admin records it here: the company, then each
 * service with a catalog plan or any dollar amount, billed monthly or yearly
 * (one interval per offer until backend list #20 lands; payroll is monthly
 * only). Only an unsubscribed company can take one (#21). The backend emails
 * the owner a link that leads to
 * checkout, and paying it activates the company.
 */
export function CustomOffer({
  companies,
  companyId,
  catalog,
  size = "default",
}: {
  /** Companies an offer can go to. One, pre-picked, on a company's own page. */
  companies: { id: string; name: string; owner: string; activeServices: string[] }[];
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
   * A line's price in cents per its own interval, or null while incomplete.
   * Catalog prices are monthly, so a yearly line quotes them twelve times
   * over; a discount for paying yearly goes in as a custom amount.
   */
  function cents(key: OfferService, l: Line): number | null {
    const months = l.interval === "year" ? 12 : 1;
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

  const totals = { month: 0, year: 0 };
  for (const { key } of SERVICES) {
    if (lines[key].on) totals[lines[key].interval] += cents(key, lines[key]) ?? 0;
  }
  const picked = SERVICES.filter(({ key }) => lines[key].on);

  async function onSubmit(values: Values) {
    setFailure(null);
    // The API refuses an offer to any company with a live subscription, even
    // for a service it doesn't have (backend list #21). Say so before asking.
    const services = companies.find((c) => c.id === values.companyId)?.activeServices ?? [];
    if (services.length) {
      form.setError(
        "companyId",
        {
          message: `This company is already subscribed (${services.join(", ")}). Add catalog services from its page with Add Service; custom prices on a live subscription aren't supported yet.`,
        },
        { shouldFocus: true },
      );
      return;
    }
    const items = SERVICES.filter(({ key }) => values.lines[key].on).map(
      ({ key }): OfferItem => {
        const l = values.lines[key];
        if (key === "payroll") {
          return {
            service: key,
            interval: l.interval,
            employeeCount: Number(l.employees),
            contractorCount: Number(l.contractors),
          };
        }
        // A catalog plan goes as its own price, so the backend reuses it.
        const amount =
          planned(key) && l.plan !== CUSTOM ? String((cents(key, l) ?? 0) / 100) : l.amount;
        return { service: key, interval: l.interval, amount };
      },
    );
    try {
      setSent(await adminApi.createCustomOffer(values.companyId, items));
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

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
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
                  detail:
                    [c.owner, c.activeServices.length ? "Subscribed" : ""]
                      .filter(Boolean)
                      .join(" · ") || undefined,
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
                          {l.on && key === "payroll" ? (
                            // Stripe prices payroll monthly only; the API
                            // refuses a yearly one.
                            <span className="text-xs font-medium text-muted-foreground">
                              Monthly only
                            </span>
                          ) : l.on ? (
                            <IntervalToggle
                              label={label}
                              yearly={l.interval === "year"}
                              onChange={(yearly) =>
                                form.setValue(`lines.${key}.interval`, yearly ? "year" : "month")
                              }
                            />
                          ) : null}
                        </div>

                        {l.on ? (
                          <div className="mt-3 space-y-3">
                            {key === "payroll" ? (
                              <div className="grid grid-cols-2 gap-3">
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
                                        label: `${t.name} · ${formatMoney(
                                          t.priceMinor * (l.interval === "year" ? 12 : 1),
                                        )}`,
                                      })),
                                      { value: CUSTOM, label: "Custom amount" },
                                    ]}
                                  />
                                ) : null}
                                {!planned(key) || l.plan === CUSTOM ? (
                                  <TextField
                                    control={form.control}
                                    name={`lines.${key}.amount`}
                                    label={`Amount per ${PER[l.interval]}`}
                                    icon={DollarSign}
                                    required
                                    inputMode="decimal"
                                    placeholder="249"
                                  />
                                ) : null}
                              </>
                            )}
                            {price !== null ? (
                              <p className="text-right text-sm font-medium tabular-nums">
                                {formatMoney(price)}
                                <span className="font-normal text-muted-foreground">
                                  {" "}
                                  per {PER[l.interval].toLowerCase()}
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
                <div className="space-y-1 border-t border-border pt-3 text-sm">
                  {(["month", "year"] as const)
                    .filter((i) => picked.some(({ key }) => lines[key].interval === i))
                    .map((i) => (
                      <p key={i} className="flex items-baseline justify-between">
                        <span className="text-muted-foreground">
                          {i === "month" ? "Monthly" : "Yearly"} total
                        </span>
                        <span className="text-base font-semibold tabular-nums">
                          {formatMoney(totals[i])}
                        </span>
                      </p>
                    ))}
                </div>
              ) : null}

              <FormAlert>{failure}</FormAlert>

              <SubmitButton pending={form.formState.isSubmitting}>Generate Link</SubmitButton>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Monthly ◯ Yearly for one service: off is monthly, on is yearly. */
function IntervalToggle({
  label,
  yearly,
  onChange,
}: {
  label: string;
  yearly: boolean;
  onChange: (yearly: boolean) => void;
}) {
  return (
    <span className="flex items-center gap-2 text-xs font-medium">
      <span aria-hidden className={yearly ? "text-muted-foreground" : "text-foreground"}>
        Monthly
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={yearly}
        aria-label={`Bill ${label} yearly`}
        onClick={() => onChange(!yearly)}
        className="relative h-5 w-9 shrink-0 rounded-full bg-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40"
      >
        <span
          aria-hidden
          className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform duration-150 ${
            yearly ? "translate-x-4" : ""
          }`}
        />
      </button>
      <span aria-hidden className={yearly ? "text-foreground" : "text-muted-foreground"}>
        Yearly
      </span>
    </span>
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
                ${item.amount}
                <span className="text-muted-foreground"> per {item.interval}</span>
              </span>
            </li>
          ))}
        </ul>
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
