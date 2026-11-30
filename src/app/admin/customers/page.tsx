import type { Metadata } from "next";

import {
  ChipsCell,
  DataTable,
  parsePage,
  parsePageSize,
} from "@/components/admin/data-table";
import { PersonCell } from "@/components/admin/initials-avatar";
import { RoleBadge } from "@/components/admin/role-badge";
import { StatusTabs } from "@/components/admin/status-tabs";
import {
  adminApi,
  everyRow,
  FILTER_SCAN,
  parseStatusTab,
  type Customer,
} from "@/lib/admin";
import { InviteCustomer } from "./invite-customer";
import { parseFilters } from "@/lib/table-filter";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({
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

  // The company checklist names EVERY company, not only the ones held by the
  // customers on this page — a filter that can only offer what is already on
  // screen is a filter for a list you have already read. One request, in
  // parallel with the rows.
  const [{ rows: customers }, companies] = await Promise.all([
    everyRow(adminApi.customers),
    adminApi.companies(1, FILTER_SCAN),
  ]);
  const rows = customers.filter((c) => c.inactive === (tab === "inactive"));

  return (
    <DataTable<Customer>
      title="Customers"
      page={page}
      size={size}
      sort={sort}
      dir={dir}
      filters={parseFilters(f)}
      total={rows.length}
      tabs={
        <StatusTabs
          current={tab}
          rows={customers}
          path="/admin/customers"
          label="Customer status"
        />
      }
      action={<InviteCustomer />}
      rows={rows}
      rowHref={(row) => `/admin/customers/${encodeURIComponent(row.email)}`}
      empty={
        tab === "active"
          ? "No customers yet. Invite one to get started."
          : "No inactive customers."
      }
      columns={[
        {
          header: "Name",
          sortValue: (row) => row.name,
          cell: (row) => <PersonCell name={row.name} avatarUrl={row.avatarUrl} />,
        },
        {
          header: "Role",
          filter: "enum",
          sortValue: (row) => row.role,
          // Muted throughout: role is a label, not a status worth shouting.
          // Owner keeps a faint brand tint so the two stay distinguishable.
          cell: (row) => <RoleBadge role={row.role} />,
        },
        {
          header: "Email",
          cell: (row) => (
            <span className="text-muted-foreground">{row.email}</span>
          ),
        },
        {
          // Plural, and one chip each: a customer can belong to several
          // companies, and they are separate records rather than one name.
          header: "Companies",
          sortValue: (row) => row.companies.join(", "),
          filter: "list",
          filterValues: (row) => row.companies,
          filterOptions: companies.rows.map((company) => company.name),
          cell: (row) => <ChipsCell items={row.companies} />,
        },
      ]}
    />
  );
}
