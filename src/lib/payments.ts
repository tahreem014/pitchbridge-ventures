import { supabase } from "@/integrations/supabase/client";

export type PaymentStatus = "pending" | "successful" | "failed" | "cancelled";

export interface PaymentItem {
  id: string;
  agreementId: string;
  scheduleIndex: number;
  payerId: string;
  payeeId: string;
  amount: number;
  currency: string;
  purpose: string;
  reference: string;
  status: PaymentStatus;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

export const STATUS_LABELS: Record<PaymentStatus, string> = { pending: "Pending", successful: "Successful", failed: "Failed", cancelled: "Cancelled" };

interface PaymentRow {
  id: string; agreement_id: string; schedule_index: number; payer_id: string; payee_id: string; amount: number | string; currency: string;
  purpose: string; reference: string; status: string; failure_reason: string | null; paid_at: string | null; created_at: string;
}

export const toPayment = (r: PaymentRow): PaymentItem => ({
  id: r.id, agreementId: r.agreement_id, scheduleIndex: r.schedule_index, payerId: r.payer_id, payeeId: r.payee_id,
  amount: Number(r.amount), currency: r.currency, purpose: r.purpose, reference: r.reference,
  status: (["pending", "successful", "failed", "cancelled"].includes(r.status) ? r.status : "pending") as PaymentStatus,
  failureReason: r.failure_reason, paidAt: r.paid_at, createdAt: r.created_at,
});

/** "PKR 5,700.00" - the currency is the payment's own, not an assumed dollar sign. */
export const formatPayment = (amount: number, currency: string) =>
  `${currency} ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`;

export async function fetchPayment(id: string): Promise<PaymentItem | null> {
  const { data, error } = await supabase.from("payments").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toPayment(data as PaymentRow) : null;
}

/** Payment history for one agreement, newest first. RLS limits it to the two parties. */
export async function fetchAgreementPayments(agreementId: string): Promise<PaymentItem[]> {
  const { data, error } = await supabase.from("payments").select("*").eq("agreement_id", agreementId).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as PaymentRow[]).map(toPayment);
}

export async function fetchMyPayments(): Promise<PaymentItem[]> {
  const { data, error } = await supabase.from("payments").select("*").order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error(error.message);
  return (data as PaymentRow[]).map(toPayment);
}

async function callPayments<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("payments", { body });
  if (error) {
    // The function answers with { error } and a status; supabase-js keeps the Response in error.context.
    let message = "The payment service is not reachable right now. Please try again.";
    try { const parsed = await (error as { context?: Response }).context?.json(); if (parsed?.error) message = String(parsed.error); } catch { /* keep the default */ }
    throw new Error(message);
  }
  return data as T;
}

/** Creates (or reuses) the payment for one schedule item and returns where to send the shopper for secure card entry. */
export async function startPayment(agreementId: string, scheduleIndex: number): Promise<{ payment: PaymentItem; checkoutUrl: string }> {
  const data = await callPayments<{ payment: PaymentRow; checkout_url: string }>({ action: "start", agreement_id: agreementId, schedule_index: scheduleIndex });
  return { payment: toPayment(data.payment), checkoutUrl: data.checkout_url };
}

/** Asks the server to confirm the payment with Safepay. The browser's own redirect is never trusted. */
export async function verifyPayment(paymentId: string): Promise<PaymentItem> {
  const data = await callPayments<{ payment: PaymentRow }>({ action: "verify", payment_id: paymentId });
  return toPayment(data.payment);
}

export async function cancelPayment(paymentId: string): Promise<PaymentItem> {
  const { data, error } = await (supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: PaymentRow | null; error: { message: string } | null }>)("cancel_payment", { _payment: paymentId });
  if (error || !data) throw new Error(error?.message ?? "Could not cancel the payment");
  return toPayment(data);
}

export interface ScheduleItemStatus { index: number; dueDate: string; amount: number; note: string | null; paid: PaymentItem | null; open: PaymentItem | null }

/** Pairs each schedule item of an agreement with its successful payment and any open attempt. */
export const scheduleStatus = (schedule: { due_date: string; amount: number; note?: string }[], payments: PaymentItem[]): ScheduleItemStatus[] =>
  schedule.map((s, index) => ({
    index, dueDate: s.due_date, amount: s.amount, note: s.note ?? null,
    paid: payments.find(p => p.scheduleIndex === index && p.status === "successful") ?? null,
    open: payments.find(p => p.scheduleIndex === index && p.status === "pending") ?? null,
  }));
