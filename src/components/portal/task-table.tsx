"use client";

import * as React from "react";

import { DataTable } from "@/components/admin/data-table";
import {
  ReviewNoteRow,
  TaskStatusMenu,
} from "@/components/portal/task-status-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ProjectDeadline } from "@/components/portal/project-deadline";
import { parseDeadline, type SpecialistTask } from "@/lib/manager";
import type { Filter } from "@/lib/table-filter";

/**
 * The Tasks table, with the detail as a dialog rather than a page.
 *
 * A task is four short fields; a route for it would cost a navigation, a back
 * press and a second layout to keep in step with this one. The design agrees —
 * it draws the detail as a popup.
 *
 * SHARED BY THE MANAGER AND THE SPECIALIST, which is why it moved out of the
 * specialist's route folder. Both read the same `GET /tasks` rows — the
 * specialist's narrowed to their own work with `?specialistUserId=`, the
 * manager's not narrowed at all — and both may move a status, so the only thing
 * that differs is which boundary the menu writes through.
 *
 * The card, the empty row and the pager are `DataTable`'s, the same component
 * every other list in this portal renders through. This screen used to build its
 * own card and its own `<Table>`, which is why it sat a heading style and a
 * pager apart from Projects one tab over.
 */
export function TaskTable({
  tasks,
  from,
  page = 1,
  size,
  sort,
  dir,
  filters,
  action,
  title,
  empty = "No tasks on your projects yet.",
}: {
  tasks: SpecialistTask[];
  from: "manager" | "specialist";
  page?: number;
  size?: number;
  sort?: string;
  dir?: string;
  filters?: Filter[];
  /** Add Task, in the table's toolbar beside Filter. */
  action?: React.ReactNode;
  /** Passed through: this table is the whole Tasks page, so it owns the heading. */
  title?: string;
  empty?: string;
}) {
  const [openId, setOpenId] = React.useState<string | null>(null);

  // Read back out of `tasks` rather than holding the task itself: a status
  // change refreshes the page, and a captured copy would show the old badge.
  const open = tasks.find((t) => t.id === openId) ?? null;

  return (
    <>
      <DataTable<SpecialistTask>
        page={page}
        size={size}
        sort={sort}
        dir={dir}
        filters={filters}
        action={action}
        title={title}
        total={tasks.length}
        rows={tasks}
        empty={empty}
        // No `rowHref`: the detail is a dialog, so the row must not navigate.
        columns={[
          {
            header: "Task",
            wrap: true,
            sortValue: (task) => task.name,
            cell: (task) => (
              <>
                {/* Only the name opens the detail. A whole-row handler would
                    swallow clicks on the status menu. */}
                <button
                  type="button"
                  onClick={() => setOpenId(task.id)}
                  className="text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
                >
                  {task.name}
                </button>
              </>
            ),
          },
          {
            header: "Description",
            // Off the filter rail: a sentence of free text is read, not
            // narrowed by — the Task name is what anyone searches for.
            filter: false,
            // Free text, so it carries its own width — see the project
            // detail's copy of this column.
            className: "w-96",
            cell: (task) => (
              // Free text: the one column that wraps (cells are one line) — three
              // lines, breaking even a run with no spaces.
              <span className="line-clamp-3 whitespace-normal text-muted-foreground wrap-anywhere">
                {task.description}
              </span>
            ),
          },
          {
            header: "Project name",
            wrap: true,
            filter: "enum",
            cell: (task) => task.project,
          },
          {
            header: "Due date",
            filter: "date",
            cell: (task) => (
              <ProjectDeadline deadline={task.deadline} status={task.status} />
            ),
            // M/DD/YY: as text "8/03/26" sorts before "7/28/26".
            sortValue: (task) => parseDeadline(task.deadline).getTime(),
          },
          {
            header: "Status",
            filter: "enum",
            // The menu is a client component, so its label does not reach the
            // sorter — read the status off the row instead.
            sortValue: (task) => task.status,
            cell: (task) => (
              <TaskStatusMenu
                taskId={task.id}
                name={task.name}
                status={task.status}
                from={from}
                locked={task.locked}
              />
            ),
          },
        ]}
      />

      <Dialog
        open={open !== null}
        onOpenChange={(next) => setOpenId(next ? openId : null)}
      >
        <DialogContent className="sm:w-fit sm:min-w-md sm:max-w-xl">
          {open ? (
            <>
              <DialogHeader>
                <DialogTitle>{open.name}</DialogTitle>
              </DialogHeader>

              <dl className="grid grid-cols-1 gap-4">
                {/* Was the dialog's subheading. It is the one field that says
                    which project the task belongs to, so it moves into the
                    list rather than disappearing with the subheading. */}
                <div>
                  <dt className="text-sm text-muted-foreground">Project</dt>
                  <dd className="mt-0.5 text-sm font-medium wrap-anywhere">{open.project}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Description</dt>
                  <dd className="mt-0.5 text-sm wrap-anywhere">
                    {open.description || "No description"}
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Due date</dt>
                  <dd className="mt-0.5 text-sm font-medium">
                    <ProjectDeadline
                      deadline={open.deadline}
                      status={open.status}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">Status</dt>
                  <dd className="mt-1.5">
                    <TaskStatusMenu
                      taskId={open.id}
                      name={open.name}
                      status={open.status}
                      from={from}
                      locked={open.locked}
                    />
                  </dd>
                </div>
                <ReviewNoteRow review={open.reviewNote} />
              </dl>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
