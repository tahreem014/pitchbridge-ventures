// Receives Safepay webhooks. Nothing here trusts the request until its HMAC signature is verified, and a payment is
// only marked successful after Safepay's own server API confirms the tracker (the webhook body alone is not enough).
//
//   * Bad or missing X-SFPY-SIGNATURE            -> 401, nothing is read or stored.
//   * The same event token delivered twice        -> acknowledged (200) and not processed again.
//   * Unknown event types                         -> acknowledged and ignored (Safepay adds new types over time).
//   * A processing error                          -> 500, so Safepay retries; the event is claimed again on retry.
import { outcomeOfState, parseWebhookEvent, toMinorUnits, verifyWebhookSignature, type TrackerReport, type WebhookEvent } from "../_shared/safepay/safepayCore.ts";

export interface Deps {
  webhookSecret: string;
  claimEvent: (token: string, type: string, tracker: string | null) => Promise<boolean>;
  finishEvent: (token: string, outcome: string) => Promise<void>;
  getPaymentByTracker: (tracker: string) => Promise<{ amount: number | string; currency: string; status: string } | null>;
  applyResult: (tracker: string, outcome: "successful" | "failed", reason: string | null) => Promise<string>;
  fetchTracker: (tracker: string) => Promise<TrackerReport | null>;
}

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  const raw = await req.text(); // the signature covers the exact bytes, so read the raw text before any parsing
  if (!(await verifyWebhookSignature(raw, req.headers.get("x-sfpy-signature"), deps.webhookSecret))) return reply(401, { error: "Invalid signature" });
  const event = parseWebhookEvent(raw);
  if (!event) return reply(400, { error: "Unreadable event" });

  try {
    if (!(await deps.claimEvent(event.token, event.type, event.tracker))) return reply(200, { received: true, duplicate: true });
    const outcome = await process(event, deps);
    await deps.finishEvent(event.token, outcome);
    return reply(200, { received: true, outcome });
  } catch (e) {
    console.error("safepay-webhook error", e instanceof Error ? e.message : "");
    return reply(500, { error: "Could not process the event" });
  }
}

async function process(event: WebhookEvent, deps: Deps): Promise<string> {
  if (event.type !== "payment.succeeded" && event.type !== "payment.failed") return "ignored";
  if (!event.tracker) return "no_tracker";
  const payment = await deps.getPaymentByTracker(event.tracker);
  if (!payment) return "unknown_tracker";

  if (event.type === "payment.failed") {
    if (payment.status !== "pending") return "ignored";
    return `failed:${await deps.applyResult(event.tracker, "failed", event.message ?? "The payment failed")}`;
  }

  // payment.succeeded: the amount in the event must be what we asked for, and Safepay must confirm the tracker.
  const expected = toMinorUnits(Number(payment.amount));
  // The webhook's own amount unit is not documented (Ravellen saw paisa in some answers, rupees in others), so this
  // early check accepts either. The strict check is the Reporter API's amount below.
  const major = Number(payment.amount);
  if ((event.amountMinor != null && event.amountMinor !== expected && event.amountMinor !== major) || (event.currency != null && event.currency !== payment.currency)) return "amount_mismatch";
  const report = await deps.fetchTracker(event.tracker);
  if (!report) throw new Error("Could not confirm the tracker with Safepay"); // 500 -> Safepay retries
  if (outcomeOfState(report.state) !== "successful") return `not_confirmed:${report.state}`;
  if (report.amountMinor != null && report.amountMinor !== expected) return "amount_mismatch";
  return `successful:${await deps.applyResult(event.tracker, "successful", null)}`;
}
