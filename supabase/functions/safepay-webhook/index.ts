// Entry point for Safepay's webhook. See handler.ts for the logic. Deployed with verify_jwt = false (Safepay is not a
// signed-in user); the HMAC signature is the authentication.
//
// Secrets: SAFEPAY_SECRET_KEY, SAFEPAY_API_KEY and
//   SAFEPAY_WEBHOOK_SECRET  the endpoint's shared secret (sandbox dashboard > Developers > Endpoints > View shared secret)
import { createClient } from "@supabase/supabase-js";
import { createSafepayClient } from "../_shared/safepay/safepayClient.ts";
import { handle, type Deps } from "./handler.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
let client: ReturnType<typeof createSafepayClient> | null = null;
const safepayClient = () => (client ??= createSafepayClient({ secretKey: Deno.env.get("SAFEPAY_SECRET_KEY") ?? "", apiKey: Deno.env.get("SAFEPAY_API_KEY") ?? "" }));

const deps: Deps = {
  webhookSecret: Deno.env.get("SAFEPAY_WEBHOOK_SECRET") ?? "",
  async claimEvent(token, type, tracker) {
    const { data, error } = await admin.rpc("claim_payment_event", { _token: token, _type: type, _tracker: tracker });
    if (error) throw new Error(error.message);
    return data === true;
  },
  async finishEvent(token, outcome) {
    const { error } = await admin.rpc("finish_payment_event", { _token: token, _outcome: outcome });
    if (error) throw new Error(error.message);
  },
  async getPaymentByTracker(tracker) {
    const { data, error } = await admin.from("payments").select("amount, currency, status").eq("provider_tracker", tracker).maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  },
  async applyResult(tracker, outcome, reason) {
    const { data, error } = await admin.rpc("apply_payment_result", { _tracker: tracker, _outcome: outcome, _reason: reason });
    if (error) throw new Error(error.message);
    return String(data);
  },
  fetchTracker: (tracker) => safepayClient().fetchTracker(tracker),
};

Deno.serve((req) => handle(req, deps));
