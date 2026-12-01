import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Payment } from "@/lib/billing";
import { formatMoney } from "@/lib/plans";
import { usDate } from "@/lib/portal";

const STATUS: Record<Payment["status"], { label: string; tone: "secondary" | "destructive" | "outline" }> = {
  PAID: { label: "Paid", tone: "secondary" },
  PENDING: { label: "Pending", tone: "outline" },
  FAILED: { label: "Failed", tone: "destructive" },
  REFUNDED: { label: "Refunded", tone: "outline" },
};

/**
 * Payment History (Dec 1), from `GET /billing/payments`: the customer's
 * Billing page and the admin's company page show the same table.
 */
export function PaymentHistory({ payments, more }: { payments: Payment[]; more: boolean }) {
  return (
    <section className="rounded-xl border border-border bg-card p-6">
      <h2 className="mb-4 text-sm font-semibold">Payment History</h2>
      {payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payments yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Date</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  Amount
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((p) => {
                const status = STATUS[p.status] ?? { label: p.status, tone: "outline" as const };
                return (
                  <TableRow key={p.paymentId}>
                    <TableCell className="tabular-nums">{usDate(p.paidAt ?? p.createdAt)}</TableCell>
                    <TableCell>
                      <Badge variant={status.tone}>{status.label}</Badge>
                      {p.status === "FAILED" && p.failureReason ? (
                        <span className="ml-2 text-xs text-muted-foreground">{p.failureReason}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatMoney(p.amountPaidMinor, p.currency)}
                      {p.amountRefundedMinor > 0 ? (
                        <span className="block text-xs text-muted-foreground">
                          {formatMoney(p.amountRefundedMinor, p.currency)} refunded
                        </span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {more ? (
        <p className="mt-3 text-xs text-muted-foreground">Showing the latest {payments.length} payments.</p>
      ) : null}
    </section>
  );
}
