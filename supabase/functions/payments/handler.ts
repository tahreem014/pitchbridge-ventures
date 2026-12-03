// Starts and verifies Safepay sandbox payments for an agreement's payment schedule.
//
//   POST { action: "start",  agreement_id, schedule_index }  -> { payment, checkout_url }
//   POST { action: "verify", payment_id }                     -> { payment }
//
// The browser never sends an amount. "start" reads the amount from the executed agreement in the database, creates the
// Safepay tracker with the secret key (server side only) and returns the URL of Safepay's secure card page. "verify"
// is what the page calls after the shopper comes back: it asks Safepay's server API for the tracker state and only
// then lets the database mark the payment successful. The redirect itself proves nothing.
// The logic lives here, free of Deno globals, so tests can run it in Node.
import { outcomeOfState, toMinorUnits, type TrackerReport } from "../_shared/safepay/safepayCore.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export interface PaymentRow {
  id: string; agreement_id: string; schedule_index: number; payer_id: string; payee_id: string;
  amount: number | string; currency: string; purpose: string; reference: string;
  status: "pending" | "successful" | "failed" | "cancelled"; provider_tracker: string | null;
  failure_reason: string | null; paid_at: string | null; created_at: string; updated_at: string;
}

export interface Deps {
  /** Who is calling? Null when the token is not a signed-in user. */
  getUserId: (token: string) => Promise<string | null>;
  /** Database function begin_payment: validates the agreement and returns the (new or open) payment row. */
  beginPayment: (payer: string, agreementId: string, index: number, currency: string) => Promise<PaymentRow>;
  getPayment: (id: string) => Promise<PaymentRow | null>;
  setTracker: (paymentId: string, tracker: string) => Promise<void>;
  /** Database function apply_payment_result. */
  applyResult: (tracker: string, outcome: "successful" | "failed", reason: string | null) => Promise<string>;
  safepay: {
    createTracker: (p: { amountMinor: number; currency: string; reference: string; paymentId: string }) => Promise<string>;
    checkoutUrl: (p: { tracker: string; paymentId: string; redirectUrl: string; cancelUrl: string }) => Promise<string>;
    fetchTracker: (tracker: string) => Promise<TrackerReport | null>;
  };
  config: { currency: string; appUrl: string };
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Messages raised by the database that are safe and useful to show.
const SHOWN = /^(Only the paying party|Payments open only|This agreement has no agreed|This payment is not in|This payment has already|Unsupported currency)/;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  try {
    const token = /^Bearer (.+)$/i.exec(req.headers.get("Authorization") ?? "")?.[1];
    if (!token) throw new HttpError(401, "Sign in to pay");
    const userId = await deps.getUserId(token);
    if (!userId) throw new HttpError(401, "Sign in to pay");
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { throw new HttpError(400, "Invalid request"); }

    if (body.action === "start") return await start(body, userId, deps);
    if (body.action === "verify") return await verify(body, userId, deps);
    throw new HttpError(400, "Unknown action");
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    const message = e instanceof Error ? e.message : "";
    if (SHOWN.test(message)) return json(409, { error: message });
    console.error("payments error", message);
    return json(500, { error: "The payment could not be started. Please try again." });
  }
}

async function start(body: Record<string, unknown>, userId: string, deps: Deps): Promise<Response> {
  const agreementId = String(body.agreement_id ?? "");
  const index = body.schedule_index;
  if (!UUID.test(agreementId) || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 50) throw new HttpError(400, "Invalid request");

  const payment = await deps.beginPayment(userId, agreementId, index, deps.config.currency);
  let tracker = payment.provider_tracker;
  if (!tracker) {
    tracker = await deps.safepay.createTracker({
      amountMinor: toMinorUnits(Number(payment.amount)), currency: payment.currency, reference: payment.reference, paymentId: payment.id,
    });
    await deps.setTracker(payment.id, tracker);
  }
  const base = deps.config.appUrl.replace(/\/+$/, "");
  const checkout_url = await deps.safepay.checkoutUrl({
    tracker, paymentId: payment.id,
    redirectUrl: `${base}/app/payments/${payment.id}?return=1`,
    cancelUrl: `${base}/app/payments/${payment.id}?cancelled=1`,
  });
  return json(200, { payment: { ...payment, provider_tracker: tracker }, checkout_url });
}

async function verify(body: Record<string, unknown>, userId: string, deps: Deps): Promise<Response> {
  const paymentId = String(body.payment_id ?? "");
  if (!UUID.test(paymentId)) throw new HttpError(400, "Invalid request");
  let payment = await deps.getPayment(paymentId);
  if (!payment || (payment.payer_id !== userId && payment.payee_id !== userId)) throw new HttpError(404, "Payment not found");

  // Ask Safepay (server to server) whenever the payment is not settled yet. A cancelled or failed row is checked too:
  // the shopper may have finished paying after coming back with "cancel".
  if (payment.status !== "successful" && payment.provider_tracker) {
    const report = await deps.safepay.fetchTracker(payment.provider_tracker);
    if (report) {
      const outcome = outcomeOfState(report.state);
      const amountOk = report.amountMinor == null || report.amountMinor === toMinorUnits(Number(payment.amount));
      if (outcome === "successful" && amountOk) await deps.applyResult(payment.provider_tracker, "successful", null);
      else if (outcome === "failed" && payment.status === "pending") await deps.applyResult(payment.provider_tracker, "failed", `Safepay reported ${report.state}`);
      else if (outcome === "successful" && !amountOk) console.error("payments: amount mismatch for", payment.reference);
      payment = (await deps.getPayment(paymentId)) ?? payment;
    }
  }
  return json(200, { payment });
}
