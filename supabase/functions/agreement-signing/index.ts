// Entry point: wires the real database, storage and mail service into the handler. See handler.ts for the logic.
//
// Secrets this function needs (Project settings > Edge Functions > Secrets, or `supabase secrets set`):
//   RESEND_API_KEY        API key of the Resend account that sends the codes
//   MAIL_FROM             the sender, for example  PitchBridge <signing@your-verified-domain.com>
//   AGREEMENT_OTP_PEPPER  (optional) a long random string that keys the code hashes. If it is missing the
//                         service-role key is used, which is also secret and is never stored in the database.
//   SIGNING_TEST_MODE     (optional, for trying the feature on localhost) set to "true" and NO email is sent: the code
//                         is written to this function's logs (Supabase dashboard > Edge Functions > agreement-signing >
//                         Logs), which only the project owner can read. Delete the secret to switch it off again.
//                         Leave it unset for real users: then the code only ever travels by email.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase itself.
import { createClient } from "@supabase/supabase-js";
import { AGREEMENT_COLUMNS, CONFIRMATION_COLUMNS, toAgreementItem, type AgreementRow, type ConfirmationRow, type ProfileRow } from "../_shared/agreement/agreementCore.ts";
import { BUCKET, MailNotConfigured, handle, type Deps, type Mail } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const hex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");

// Six digits, uniformly (numbers above the largest multiple of a million are thrown away, so no digit is favoured).
function newCode(): string {
  const buf = new Uint32Array(1);
  let n: number;
  do { crypto.getRandomValues(buf); n = buf[0]; } while (n >= 4_294_000_000);
  return String(n % 1_000_000).padStart(6, "0");
}

async function hmac(message: string): Promise<string> {
  const secret = Deno.env.get("AGREEMENT_OTP_PEPPER") || serviceKey;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

async function sendEmail(mail: Mail): Promise<void | "logged"> {
  if (Deno.env.get("SIGNING_TEST_MODE") === "true") {
    // Test mode: the code goes to the function's own logs instead of an inbox. Loud on purpose, so nobody leaves it on by accident.
    console.warn(`[SIGNING TEST MODE] No email was sent. Signing code for ${mail.to}:
${mail.text}`);
    return "logged";
  }
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("MAIL_FROM");
  if (!apiKey || !from) throw new MailNotConfigured();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }),
  });
  if (!res.ok) throw new Error(`mail service answered ${res.status}`); // the body may echo the message, so it is not read or logged
}

async function loadAgreement(id: string) {
  const { data: row } = await admin.from("agreements").select(AGREEMENT_COLUMNS).eq("id", id).maybeSingle();
  if (!row) return null;
  const a = row as unknown as AgreementRow;
  const [idea, profiles, signatures] = await Promise.all([
    admin.from("ideas").select("title").eq("id", a.idea_id).maybeSingle(),
    admin.from("profiles").select("id, full_name, avatar_url").in("id", [a.investor_id, a.entrepreneur_id]),
    admin.from("agreement_confirmations").select(CONFIRMATION_COLUMNS).eq("agreement_id", id).order("confirmed_at", { ascending: true }),
  ]);
  return toAgreementItem(a, {
    ideaTitle: (idea.data as { title: string } | null)?.title ?? null,
    profiles: new Map(((profiles.data ?? []) as ProfileRow[]).map(p => [p.id, p])),
    confirmations: (signatures.data ?? []) as unknown as ConfirmationRow[],
  });
}

const deps: Deps = {
  getUser: async token => {
    const { data, error } = await admin.auth.getUser(token);
    return error || !data.user ? null : { id: data.user.id };
  },
  rpc: async (name, args) => {
    const { data, error } = await admin.rpc(name, args);
    return { data, error: error ? { code: error.code, message: error.message } : null };
  },
  sendEmail,
  newCode,
  hmac,
  sha256: async bytes => hex(await crypto.subtle.digest("SHA-256", bytes)),
  loadAgreement,
  store: async (path, bytes) => {
    const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
    if (!error) return "stored";
    if (/already exists|duplicate/i.test(error.message)) return "exists";
    throw new Error("could not store the file");
  },
  read: async path => {
    const { data, error } = await admin.storage.from(BUCKET).download(path);
    return error || !data ? null : new Uint8Array(await data.arrayBuffer());
  },
  now: () => new Date(),
};

Deno.serve(req => handle(req, deps));
