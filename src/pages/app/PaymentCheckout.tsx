import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { Logo } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/useAuth";
import { AgreementItem, fetchAgreement } from "@/lib/agreements";
import { fetchAgreementPayments, formatPayment, scheduleStatus, startPayment } from "@/lib/payments";

// The branded step before the secure card page: shows exactly what is being paid and to whom, then hands over to
// Safepay for card entry and 3-D Secure. The amount shown here is read from the signed agreement; the server decides
// the real amount again when the payment starts, so nothing on this page can change it.
const PaymentCheckout = () => {
  const { id, index } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [agreement, setAgreement] = useState<AgreementItem | null>(null);
  const [paidAlready, setPaidAlready] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const itemIndex = Number(index);

  useEffect(() => {
    if (!id) return;
    let live = true;
    (async () => {
      try {
        const found = await fetchAgreement(id);
        const payments = await fetchAgreementPayments(id);
        if (!live) return;
        setAgreement(found?.agreement ?? null);
        setPaidAlready(scheduleStatus(found?.agreement.terms.schedule ?? [], payments)[itemIndex]?.paid != null);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
      if (live) setLoading(false);
    })();
    return () => { live = false; };
  }, [id, itemIndex]);

  const item = agreement?.terms.schedule?.[itemIndex];
  const canPay = !!agreement && !!user && agreement.status === "executed" && agreement.amount != null && agreement.investor.id === user.id && !!item && !paidAlready;

  const onPay = async () => {
    if (!id) return;
    setRedirecting(true);
    try {
      const { checkoutUrl } = await startPayment(id, itemIndex);
      window.location.assign(checkoutUrl); // Safepay's secure page collects the card and runs 3-D Secure
    } catch (e) {
      toast.error((e as Error).message);
      setRedirecting(false);
    }
  };

  return (
    <AppShell title="Payment">
      <div className="mx-auto max-w-2xl animate-fade-in space-y-5 p-6 md:p-8">
        <Link to={`/app/agreements/${id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to the agreement
        </Link>

        {loading ? (
          <Skeleton className="h-96 w-full rounded-2xl" />
        ) : error || !agreement || !item ? (
          <Card className="glass-card p-10 text-center">
            <div className="font-display text-lg font-semibold">{error ? "We could not load this payment" : "Payment not found"}</div>
            <p className="mt-1 text-sm text-muted-foreground">{error ?? "It may not exist, or it belongs to other people."}</p>
          </Card>
        ) : (
          <Card className="glass-card overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-6 py-4">
              <Logo />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">Sandbox: no real money</span>
            </div>
            <div className="space-y-6 p-6">
              <div>
                <div className="text-sm text-muted-foreground">Amount due</div>
                <div className="font-display text-4xl font-bold" data-testid="amount">{formatPayment(item.amount, import.meta.env.VITE_PAYMENT_CURRENCY ?? "PKR")}</div>
              </div>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-xl bg-muted/50 px-4 py-3"><dt className="text-xs text-muted-foreground">Purpose</dt><dd className="font-medium">Payment {itemIndex + 1} of {agreement.terms.schedule.length} for {agreement.ideaTitle ?? "the agreement"}{item.note ? ` - ${item.note}` : ""}</dd></div>
                <div className="rounded-xl bg-muted/50 px-4 py-3"><dt className="text-xs text-muted-foreground">Paid to</dt><dd className="font-medium">{agreement.founder.name}</dd></div>
                <div className="rounded-xl bg-muted/50 px-4 py-3"><dt className="text-xs text-muted-foreground">Agreement</dt><dd className="font-medium">Version {agreement.version}, fully signed</dd></div>
                <div className="rounded-xl bg-muted/50 px-4 py-3"><dt className="text-xs text-muted-foreground">Due date</dt><dd className="font-medium">{item.due_date}</dd></div>
              </dl>

              <div className="flex gap-3 rounded-xl border border-border px-4 py-3 text-sm">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <p className="text-muted-foreground">
                  You enter your card on Safepay's secure payment page and confirm it with your bank (3-D Secure). PitchBridge never sees or stores your card number, expiry or security code.
                </p>
              </div>

              {paidAlready ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 px-4 py-3 text-sm">This payment has already been made.</div>
              ) : !canPay ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-sm">Only the paying party of a fully signed agreement can make this payment.</div>
              ) : null}

              <Button className="w-full bg-gradient-primary" size="lg" disabled={!canPay || redirecting} onClick={onPay}>
                {redirecting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Opening the secure payment page...</> : <><Lock className="mr-2 h-4 w-4" /> Pay now</>}
              </Button>
              <Button variant="ghost" className="w-full" disabled={redirecting} onClick={() => navigate(`/app/agreements/${id}`)}>Cancel</Button>
            </div>
          </Card>
        )}
      </div>
    </AppShell>
  );
};

export default PaymentCheckout;
