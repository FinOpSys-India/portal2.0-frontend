import type { Metadata } from "next";
import { notFound } from "next/navigation";

import {
  CompanyActiveSwitch,
  DeleteCompany,
} from "@/components/portal/record-controls";
import { PageHeader } from "@/components/portal/portal-shell";
import { ReassignmentBanner } from "@/components/portal/reassignment";
import { CopyText } from "@/components/admin/copy-text";
import { DetailRow, DetailSection } from "@/components/admin/detail";
import { AvatarStack } from "@/components/admin/initials-avatar";
import {
  SortableHeadRow,
  sortRows,
  type SortableColumn,
} from "@/components/admin/data-table";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { adminApi, type CompanyPlan } from "@/lib/admin";
import { countryLabel, formatEin } from "@/lib/company";
import { canChange, payments, planCatalog } from "@/lib/billing";
import { PaymentHistory } from "@/components/portal/payment-history";
import { SubscriptionChanges } from "@/components/portal/subscription-changes";
import { AssignManager } from "../assign-manager";
import { CustomOffer } from "../custom-offer";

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
 * Company detail. Read-only: the customer owns this data.
 *
 * 1.0 renders the address fields as `disabled` inputs pre-filled with sample
 * text (1234 Elm Street, Springfield, IL) that looks like real data but is
 * placeholder. Shown here as plain values, so empty reads as empty.
 */
export default async function CompanyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sort?: string; dir?: string }>;
}) {
  const [{ id }, { sort, dir }] = await Promise.all([params, searchParams]);
  const [company, catalog, history] = await Promise.all([
    adminApi.company(decodeURIComponent(id)),
    planCatalog(),
    // A failed history read leaves the rest of the page standing.
    payments(decodeURIComponent(id)).catch(() => null),
  ]);

  if (!company) notFound();

  // Who can take over (Nov 17): admin reassigns a company's manager at any
  // time. The options ride on the companies response, so one row of it is
  // enough.
  const reassignable = Boolean(company.accountingManager) && !company.inactive;
  const managers = reassignable
    ? (await adminApi.companies(1, 1)).managers
    : [];

  return (
    <>
      <PageHeader
        title={company.name}
        action={
          <span className="flex flex-wrap items-center gap-4">
            <CompanyActiveSwitch
              companyId={company.id}
              name={company.name}
              inactive={company.inactive}
              // Once inactive, this page is refused like everything under it.
              leaveTo="/admin/companies"
            />
            {/* Admin has master access to delete (Sir, Q2). */}
            <DeleteCompany
              companyId={company.id}
              name={company.name}
              services={company.activeServices.length}
              billingDate={company.billingDate}
              counts={company.counts}
              after="/admin/companies"
            />
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-6">
        {company.managerInactive && !company.inactive ? (
          <ReassignmentBanner detail={company.accountingManager ?? ""}>
            <AssignManager
              companyId={company.id}
              companyName={company.name}
              managers={managers}
              replacing={company.accountingManager ?? undefined}
              replacingAvatarUrl={company.managerAvatarUrl}
              label="Reassign"
            />
          </ReassignmentBanner>
        ) : null}

        <DetailSection title="General Information">
          <DetailRow label="Company Name" value={company.name} />
          <DetailRow
            label="Company Email"
            value={
              company.email && (
                <CopyText value={company.email} label="Copy company email" />
              )
            }
          />
          <DetailRow label="EIN" value={formatEin(company.enNumber)} />
          <DetailRow label="Owner" value={company.owner} />
          <DetailRow
            label="Accounting Manager"
            value={
              // An Inactive manager's Reassign is in the banner above.
              reassignable && !company.managerInactive ? (
                <AssignManager
                  companyId={company.id}
                  companyName={company.name}
                  managers={managers}
                  replacing={company.accountingManager ?? undefined}
                  replacingAvatarUrl={company.managerAvatarUrl}
                />
              ) : (
                company.accountingManager
              )
            }
          />
          <DetailRow label="Next Billing Date" value={company.billingDate} />
        </DetailSection>

        <DetailSection title="Address">
          <DetailRow label="Address" value={company.addressLine1} />
          <DetailRow label="City" value={company.city} />
          <DetailRow label="State" value={company.state} />
          <DetailRow label="ZIP Code" value={company.zip} />
          <DetailRow label="Country" value={countryLabel(company.country)} />
        </DetailSection>

        <section className="rounded-xl border border-border bg-card p-6">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold">Current Plans</h2>
            {company.inactive ? null : company.subscription ? (
              canChange(company.subscription) ? (
                <SubscriptionChanges
                  companyId={company.id}
                  lines={company.subscription.lines}
                  catalog={catalog}
                  renewsOn={company.billingDate ?? "the renewal date"}
                  payer={{ you: false, company: company.name }}
                />
              ) : null
            ) : (
              <CustomOffer
                size="sm"
                catalog={catalog}
                companyId={company.id}
                companies={[
                  {
                    id: company.id,
                    name: company.name,
                    owner: company.owner,
                    activeServices: company.activeServices,
                  },
                ]}
              />
            )}
          </div>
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

        {history ? <PaymentHistory payments={history.payments} more={history.more} /> : null}
      </div>
    </>
  );
}
