"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ChevronsUpDown,
  Folder,
  MessageSquare,
  Plus,
  TriangleAlert,
} from "lucide-react";

import {
  EmptyFace,
  Face,
  Handover,
  Settle,
  Side,
  splitInactive,
} from "@/components/portal/handover";
import { tintFor } from "@/components/admin/initials-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { adminApi, type ManagerOption } from "@/lib/admin";

/** Both sides of the popup at one height, so the name and the picker line up. */
const NAME_CHIP = "inline-flex h-8 max-w-full items-center px-3 text-sm font-medium";

/**
 * Assign the accounting manager on a company, or Reassign it (`replacing`).
 *
 * Admin owns this, replacement included (Sir, Q15; Nov 17): whenever the
 * admin chooses, and always once the manager is Inactive. `PUT` replaces;
 * nothing here unassigns (`DELETE`), so a company is never left without one.
 * Everything under the company moves to the new manager.
 *
 * A first assignment waits until the company is live — see `disabled`.
 */
export function AssignManager({
  companyId,
  companyName,
  managers,
  disabled,
  replacing,
  replacingAvatarUrl,
  label,
  preview = false,
}: {
  companyId: string;
  /** TEMPORARY, for /reassign-preview: Save writes nothing. */
  preview?: boolean;
  /** Under the popup's title, so it says which company. */
  companyName?: string;
  managers: ManagerOption[];
  /** The manager being replaced, as the table names them. */
  replacing?: string;
  replacingAvatarUrl?: string | null;
  /**
   * The trigger's text. Unset, a Reassign trigger is the manager's NAME with
   * a ⇕ (Nov 17), which reads as "choose from a list": one quiet control per row instead of a name and a
   * button. The banner passes "Reassign", where it is the call to action.
   */
  label?: string;
  /**
   * Grays the button out — for a company that is not live yet. Disabled rather
   * than absent: the row's Status chip says why, and a cell that simply emptied
   * itself would read as "this company needs no manager" instead of "not yet".
   */
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [manager, setManager] = React.useState("");
  // The option highlighted while the list is open: the right-hand avatar
  // follows it, so each one can be seen before it is picked (Nov 17).
  const [browsing, setBrowsing] = React.useState<string | null>(null);
  const shown = managers.find((m) => String(m.userId) === (browsing ?? manager));
  const current = replacing ? splitInactive(replacing) : null;
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);

  async function onSave() {
    if (!manager) {
      setFailure("Pick a manager first.");
      return;
    }
    setFailure(null);
    setPending(true);
    try {
      const { canceledMeetings } = preview
        ? { canceledMeetings: 0 }
        : await adminApi.assignManager(companyId, Number(manager));
      setOpen(false);
      setManager("");
      const canceled =
        canceledMeetings === 0
          ? ""
          : ` ${canceledMeetings} upcoming ${canceledMeetings === 1 ? "meeting was" : "meetings were"} canceled.`;
      toast.success(
        `${managers.find((m) => String(m.userId) === manager)?.name ?? "Accounting Manager"} now manages this company.${canceled}`,
      );
      router.refresh();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Couldn't save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {/* Sits above the row link, so it needs its own stacking context to stay
          clickable. */}
      {replacing && !label ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(true)}
          aria-label={`Reassign accounting manager, now ${replacing}`}
          title="Reassign"
          className="relative z-10 -mx-2 font-normal"
        >
          {replacing}
          <ChevronsUpDown className="size-3.5 text-muted-foreground" aria-hidden />
        </Button>
      ) : label ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
          className="relative z-10"
        >
          {label}
        </Button>
      ) : disabled ? (
        // Says why, where a grayed-out button did not — and a blank cell
        // would read as "this company needs no manager".
        <span className="text-sm text-muted-foreground">Awaiting payment</span>
      ) : (
        // `+` adds, ⇕ changes (Nov 17): text-sized like the names
        // around it, so the column reads as one list.
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(true)}
          className="relative z-10 -mx-2 text-primary hover:text-primary"
        >
          <Plus className="size-3.5" aria-hidden />
          Assign
        </Button>
      )}

      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setManager("");
            setBrowsing(null);
            setFailure(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          {/* A tinted band, matching the footer's; the company rides beside
              the title as a chip. */}
          <DialogHeader className="-mx-4 -mt-4 flex-row flex-wrap items-center rounded-t-xl border-b bg-muted/50 p-4 pr-12">
            <DialogTitle>
              {replacing ? "Reassign Accounting Manager" : "Assign Accounting Manager"}
            </DialogTitle>
            {companyName ? (
              <DialogDescription asChild>
                <Badge variant="secondary">{companyName}</Badge>
              </DialogDescription>
            ) : null}
          </DialogHeader>

          {/* Before → after: who has it now, and who will (Nov 17). */}
          <Handover
            ready={Boolean(manager)}
            from={
              <Side
                label={replacing ? "Current AM" : undefined}
                avatar={
                  current ? (
                    <Face
                      name={current.name}
                      src={replacingAvatarUrl}
                      dimmed={Boolean(manager)}
                    />
                  ) : (
                    <EmptyFace />
                  )
                }
              >
                {/* A chip the same height as the picker opposite, so the two
                    names sit on one line. */}
                <span
                  className={`${NAME_CHIP} rounded-full`}
                  // The avatar's own tint, so the chip reads as that person.
                  style={
                    current
                      ? {
                          backgroundColor: tintFor(current.name).bg,
                          color: tintFor(current.name).fg,
                        }
                      : { backgroundColor: "var(--muted)" }
                  }
                >
                  <span className="truncate">
                    {current?.name ?? "No accounting manager"}
                  </span>
                </span>
                {current?.inactive ? (
                  <span className="text-xs text-muted-foreground">(inactive)</span>
                ) : null}
              </Side>
            }
            to={
              <Side
                label={replacing ? "New AM" : undefined}
                avatar={
                  // Keyed by person, so each one browsed to settles in fresh.
                  <Settle key={shown?.userId ?? "nobody"}>
                    {shown ? (
                      <Face
                        name={shown.name}
                        src={shown.avatarUrl}
                        ringed={Boolean(manager) && !browsing}
                      />
                    ) : (
                      <EmptyFace />
                    )}
                  </Settle>
                }
              >
                <Select
                  value={manager}
                  onValueChange={(value) => {
                    setManager(value);
                    setFailure(null);
                  }}
                  onOpenChange={(next) => !next && setBrowsing(null)}
                >
                  <SelectTrigger
                    aria-label="New accounting manager"
                    // An outline button, so it reads as something to press.
                    className={`${NAME_CHIP} rounded-lg border-border bg-background shadow-xs hover:bg-muted aria-expanded:bg-muted data-placeholder:text-foreground`}
                  >
                    <SelectValue placeholder="Choose AM" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="center">
                    {/* The VALUE is the user id — that is what the write takes.
                        Never the manager being replaced. */}
                    {managers
                      .filter((m) => m.name !== replacing)
                      .map((m) => (
                        <SelectItem
                          key={m.userId}
                          value={String(m.userId)}
                          onFocus={() => setBrowsing(String(m.userId))}
                        >
                          {m.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </Side>
            }
          />

          {replacing ? (
            <>
              <div className="space-y-3 rounded-xl border border-border bg-muted p-4 text-sm">
                <p className="text-muted-foreground">After reassigning</p>
                <ul className="space-y-2.5">
                  <li className="flex gap-3">
                    <Folder aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    The company’s projects, specialists and documents move to the
                    new manager.
                  </li>
                  <li className="flex gap-3">
                    <MessageSquare
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    />
                    The customer starts a new chat with the new manager.
                  </li>
                </ul>
              </div>
              {/* Tinted by urgency (Nov 17): red when the manager is Inactive
                  and the company has nobody, amber when an active one is
                  swapped. */}
              <p
                role="note"
                className={`flex gap-3 rounded-xl p-4 text-sm text-foreground ${
                  current?.inactive
                    ? "bg-destructive/10"
                    : "bg-amber-50 dark:bg-amber-950/40"
                }`}
              >
                <TriangleAlert
                  aria-hidden
                  className={`mt-0.5 size-4 shrink-0 ${
                    current?.inactive ? "text-destructive" : "text-amber-700"
                  }`}
                />
                <span>
                  <strong className="font-semibold">
                    Upcoming meetings set up by the current manager are canceled.
                  </strong>{" "}
                  Everyone invited is told by email.
                </span>
              </p>
            </>
          ) : null}

          {failure ? (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          ) : null}

          {/* Two equal halves across the popup (Nov 17). */}
          <DialogFooter className="grid grid-cols-2">
            <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button disabled={pending || !manager} onClick={onSave}>
              {pending ? <Spinner className="size-4" /> : null}
              {replacing ? "Reassign" : "Assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

