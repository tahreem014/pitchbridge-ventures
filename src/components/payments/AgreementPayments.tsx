import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CreditCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { PaymentItem, STATUS_LABELS, fetchAgreementPayments, formatPayment, scheduleStatus } from "@/lib/payments";
import { formatWhen } from "@/lib/pitchAccess";
import { cn } from "@/lib/utils";

const STYLES: Record<PaymentItem["status"], string> = {
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  successful: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  failed: "bg-destructive/15 text-destructive",
  cancelled: "bg-muted text-muted-foreground",
};

export const PaymentStatusBadge = ({ status }: { status: PaymentItem["status"] }) => (
  <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium", STYLES[status])}>{STATUS_LABELS[status]}</span>
);

interface Props {
  agreementId: string;
  schedule: { due_date: string; amount: number; note?: string }[];
  /** True for the party who pays. Only they get a Pay button. */
  canPay: boolean;
  currency?: string;
}

// Payment schedule and payment history of an executed agreement that has an agreed payment.
export const AgreementPayments = ({ agreementId, schedule, canPay, currency = "PKR" }: Props) => {
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => fetchAgreementPayments(agreementId).then(p => { if (live) { setPayments(p); setError(null); } }).catch(e => { if (live) setError((e as Error).message); });
    load();
    const channel = supabase.channel(`agreement-payments:${agreementId}:${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "payments", filter: `agreement_id=eq.${agreementId}` }, load)
      .subscribe();
    return () => { live = false; supabase.removeChannel(channel); };
  }, [agreementId]);

  const rows = scheduleStatus(schedule, payments);

  return (
    <Card className="glass-card p-6" data-testid="agreement-payments">
      <div className="flex items-center gap-2">
        <CreditCard className="h-5 w-5 text-muted-foreground" />
        <h3 className="font-display text-lg font-semibold">Payments</h3>
        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-300">Sandbox</span>
      </div>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      <ul className="mt-4 divide-y divide-border">
        {rows.map(r => (
          <li key={r.index} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div>
              <div className="font-medium">Payment {r.index + 1}{r.note ? ` - ${r.note}` : ""}</div>
              <div className="text-xs text-muted-foreground">Due {r.dueDate}</div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-display font-semibold">{formatPayment(r.amount, currency)}</span>
              {r.paid ? <PaymentStatusBadge status="successful" />
                : r.open ? <Link to={`/app/payments/${r.open.id}`}><PaymentStatusBadge status="pending" /></Link>
                : canPay ? <Link to={`/app/agreements/${agreementId}/pay/${r.index}`}><Button size="sm" className="bg-gradient-primary">Pay now</Button></Link>
                : <span className="text-xs text-muted-foreground">Not paid yet</span>}
            </div>
          </li>
        ))}
      </ul>

      {payments.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Payment history</div>
          <ul className="space-y-2">
            {payments.map(p => (
              <li key={p.id}>
                <Link to={`/app/payments/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-4 py-2.5 text-sm hover:bg-muted">
                  <span>{p.reference} <span className="text-xs text-muted-foreground">{formatWhen(p.createdAt)}</span></span>
                  <span className="flex items-center gap-2">{formatPayment(p.amount, p.currency)} <PaymentStatusBadge status={p.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
};
