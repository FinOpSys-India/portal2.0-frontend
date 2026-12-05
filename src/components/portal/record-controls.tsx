"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  CalendarDays,
  CircleCheck,
  CirclePause,
  Eye,
  FolderKanban,
  History,
  Lock,
  MessageSquare,
  Pencil,
  Snowflake,
  Trash2,
  TriangleAlert,
  Undo2,
  UserRoundPlus,
  type LucideIcon,
} from "lucide-react";
import { useForm } from "react-hook-form";

import { InitialsAvatar } from "@/components/admin/initials-avatar";
import { DateField, SubmitButton, TextField } from "@/components/auth/fields";
import { FormAlert } from "@/components/auth/form-alert";
import {
  HoldDeleteDialog,
  ProjectDeleteWarning,
} from "@/components/portal/delete-documents";
import { Face, Handover, Settle, Side } from "@/components/portal/handover";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Form } from "@/components/ui/form";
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
import { toast } from "@/components/ui/toast";
import { isoDate, tomorrow } from "@/lib/dates";
import { adminApi, type CompanyCounts } from "@/lib/admin";
import { ApiError } from "@/lib/http";
import { editProject, NAME_TAKEN, type ProjectStatus } from "@/lib/manager";
import { editProjectSchema, type EditProjectValues } from "@/lib/schemas";
import {
  deleteCompany,
  deleteProject,
  setCompanyActive,
  setProjectActive,
  setProjectStatus,
} from "@/lib/portal";
import { plural } from "@/lib/utils";

/**
 * What a frozen company shows in place of its contents (Nov 16): it keeps its
 * name on screen, and nothing inside it opens.
 */
export function FrozenNotice({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card p-10 text-center">
      <Snowflake className="size-6 text-muted-foreground" aria-hidden />
      <p className="max-w-md text-sm text-muted-foreground">{children}</p>
    </section>
  );
}

/** A project's page body when its company is inactive. */
export function FrozenProject() {
  return (
    <FrozenNotice>
      This company is inactive, so nothing under it can be opened until an
      administrator makes it active again.
    </FrozenNotice>
  );
}

/**
 * The line over an inactive project's page. Unlike a company, an inactive
 * project reads like past work (Nov 25): its tasks and documents open, and
 * nothing on it changes until its creator makes it active again.
 */
export function InactiveProjectNotice({ creator }: { creator: boolean }) {
  return (
    // A status, not an alert: it describes the page rather than interrupting.
    <Alert role="status" className="mb-6">
      <Snowflake aria-hidden />
      <AlertDescription>
        {creator
          ? "This project is inactive, so it can be read but not changed. Make it active to work on it again."
          : "This project is inactive, so it can be read but not changed until its creator makes it active again."}
      </AlertDescription>
    </Alert>
  );
}

/** The Active / Inactive pill under each side of the switch popup. */
function StatusPill({ active }: { active: boolean }) {
  return (
    <span
      className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
        active ? "bg-[#dcfce7] text-[#15803d]" : "bg-[#e5e7eb] text-[#4b5563]"
      }`}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {active ? "Active" : "Inactive"}
    </span>
  );
}

/**
 * An Active switch on a company or project page. Off asks once, with
 * `warning` saying what Inactive does; on is immediate. Nothing is deleted
 * either way.
 */
function ActiveSwitch({
  name,
  title = `Make ${name} inactive?`,
  inactive,
  warning,
  unavailable,
  onSave,
  compact = false,
  leaveTo,
}: {
  name: string;
  /** The popup's title, when the name is quoted (a project's). */
  title?: string;
  inactive: boolean;
  /** A sentence, centered; or a laid-out note, shown as it is. */
  warning: React.ReactNode;
  /** The toast when the server has no status route yet, e.g. "Company status changes are currently unavailable." */
  unavailable: string;
  onSave: (active: boolean) => Promise<void>;
  /** A table row's icon button instead of the labeled switch. */
  compact?: boolean;
  /** Where to go once it's inactive, when this page can no longer be read. */
  leaveTo?: string;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function save(active: boolean) {
    setPending(true);
    try {
      await onSave(active);
      toast.success(active ? `${name} is active again.` : `${name} is now inactive.`);
      setConfirming(false);
      if (!active && leaveTo) router.push(leaveTo);
      else router.refresh();
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof ApiError && err.status === 404 && err.code !== "PROJECT_NOT_FOUND"
          ? unavailable
          : active
            ? `We couldn’t reactivate ${name}. Try again.`
            : `We couldn’t make ${name} inactive. Try again.`,
      );
    } finally {
      setPending(false);
    }
  }

  const toggle = () => (inactive ? save(true) : setConfirming(true));

  return (
    <>
      {/* One switch, two sizes: a table row's has no label, so it sits in
          the Actions column beside Delete (Nov 17). */}
      <button
        type="button"
        role="switch"
        aria-checked={!inactive}
        aria-label={compact ? `${name} is ${inactive ? "inactive" : "active"}` : undefined}
        title={compact ? (inactive ? "Make active" : "Make inactive") : undefined}
        disabled={pending}
        onClick={toggle}
        className={
          compact
            ? "relative z-10 inline-flex size-8 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-wait disabled:opacity-60"
            : "inline-flex items-center gap-2 text-sm font-medium outline-none disabled:cursor-wait"
        }
      >
        <span
          aria-hidden
          className={`relative rounded-full transition-colors duration-150 ${
            compact ? "h-4 w-7" : "h-5 w-9"
          } ${inactive ? "bg-muted-foreground/30" : "bg-primary"}`}
        >
          <span
            className={`absolute top-0.5 left-0.5 rounded-full bg-white shadow transition-transform duration-150 ${
              compact ? "size-3" : "size-4"
            } ${inactive ? "" : compact ? "translate-x-3" : "translate-x-4"}`}
          />
        </span>
        {compact ? null : inactive ? "Inactive" : "Active"}
      </button>

      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        {/* As wide as its content needs, between md and xl: a long name gets
            room before it wraps, and nothing ever runs past the card. */}
        <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {/* Before → after (Nov 17): the same thing, switched off. */}
          <Handover
            ready
            tone="muted"
            from={
              <Side avatar={<Face name={name} />}>
                <span className="text-sm font-medium wrap-anywhere">{name}</span>
                <StatusPill active />
              </Side>
            }
            to={
              <Side
                avatar={
                  <Settle delay>
                    <Face name={name} dimmed />
                  </Settle>
                }
              >
                <span className="text-sm font-medium text-muted-foreground wrap-anywhere">
                  {name}
                </span>
                <StatusPill active={false} />
              </Side>
            }
          />
          {typeof warning === "string" ? (
            <DialogDescription className="text-center">{warning}</DialogDescription>
          ) : (
            warning
          )}
          <DialogFooter className="sm:grid sm:grid-cols-2">
            <Button
              variant="outline"
              autoFocus
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
            <Button disabled={pending} onClick={() => save(false)}>
              {pending ? <Spinner className="size-4" /> : null}
              Make inactive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * The admin's Active switch on an accounting manager or specialist (Nov 17).
 * Staff are never deleted (Sir, Q17). Making them Inactive never waits on
 * their work: their companies show Needs Reassignment until someone takes
 * them over.
 */
export function StaffActiveSwitch({
  userId,
  name,
  inactive,
  manager,
}: {
  userId: number;
  name: string;
  inactive: boolean;
  /** An accounting manager; a specialist otherwise. Says who reassigns. */
  manager: boolean;
}) {
  return (
    <ActiveSwitch
      name={name}
      inactive={inactive}
      // The company popup's laid-out note (Dec 4), so all three read alike.
      warning={
        <InactiveNote
          heading="While they’re inactive"
          lines={[
            {
              icon: Lock,
              text: `${name} will lose sign-in access and can no longer receive assignments.`,
            },
            { icon: History, text: "Past work will show their name with the label “inactive.”" },
            {
              icon: UserRoundPlus,
              text: manager
                ? "Assign a new accounting manager to each of their companies."
                : "Each company’s accounting manager must assign a new specialist.",
            },
          ]}
        />
      }
      unavailable="Staff status changes are currently unavailable."
      onSave={(active) => adminApi.setStaffActive(userId, active, manager)}
    />
  );
}

/**
 * The admin's Active switch on a company (Nov 25: admin only for now; the
 * owner has none). Making it active again switches it straight back on, and
 * the server resumes its billing.
 */
export function CompanyActiveSwitch({
  companyId,
  name,
  inactive,
  compact,
  leaveTo,
}: {
  companyId: string;
  name: string;
  inactive: boolean;
  compact?: boolean;
  leaveTo?: string;
}) {
  return (
    <ActiveSwitch
      name={name}
      inactive={inactive}
      compact={compact}
      leaveTo={leaveTo}
      warning={
        <InactiveNote
          heading="While the company is inactive"
          lines={[
            {
              icon: Lock,
              text: "Everyone, including the client’s team, loses access to projects, tasks, documents, and chat.",
            },
            { icon: CirclePause, text: "Billing pauses." },
            { icon: Undo2, text: "You can restore access by reactivating the company." },
          ]}
        />
      }
      unavailable="Company status changes are currently unavailable."
      onSave={(active) => setCompanyActive(companyId, active)}
    />
  );
}

/** What a status change does, one line each under a heading. */
function InactiveNote({
  heading,
  lines,
}: {
  heading: string;
  lines: { icon: LucideIcon; text: string }[];
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-muted p-4 text-sm">
      <p className="text-muted-foreground">{heading}</p>
      <ul className="space-y-2.5">
        {lines.map(({ icon: Icon, text }) => (
          <li key={text} className="flex gap-3">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The creator's Active switch on a project page. */
export function ProjectActiveSwitch({
  projectId,
  name,
  inactive,
  compact,
}: {
  projectId: string;
  name: string;
  inactive: boolean;
  compact?: boolean;
}) {
  return (
    <ActiveSwitch
      name={name}
      title={`Make “${name}” inactive?`}
      inactive={inactive}
      compact={compact}
      warning={
        <InactiveNote
          heading="While the project is inactive"
          lines={[
            {
              icon: Lock,
              text: "The project will move to the Inactive tab and become read-only.",
            },
            { icon: Eye, text: "You can still open its tasks and documents." },
            { icon: Undo2, text: "Reactivate it to make changes." },
          ]}
        />
      }
      unavailable="Project status changes are currently unavailable."
      onSave={(active) => setProjectActive(projectId, active)}
    />
  );
}

/**
 * Mark complete / Reopen on the accounting manager's project page (Nov 15).
 *
 * Completing asks once — it's the final confirmation, and the client is told
 * to take a look. Reopening is immediate: it's how the client's "this isn't
 * done" (asked in chat) gets answered, and it takes nothing away.
 */
export function ProjectCompletion({
  projectId,
  name,
  status,
  openTasks,
}: {
  projectId: string;
  name: string;
  /** In review once every task is done (Nov 25), then the manager completes it. */
  status: ProjectStatus;
  /** Tasks not yet Completed — completing anyway is allowed, with a warning. */
  openTasks: number;
}) {
  const router = useRouter();
  const [confirming, setConfirming] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function save(status: "Completed" | "In progress") {
    setPending(true);
    try {
      await setProjectStatus(projectId, status);
      toast.success(
        status === "Completed" ? `${name} was marked complete.` : `${name} was reopened.`,
      );
      setConfirming(false);
      router.refresh();
    } catch (err) {
      console.error(err);
      toast.error(
        err instanceof ApiError && err.status === 404 && err.code !== "PROJECT_NOT_FOUND"
          ? "Project status changes are currently unavailable."
          : status === "Completed"
            ? `We couldn’t complete ${name}. Try again.`
            : `We couldn’t reopen ${name}. Try again.`,
      );
    } finally {
      setPending(false);
    }
  }

  if (status === "Completed") {
    return (
      <Button variant="outline" disabled={pending} onClick={() => save("In progress")}>
        {pending ? <Spinner className="size-4" /> : null}
        Reopen
      </Button>
    );
  }

  return (
    <>
      <Button onClick={() => setConfirming(true)}>Mark complete</Button>

      <Dialog open={confirming} onOpenChange={(open) => !pending && setConfirming(open)}>
        {/* Sized like the Make inactive popup: a long name gets room first. */}
        <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl" showCloseButton={!pending}>
          <DialogHeader>
            <DialogTitle>Mark “{name}” complete?</DialogTitle>
          </DialogHeader>
          <Handover
            ready
            from={
              <Side avatar={<Face name={name} />}>
                <span className="text-sm font-medium wrap-anywhere">{name}</span>
                <span className="text-xs text-muted-foreground">{status}</span>
              </Side>
            }
            to={
              <Side
                avatar={
                  <Settle delay>
                    <Face name={name} ringed />
                  </Settle>
                }
              >
                <span className="text-sm font-medium wrap-anywhere">{name}</span>
                <span className="text-xs text-success">Completed</span>
              </Side>
            }
          />
          <InactiveNote
            heading="Once the project is complete"
            lines={[
              { icon: CircleCheck, text: "The project will move to the Completed tab." },
              {
                icon: Undo2,
                text: "Reopen it to add tasks, upload files, or change statuses.",
              },
              { icon: MessageSquare, text: "The client will be asked to review it." },
            ]}
          />
          {openTasks > 0 && (
            <p className="flex gap-3 rounded-xl bg-destructive/10 p-4 text-sm">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
              {plural(openTasks, "task")} {openTasks === 1 ? "is" : "are"} still open.
            </p>
          )}
          <DialogFooter className="sm:grid sm:grid-cols-2">
            <Button
              variant="outline"
              autoFocus
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
            <Button disabled={pending} onClick={() => save("Completed")}>
              {pending ? <Spinner className="size-4" /> : null}
              Mark complete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Delete Company. Admin only for now (Nov 25).
 *
 * Deleting takes everything under the company, for everyone, and nothing
 * brings it back (Sir, Q5). Works from Active or Inactive — there is no forced
 * sequence.
 *
 * A header button beside the Active switch (Nov 17), as `DeleteProject` is —
 * not a red section at the foot.
 */
export function DeleteCompany({
  companyId,
  name,
  services,
  billingDate,
  counts,
  after,
}: {
  companyId: string;
  name: string;
  /** How many services are active, for the popup's summary line. */
  services: number;
  billingDate: string | null;
  counts: CompanyCounts | null;
  /** Where to go once it's gone. */
  after: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="text-destructive hover:text-destructive"
      >
        <Trash2 aria-hidden />
        Delete
      </Button>
      <HoldDeleteDialog
        name={name}
        open={open}
        onOpenChange={setOpen}
        after={after}
        onDelete={() => deleteCompany(companyId)}
        subject={
          <CompanySubject name={name} services={services} billingDate={billingDate} />
        }
      >
        <CompanyDeleteWarning services={services} counts={counts} />
      </HoldDeleteDialog>
    </>
  );
}

/** The company named at the top of its delete popup, with what it pays for. */
function CompanySubject({
  name,
  services,
  billingDate,
}: {
  name: string;
  services: number;
  billingDate: string | null;
}) {
  const summary = [
    services === 0
      ? "No active services"
      : plural(services, "active service"),
    billingDate ? `Next billing date: ${billingDate}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex items-center gap-3">
      <InitialsAvatar name={name} className="size-11 rounded-xl text-sm" />
      <div className="min-w-0">
        <p className="truncate font-semibold" title={name}>
          {name}
        </p>
        <p className="text-sm text-muted-foreground">{summary}</p>
      </div>
    </div>
  );
}

/**
 * What Delete Company takes, counted once the company row carries counts.
 *
 * Until then a tile is its label alone: an admin cannot read a company's
 * projects, tasks or documents (projectService.assertReadAccess), so the
 * portal has no other way to count them. Chat never has a count.
 */
function CompanyDeleteWarning({
  services,
  counts,
}: {
  services: number;
  counts: CompanyCounts | null;
}) {
  // "3 projects" once counted, the bare label until then.
  const tiles = [
    counts ? plural(counts.projects, "project") : "Projects",
    counts ? plural(counts.tasks, "task") : "Tasks",
    counts ? plural(counts.documents, "document") : "Documents",
    "Chat history",
  ];
  return (
    <>
      <div className="space-y-3 rounded-xl border border-border bg-muted p-4">
        <p>This permanently deletes</p>
        <ul className="grid grid-cols-2 gap-2">
          {tiles.map((item) => (
            <li
              key={item}
              className="flex items-baseline gap-2 rounded-lg bg-card px-3 py-2 text-foreground tabular-nums"
            >
              {item}
            </li>
          ))}
        </ul>
        {services > 0 ? <p>Active services will end and billing will stop.</p> : null}
      </div>
      <p className="flex gap-3 rounded-xl bg-destructive/10 p-4 text-foreground">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
        <span>
          Everyone will lose access, including assigned staff.{" "}
          <strong className="font-semibold">This action can’t be undone.</strong>
        </span>
      </p>
    </>
  );
}

/**
 * The admin Companies table's Actions cell: Make Inactive / Active and
 * Delete, with the same popups as the company page (Nov 17).
 *
 * `relative z-10` lifts the buttons over the row's stretched link, as in
 * `ProjectRowActions`.
 */
export function CompanyRowActions({
  company,
  children,
}: {
  company: {
    id: string;
    name: string;
    inactive: boolean;
    activeServices: string[];
    billingDate: string | null;
    counts: CompanyCounts | null;
  };
  /** Actions that lead the row's own, e.g. admin's Reassign Accounting Manager. Delete stays last. */
  children?: React.ReactNode;
}) {
  const [deleting, setDeleting] = React.useState(false);
  return (
    <span className="relative z-10 flex items-center gap-1">
      {children}
      <CompanyActiveSwitch
        companyId={company.id}
        name={company.name}
        inactive={company.inactive}
        compact
      />
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => setDeleting(true)}
        aria-label={`Delete ${company.name}`}
        title="Delete"
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 aria-hidden />
      </Button>
      <HoldDeleteDialog
        name={company.name}
        open={deleting}
        onOpenChange={setDeleting}
        onDelete={() => deleteCompany(company.id)}
        subject={
          <CompanySubject
            name={company.name}
            services={company.activeServices.length}
            billingDate={company.billingDate}
          />
        }
      >
        <CompanyDeleteWarning
          services={company.activeServices.length}
          counts={company.counts}
        />
      </HoldDeleteDialog>
    </span>
  );
}

/**
 * Edit Project: name and deadline, in a popup. Creator only, like Inactive and
 * Delete (Nov 15) — the caller decides that.
 */
function EditProjectDialog({
  project,
  open,
  onOpenChange,
}: {
  project: RowProject;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const initial = { name: project.name, deadline: isoDate(project.deadline) };

  const form = useForm<EditProjectValues>({
    resolver: zodResolver(editProjectSchema),
    defaultValues: initial,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  async function onSubmit(values: EditProjectValues) {
    setError(null);
    const name = values.name.trim();
    try {
      await editProject(project, {
        ...(name !== project.name && { name }),
        ...(values.deadline !== initial.deadline && { deadline: values.deadline }),
      });
      onOpenChange(false);
      toast.success(`Changes to “${name}” were saved.`);
      router.refresh();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      if (code === NAME_TAKEN) {
        form.setError(
          "name",
          {
            message: `This company already has a project named “${name}.” Enter a different name.`,
          },
          { shouldFocus: true },
        );
      } else if (code === "PROJECT_DEADLINE_CONFLICTS_WITH_TASKS") {
        const count = (err as ApiError).details?.offendingTaskCount;
        form.setError(
          "deadline",
          {
            message:
              typeof count === "number"
                ? `${plural(count, "task")} ${count === 1 ? "is" : "are"} due after this date. Change ${count === 1 ? "its" : "their"} due date first.`
                : "Some tasks are due after this date. Change their due dates first.",
          },
          { shouldFocus: true },
        );
      } else if (err instanceof ApiError && err.status === 404 && err.code !== "PROJECT_NOT_FOUND") {
        setError("Editing projects is currently unavailable.");
      } else {
        console.error(err);
        setError(`We couldn’t save changes to “${project.name}.” Try again.`);
      }
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          form.reset(initial);
          setError(null);
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit project</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
            <TextField
              control={form.control}
              name="name"
              label="Project name"
              icon={FolderKanban}
              required
              autoFocus
            />
            <DateField
              control={form.control}
              name="deadline"
              label="Due date"
              icon={CalendarDays}
              required
              min={tomorrow()}
            />
            <FormAlert>{error}</FormAlert>
            <SubmitButton pending={form.formState.isSubmitting}>Save changes</SubmitButton>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

interface RowProject {
  id: string;
  companyId: string;
  name: string;
  deadline: string;
  inactive: boolean;
}

/**
 * The Projects table's Actions cell: Make Inactive / Active, Edit, Delete —
 * the creator's three, with the same popups as the project page (Nov 15).
 * Edit leaves while the project is inactive.
 * Anyone else gets an empty cell.
 *
 * `relative z-10` lifts the buttons over the row's stretched link, which
 * would otherwise swallow the click and open the project.
 */
export function ProjectRowActions({
  project,
  mine,
}: {
  project: RowProject;
  mine: boolean;
}) {
  const [dialog, setDialog] = React.useState<"edit" | "delete" | null>(null);
  if (!mine) return null;

  const close = (open: boolean) => !open && setDialog(null);
  return (
    <span className="relative z-10 flex items-center gap-1">
      <ProjectActiveSwitch
        projectId={project.id}
        name={project.name}
        inactive={project.inactive}
        compact
      />
      {/* Not while inactive: the server refuses edits until it's active. */}
      {project.inactive ? null : (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setDialog("edit")}
          aria-label={`Edit ${project.name}`}
          title="Edit"
          className="text-muted-foreground"
        >
          <Pencil aria-hidden />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => setDialog("delete")}
        aria-label={`Delete ${project.name}`}
        title="Delete"
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 aria-hidden />
      </Button>

      {dialog === "edit" && (
        <EditProjectDialog project={project} open onOpenChange={close} />
      )}
      <HoldDeleteDialog
        name={project.name}
        title={`Delete “${project.name}”?`}
        open={dialog === "delete"}
        onOpenChange={close}
        onDelete={() => deleteProject(project.id)}
      >
        <ProjectDeleteWarning />
      </HoldDeleteDialog>
    </span>
  );
}
