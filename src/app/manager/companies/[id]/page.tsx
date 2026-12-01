import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { DetailRow, DetailSection } from "@/components/admin/detail";
import { AvatarStack } from "@/components/admin/initials-avatar";
import { PageHeader } from "@/components/portal/portal-shell";
import { FrozenNotice } from "@/components/portal/record-controls";
import { ReassignmentBanner } from "@/components/portal/reassignment";
import { AssignCompanySpecialist } from "@/components/manager/assign-company-specialist";
import {
  SortableHeadRow,
  sortRows,
  type SortableColumn,
} from "@/components/admin/data-table";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import type { CompanyPlan } from "@/lib/admin";
import { managerApi, scopeSwitch, scoped } from "@/lib/manager";
import { countryLabel, formatEin } from "@/lib/company";

const PLAN_COLUMNS: SortableColumn<CompanyPlan>[] = [
  { header: "Service", sortValue: (plan) => plan.service },
  { header: "Current Plan", sortValue: (plan) => plan.plan ?? "" },
  {
    header: "Amount",
    className: "text-right",
    // "$1,200" — text order puts $99 above $1,200.
    sortValue: (plan) => Number(plan.amount.replace(/[^0-9.]/g, "")) || 0,
  },
];

export const metadata: Metadata = { title: "Company" };

/**
 * Company Details — Basic Details, Full Address, Current Plans, in 1.0's
 * order (am-09-company-detail.png).
 *
 * The EIN is the one field a manager can write in 1.0, and 1.0 gives it no
 * Save button, so an edit either autosaves on blur or is silently discarded.
 * Read-only here until that is settled: an input with nowhere to commit is
 * worse than a value.
 */
export default async function ManagerCompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ company?: string; sort?: string; dir?: string }>;
}) {
  const [{ id }, { company: picked, sort, dir }] = await Promise.all([
    params,
    searchParams,
  ]);

  /*
   * THE RECORD ON THIS PAGE *IS* A COMPANY, so the switcher moves the page and
   * not just the query — and it moves it to the chosen company's own detail
   * rather than back to the list, which for a scoped list is one row anyway.
   */
  const elsewhere = scopeSwitch({
    picked,
    owners: [id],
    stay: `/manager/companies/${encodeURIComponent(id)}`,
    leave: (to) => scoped(`/manager/companies/${encodeURIComponent(to)}`, to),
  });
  if (elsewhere) redirect(elsewhere);

  const company = await managerApi.company(id);

  if (!company) notFound();

  if (company.inactive) {
    return (
      <>
        <PageHeader title="Company Details" description={company.name} />
        <FrozenNotice>
          This company is inactive, so nothing under it can be opened until an
          administrator makes it active again.
        </FrozenNotice>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Company Details" description={company.name} />

      <div className="grid grid-cols-1 gap-6">
        {company.inactiveSpecialists.length > 0 ? (
          <ReassignmentBanner detail={company.inactiveSpecialists.join("; ")}>
            <AssignCompanySpecialist
              companyId={company.id}
              companyName={company.name}
              assigned={company.specialists}
              label="Reassign"
            />
          </ReassignmentBanner>
        ) : null}

        <DetailSection title="General Information">
          <DetailRow label="Company Name" value={company.name} />
          <DetailRow label="Company Email" value={company.email} />
          <DetailRow label="EIN" value={formatEin(company.enNumber)} />
        </DetailSection>

        <DetailSection title="Address">
          <DetailRow label="Address" value={company.addressLine1} />
          <DetailRow label="City" value={company.city} />
          <DetailRow label="State" value={company.state} />
          <DetailRow label="ZIP Code" value={company.zip} />
          <DetailRow label="Country" value={countryLabel(company.country)} />
        </DetailSection>

        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="mb-4 text-sm font-semibold">Current Plans</h2>
          <div className="overflow-hidden rounded-lg border border-border">
            <Table>
              <SortableHeadRow columns={PLAN_COLUMNS} sort={sort} dir={dir} />
              <TableBody>
                {sortRows(company.plans, PLAN_COLUMNS, sort, dir).map(
                  (plan) => (
                    <TableRow key={plan.service}>
                      <TableCell className="font-medium">
                        {plan.service}
                      </TableCell>
                      <TableCell>{plan.plan}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {plan.amount}
                      </TableCell>
                    </TableRow>
                  ),
                )}
              </TableBody>
            </Table>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">
            <span className="text-sm text-muted-foreground">Team Members</span>
            <AvatarStack people={company.teamMembers} max={6} />
          </div>
        </section>
      </div>
    </>
  );
}
