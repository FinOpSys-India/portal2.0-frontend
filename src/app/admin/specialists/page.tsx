import type { Metadata } from "next";

import {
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
  parseStatusTab,
  type Specialist,
} from "@/lib/admin";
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
    tab?: string;
  }>;
}) {
  const { page: raw, size: rawSize, sort, dir, f, tab: rawTab } =
    await searchParams;
  const page = parsePage(raw);
  const size = parsePageSize(rawSize);
  const tab = parseStatusTab(rawTab);

  const [{ rows: people }, catalog] = await Promise.all([
    everyRow(adminApi.specialists),
    // The role dropdown follows the backend's catalog. A failed fetch leaves it
    // empty rather than taking the list down with it.
    roles().catch(() => []),
  ]);
  const rows = people.filter((p) => p.inactive === (tab === "inactive"));
  const specialistRoles =
    catalog
      .find((r) => r.code === "SPECIALIST")
      // FP&A (`SPECIALIST_4`) hidden (Dec 3): it duplicates Analytics, and no
      // sellable service maps to it, so its specialists could never be assigned.
      ?.specificRoles.filter((s) => s.code !== "SPECIALIST_4")
      // Sentence case for the dropdown ("Accounts payable specialist"),
      // acronyms kept ("AP specialist"). resolveRoleIds matches it case-blind.
      .map((s) => s.name.replace(/ ([A-Z][a-z]+)/g, (_, word: string) => ` ${word.toLowerCase()}`)) ?? [];

  return (
    <DataTable<Specialist>
      title="Specialists"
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
          path="/admin/specialists"
          label="Specialist status"
        />
      }
      action={<InviteSpecialist roles={specialistRoles} />}
      rows={rows}
      rowHref={(row) => `/admin/specialists/${encodeURIComponent(row.email)}`}
      empty={
        tab === "active"
          ? "No specialists yet. Invite one to get started."
          : "No inactive specialists."
      }
      columns={[
        {
          header: "Name",
          sortValue: (row) => row.name,
          cell: (row) => <PersonCell name={row.name} avatarUrl={row.avatarUrl} />,
        },
        { header: "Service specialty", wrap: true, cell: (row) => row.speciality },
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
