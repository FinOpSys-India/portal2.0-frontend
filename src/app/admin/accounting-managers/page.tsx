import type { Metadata } from "next";

import {
  ChipsCell,
  DataTable,
  parsePage,
  parsePageSize,
} from "@/components/admin/data-table";
import { PersonCell } from "@/components/admin/initials-avatar";
import { StaffActiveSwitch } from "@/components/portal/record-controls";
import { StatusTabs } from "@/components/admin/status-tabs";
import {
  adminApi,
  everyRow,
  FILTER_SCAN,
  parseStatusTab,
  type AccountingManager,
} from "@/lib/admin";
import { InviteManager } from "./invite-manager";
import { parseFilters } from "@/lib/table-filter";

export const metadata: Metadata = { title: "Accounting Managers" };

export default async function AccountingManagersPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    size?: string;
    sort?: string;
    dir?: string;
    f?: string | string[];
    tab?: string;
  }>;
}) {
  const { page: raw, size: rawSize, sort, dir, f, tab: rawTab } =
    await searchParams;
  const page = parsePage(raw);
  const size = parsePageSize(rawSize);
  const tab = parseStatusTab(rawTab);

  // Every company, not only those already assigned to a manager on this page —
  // the point of the checklist is to find who has one you are looking for.
  const [{ rows: people }, companies] = await Promise.all([
    everyRow(adminApi.accountingManagers),
    adminApi.companies(1, FILTER_SCAN),
  ]);
  const rows = people.filter((p) => p.inactive === (tab === "inactive"));

  return (
    <DataTable<AccountingManager>
      title="Accounting Managers"
      page={page}
      size={size}
      sort={sort}
      dir={dir}
      filters={parseFilters(f)}
      total={rows.length}
      tabs={
        <StatusTabs
          current={tab}
          rows={people}
          path="/admin/accounting-managers"
          label="Accounting manager status"
        />
      }
      action={<InviteManager />}
      rows={rows}
      rowHref={(row) => `/admin/accounting-managers/${encodeURIComponent(row.email)}`}
      empty={
        tab === "active"
          ? "No accounting managers yet."
          : "No inactive accounting managers."
      }
      columns={[
        {
          header: "Name",
          sortValue: (row) => row.name,
          cell: (row) => <PersonCell name={row.name} avatarUrl={row.avatarUrl} />,
        },
        {
          header: "Email",
          cell: (row) => (
            <span className="text-muted-foreground">{row.email}</span>
          ),
        },
        // LAST, and after Email. Who someone is and how to reach them are one
        // fact each and sit together; the companies are a set that wraps to as
        // many lines as it needs, and a wrapping cell between two short ones
        // pushed Email to the far edge of the screen.
        {
          header: "Assigned Companies",
          sortValue: (row) => row.companies.join(", "),
          filter: "list",
          filterValues: (row) => row.companies,
          filterOptions: companies.rows.map((company) => company.name),
          cell: (row) => <ChipsCell items={row.companies} />,
        },
        {
          // Inactive, never deleted (Sir, Q17). Last, like every Actions column.
          header: "Status",
          filter: "enum",
          sortValue: (row) =>
            row.invited ? "Invited" : row.inactive ? "Inactive" : "Active",
          // No switch until they sign up: the server refuses one (409).
          cell: (row) =>
            row.invited ? (
              <span className="text-sm text-muted-foreground">Invited</span>
            ) : (
              // Lifted over the row's stretched link, as in `CompanyRowActions`.
              <span className="relative z-10">
                <StaffActiveSwitch
                  userId={row.userId}
                  name={row.name}
                  inactive={row.inactive}
                  manager={true}
                />
              </span>
            ),
        },
      ]}
    />
  );
}
