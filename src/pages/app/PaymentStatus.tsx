import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { PaymentItem, STATUS_LABELS, cancelPayment, fetchPayment, formatPayment, verifyPayment } from "@/lib/payments";
import { formatWhen } from "@/lib/pitchAccess";

// Where Safepay sends the shopper back. The query string (?return=1 or ?cancelled=1) only decides which message is
// shown while we wait; the payment's real state always comes from the database after the server has asked Safepay.
const PaymentStatus = () => {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { user } = useAuth();
  const [payment, setPayment] = useState<PaymentItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameBack = params.get("return") === "1";
  const cancelledReturn = params.get("cancelled") === "1";

  const refresh = useCallback(async (confirm: boolean) => {
    if (!id) return;
    try {
      if (confirm) {
        setChecking(true);
        try { setPayment(await verifyPayment(id)); } catch (e) { setError((e as Error).message); }
        setChecking(false);
      }
      const current = await fetchPayment(id);
      setPayment(current);
      if (!current) setError("Payment not found");
    } catch (e) {
      setError((e as Error).message);
    }
    setLoading(false);
  }, [id]);

  // On arrival, and while it is pending, ask the server to confirm with Safepay (the webhook may get there first).
  useEffect(() => { refresh(true); }, [refresh]);
  useEffect(() => {
    if (!id) return;
    const channel = supabase.channel(`payment:${id}:${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "payments", filter: `id=eq.${id}` }, () => { refresh(false); })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [id, refresh]);

  const onCancel = async () => {
    if (!id) return;
    try { setPayment(await cancelPayment(id)); toast.success("Payment cancelled"); } catch (e) { toast.error((e as Error).message); }
  };

  const status = payment?.status;
  const mine = !!payment && payment.payerId === user?.id;

  return (
    <AppShell title="Payment">
      <div className="mx-auto max-w-2xl animate-fade-in space-y-5 p-6 md:p-8">
        <Link to={payment ? `/app/agreements/${payment.agreementId}` : "/app/agreements"} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to the agreement
        </Link>

        {loading ? <Skeleton className="h-80 w-full rounded-2xl" /> : !payment ? (
          <Card className="glass-card p-10 text-center"><div className="font-display text-lg font-semibold">{error ?? "Payment not found"}</div></Card>
        ) : (
          <Card className="glass-card overflow-hidden p-0" data-testid="payment-status" data-status={status}>
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-6 py-4">
              <Logo />
              <span className="text-xs text-muted-foreground">Reference {payment.reference}</span>
            </div>
            <div className="space-y-5 p-6">
              <div className="flex items-center gap-3">
                {status === "successful" ? <CheckCircle2 className="h-9 w-9 text-emerald-600" />
                  : status === "pending" ? (checking ? <Loader2 className="h-9 w-9 animate-spin text-sky-600" /> : <Clock className="h-9 w-9 text-amber-600" />)
                  : <XCircle className="h-9 w-9 text-destructive" />}
                <div>
                  <div className="font-display text-2xl font-bold">
                    {status === "successful" ? "Payment successful" : status === "failed" ? "Payment failed" : status === "cancelled" ? "Payment cancelled" : checking ? "Confirming your payment..." : "Payment pending"}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {status === "successful" ? `Confirmed by Safepay${payment.paidAt ? ` on ${formatWhen(payment.paidAt)}` : ""}.`
                      : status === "failed" ? (payment.failureReason ?? "Safepay could not complete the payment. You were not charged.")
                      : status === "cancelled" ? (cancelledReturn ? "You left the secure payment page. Nothing was charged." : payment.failureReason ?? "Nothing was charged.")
                      : cameBack ? "Thanks. We are waiting for Safepay to confirm the payment. This page updates by itself." : "This payment has not been completed yet."}
                  </div>
                </div>
              </div>

              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-xl bg-muted/50 px-4 py-3"><dt className="text-xs text-muted-foreground">Amount</dt><dd className="font-display text-lg font-semibold">{formatPayment(payment.amount, payment.currency)}</dd></div>
                <div className="rounded-xl bg-muted/50 px-4 py-3"><dt className="text-xs text-muted-foreground">Status</dt><dd className="font-medium">{STATUS_LABELS[payment.status]}</dd></div>
                <div className="rounded-xl bg-muted/50 px-4 py-3 sm:col-span-2"><dt className="text-xs text-muted-foreground">Purpose</dt><dd className="font-medium">{payment.purpose}</dd></div>
              </dl>

              <div className="flex flex-wrap gap-2">
                {(status === "failed" || status === "cancelled") && mine && (
                  <Link to={`/app/agreements/${payment.agreementId}/pay/${payment.scheduleIndex}`}><Button className="bg-gradient-primary">Try again</Button></Link>
                )}
                {status === "pending" && (
                  <>
                    <Button variant="outline" disabled={checking} onClick={() => refresh(true)}>Check status</Button>
                    {mine && <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={onCancel}>Cancel payment</Button>}
                  </>
                )}
                <Link to={`/app/agreements/${payment.agreementId}`}><Button variant="outline">View agreement</Button></Link>
              </div>
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
};

export default PaymentStatus;
