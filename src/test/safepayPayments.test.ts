// @vitest-environment node
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { handle as paymentsHandle, type Deps as PayDeps, type PaymentRow } from "../../supabase/functions/payments/handler";
import { handle as webhookHandle, type Deps as HookDeps } from "../../supabase/functions/safepay-webhook/handler";
import { createSafepayClient } from "../../supabase/functions/_shared/safepay/safepayClient";
import { outcomeOfState, parseTrackerReport, parseWebhookEvent, toMinorUnits, verifyWebhookSignature } from "../../supabase/functions/_shared/safepay/safepayCore";

const AGREEMENT = "11111111-1111-4111-8111-111111111111";
const PAYER = "22222222-2222-4222-8222-222222222222";
const PAYEE = "33333333-3333-4333-8333-333333333333";
const PAYMENT_ID = "44444444-4444-4444-8444-444444444444";
const SECRET = "whsec_test";

const row = (over: Partial<PaymentRow> = {}): PaymentRow => ({
  id: PAYMENT_ID, agreement_id: AGREEMENT, schedule_index: 0, payer_id: PAYER, payee_id: PAYEE, amount: "5700.00", currency: "PKR",
  purpose: "Payment 1 of 1", reference: "PB-ABC", status: "pending", provider_tracker: null, failure_reason: null, paid_at: null,
  created_at: "2026-12-02T10:00:00Z", updated_at: "2026-12-02T10:00:00Z", ...over,
});

function payHarness(over: Partial<PayDeps> = {}) {
  const state = { payment: row() };
  const deps: PayDeps = {
    getUserId: async (t) => (t === "good" ? PAYER : t === "other" ? "99999999-9999-4999-8999-999999999999" : null),
    beginPayment: vi.fn(async () => state.payment),
    getPayment: vi.fn(async () => state.payment),
    setTracker: vi.fn(async (_id, tracker) => { state.payment = { ...state.payment, provider_tracker: tracker }; }),
    applyResult: vi.fn(async (_t, outcome) => { state.payment = { ...state.payment, status: outcome, paid_at: outcome === "successful" ? "now" : null }; return "applied"; }),
    safepay: {
      createTracker: vi.fn(async () => "track_1"),
      checkoutUrl: vi.fn(async () => "https://sandbox.api.getsafepay.com/checkout/pay?x=1"),
      fetchTracker: vi.fn(async () => ({ state: "TRACKER_STARTED", amountMinor: null, currency: null })),
    },
    config: { currency: "PKR", appUrl: "http://localhost:8080/" },
    ...over,
  };
  return { deps, state };
}
const call = (deps: PayDeps, body: unknown, token: string | null = "good") =>
  paymentsHandle(new Request("http://x/payments", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }), deps);

describe("payments function", () => {
  it("rejects callers who are not signed in", async () => {
    const { deps } = payHarness();
    expect((await call(deps, { action: "start" }, null)).status).toBe(401);
    expect((await call(deps, { action: "start" }, "bad")).status).toBe(401);
  });

  it("start: the amount sent to Safepay comes from the database row, never the request", async () => {
    const { deps } = payHarness();
    const res = await call(deps, { action: "start", agreement_id: AGREEMENT, schedule_index: 0, amount: 1 });
    expect(res.status).toBe(200);
    expect(deps.safepay.createTracker).toHaveBeenCalledWith({ amountMinor: 570000, currency: "PKR", reference: "PB-ABC", paymentId: PAYMENT_ID });
    expect(deps.beginPayment).toHaveBeenCalledWith(PAYER, AGREEMENT, 0, "PKR");
    const body = await res.json();
    expect(body.checkout_url).toContain("sandbox.api.getsafepay.com");
    expect(deps.safepay.checkoutUrl).toHaveBeenCalledWith(expect.objectContaining({ redirectUrl: `http://localhost:8080/app/payments/${PAYMENT_ID}?return=1`, cancelUrl: `http://localhost:8080/app/payments/${PAYMENT_ID}?cancelled=1` }));
  });

  it("start: reuses the open tracker instead of creating a second one", async () => {
    const { deps } = payHarness({ beginPayment: vi.fn(async () => row({ provider_tracker: "track_old" })) });
    await call(deps, { action: "start", agreement_id: AGREEMENT, schedule_index: 0 });
    expect(deps.safepay.createTracker).not.toHaveBeenCalled();
    expect(deps.setTracker).not.toHaveBeenCalled();
  });

  it("start: passes the database's refusal on (not the payer, not signed, already paid)", async () => {
    const { deps } = payHarness({ beginPayment: vi.fn(async () => { throw new Error("This payment has already been made"); }) });
    const res = await call(deps, { action: "start", agreement_id: AGREEMENT, schedule_index: 0 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("This payment has already been made");
    expect(deps.safepay.createTracker).not.toHaveBeenCalled();
  });

  it("start: validates the input", async () => {
    const { deps } = payHarness();
    expect((await call(deps, { action: "start", agreement_id: "nope", schedule_index: 0 })).status).toBe(400);
    expect((await call(deps, { action: "start", agreement_id: AGREEMENT, schedule_index: -1 })).status).toBe(400);
    expect((await call(deps, { action: "start", agreement_id: AGREEMENT, schedule_index: "0" })).status).toBe(400);
  });

  it("verify: stays pending while Safepay says the tracker has not ended (a redirect alone proves nothing)", async () => {
    const { deps, state } = payHarness();
    state.payment = row({ provider_tracker: "track_1" });
    const res = await call(deps, { action: "verify", payment_id: PAYMENT_ID });
    expect((await res.json()).payment.status).toBe("pending");
    expect(deps.applyResult).not.toHaveBeenCalled();
  });

  it("verify: marks successful only when Safepay's server API reports TRACKER_ENDED with the right amount", async () => {
    const { deps, state } = payHarness();
    state.payment = row({ provider_tracker: "track_1" });
    (deps.safepay.fetchTracker as ReturnType<typeof vi.fn>).mockResolvedValue({ state: "TRACKER_ENDED", amountMinor: 570000, currency: "PKR" });
    expect((await (await call(deps, { action: "verify", payment_id: PAYMENT_ID })).json()).payment.status).toBe("successful");
  });

  it("verify: refuses to mark a payment successful when Safepay's amount differs", async () => {
    const { deps, state } = payHarness();
    state.payment = row({ provider_tracker: "track_1" });
    (deps.safepay.fetchTracker as ReturnType<typeof vi.fn>).mockResolvedValue({ state: "TRACKER_ENDED", amountMinor: 100, currency: "PKR" });
    await call(deps, { action: "verify", payment_id: PAYMENT_ID });
    expect(deps.applyResult).not.toHaveBeenCalled();
  });

  it("verify: a stranger cannot read or confirm someone else's payment", async () => {
    const { deps } = payHarness();
    expect((await call(deps, { action: "verify", payment_id: PAYMENT_ID }, "other")).status).toBe(404);
  });
});

const sign = (body: string, secret = SECRET) => createHmac("sha512", secret).update(body).digest("hex");
const event = (type: string, data: Record<string, unknown>, token = "evt_1") => JSON.stringify({ token, type, version: "2.0.0", data });

function hookHarness(over: Partial<HookDeps> = {}) {
  const seen = new Set<string>();
  const deps: HookDeps = {
    webhookSecret: SECRET,
    claimEvent: vi.fn(async (t: string) => { if (seen.has(t)) return false; seen.add(t); return true; }),
    finishEvent: vi.fn(async () => {}),
    getPaymentByTracker: vi.fn(async () => ({ amount: "5700.00", currency: "PKR", status: "pending" })),
    applyResult: vi.fn(async () => "applied"),
    fetchTracker: vi.fn(async () => ({ state: "TRACKER_ENDED", amountMinor: 570000, currency: "PKR" })),
    ...over,
  };
  return deps;
}
const post = (deps: HookDeps, body: string, signature: string | null) =>
  webhookHandle(new Request("http://x/hook", { method: "POST", headers: signature ? { "x-sfpy-signature": signature } : {}, body }), deps);
const succeeded = event("payment.succeeded", { tracker: "track_1", amount: 570000, currency: "PKR", state: "TRACKER_ENDED" });

describe("safepay-webhook function", () => {
  it("rejects a missing, wrong or malformed signature before reading anything", async () => {
    const deps = hookHarness();
    expect((await post(deps, succeeded, null)).status).toBe(401);
    expect((await post(deps, succeeded, sign(succeeded, "wrong-secret"))).status).toBe(401);
    expect((await post(deps, succeeded, "not-hex")).status).toBe(401);
    expect((await post(deps, succeeded + " ", sign(succeeded))).status).toBe(401); // body changed after signing
    expect(deps.claimEvent).not.toHaveBeenCalled();
  });

  it("marks the payment successful after Safepay confirms the tracker", async () => {
    const deps = hookHarness();
    const res = await post(deps, succeeded, sign(succeeded));
    expect(res.status).toBe(200);
    expect(deps.fetchTracker).toHaveBeenCalledWith("track_1");
    expect(deps.applyResult).toHaveBeenCalledWith("track_1", "successful", null);
  });

  it("processes a duplicate delivery only once", async () => {
    const deps = hookHarness();
    await post(deps, succeeded, sign(succeeded));
    const again = await post(deps, succeeded, sign(succeeded));
    expect((await again.json()).duplicate).toBe(true);
    expect(deps.applyResult).toHaveBeenCalledTimes(1);
  });

  it("does not trust the webhook body alone: an unconfirmed tracker is not marked successful", async () => {
    const deps = hookHarness({ fetchTracker: vi.fn(async () => ({ state: "TRACKER_STARTED", amountMinor: null, currency: null })) });
    await post(deps, succeeded, sign(succeeded));
    expect(deps.applyResult).not.toHaveBeenCalled();
  });

  it("ignores a success whose amount or currency differs from the payment", async () => {
    const deps = hookHarness();
    const wrongAmount = event("payment.succeeded", { tracker: "track_1", amount: 100, currency: "PKR" }, "evt_2");
    const wrongCurrency = event("payment.succeeded", { tracker: "track_1", amount: 570000, currency: "USD" }, "evt_3");
    await post(deps, wrongAmount, sign(wrongAmount));
    await post(deps, wrongCurrency, sign(wrongCurrency));
    expect(deps.applyResult).not.toHaveBeenCalled();
  });

  it("marks a pending payment failed on payment.failed, but never downgrades a successful one", async () => {
    const failed = event("payment.failed", { tracker: "track_1", message: "Card declined" }, "evt_4");
    const deps = hookHarness();
    await post(deps, failed, sign(failed));
    expect(deps.applyResult).toHaveBeenCalledWith("track_1", "failed", "Card declined");
    const paid = hookHarness({ getPaymentByTracker: vi.fn(async () => ({ amount: "5700.00", currency: "PKR", status: "successful" })) });
    await post(paid, failed, sign(failed));
    expect(paid.applyResult).not.toHaveBeenCalled();
  });

  it("acknowledges unknown event types and unknown trackers, and asks Safepay to retry on an outage", async () => {
    const other = event("subscription.created", { tracker: "t" }, "evt_5");
    expect((await post(hookHarness(), other, sign(other))).status).toBe(200);
    const unknown = hookHarness({ getPaymentByTracker: vi.fn(async () => null) });
    expect((await post(unknown, succeeded, sign(succeeded))).status).toBe(200);
    expect(unknown.applyResult).not.toHaveBeenCalled();
    const down = hookHarness({ fetchTracker: vi.fn(async () => { throw new Error("down"); }) });
    expect((await post(down, succeeded, sign(succeeded))).status).toBe(500);
  });
});

describe("safepay helpers", () => {
  it("converts to the smallest unit without float drift", () => {
    expect(toMinorUnits(5700)).toBe(570000);
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits(0.29)).toBe(29);
  });
  it("reads the real Reporter API shape (state directly under data) and the creation shape (under data.tracker)", () => {
    const real = { ok: true, data: { state: "TRACKER_ENDED", purchase_totals: { quote_amount: { currency: "PKR", amount: 570000 } } } };
    expect(parseTrackerReport(real)).toEqual({ state: "TRACKER_ENDED", amountMinor: 570000, currency: "PKR" });
    const created = { data: { tracker: { state: "TRACKER_STARTED", purchase_totals: { quote_amount: { currency: "PKR", amount: 1 } } } } };
    expect(parseTrackerReport(created)?.state).toBe("TRACKER_STARTED");
    expect(parseTrackerReport({ data: {} })).toBeNull();
  });
  it("reads a webhook whose fields are nested under data.notification, and a flat one", () => {
    const nested = JSON.stringify({ token: "evt_n", type: "payment.succeeded", data: { notification: { tracker: "track_n", amount: 570000, currency: "PKR", state: "TRACKER_ENDED" } } });
    expect(parseWebhookEvent(nested)).toMatchObject({ tracker: "track_n", amountMinor: 570000, currency: "PKR" });
    expect(parseWebhookEvent(JSON.stringify({ token: "evt_f", type: "payment.failed", data: { tracker: "track_f" } }))?.tracker).toBe("track_f");
  });
  it("maps tracker states", () => {
    expect(outcomeOfState("TRACKER_ENDED")).toBe("successful");
    expect(outcomeOfState("TRACKER_STARTED")).toBe("pending");
    expect(outcomeOfState("TRACKER_AUTHORIZED")).toBe("pending");
    expect(outcomeOfState("TRACKER_FAILED")).toBe("failed");
  });
  it("verifies signatures in constant time via WebCrypto", async () => {
    expect(await verifyWebhookSignature("{}", sign("{}"), SECRET)).toBe(true);
    expect(await verifyWebhookSignature("{}", sign("{}"), "other")).toBe(false);
    expect(await verifyWebhookSignature("{}", "", SECRET)).toBe(false);
  });
  it("the client refuses anything but the sandbox host and sends the secret only as a header", async () => {
    expect(() => createSafepayClient({ secretKey: "s", apiKey: "k", host: "https://api.getsafepay.com" })).toThrow(/sandbox/i);
    expect(() => createSafepayClient({ secretKey: "", apiKey: "k" })).toThrow();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ data: { tracker: { token: "track_9" } } }), { status: 200 }));
    const client = createSafepayClient({ secretKey: "SECRET", apiKey: "PUBKEY" }, fetchMock as unknown as typeof fetch);
    expect(await client.createTracker({ amountMinor: 570000, currency: "PKR", reference: "PB-1", paymentId: "p" })).toBe("track_9");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://sandbox.api.getsafepay.com/order/payments/v3/");
    expect((init.headers as Record<string, string>)["X-SFPY-MERCHANT-SECRET"]).toBe("SECRET");
    expect(String(init.body)).not.toContain("SECRET");
  });
});
