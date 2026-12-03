// Pure Safepay helpers shared by the payments and safepay-webhook functions. No Deno globals, so tests run in Node.

export type Outcome = "successful" | "failed" | "pending";

/** Safepay amounts are in the smallest currency unit ("lowest denomination" in their docs). */
export const toMinorUnits = (amount: number): number => Math.round(amount * 100);

const hexToBytes = (hex: string): Uint8Array | null => {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};

/**
 * Checks the X-SFPY-SIGNATURE header: HMAC-SHA512 (hex) of the RAW request body with the endpoint's shared secret.
 * crypto.subtle.verify compares in constant time.
 */
export async function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  const sig = hexToBytes(signature.trim());
  if (!sig) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(rawBody));
}

export interface WebhookEvent { token: string; type: string; tracker: string | null; amountMinor: number | null; currency: string | null; message: string | null }

/** Reads the fields we need from a webhook body; returns null when it is not a Safepay event envelope. */
export function parseWebhookEvent(rawBody: string): WebhookEvent | null {
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return null; }
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.token !== "string" || typeof b.type !== "string") return null;
  const outer = (b.data && typeof b.data === "object" ? b.data : {}) as Record<string, unknown>;
  // Real deliveries (confirmed in the Ravellen project) put tracker, state and amount under data.notification,
  // not flat on data as the docs show. Read the nested object first and fall back to the flat one.
  const data = (outer.notification && typeof outer.notification === "object" ? outer.notification : outer) as Record<string, unknown>;
  return {
    token: b.token,
    type: b.type,
    tracker: typeof data.tracker === "string" ? data.tracker : null,
    amountMinor: typeof data.amount === "number" ? data.amount : null,
    currency: typeof data.currency === "string" ? data.currency : null,
    message: typeof data.message === "string" ? data.message : null,
  };
}

export interface TrackerReport { state: string; amountMinor: number | null; currency: string | null }

/** Reads the Reporter API answer (GET /reporter/api/v1/payments/{tracker}). */
export function parseTrackerReport(json: unknown): TrackerReport | null {
  // Seen from the real sandbox: GET /reporter/api/v1/payments/{tracker} answers { ok, data: { state, purchase_totals, ... } }.
  // The tracker-creation answer nests the same fields under data.tracker, so accept both.
  const data = (json as { data?: Record<string, unknown> } | null)?.data;
  const tracker = (data?.tracker && typeof data.tracker === "object" ? data.tracker : data) as Record<string, unknown> | undefined;
  if (!tracker || typeof tracker.state !== "string") return null;
  const quote = (tracker.purchase_totals as { quote_amount?: { amount?: unknown; currency?: unknown } } | undefined)?.quote_amount;
  return {
    state: tracker.state,
    amountMinor: typeof quote?.amount === "number" ? quote.amount : null,
    currency: typeof quote?.currency === "string" ? quote.currency : null,
  };
}

/** TRACKER_ENDED is the documented success state. Anything else that is not clearly an error stays pending. */
export function outcomeOfState(state: string): Outcome {
  if (state === "TRACKER_ENDED") return "successful";
  if (/FAIL|DECLIN|ERROR|REJECT/.test(state)) return "failed";
  return "pending";
}
