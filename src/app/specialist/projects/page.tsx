import type { Metadata } from "next";

import {
  DataTable,
  parsePage,
  parsePageSize,
} from "@/components/admin/data-table";
import { ExportProjectsCsv } from "@/components/portal/export-csv";
import { StatusBadge } from "@/components/portal/status-badge";
import { ProgressBar } from "@/components/portal/progress-bar";
import { ProjectDeadline } from "@/components/portal/project-deadline";
import { ProjectTabs } from "@/components/portal/project-tabs";
import { type ManagedProject, parseDeadline, scoped } from "@/lib/manager";
import { companyScope, scopeName, specialistApi } from "@/lib/specialist";
import { parseFilters } from "@/lib/table-filter";
import { parseProjectTab, projectTab, tabHref } from "@/lib/portal";

export const metadata: Metadata = { title: "Projects" };

/**
 * Projects — the work routed to this specialist, and nothing else. A project
 * reaches them through their speciality: the manager assigns the bookkeeping
 * jobs to a bookkeeper, payroll to a payroll specialist, and so on.
 *
 * Columns are the design's (docs/specialist-portal.md), minus its per-row `⋮`
 * menu — the specialist has no row-level action to put in one.
 */
export default async function SpecialistProjectsPage({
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
  }>;
}) {
  const {
    tab: rawTab,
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
  const projects = await specialistApi.projects(company);

  const scope = await scopeName(company);
  const tab = parseProjectTab(rawTab);
  const rows = projects.filter((p) => projectTab(p) === tab);

  return (
    <DataTable<ManagedProject>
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
          projects={projects}
          href={(t) => tabHref(scoped("/specialist/projects", company), t)}
        />
      }
      exportCsv={(filtered) => (
        <ExportProjectsCsv
          companyId={company}
          companyName={scope}
          filtered={filtered}
        />
      )}
      rows={rows}
      rowHref={(row) => scoped(`/specialist/projects/${row.id}`, company)}
      empty={
        tab !== "active"
          ? `No ${tab} projects.`
          : company
            ? "No projects assigned to you at this company."
            : "No projects assigned to you yet."
      }
      columns={[
        {
          header: "Project name",
          wrap: true,
          cell: (row) => <span className="font-medium">{row.name}</span>,
        },
        {
          header: "Status",
          filter: "enum",
          sortValue: (row) => row.status,
          cell: (row) => <StatusBadge status={row.status} />,
        },
        {
          header: "Deadline",
          filter: "date",
          sortValue: (row) => parseDeadline(row.deadline).getTime(),
          cell: (row) => (
            <ProjectDeadline deadline={row.deadline} status={row.status} />
          ),
        },
        {
          header: "Project progress",
          // A bar, not a number anyone types a range against — and sorting it
          // already answers the one question it was asked ("which are behind").
          // `false`, not a missing key: the default is a text filter, which is
          // worse than the number one it would replace.
          filter: false,
          sortValue: (row) => row.progress,
          cell: (row) => <ProgressBar value={row.progress} />,
        },
      ]}
    />
  );
}
