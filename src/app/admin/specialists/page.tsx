import type { Metadata } from "next";

import {
  DataTable,
  parsePage,
  parsePageSize,
} from "@/components/admin/data-table";
import { PersonCell } from "@/components/admin/initials-avatar";
import { StaffActiveSwitch } from "@/components/portal/record-controls";
import { listWindow, adminApi, type Specialist } from "@/lib/admin";
import { roles } from "@/lib/directory";
import { InviteSpecialist } from "./invite-specialist";
import { parseFilters } from "@/lib/table-filter";

export const metadata: Metadata = { title: "Specialists" };

export default async function SpecialistsPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    size?: string;
    sort?: string;
    dir?: string;
    f?: string | string[];
  }>;
}) {
  const { page: raw, size: rawSize, sort, dir, f } = await searchParams;
  const page = parsePage(raw);
  const size = parsePageSize(rawSize);

  const filters = parseFilters(f);
  // Filtering happens in the table, so it needs more than one page to filter.
  const scan = listWindow(page, filters.length > 0, size);
  const [{ rows, total }, catalog] = await Promise.all([
    adminApi.specialists(scan.page, scan.limit),
    // The role dropdown follows the backend's catalog. A failed fetch leaves it
    // empty rather than taking the list down with it.
    roles().catch(() => []),
  ]);
  const specialistRoles =
    catalog
      .find((r) => r.code === "SPECIALIST")
      ?.specificRoles.map((s) => s.name) ?? [];

  return (
    <DataTable<Specialist>
      title="Specialists"
      page={page}
      size={size}
      sort={sort}
      dir={dir}
      filters={filters}
      total={total}
      action={<InviteSpecialist roles={specialistRoles} />}
      rows={rows}
      rowHref={(row) => `/admin/specialists/${encodeURIComponent(row.email)}`}
      empty="No specialists yet. Invite one to get started."
      columns={[
        {
          header: "Name",
          sortValue: (row) => row.name,
          cell: (row) => <PersonCell name={row.name} avatarUrl={row.avatarUrl} />,
        },
        { header: "Service Specialty", cell: (row) => row.speciality },
        {
          header: "Email",
          cell: (row) => (
            <span className="text-muted-foreground">{row.email}</span>
          ),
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
                  manager={false}
                />
              </span>
            ),
        },
      ]}
    />
  );
}
