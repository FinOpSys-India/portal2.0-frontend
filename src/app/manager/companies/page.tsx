import type { Metadata } from "next";

import {
  DataTable,
  ListCell,
  parsePage,
  parsePageSize,
} from "@/components/admin/data-table";
import { AvatarStack, PersonCell } from "@/components/admin/initials-avatar";
import { Badge } from "@/components/ui/badge";
import { AssignCompanySpecialist } from "@/components/manager/assign-company-specialist";
import {
  companyScope,
  managerApi,
  scoped,
  type ClientCompany,
} from "@/lib/manager";
import { dateKey, withTeammates } from "@/lib/portal";
import { parseFilters } from "@/lib/table-filter";

export const metadata: Metadata = { title: "Companies" };

/**
 * Companies, narrowed to the header switcher.
 *
 * 1.0 leaves this page unscoped — it is the only cross-company view there —
 * but the switcher scopes the whole portal here, so leaving one page out would
 * make the selection mean something different depending on where you stood.
 * The switcher itself still lists every company, which is how you move between
 * them.
 */
export default async function ManagerCompaniesPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    size?: string;
    company?: string;
    sort?: string;
    dir?: string;
    f?: string | string[];
  }>;
}) {
  const {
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
  // No specialist roster here anymore: the staffing dialog asks the server for
  // its own options when it opens, which spared this page a directory sweep per
  // company on every load.
  const all = await managerApi.companies();

  const scopedRows = company ? all.filter((c) => c.id === company) : all;
  // The column's faces include the customer's own teammates, which no company
  // read carries — one request per row, and this list is one row wide.
  // Inactive companies follow by name only: frozen, nothing under them read.
  const companies = [
    ...(await withTeammates(scopedRows.filter((c) => !c.inactive))),
    ...all.filter((c) => c.inactive),
  ];

  return (
    <DataTable<ClientCompany>
      title="Companies"
      page={page}
      size={size}
      sort={sort}
      dir={dir}
      filters={parseFilters(f)}
      total={companies.length}
      rows={companies}
      // An inactive company is frozen (Nov 16): its name shows, it doesn't open.
      rowHref={(row) =>
        row.inactive
          ? undefined
          : scoped(`/manager/companies/${encodeURIComponent(row.id)}`, company)
      }
      empty="No companies assigned to you yet."
      columns={[
        {
          header: "Company name",
          wrap: true,
          // A checklist, like every other place a list is narrowed by company:
          // picking three companies is one filter, where Contains can only ask
          // about one spelling at a time.
          filter: "enum",
          sortValue: (row) => row.name,
          cell: (row) => (
            <span className="inline-flex items-center gap-2 font-medium">
              {row.name}
              {row.inactive && <Badge variant="secondary">Inactive</Badge>}
            </span>
          ),
        },
        {
          header: "Company owner",
          sortValue: (row) => row.owner,
          cell: (row) => <PersonCell name={row.owner} avatarUrl={row.ownerAvatarUrl} />,
        },
        {
          header: "Active services",
          sortValue: (row) => row.activeServices.join(", "),
          filter: "list",
          filterValues: (row) => row.activeServices,
          cell: (row) => <ListCell items={row.activeServices} />,
        },
        {
          // Blank until a subscription starts, same as 1.0.
          header: "Next billing date",
          filter: "date",
          sortValue: (row) => dateKey(row.billingDate),
          cell: (row) => (
            <span className="tabular-nums">{row.billingDate ?? ""}</span>
          ),
        },
        {
          header: "Team members",
          // Searched by NAME: the question asked of this column is "which
          // companies is Dana on?", never "which have at least four faces".
          // The cell is an avatar stack, so the names come over separately.
          filter: "text",
          filterValues: (row) => row.teamMembers.map((person) => person.name),
          sortValue: (row) => row.teamMembers.length,
          cell: (row) => <AvatarStack people={row.teamMembers} />,
        },
        {
          header: "Assigned specialists",
          wrap: true,
          // Names once staffed, an Assign button until then. Nothing to order
          // by either way.
          sortValue: false,
          cell: (row) =>
            row.inactive ? null : (
              <span className="flex flex-wrap items-center gap-2">
                <AssignCompanySpecialist
                  companyId={row.id}
                  companyName={row.name}
                  assigned={row.specialists}
                />
                {/* A specialist made Inactive (Nov 17) is still named, marked
                    "(inactive)", until the manager reassigns the company. */}
                {row.inactiveSpecialists.length > 0 ? (
                  <Badge variant="destructive">Needs reassignment</Badge>
                ) : null}
              </span>
            ),
        },
      ]}
    />
  );
}
