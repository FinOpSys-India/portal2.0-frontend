"use client";

import * as React from "react";
import { Check, ChevronDown, Eye, EyeOff, Search, type LucideIcon } from "lucide-react";
import {
  useWatch,
  type Control,
  type FieldPath,
  type FieldValues,
} from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { COUNTRIES } from "@/lib/countries";
import { usDate } from "@/lib/dates";
import { dialCode } from "@/lib/phone";
import { fromDateValue, toDateValue } from "@/lib/table-filter";
import { cn } from "@/lib/utils";

/**
 * Single input treatment for the module. 40px, 8px radius, neutral border,
 * brand ring on keyboard focus only.
 */
/**
 * Boxed inputs, sized off the Sellora reference: 48px tall, 12px radius,
 * roomy horizontal padding. Bigger than the shadcn default on purpose — an
 * auth form has four controls on screen and can afford the weight.
 *
 * Focus thickens the edge rather than only recoloring it. Once --input was
 * darkened to clear 3:1, a 1px purple border sat at 1.52:1 against the gray
 * one it replaced — the same brightness, so the state change was invisible
 * without color vision. 1px border + 1px ring reads as a 2px brand edge.
 * Still not the old 3px halo, which looked like a second border.
 */
const CONTROL = [
  "h-11 rounded-lg border border-input bg-card px-3.5 text-sm shadow-none",
  "transition-[border-color,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
  "hover:border-primary/35",
  // Inset, so the 2px focus edge stays inside the border and the corner keeps
  // the same radius as at rest — an outside ring rounded it past the selects'.
  "focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
  "aria-invalid:border-destructive aria-invalid:ring-0",
  "disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-fg disabled:opacity-100",
].join(" ");

/** Leading icon inside a control. Decorative — the label already names it. */
function LeadingIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <Icon
      aria-hidden
      className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
    />
  );
}

/** Label text plus the required marker. */
function LabelText({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <>
      {children}
      {required ? (
        <span className="text-destructive" aria-hidden>
          *
        </span>
      ) : null}
    </>
  );
}

/**
 * Wrapper every auth form sits in. Deliberately open — no border, no shadow,
 * no fill. With underlined inputs there is nothing left to enclose, and a
 * card outline around an already-open form just draws a second box.
 *
 * It still owns the vertical rhythm so no page re-decides it.
 */
export function AuthCard({ children }: { children: React.ReactNode }) {
  return <div className="space-y-8">{children}</div>;
}

type BaseProps<T extends FieldValues> = {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  /** Leading icon inside the control. */
  icon?: LucideIcon;
  /** Renders the `*` marker. Validation still comes from the schema. */
  required?: boolean;
};

export function TextField<T extends FieldValues>({
  control,
  name,
  label,
  icon,
  required,
  numeric,
  prefix,
  prefixNode,
  className,
  style,
  ...props
}: BaseProps<T> &
  Omit<React.ComponentProps<"input">, "name" | "prefix"> & {
    /** Strip everything that is not a digit as the user types. */
    numeric?: boolean;
    /**
     * Fixed text shown inside the control, ahead of the value and not part of
     * it — a dialing code. The input is padded past it.
     */
    prefix?: string;
    /**
     * An interactive prefix, drawn in place of `prefix` — the phone field's
     * country picker. `prefix` is still passed alongside it and still sizes the
     * input's padding, so the two cannot drift apart as the dialing code
     * changes width.
     */
    prefixNode?: React.ReactNode;
  }) {
  // Where the text starts without a prefix: the icon slot, or plain padding.
  const gutter = icon ? "2.5rem" : "0.875rem";
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            <LabelText required={required}>{label}</LabelText>
          </FormLabel>
          <div className="relative">
            {icon ? <LeadingIcon icon={icon} /> : null}
            {prefixNode ? (
              <span
                className="absolute top-1/2 z-10 -translate-y-1/2"
                style={{ left: gutter }}
              >
                {prefixNode}
              </span>
            ) : prefix ? (
              // Not aria-hidden: on a phone field this is the only place the
              // dialing code appears — the value itself does not carry it.
              <span
                className="pointer-events-none absolute top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
                style={{ left: gutter }}
              >
                {prefix}
              </span>
            ) : null}
            <FormControl>
              <Input
                {...field}
                {...props}
                // Filtering on change rather than blocking keystrokes: a
                // blocked keypress gives no feedback, and it would also
                // discard a pasted number that happens to carry formatting.
                onChange={
                  numeric
                    ? (event) =>
                        field.onChange(event.target.value.replace(/\D/g, ""))
                    : field.onChange
                }
                className={cn(CONTROL, icon && "pl-10", className)}
                style={
                  prefix
                    ? {
                        ...style,
                        // `ch` is the width of a digit in the input's own
                        // font, so "+1" and "+998" both clear without a
                        // measuring pass.
                        paddingLeft: `calc(${gutter} + ${prefix.length + 0.5}ch)`,
                      }
                    : style
                }
              />
            </FormControl>
          </div>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/**
 * A calendar day, picked on a popover calendar rather than typed.
 *
 * The value stays `YYYY-MM-DD` — what the schemas compare and the backend's
 * `deadlineDate` accepts — and only the button reads MM/DD/YYYY, the format
 * every numeric date in the portal uses. A native `<input type="date">` showed
 * dd/mm/yyyy to anyone whose OS is not set to the US.
 *
 * `min` is the earliest selectable day, in the same `YYYY-MM-DD`.
 */
export function DateField<T extends FieldValues>({
  control,
  name,
  label,
  icon,
  required,
  min,
  placeholder = "Pick a date",
}: BaseProps<T> & { min?: string; placeholder?: string }) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            <LabelText required={required}>{label}</LabelText>
          </FormLabel>
          <div className="relative">
            {icon ? <LeadingIcon icon={icon} /> : null}
            <DatePicker
              value={field.value}
              onChange={field.onChange}
              min={min}
              placeholder={placeholder}
              className={cn(icon && "pl-10")}
            />
          </div>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** The popover itself. Separate so it can hold the open state as a hook. */
function DatePicker({
  value,
  onChange,
  min,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  placeholder: string;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = fromDateValue(value ?? "");
  const earliest = min ? fromDateValue(min) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            type="button"
            variant="outline"
            className={cn(
              CONTROL,
              "w-full justify-start font-normal hover:bg-card",
              !selected && "text-muted-foreground",
              className,
            )}
          >
            {selected ? usDate(selected) : placeholder}
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected ?? earliest}
          disabled={earliest ? { before: earliest } : undefined}
          onSelect={(date) => {
            onChange(toDateValue(date));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * Phone number, prefixed with the dialing code of the country the form has
 * already selected — "+1", "+91" — so what the field expects is visible before
 * it is rejected. `countryName` names that field, and it is watched rather than
 * passed in so the prefix follows a change to the country right away.
 *
 * The prefix is a label, not part of the value: the stored number stays
 * national digits, which is the shape the API holds today. The matching
 * digit-count rule lives in the schema, the one place that sees both fields.
 */
/**
 * The dialing code, as the control that sets it.
 *
 * ATTACHED TO THE PHONE, which is the whole point. The country governing this
 * number is the address one, and it sits in a different section of the form —
 * so a number rejected "for United States of America" named a control the
 * reader had to go hunting for, on a screen that gave no hint where. The same
 * field, edited where the error appears.
 *
 * A native `<select>`: it carries keyboard support, type-ahead and the
 * platform's own picker on a phone, none of which a custom menu gets for free
 * at this size. Transparent and overlaid, so it reads as the prefix it replaced
 * rather than as a second control bolted on.
 *
 * Options read "India +91" while the closed state shows "+91" alone — a select
 * cannot word the two differently, and the list is where the disambiguation is
 * needed, since +1 is the United States AND Canada.
 */
function DialCodeSelect<T extends FieldValues>({
  control,
  name,
}: {
  control: Control<T>;
  name: FieldPath<T>;
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <Select
          value={typeof field.value === "string" ? field.value : ""}
          onValueChange={field.onChange}
        >
          {/*
           * THE TRIGGER SHOWS THE CODE, THE LIST SHOWS THE COUNTRY. A native
           * <select> cannot do that — its closed label is whatever the chosen
           * option says — so "United States of America +1" sat across the
           * number. This renders its own trigger, so the closed state stays the
           * width of a dialing code while the list still disambiguates the
           * +1 that is the United States from the +1 that is Canada.
           */}
          <SelectTrigger
            aria-label="Country for this phone number"
            className="h-7 gap-1 border-0 bg-transparent px-0 text-sm text-muted-foreground shadow-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/30 [&>svg]:size-3 [&>svg]:opacity-60"
          >
            {dialCode(typeof field.value === "string" ? field.value : "") ||
              "+"}
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {COUNTRIES.map((country) => (
              <SelectItem key={country} value={country}>
                {`${country} ${dialCode(country)}`.trim()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );
}

export function PhoneField<T extends FieldValues>({
  control,
  countryName,
  ...props
}: React.ComponentProps<typeof TextField<T>> & {
  /** The field holding the country name the prefix follows. */
  countryName: FieldPath<T>;
}) {
  const country = useWatch({ control, name: countryName });
  const selected = typeof country === "string" ? country : "";

  /*
   * No re-check when the country moves, because nothing about the number
   * depends on it anymore — the picker sets the dialing code shown beside the
   * field and nothing else. This used to re-run the digit rule so a corrected
   * country could not leave "for United States of America" on screen under a
   * +91 prefix; that rule is gone (see lib/phone), and so is the effect.
   */

  return (
    <TextField
      {...props}
      control={control}
      // `prefix` still sizes the padding; `prefixNode` is what is drawn.
      // Sizes the input's padding: the code, plus room for the chevron the
      // trigger draws beside it.
      prefix={`${dialCode(selected) || "+"}  `}
      prefixNode={<DialCodeSelect control={control} name={countryName} />}
      type="tel"
      inputMode="numeric"
      autoComplete="tel-national"
      numeric
      /*
       * The BACKEND's ceiling, not a country's.
       *
       * `common.phone` refuses anything over 15 digits, so a sixteenth could
       * only ever come back as an opaque 400 — this is the API contract, not a
       * numbering plan. Per-country caps were tried and removed: see lib/phone.
       */
      maxLength={15}
    />
  );
}

/** Multi-line twin of TextField. Same control treatment, no leading icon. */
export function TextareaField<T extends FieldValues>({
  control,
  name,
  label,
  required,
  className,
  ...props
}: BaseProps<T> & Omit<React.ComponentProps<"textarea">, "name">) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            <LabelText required={required}>{label}</LabelText>
          </FormLabel>
          <FormControl>
            <Textarea
              {...field}
              {...props}
              // CONTROL minus its fixed height — a textarea grows. Everything
              // else carries over so it matches the inputs beside it.
              className={cn(
                CONTROL.replace("h-11 ", ""),
                "min-h-24 py-2.5",
                className,
              )}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/**
 * 1.0 renders two stacked inputs here — a masked one and a plain-text twin —
 * and toggles which is visible. That is a Bubble artifact, not a feature.
 *
 * The toggle announces its state so a screen-reader user knows when the
 * password is exposed on screen.
 */
export function PasswordField<T extends FieldValues>({
  control,
  name,
  label,
  icon,
  required,
  className,
  ...props
}: BaseProps<T> & Omit<React.ComponentProps<"input">, "name">) {
  const [visible, setVisible] = React.useState(false);

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            <LabelText required={required}>{label}</LabelText>
          </FormLabel>
          <div className="relative">
            {icon ? <LeadingIcon icon={icon} /> : null}
            <FormControl>
              <Input
                {...field}
                {...props}
                type={visible ? "text" : "password"}
                className={cn(CONTROL, icon && "pl-10", "pr-11", className)}
              />
            </FormControl>
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              disabled={props.disabled}
              aria-label={visible ? "Hide password" : "Show password"}
              aria-pressed={visible}
              // Focus is a ring, not a color swap: muted and primary are the
              // same luminance, so recoloring the icon alone left a 1.02:1
              // focus indicator — invisible, and a 2.4.7 failure.
              className="absolute inset-y-px right-px flex w-11 items-center justify-center rounded-r-[calc(var(--radius-lg)-1px)] text-muted-foreground transition-colors duration-150 hover:text-primary focus-visible:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
            >
              {visible ? (
                <EyeOff className="size-4" aria-hidden />
              ) : (
                <Eye className="size-4" aria-hidden />
              )}
            </button>
          </div>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export function SelectField<T extends FieldValues>({
  control,
  name,
  label,
  icon,
  required,
  placeholder,
  options,
  disabled,
}: BaseProps<T> & {
  placeholder?: string;
  /**
   * Plain strings where the label is the value — the country and role lists.
   * Objects where they differ, e.g. a person shown by name but stored by
   * email.
   */
  options: readonly string[] | readonly { value: string; label: string }[];
  disabled?: boolean;
}) {
  const items = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>
            <LabelText required={required}>{label}</LabelText>
          </FormLabel>
          <div className="relative">
            {icon ? <LeadingIcon icon={icon} /> : null}
            <Select
              value={field.value}
              onValueChange={field.onChange}
              disabled={disabled}
            >
              <FormControl>
                <SelectTrigger
                  className={cn(
                    "h-11 w-full rounded-lg border-input bg-card px-3.5 text-sm shadow-none",
                    "transition-[border-color,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
                    "hover:border-primary/35",
                    // Open or focused, the same inset edge as a text field.
                    "data-[state=open]:border-primary data-[state=open]:ring-1 data-[state=open]:ring-inset data-[state=open]:ring-ring",
                    "focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                    "aria-invalid:border-destructive aria-invalid:ring-0",
                    "data-[size=default]:h-11",
                    icon && "pl-10",
                  )}
                >
                  <SelectValue placeholder={placeholder} />
                </SelectTrigger>
              </FormControl>
              <SelectContent className="max-h-72">
                {items.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/**
 * A select with a search box, for a list too long to scroll — every company,
 * say. Matches on the label and on `detail` (a company's owner), so either
 * name finds it. Arrows move, Enter picks, Escape closes and hands focus back.
 */
export function SearchSelectField<T extends FieldValues>({
  control,
  name,
  label,
  icon,
  required,
  placeholder,
  searchPlaceholder,
  options,
  disabled,
}: BaseProps<T> & {
  placeholder?: string;
  searchPlaceholder?: string;
  options: readonly { value: string; label: string; detail?: string }[];
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const listId = React.useId();

  const q = query.trim().toLowerCase();
  const shown = q
    ? options.filter((o) => `${o.label} ${o.detail ?? ""}`.toLowerCase().includes(q))
    : options;

  React.useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => {
        const picked = options.find((o) => o.value === field.value);
        const pick = (value: string) => {
          field.onChange(value);
          setOpen(false);
        };
        return (
          <FormItem>
            <FormLabel>
              <LabelText required={required}>{label}</LabelText>
            </FormLabel>
            <Popover
              open={open}
              onOpenChange={(next) => {
                setOpen(next);
                if (next) {
                  setQuery("");
                  setActive(Math.max(0, options.findIndex((o) => o.value === field.value)));
                }
              }}
            >
              <div className="relative">
                {icon ? <LeadingIcon icon={icon} /> : null}
                <PopoverTrigger asChild>
                  <FormControl>
                    <button
                      type="button"
                      ref={field.ref}
                      disabled={disabled}
                      aria-haspopup="listbox"
                      className={cn(
                        CONTROL,
                        "flex w-full items-center justify-between gap-2 text-left",
                        "aria-expanded:border-primary aria-expanded:ring-1 aria-expanded:ring-inset aria-expanded:ring-ring",
                        icon && "pl-10",
                      )}
                    >
                      <span className={cn("truncate", !picked && "text-muted-foreground")}>
                        {picked?.label ?? placeholder}
                      </span>
                      <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </FormControl>
                </PopoverTrigger>
              </div>
              <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
                <div className="relative border-b border-border">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    role="combobox"
                    aria-expanded
                    aria-controls={listId}
                    aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
                    aria-label={searchPlaceholder ?? `Search ${label.toLowerCase()}`}
                    autoFocus
                    value={query}
                    placeholder={searchPlaceholder}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setActive(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault();
                        const step = e.key === "ArrowDown" ? 1 : -1;
                        setActive((i) => Math.min(Math.max(i + step, 0), shown.length - 1));
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (shown[active]) pick(shown[active].value);
                      }
                    }}
                    className="h-10 w-full bg-transparent pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground"
                  />
                </div>
                {shown.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-muted-foreground">No matches.</p>
                ) : null}
                <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto p-1">
                  {shown.map((o, i) => (
                    <li
                      key={o.value}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={o.value === field.value}
                      onMouseMove={() => setActive(i)}
                      // Keeps focus in the search box, so the click still lands.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(o.value)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm",
                        i === active && "bg-accent",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{o.label}</span>
                        {o.detail ? (
                          <span className="block truncate text-xs text-muted-foreground">
                            {o.detail}
                          </span>
                        ) : null}
                      </span>
                      {o.value === field.value ? (
                        <Check aria-hidden className="size-4 shrink-0 text-primary" />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}

/** Read-only value shown as a field — the invited address, mostly. */
export function StaticField({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="grid grid-cols-1 gap-2">
      <span className="text-sm leading-none font-medium">{label}</span>
      <div className="relative">
        {icon ? <LeadingIcon icon={icon} /> : null}
        <div
          className={cn(
            "flex h-11 items-center rounded-lg border border-input bg-disabled-bg px-3.5 text-sm text-muted-foreground",
            icon && "pl-10",
          )}
        >
          {value}
        </div>
      </div>
    </div>
  );
}

/**
 * Full-width primary action. The label stays put while pending — the spinner
 * is absolutely positioned and the text fades, so the button never changes
 * width mid-click.
 */
export function SubmitButton({
  className,
  pending,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { pending?: boolean }) {
  return (
    <Button
      type="submit"
      className={cn(
        "relative h-11 w-full rounded-lg text-sm font-semibold",
        className,
      )}
      disabled={pending || props.disabled}
      aria-busy={pending || undefined}
      {...props}
    >
      <span
        className={cn(
          "transition-opacity duration-150 ease-[cubic-bezier(0.23,1,0.32,1)]",
          pending && "opacity-0",
        )}
      >
        {children}
      </span>
      {pending ? (
        <Spinner className="absolute size-4" aria-label="Working" />
      ) : null}
    </Button>
  );
}
