// Server-side calls to Safepay. Used by the payments and safepay-webhook functions, never by the browser: the secret
// key travels only in the X-SFPY-MERCHANT-SECRET header from here.
//
// SANDBOX ONLY. The factory refuses to run against anything but the sandbox host, so a live key can never be used by
// accident. Endpoints and fields follow Safepay's published docs (Express Checkout and Reporter API). They have NOT yet
// been run against a real sandbox account: that is the first test to do once the credentials are set (see README).
import { parseTrackerReport, type TrackerReport } from "./safepayCore.ts";

export const SANDBOX_HOST = "https://sandbox.api.getsafepay.com";

export interface SafepayConfig { secretKey: string; apiKey: string; host?: string }

export function createSafepayClient(cfg: SafepayConfig, fetchImpl: typeof fetch = fetch) {
  const host = cfg.host ?? SANDBOX_HOST;
  if (host !== SANDBOX_HOST) throw new Error("Only the Safepay sandbox is allowed in this project");
  if (!cfg.secretKey || !cfg.apiKey) throw new Error("Safepay credentials are not configured");
  const headers = { "Content-Type": "application/json", "X-SFPY-MERCHANT-SECRET": cfg.secretKey };

  async function call(path: string, init: RequestInit): Promise<unknown> {
    const res = await fetchImpl(`${host}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    if (!res.ok) throw new Error(`Safepay ${path} answered ${res.status}`);
    return res.json();
  }

  return {
    /** Creates the payment session (tracker) and returns its token. The amount is in the smallest currency unit. */
    async createTracker(p: { amountMinor: number; currency: string; reference: string; paymentId: string }): Promise<string> {
      const json = await call("/order/payments/v3/", {
        method: "POST",
        body: JSON.stringify({
          merchant_api_key: cfg.apiKey, intent: "CYBERSOURCE", mode: "payment", currency: p.currency, amount: p.amountMinor,
          metadata: { order_id: p.reference, payment_id: p.paymentId }, include_fees: false,
        }),
      }) as { data?: { tracker?: { token?: string } } };
      const token = json.data?.tracker?.token;
      if (!token) throw new Error("Safepay did not return a tracker");
      return token;
    },

    /** A one-hour client token (tbt) for the checkout page. */
    async authToken(): Promise<string> {
      const json = await call("/client/passport/v1/token", { method: "POST", body: "{}" }) as { data?: string };
      if (!json.data) throw new Error("Safepay did not return a token");
      return json.data;
    },

    /** Reporter API: the authoritative state of a tracker. Null when Safepay does not know it. */
    async fetchTracker(tracker: string): Promise<TrackerReport | null> {
      const res = await fetchImpl(`${host}/reporter/api/v1/payments/${encodeURIComponent(tracker)}`, { headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Safepay reporter answered ${res.status}`);
      return parseTrackerReport(await res.json());
    },
  };
}

export type SafepayClient = ReturnType<typeof createSafepayClient>;
