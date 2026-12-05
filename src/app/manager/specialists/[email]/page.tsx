import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DetailRow, DetailSection } from "@/components/admin/detail";
import { InitialsAvatar } from "@/components/admin/initials-avatar";
import { AddTask } from "@/components/portal/add-task";
import { ProjectDeadline } from "@/components/portal/project-deadline";
import { TaskStatusMenu } from "@/components/portal/task-status-menu";
import { PageHeader } from "@/components/portal/portal-shell";
import {
  SortableHeadRow,
  sortRows,
  type SortableColumn,
} from "@/components/admin/data-table";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import {
  companyScope,
  managerApi,
  parseDeadline,
  scopeSwitch,
  scoped,
  type SpecialistTask,
} from "@/lib/manager";
import { displayPhone } from "@/lib/phone";
import { isOpenProject, lockInactive } from "@/lib/portal";

const COLUMNS: SortableColumn<SpecialistTask>[] = [
  // The design labels this column "File Name" on a table of tasks. Named for
  // what it holds.
  { header: "Task", sortValue: (task) => task.name },
  {
    // Its own column, not a second line under the name. Stacked, the two read
    // as one field and the description could not be sorted or sized — a
    // space-less one ran the width of the card. This is also the column set the
    // specialist's own Tasks page uses, so the two tables now match.
    header: "Description",
    // The free-text column, so the one that needs a width of its own: left to
    // the auto layout it takes all the slack in a `w-full` table.
    className: "w-[484px]",
    sortValue: (task) => task.description,
  },
  { header: "Project name", sortValue: (task) => task.project },
  {
    header: "Due date",
    sortValue: (task) => parseDeadline(task.deadline).getTime(),
  },
  { header: "Status", sortValue: (task) => task.status },
];

export const metadata: Metadata = { title: "Specialist" };

/**
 * Specialist Details — every task the specialist is carrying on the left,
 * who they are on the right.
 *
 * SCOPED TO THE COMPANY IN VIEW, like the list that links here. A specialist
 * works several of a manager's accounts, and unscoped this screen listed all of
 * them at once: tasks whose Project column named projects that are not on the
 * Projects list of the company the reader is standing in.
 *
 * "Their tasks" is then the tasks of this company's projects routed to them, and
 * Add Task offers exactly those projects.
 */
export default async function ManagerSpecialistPage({
  params,
  searchParams,
}: {
  params: Promise<{ email: string }>;
  searchParams: Promise<{ company?: string; sort?: string; dir?: string }>;
}) {
  const { company: picked, sort, dir } = await searchParams;
  const [{ email }, company] = await Promise.all([
    params,
    companyScope(picked),
  ]);
  const specialist = await managerApi.specialist(
    decodeURIComponent(email),
    company,
  );

  if (!specialist) notFound();

  /*
   * A specialist works several of the manager's accounts, and `specialist()`
   * finds them under whichever one it can — so the pill could say one company
   * while the tasks below belonged to another. Switching to a company they do
   * not work is the reader leaving them behind; the Specialists list of the
   * company now on the pill is where they went.
   */
  const elsewhere = scopeSwitch({
    picked,
    owners: [specialist.companyId],
    stay: `/manager/specialists/${encodeURIComponent(specialist.email)}`,
    leave: (to) => scoped("/manager/specialists", to),
  });
  if (elsewhere) redirect(elsewhere);

  // `specialist.companyId`, not the page's own scope: an address that arrived
  // without `?company=` resolves to the first company on the book, and reading
  // their tasks under THAT would pair one company's roster with another's work.
  const [allTasks, projects] = await Promise.all([
    managerApi.specialistTasks(specialist.email, specialist.companyId ?? company),
    managerApi.projects(specialist.companyId ?? company),
  ]);

  const theirs = projects.filter((p) => p.specialist === specialist.name);
  const tasks = lockInactive(allTasks, projects);

  return (
    // Full height, so the two columns run the length of the page instead of
    // stopping wherever the shorter one happens to end.
    <div className="flex h-full flex-col">
      <PageHeader title="Specialist details" description={specialist.name} />

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between gap-4 border-b border-border p-6">
            <h2 className="text-sm font-semibold">Tasks</h2>
            {/* Nothing to attach a task to until the specialist has a project. */}
            {theirs.length > 0 ? (
              <AddTask
                from="manager"
                projects={theirs.filter(isOpenProject).map((p) => ({
                  id: p.id,
                  name: p.name,
                  deadline: p.deadline,
                }))}
              />
            ) : null}
          </div>

          <Table>
            <SortableHeadRow columns={COLUMNS} sort={sort} dir={dir} />
            <TableBody>
              {tasks.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell
                    colSpan={COLUMNS.length}
                    className="h-32 text-center text-sm text-muted-foreground"
                  >
                    No tasks assigned yet.
                  </TableCell>
                </TableRow>
              ) : (
                sortRows(tasks, COLUMNS, sort, dir).map((task) => (
                  <TableRow key={task.id}>
                    <TableCell className="font-medium">{task.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      <span className="line-clamp-3 whitespace-normal wrap-anywhere">{task.description}</span>
                    </TableCell>
                    <TableCell>{task.project}</TableCell>
                    <TableCell>
                      <ProjectDeadline
                        deadline={task.deadline}
                        status={task.status}
                      />
                    </TableCell>
                    <TableCell>
                      <TaskStatusMenu
                        taskId={task.id}
                        name={task.name}
                        status={task.status}
                        from="manager"
                        locked={task.locked}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </section>

        <div className="flex flex-col gap-6">
          <section className="flex items-center gap-3 rounded-xl border border-border bg-card p-6">
            <InitialsAvatar
              name={specialist.name}
              src={specialist.avatarUrl}
              className="size-10"
            />
            <div className="min-w-0">
              <p className="truncate font-semibold">{specialist.name}</p>
              <p className="truncate text-sm text-muted-foreground">
                {specialist.speciality}
              </p>
            </div>
          </section>

          {/* Takes the rest of the rail, so the panel ends where the page does. */}
          <DetailSection title="Personal details" className="flex-1">
            <DetailRow label="Full name" value={specialist.name} />
            <DetailRow label="Email address" value={specialist.email} />
            <DetailRow label="Phone number" value={displayPhone(specialist.phone)} />
            <DetailRow label="Address" value={specialist.address} />
          </DetailSection>
        </div>
      </div>
    </div>
  );
}
