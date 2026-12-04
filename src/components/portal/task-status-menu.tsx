"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { SubmitButton, TextareaField } from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import { StatusBadge } from "@/components/portal/status-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Form } from "@/components/ui/form";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http";
import { managerApi, type TaskStatus } from "@/lib/manager";
import { taskMoves, type TaskMove } from "@/lib/portal";
import {
  requiredReviewNoteSchema,
  reviewNoteSchema,
  type ReviewNoteValues,
} from "@/lib/schemas";
import { specialistApi } from "@/lib/specialist";

/** Each review move's copy: popup title and body, its toast, and its fallback. */
const REVIEW: Record<
  string,
  { title: string; body: (name: string) => string; done: (name: string) => string; failed: (name: string) => string }
> = {
  Approve: {
    title: "Approve task",
    body: (n) => `“${n}” will move to Completed. You can add a note for the specialist.`,
    done: (n) => `“${n}” was marked complete.`,
    failed: (n) => `We couldn’t approve “${n}.” Try again.`,
  },
  "Send back": {
    title: "Send task back for changes",
    body: (n) => `“${n}” will return to In progress. Tell the specialist what needs to change.`,
    done: (n) => `“${n}” is back in progress.`,
    failed: (n) => `We couldn’t send “${n}” back. Try again.`,
  },
  Reopen: {
    title: "Reopen task",
    body: (n) => `“${n}” will return to In progress. Tell the specialist what needs to change.`,
    done: (n) => `“${n}” is back in progress.`,
    failed: (n) => `We couldn’t reopen “${n}.” Try again.`,
  },
};

/**
 * The message catalog's wording (42.1, 43.1) for the refusals a plain move can
 * meet in projectTaskService's transition check; anything else gets the
 * move's fallback rather than the server's own text.
 */
function moveFailure(err: unknown, to: TaskStatus): string {
  const review = to === "In review";
  if (err instanceof ApiError) {
    if (err.code === "TASK_STATUS_UNCHANGED") return `This task is already marked ${to}.`;
    if (review && err.code === "TASK_STATUS_NOT_ALLOWED") {
      return "Move the task to In progress before sending it for review.";
    }
  }
  console.error(err);
  return review
    ? "We couldn’t send the task for review. Try again."
    : "We couldn’t move the task. Try again.";
}

/**
 * The status badge, clickable when the reader has a move to make — moving a
 * task on is the one thing this screen exists to do.
 *
 * The menu offers only what `PATCH /tasks/:id/status` accepts from this
 * person and this state (`taskMoves`, the review flow of Nov 25). With nothing
 * to offer — a specialist's task in review, or any task in an inactive
 * project — it's a plain badge, not a menu with no items.
 */
export function TaskStatusMenu({
  taskId,
  name,
  status,
  from,
  locked = false,
}: {
  taskId: string;
  /** Named in the review popup. */
  name: string;
  status: TaskStatus;
  /** Which portal is moving the task. */
  from: "manager" | "specialist";
  /** In an inactive project: read, not moved. */
  locked?: boolean;
}) {
  const router = useRouter();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [pending, setPending] = React.useState(false);
  const [asking, setAsking] = React.useState<TaskMove | null>(null);

  const moves = locked ? [] : taskMoves(from, status);

  const save = (to: TaskStatus, note?: string) =>
    from === "manager"
      ? managerApi.setTaskStatus(taskId, to, note)
      : specialistApi.setTaskStatus(taskId, to);

  async function move(to: TaskStatus) {
    if (pending) return;
    setPending(true);
    try {
      await save(to);
      router.refresh();
    } catch (err) {
      // A badge is not a form — there is nowhere in this menu to put a
      // message, so a failed move used to leave the old status on screen and
      // say nothing, which reads as a click that did not register.
      toast.error(moveFailure(err, to));
    } finally {
      setPending(false);
    }
  }

  if (moves.length === 0) return <StatusBadge status={status} />;

  return (
    <>
      {/* Not modal: a modal menu that closes into a dialog can leave the page
          unclickable behind it. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          ref={trigger}
          disabled={pending}
          className="rounded-4xl focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:opacity-60"
          aria-label={`Status: ${status}. Change it.`}
        >
          <StatusBadge status={status} chevron />
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end">
          {moves.map((option) => (
            <DropdownMenuItem
              key={option.label}
              onSelect={() => (option.note ? setAsking(option) : move(option.to))}
            >
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {asking ? (
        <ReviewDialog
          move={asking}
          name={name}
          onClose={() => setAsking(null)}
          onSave={async (note) => {
            await save(asking.to, note || undefined);
            toast.success(REVIEW[asking.label].done(name));
            router.refresh();
          }}
          returnFocus={() => trigger.current?.focus()}
        />
      ) : null}
    </>
  );
}

/**
 * Approve, Send Back or Reopen, with the note the specialist reads on the
 * task. Required for the two that send work back, optional to approve.
 */
function ReviewDialog({
  move,
  name,
  onClose,
  onSave,
  returnFocus,
}: {
  move: TaskMove;
  name: string;
  onClose: () => void;
  onSave: (note: string) => Promise<void>;
  returnFocus: () => void;
}) {
  const required = move.note === "required";
  const copy = REVIEW[move.label];
  const [error, setError] = React.useState<string | null>(null);

  const form = useForm<ReviewNoteValues>({
    resolver: zodResolver(required ? requiredReviewNoteSchema : reviewNoteSchema),
    defaultValues: { note: "" },
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const submitting = form.formState.isSubmitting;

  async function onSubmit({ note }: ReviewNoteValues) {
    setError(null);
    try {
      await onSave(note);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.fields?.note) {
        form.setError("note", { message: err.fields.note }, { shouldFocus: true });
      } else {
        console.error(err);
        setError(copy.failed(name));
      }
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        showCloseButton={!submitting}
        // The menu item that opened this is gone; the badge is what's left.
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{copy.body(name)}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <TextareaField
                control={form.control}
                name="note"
                // The label says which; no asterisk on top of "(required)".
                label={required ? "Note (required)" : "Note (optional)"}
                maxLength={2000}
                aria-required={required}
                autoFocus
              />
              {/* Not linked by aria-describedby: TextareaField owns that
                  attribute for its error. The cap is enforced by maxLength. */}
              <p className="text-xs text-muted-foreground">
                Up to 2,000 characters
              </p>
            </div>
            <FormAlert>{error}</FormAlert>
            <SubmitButton pending={submitting}>{move.label}</SubmitButton>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The accounting manager's latest review note, in a task's detail popup.
 * Staff only: it's between the accounting manager and the specialist.
 */
export function ReviewNoteRow({
  review,
}: {
  review: { note: string; by: string; on: string } | null;
}) {
  if (!review) return null;
  return (
    <div>
      <dt className="text-sm text-muted-foreground">Review note</dt>
      <dd className="mt-0.5 text-sm whitespace-pre-line wrap-anywhere">
        {review.note}
      </dd>
      <dd className="mt-1 text-xs text-muted-foreground">
        {[review.by, review.on].filter(Boolean).join(" · ")}
      </dd>
    </div>
  );
}
