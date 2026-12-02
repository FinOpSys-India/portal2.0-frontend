import type { Metadata } from "next";
import { redirect } from "next/navigation";

import {
  DataTable,
  parsePage,
  parsePageSize,
} from "@/components/admin/data-table";
import { PersonCell } from "@/components/admin/initials-avatar";
import { ExportProjectsCsv } from "@/components/portal/export-csv";
import { ProgressBar } from "@/components/portal/progress-bar";
import { ProjectDeadline } from "@/components/portal/project-deadline";
import { ProjectTabs } from "@/components/portal/project-tabs";
import {
  companyScope,
  companyServiceGroups,
  managerApi,
  parseDeadline,
  scoped,
  scopeName,
  type ManagedProject,
} from "@/lib/manager";

import { NewProject } from "./new-project";
import { parseFilters } from "@/lib/table-filter";
import { ProjectRowActions } from "@/components/portal/record-controls";
import {
  onServiceTab,
  parseProjectTab,
  parseServiceTab,
  projectTab,
  serviceHref,
  tabHref,
  viewerId,
} from "@/lib/portal";

export const metadata: Metadata = { title: "Projects" };

export default async function ManagerProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    size?: string;
    company?: string;
    sort?: string;
    dir?: string;
    f?: string | string[];
    tab?: string;
    service?: string;
  }>;
}) {
  const {
    tab: rawTab,
    service: rawService,
    company: picked,
    page: rawPage,
    size: rawSize,
    sort,
    dir,
    f,
  } = await searchParams;
  const page = parsePage(rawPage);
  const size = parsePageSize(rawSize);
  const company = await companyScope(picked);
  const service = parseServiceTab(rawService);
  const base = scoped("/manager/projects", company);

  // As the customer's list (Dec 2): the sidebar's service groups are the way
  // in, so a URL naming no service (the logo, the switcher, a bell link) goes
  // to the company's first. A company with no groups keeps the whole list.
  if (service === "all") {
    const [first] = await companyServiceGroups(company);
    if (first) redirect(serviceHref(base, first));
  }
  const [projects, companies, viewer] = await Promise.all([
    managerApi.projects(company),
    managerApi.companies(),
    viewerId(),
  ]);

  // `POST /projects` admits an ACCOUNTING_MANAGER and always has; this
  // portal simply had no control that called it, so every job had to be
  // opened from the client's side of the account.
  //
  // Columns are 1.0's, in 1.0's order. Status is deliberately absent: it
  // is not a column there, it lives on the project detail.
  const scope = await scopeName(company);
  const tab = parseProjectTab(rawTab);
  // The service is the sidebar's pick; the tabs count inside it.
  const inService = projects.filter((p) => onServiceTab(p, service));
  const rows = inService.filter((p) => projectTab(p) === tab);

  return (
    <DataTable<ManagedProject>
      // Not "All Projects". The portal reads one company at a time, so the
      // table below has never been all of anything — it is this company's.
      title="Projects"
      page={page}
      size={size}
      sort={sort}
      dir={dir}
      filters={parseFilters(f)}
      total={rows.length}
      tabs={
        <ProjectTabs
          current={tab}
          projects={inService}
          href={(t) => tabHref(serviceHref(base, service), t)}
        />
      }
      exportCsv={(filtered) => (
        <ExportProjectsCsv
          companyId={company}
          companyName={scope}
          filtered={filtered}
        />
      )}
      // Add Task is gone from this screen. It stays on a project's own
      // page, where the task being added has an obvious project; here the
      // dropdown had to ask which one, on a list whose job is the projects
      // themselves.
      action={
        <NewProject
          companies={companies.map(({ id, name }) => ({ id, name }))}
          defaultCompanyId={company}
        />
      }
      rows={rows}
      // Carries the service, so the sidebar row stays lit on the project page.
      rowHref={(row) => serviceHref(scoped(`/manager/projects/${row.id}`, company), service)}
      empty={
        tab === "active" ? "No projects for this company." : `No ${tab} projects.`
      }
      columns={[
        {
          header: "Project Name",
          wrap: true,
          cell: (row) => <span className="font-medium">{row.name}</span>,
        },
        {
          header: "Service",
          wrap: true,
          filter: "enum",
          cell: (row) => row.service,
        },
        { header: "Created By", wrap: true, cell: (row) => row.createdBy },
        {
          header: "Deadline",
          filter: "date",
          // M/DD/YY: "8/03/26" sorts before "7/28/26" as text.
          sortValue: (row) => parseDeadline(row.deadline).getTime(),
          cell: (row) => (
            <ProjectDeadline deadline={row.deadline} status={row.status} />
          ),
        },
        {
          // Read-only: it follows the company's staffing for this project's
          // service line, which is the Companies screen's Assign Specialist.
          header: "Specialist",
          /*
           * A CHECKLIST, not a text box.
           *
           * Without `filter` this fell through to the default "text", so
           * narrowing to one person's work meant typing their name and
           * spelling it the way the row does. A company runs a handful of
           * specialists, which is what `enum` is for.
           *
           * `filterValues` rather than leaning on `sortValue`, because the
           * empty string it returns for an unstaffed project is dropped from
           * the options list — and "who has nothing assigned yet" is the
           * question this column is most often opened to answer. Named the
           * same thing the cell prints.
           */
          filter: "enum",
          filterValues: (row) => [row.specialist ?? "Unassigned"],
          sortValue: (row) => row.specialist ?? "",
          cell: (row) =>
            row.specialist ? (
              <PersonCell
                name={row.specialist}
                avatarUrl={row.specialistAvatarUrl}
              />
            ) : (
              <span className="text-muted-foreground">Unassigned</span>
            ),
        },
        {
          header: "Project Progress",
          // A bar, not a number anyone types a range against — and sorting it
          // already answers the one question it was asked ("which are behind").
          // `false`, not a missing key: the default is a text filter, which is
          // worse than the number one it would replace.
          filter: false,
          sortValue: (row) => row.progress,
          cell: (row) => <ProgressBar value={row.progress} />,
        },
        {
          // The creator's Inactive / Edit / Delete (Nov 15); empty for anyone
          // else, same rule as the project page.
          header: "Actions",
          filter: false,
          sortValue: false,
          cell: (row) => (
            <ProjectRowActions project={row} mine={row.creatorId === viewer} />
          ),
        },
      ]}
    />
  );
}
