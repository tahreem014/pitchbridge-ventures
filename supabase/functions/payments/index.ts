// Entry point: wires the real database and Safepay sandbox into the handler. See handler.ts for the logic.
//
// Secrets (Project settings > Edge Functions > Secrets, or `supabase secrets set`). NEVER put these in .env or the frontend:
//   SAFEPAY_SECRET_KEY   sandbox secret key (sent as X-SFPY-MERCHANT-SECRET)
//   SAFEPAY_API_KEY      sandbox public/merchant API key (sent as merchant_api_key)
//   APP_URL              where PitchBridge runs, for example http://localhost:8080 (Safepay sends the shopper back here)
//   SAFEPAY_CURRENCY     (optional) PKR or USD, default PKR
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase itself.
import { createClient } from "@supabase/supabase-js";
import { Safepay } from "@sfpy/node-core";
import { createSafepayClient } from "../_shared/safepay/safepayClient.ts";
import { handle, type Deps, type PaymentRow } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const secretKey = Deno.env.get("SAFEPAY_SECRET_KEY") ?? "";
const apiKey = Deno.env.get("SAFEPAY_API_KEY") ?? "";
const appUrl = Deno.env.get("APP_URL") ?? "";
const currency = Deno.env.get("SAFEPAY_CURRENCY") ?? "PKR";

let client: ReturnType<typeof createSafepayClient> | null = null;
const safepayClient = () => (client ??= createSafepayClient({ secretKey, apiKey }));

const deps: Deps = {
  async getUserId(token) {
    const { data, error } = await admin.auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },
  async beginPayment(payer, agreementId, index, cur) {
    const { data, error } = await admin.rpc("begin_payment", { _payer: payer, _agreement: agreementId, _index: index, _currency: cur });
    if (error) throw new Error(error.message);
    return data as PaymentRow;
  },
  async getPayment(id) {
    const { data, error } = await admin.from("payments").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data as PaymentRow | null;
  },
  async setTracker(paymentId, tracker) {
    const { error } = await admin.rpc("set_payment_tracker", { _payment: paymentId, _tracker: tracker });
    if (error) throw new Error(error.message);
  },
  async applyResult(tracker, outcome, reason) {
    const { data, error } = await admin.rpc("apply_payment_result", { _tracker: tracker, _outcome: outcome, _reason: reason });
    if (error) throw new Error(error.message);
    return String(data);
  },
  safepay: {
    createTracker: (p) => safepayClient().createTracker(p),
    fetchTracker: (tracker) => safepayClient().fetchTracker(tracker),
    // Safepay's own SDK builds the checkout address, so the exact URL format is theirs, not a guess of ours.
    async checkoutUrl({ tracker, paymentId, redirectUrl, cancelUrl }) {
      const tbt = await safepayClient().authToken();
      const sdk = new Safepay(secretKey, { authType: "secret", host: "https://sandbox.api.getsafepay.com" });
      return sdk.checkout.createCheckoutUrl({ tracker, tbt, env: "sandbox", source: "hosted", order_id: paymentId, redirect_url: redirectUrl, cancel_url: cancelUrl });
    },
  },
  config: { currency, appUrl },
};

Deno.serve((req) => handle(req, deps));
