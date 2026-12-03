// The server side of electronic signing. Three actions, all for a signed-in person:
//
//   send_code   Emails a one-time code to the address registered on the caller's account (never an address the
//               caller supplies). The code is made here, only a keyed hash of it is stored, and the code itself
//               goes nowhere except that email: it is never returned, stored or logged. The one exception is the
//               opt-in TEST MODE (secret SIGNING_TEST_MODE=true, see index.ts): no email is sent and the code is
//               written to this function's own logs, which only the project owner can read. It is off unless set.
//   verify_code Checks the code the person typed. Five wrong tries lock it; it lasts 10 minutes.
//   finalize    Once both parties have signed, builds the signed PDF from the agreement as recorded in the
//               database, stores it in the private bucket (never overwriting) and records its SHA-256.
//
// The database functions decide who may do what (they are callable only with the service role). This file keeps
// the logic free of Deno globals so the tests can run it in Node, with fake dependencies.
import { type AgreementItem, SIGNING, maskEmail } from "../_shared/agreement/agreementCore.ts";
import { buildAgreementPdf } from "../_shared/agreement/agreementPdf.ts";

export const BUCKET = "signed-agreements";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export interface Mail { to: string; subject: string; text: string; html: string }

export interface RpcResult { data: unknown; error: { code?: string; message: string } | null }

export class MailNotConfigured extends Error {}

export interface Deps {
  /** Who a login token belongs to (checked with the auth server), or null. */
  getUser: (token: string) => Promise<{ id: string } | null>;
  /** Calls a database function with the service role. */
  rpc: (name: string, args: Record<string, unknown>) => Promise<RpcResult>;
  /**
   * Sends the email. Throws MailNotConfigured when no mail service is set up, any other error when sending fails.
   * Answers "logged" instead when test mode wrote the code to the function's logs rather than sending anything.
   */
  sendEmail: (mail: Mail) => Promise<void | "logged">;
  /** A new six-digit code, from a secure random source. */
  newCode: () => string;
  /** Keyed hash (HMAC) of a message, as hex. The key is a server secret the database never sees. */
  hmac: (message: string) => Promise<string>;
  sha256: (bytes: Uint8Array) => Promise<string>;
  /** The agreement exactly as recorded, for building the PDF. */
  loadAgreement: (id: string) => Promise<AgreementItem | null>;
  /** Stores a file without ever replacing one. */
  store: (path: string, bytes: Uint8Array) => Promise<"stored" | "exists">;
  read: (path: string) => Promise<Uint8Array | null>;
  now: () => Date;
}

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" } });

// What the database's own error codes mean for the caller. The database messages are written for people.
const DB_FAILURES: Record<string, number> = { PB001: 404, PB002: 409, PB003: 409, PB004: 409, PB005: 429, PB006: 410, PB007: 409, PB008: 409, PB009: 400, PB011: 409, PB012: 409, PB099: 400 };

const fromDatabase = (error: { code?: string; message: string }, fallback: string) => {
  const status = error.code ? DB_FAILURES[error.code] : undefined;
  return status ? json(status, { error: error.message, code: error.code }) : json(500, { error: fallback });
};

const firstRow = <T>(data: unknown): T | null => (Array.isArray(data) ? (data[0] as T | undefined) ?? null : (data as T | null));

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Text from users goes into the email's subject and body: line breaks and other control characters become spaces, so a
// project title can never add a header (such as a Bcc) or break the layout.
const oneLine = (s: string, max: number) =>
  [...s].map(ch => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)).join("").replace(/ {2,}/g, " ").trim().slice(0, max);

/** The email. It says what is being signed, so a code is never an anonymous number. */
export function signingEmail(to: string, code: string, info: { name: string | null; title: string | null; version: number }): Mail {
  const title = oneLine(info.title ?? "your investment", 80);
  const hello = info.name ? `Hello ${oneLine(info.name, 80)},` : "Hello,";
  const lines = [
    hello,
    "",
    `Your PitchBridge signing code is: ${code}`,
    "",
    `You are about to sign version ${info.version} of the investment agreement for "${title}". The code works for ${SIGNING.codeMinutes} minutes and only for this signature.`,
    "",
    "If you did not ask to sign this agreement, do not share this code with anyone and ignore this email: nothing will be signed.",
    "PitchBridge will never ask you for this code.",
  ];
  const html =
    `<p>${escapeHtml(hello)}</p>` +
    `<p>Your PitchBridge signing code is:</p>` +
    `<p style="font-size:28px;letter-spacing:6px;font-weight:700;font-family:monospace">${escapeHtml(code)}</p>` +
    `<p>You are about to sign version ${info.version} of the investment agreement for &ldquo;${escapeHtml(title)}&rdquo;. ` +
    `The code works for ${SIGNING.codeMinutes} minutes and only for this signature.</p>` +
    `<p>If you did not ask to sign this agreement, do not share this code with anyone and ignore this email: nothing will be signed. ` +
    `PitchBridge will never ask you for this code.</p>`;
  return { to, subject: `Your code to sign the agreement for ${title}`, text: lines.join("\n"), html };
}

interface Body { action?: unknown; agreement_id?: unknown; version?: unknown; code?: unknown }

async function sendCode(user: { id: string }, agreementId: string, version: number, deps: Deps): Promise<Response> {
  const code = deps.newCode();
  const hash = await deps.hmac(`${user.id}:${agreementId}:${version}:${code}`);
  const begun = await deps.rpc("begin_signing_challenge", { _user: user.id, _agreement: agreementId, _version: version, _code_hash: hash });
  if (begun.error) return fromDatabase(begun.error, "We could not start the signing check. Please try again.");
  const row = firstRow<{ challenge_id: string; email: string; idea_title: string | null; signer_name: string | null }>(begun.data);
  if (!row?.challenge_id || !row.email) return json(500, { error: "We could not start the signing check. Please try again." });

  let delivery: void | "logged";
  try {
    // The address comes from the database (the account's registered email), never from the request.
    delivery = await deps.sendEmail(signingEmail(row.email, code, { name: row.signer_name, title: row.idea_title, version }));
  } catch (e) {
    await deps.rpc("void_signing_challenge", { _challenge: row.challenge_id }); // a failed send must not use up the person's tries
    if (e instanceof MailNotConfigured) {
      return json(503, { error: "Email codes are not set up on this server yet, so the agreement cannot be signed. Please tell the PitchBridge team.", code: "email_not_configured" });
    }
    return json(502, { error: "We could not send the email. Please try again in a minute.", code: "email_failed" });
  }
  return json(200, {
    sent_to: maskEmail(row.email), expires_in: SIGNING.codeMinutes * 60, resend_after: SIGNING.resendSeconds,
    ...(delivery === "logged" ? { test_mode: true } : {}), // only in test mode, so the page can say where to find the code
  });
}

async function verifyCode(user: { id: string }, agreementId: string, version: number, code: unknown, deps: Deps): Promise<Response> {
  if (typeof code !== "string" || !new RegExp(`^\\d{${SIGNING.codeLength}}$`).test(code)) {
    return json(400, { error: `Enter the ${SIGNING.codeLength}-digit code from the email`, code: "bad_format" });
  }
  const hash = await deps.hmac(`${user.id}:${agreementId}:${version}:${code}`);
  const checked = await deps.rpc("check_signing_challenge", { _user: user.id, _agreement: agreementId, _version: version, _code_hash: hash });
  if (checked.error) return fromDatabase(checked.error, "We could not check the code. Please try again.");
  const result = (checked.data ?? {}) as { result?: string; attempts_left?: number };
  switch (result.result) {
    case "verified": return json(200, { verified: true });
    case "wrong": return json(400, { error: "That code is not correct", code: "wrong_code", attempts_left: result.attempts_left ?? 0 });
    case "locked": return json(429, { error: "Too many wrong tries. Ask for a new code", code: "locked" });
    case "expired": return json(410, { error: "That code has expired. Ask for a new one", code: "expired" });
    case "none": return json(409, { error: "Ask for a code first", code: "no_code" });
    default: return json(500, { error: "We could not check the code. Please try again." });
  }
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

async function finalize(user: { id: string }, agreementId: string, deps: Deps): Promise<Response> {
  const a = await deps.loadAgreement(agreementId);
  // Someone who is not a party gets the same answer as for an agreement that does not exist.
  if (!a || (a.investor.id !== user.id && a.founder.id !== user.id)) return json(404, { error: "Agreement not found" });
  if (a.status !== "executed" || !a.executedAt) return json(409, { error: "Only an agreement that both parties have signed has a signed PDF", code: "not_signed" });
  const answer = (f: { path: string; sha256: string; createdAt: string }) => json(200, { path: f.path, sha256: f.sha256, created_at: f.createdAt });
  if (a.finalPdf) return answer(a.finalPdf); // already made: never replaced

  // Built from the recorded agreement, stamped with the time it was signed, so the same agreement is always the same file.
  const bytes = await buildAgreementPdf(a, new Date(a.executedAt));
  const sha = await deps.sha256(bytes);
  const path = `${a.id}/signed-v${a.version}.pdf`;

  const stored = await deps.store(path, bytes);
  if (stored === "exists") {
    // A file is there but not recorded (an earlier attempt stopped half way, or two attempts raced). It is only
    // accepted if it is byte for byte what we would make now.
    const found = await deps.read(path);
    if (!found || !sameBytes(found, bytes)) return json(500, { error: "A different file is already stored for this agreement. Please contact PitchBridge.", code: "file_mismatch" });
  }

  const recorded = await deps.rpc("record_final_pdf", { _agreement: a.id, _path: path, _sha256: sha });
  if (recorded.error && recorded.error.code !== "PB010") return fromDatabase(recorded.error, "The signed PDF could not be saved. Please try again.");

  // If the other party got there first, answer with what is recorded.
  const fresh = await deps.loadAgreement(a.id);
  if (!fresh?.finalPdf) return json(500, { error: "The signed PDF could not be saved. Please try again." });
  return answer(fresh.finalPdf);
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Use POST" });

  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return json(401, { error: "Sign in to sign this agreement" });
  const user = await deps.getUser(token);
  if (!user) return json(401, { error: "Your login has expired. Sign in again" });

  let body: Body | null;
  try {
    body = (await req.json()) as Body | null;
  } catch {
    return json(400, { error: "Send a JSON body" });
  }
  const agreementId = body?.agreement_id;
  if (typeof agreementId !== "string" || !UUID.test(agreementId)) return json(400, { error: "agreement_id must be an agreement id" });

  try {
    if (body?.action === "finalize") return await finalize(user, agreementId, deps);

    const version = body?.version;
    if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > 100000) return json(400, { error: "version must be a whole number" });
    if (body?.action === "send_code") return await sendCode(user, agreementId, version, deps);
    if (body?.action === "verify_code") return await verifyCode(user, agreementId, version, body.code, deps);
    return json(400, { error: "Unknown action" });
  } catch {
    // Nothing about the failure (and certainly no code) is sent back or logged here.
    return json(500, { error: "Something went wrong. Please try again." });
  }
}
