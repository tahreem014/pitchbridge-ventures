// @vitest-environment node
import { createHash, createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import {
  MailNotConfigured, handle, signingEmail,
  type Deps, type Mail, type RpcResult,
} from "../../supabase/functions/agreement-signing/handler";
import type { AgreementItem } from "@/lib/agreements";
import { AGREEMENT_ID, FOUNDER_ID, INVESTOR_ID, fullySignedAgreement, pendingAgreement } from "./agreementFixtures";

const TOKEN = "good-token";
const NOW = new Date("2026-10-27T08:30:00Z");

/** Everything drawn in the PDF, read back out of the page content streams. */
async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  return pdf.getPages().map(page => {
    const contents = page.node.normalizedEntries().Contents as PDFArray;
    const parts: string[] = [];
    for (let i = 0; i < contents.size(); i++) {
      const stream = contents.lookup(i);
      if (!(stream instanceof PDFRawStream)) continue;
      const decoded = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
      for (const m of decoded.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) parts.push(Buffer.from(m[1], "hex").toString("latin1"));
    }
    return parts.join(" ").replace(/\s+/g, " ");
  }).join(" ");
}

interface Harness {
  deps: Deps;
  rpc: ReturnType<typeof vi.fn>;
  mails: Mail[];
  files: Map<string, Uint8Array>;
  state: { agreement: AgreementItem | null; user: { id: string } | null };
}

function harness(over: { rpc?: (name: string, args: Record<string, unknown>) => RpcResult; sendEmail?: (m: Mail) => Promise<void | "logged">; code?: string } = {}): Harness {
  const mails: Mail[] = [];
  const files = new Map<string, Uint8Array>();
  const state: Harness["state"] = { agreement: null, user: { id: INVESTOR_ID } };
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>): Promise<RpcResult> => {
    if (over.rpc) return over.rpc(name, args);
    if (name === "begin_signing_challenge") return { data: [{ challenge_id: "ch-1", email: "priya.nair@demo.pitchbridge.test", idea_title: "SkillSwap", signer_name: "Priya Nair" }], error: null };
    if (name === "check_signing_challenge") return { data: { result: "verified" }, error: null };
    if (name === "record_final_pdf") {
      const a = state.agreement!;
      state.agreement = { ...a, finalPdf: { path: args._path as string, sha256: args._sha256 as string, createdAt: "2026-10-27T08:31:00Z" } };
      return { data: null, error: null };
    }
    return { data: null, error: null };
  });
  const deps: Deps = {
    getUser: async token => (token === TOKEN ? state.user : null),
    rpc,
    sendEmail: over.sendEmail ?? (async m => { mails.push(m); }),
    newCode: () => over.code ?? "482915",
    hmac: async message => createHmac("sha256", "test-secret").update(message).digest("hex"),
    sha256: async bytes => createHash("sha256").update(bytes).digest("hex"),
    loadAgreement: async () => state.agreement,
    store: async (path, bytes) => { if (files.has(path)) return "exists"; files.set(path, bytes); return "stored"; },
    read: async path => files.get(path) ?? null,
    now: () => NOW,
  };
  return { deps, rpc, mails, files, state };
}

const call = (h: Harness, body: unknown, init: { token?: string | null; method?: string; raw?: string } = {}) =>
  handle(new Request("https://x.test/functions/v1/agreement-signing", {
    method: init.method ?? "POST",
    headers: { "Content-Type": "application/json", ...(init.token === null ? {} : { Authorization: `Bearer ${init.token ?? TOKEN}` }) },
    body: init.method === "GET" || init.method === "OPTIONS" ? undefined : (init.raw ?? JSON.stringify(body)),
  }), h.deps);

const send = (h: Harness, extra: Record<string, unknown> = {}) => call(h, { action: "send_code", agreement_id: AGREEMENT_ID, version: 3, ...extra });
const verify = (h: Harness, code: unknown) => call(h, { action: "verify_code", agreement_id: AGREEMENT_ID, version: 3, code });

describe("agreement-signing: who may call it", () => {
  it("answers the browser's preflight and refuses anything but POST", async () => {
    const h = harness();
    expect((await call(h, null, { method: "OPTIONS" })).status).toBe(204);
    expect((await call(h, null, { method: "GET" })).status).toBe(405);
  });

  it("needs a login, and a valid one", async () => {
    const h = harness();
    expect((await call(h, { action: "send_code", agreement_id: AGREEMENT_ID, version: 3 }, { token: null })).status).toBe(401);
    expect((await call(h, { action: "send_code", agreement_id: AGREEMENT_ID, version: 3 }, { token: "forged" })).status).toBe(401);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.mails).toHaveLength(0);
  });

  it("rejects malformed requests before touching the database", async () => {
    const h = harness();
    expect((await call(h, null, { raw: "{not json" })).status).toBe(400);
    expect((await call(h, { action: "send_code", agreement_id: "nope", version: 3 })).status).toBe(400);
    expect((await call(h, { action: "send_code", agreement_id: AGREEMENT_ID })).status).toBe(400);
    expect((await call(h, { action: "send_code", agreement_id: AGREEMENT_ID, version: "3" })).status).toBe(400);
    expect((await call(h, { action: "send_code", agreement_id: AGREEMENT_ID, version: 1.5 })).status).toBe(400);
    expect((await call(h, { action: "delete_everything", agreement_id: AGREEMENT_ID, version: 3 })).status).toBe(400);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe("agreement-signing: send_code", () => {
  it("emails a code to the registered address, and tells the browser only a masked address", async () => {
    const h = harness();
    const res = await send(h);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ sent_to: "pr******@demo.pitchbridge.test", expires_in: 600, resend_after: 60 });
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0].to).toBe("priya.nair@demo.pitchbridge.test");
    expect(h.mails[0].text).toContain("482915");
    expect(h.mails[0].html).toContain("482915");
  });

  it("never sends the code back to the browser", async () => {
    const h = harness();
    const res = await send(h);
    expect(JSON.stringify(await res.json())).not.toContain("482915");
    expect([...res.headers.values()].join(" ")).not.toContain("482915");
  });

  it("in test mode (the code went to the server's logs, not an email) says so, and still never returns the code", async () => {
    const h = harness({ sendEmail: async () => "logged" });
    const res = await send(h);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ sent_to: "pr******@demo.pitchbridge.test", expires_in: 600, resend_after: 60, test_mode: true });
    expect(JSON.stringify(body)).not.toContain("482915");
    expect(h.rpc).not.toHaveBeenCalledWith("void_signing_challenge", expect.anything());   // the code stays valid: it was delivered, just to the logs
  });

  it("does not mention test mode when an email was really sent", async () => {
    const h = harness();
    expect(await (await send(h)).json()).not.toHaveProperty("test_mode");
  });

  it("stores only a keyed hash: the database call never sees the code", async () => {
    const h = harness();
    await send(h);
    const [name, args] = h.rpc.mock.calls[0];
    expect(name).toBe("begin_signing_challenge");
    expect(JSON.stringify(args)).not.toContain("482915");
    expect(args._code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(args).toMatchObject({ _user: INVESTOR_ID, _agreement: AGREEMENT_ID, _version: 3 });
    // keyed with a secret the database does not have, and bound to this person, agreement and version
    expect(args._code_hash).toBe(createHmac("sha256", "test-secret").update(`${INVESTOR_ID}:${AGREEMENT_ID}:3:482915`).digest("hex"));
    expect(args._code_hash).not.toBe(createHash("sha256").update("482915").digest("hex"));
  });

  it("ignores any address in the request: the code only goes to the account's registered email", async () => {
    const h = harness();
    await send(h, { email: "attacker@evil.test", to: "attacker@evil.test" });
    expect(h.mails.map(m => m.to)).toEqual(["priya.nair@demo.pitchbridge.test"]);
  });

  it("uses the signed-in person's id from their token, not one from the request", async () => {
    const h = harness();
    await send(h, { user_id: FOUNDER_ID, _user: FOUNDER_ID });
    expect(h.rpc.mock.calls[0][1]._user).toBe(INVESTOR_ID);
  });

  it("names what is being signed in the email, and says never to share the code", () => {
    const mail = signingEmail("a@b.test", "123456", { name: "Priya Nair", title: 'Sky<script>"Swap"', version: 4 });
    expect(mail.subject).toBe('Your code to sign the agreement for Sky<script>"Swap"');
    expect(mail.text).toContain("Hello Priya Nair,");
    expect(mail.text).toContain("version 4");
    expect(mail.text).toContain("do not share this code");
    expect(mail.text).toContain("10 minutes");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("keeps a project title from breaking the email headers", () => {
    const mail = signingEmail("a@b.test", "123456", { name: null, title: "Line one\r\nBcc: x@y.test", version: 1 });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text.split("\n")[0]).toBe("Hello,");
  });

  it.each([
    ["PB001", 404], ["PB002", 409], ["PB003", 409], ["PB004", 409], ["PB005", 429], ["PB006", 410], ["PB008", 409], ["PB011", 409], ["PB012", 409],
  ])("passes the database's reason through (%s -> %i) and sends no email", async (code, status) => {
    const h = harness({ rpc: () => ({ data: null, error: { code, message: `reason ${code}` } }) });
    const res = await send(h);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: `reason ${code}`, code });
    expect(h.mails).toHaveLength(0);
  });

  it("does not leak unexpected database errors", async () => {
    const h = harness({ rpc: () => ({ data: null, error: { code: "XX000", message: 'relation "secret_table" does not exist' } }) });
    const res = await send(h);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret_table");
  });

  it("cancels the code when the email cannot be sent, so the person is not locked out", async () => {
    const h = harness({ sendEmail: async () => { throw new Error("mail service answered 500"); } });
    const res = await send(h);
    expect(res.status).toBe(502);
    expect((await res.json()).code).toBe("email_failed");
    expect(h.rpc).toHaveBeenCalledWith("void_signing_challenge", { _challenge: "ch-1" });
  });

  it("fails closed with a clear message when no mail service is configured", async () => {
    const h = harness({ sendEmail: async () => { throw new MailNotConfigured(); } });
    const res = await send(h);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe("email_not_configured");
    expect(body.error).toMatch(/not set up/);
    expect(h.rpc).toHaveBeenCalledWith("void_signing_challenge", { _challenge: "ch-1" });
  });
});

describe("agreement-signing: verify_code", () => {
  it("only accepts a six-digit code, and does not ask the database about anything else", async () => {
    const h = harness();
    for (const bad of ["12345", "1234567", "12345a", "", " 123456", 123456, null, undefined]) {
      const res = await verify(h, bad);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("bad_format");
    }
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("checks the same keyed hash that was stored when the code was sent", async () => {
    const h = harness();
    await send(h);
    const stored = h.rpc.mock.calls[0][1]._code_hash;
    const res = await verify(h, "482915");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ verified: true });
    const [name, args] = h.rpc.mock.calls[1];
    expect(name).toBe("check_signing_challenge");
    expect(args._code_hash).toBe(stored);
    expect(JSON.stringify(args)).not.toContain("482915");
  });

  it.each([
    [{ result: "wrong", attempts_left: 3 }, 400, "wrong_code"],
    [{ result: "locked" }, 429, "locked"],
    [{ result: "expired" }, 410, "expired"],
    [{ result: "none" }, 409, "no_code"],
  ])("reports %j as %i", async (data, status, code) => {
    const h = harness({ rpc: () => ({ data, error: null }) });
    const res = await verify(h, "000000");
    expect(res.status).toBe(status);
    const body = await res.json();
    expect(body.code).toBe(code);
    expect(body.error).toBeTruthy();
    if (code === "wrong_code") expect(body.attempts_left).toBe(3);
  });

  it("treats a result it does not know as a failure, never as verified", async () => {
    const h = harness({ rpc: () => ({ data: { result: "maybe" }, error: null }) });
    expect((await verify(h, "000000")).status).toBe(500);
    const h2 = harness({ rpc: () => ({ data: null, error: null }) });
    expect((await verify(h2, "000000")).status).toBe(500);
  });
});

describe("agreement-signing: finalize (the signed PDF)", () => {
  const finalize = (h: Harness) => call(h, { action: "finalize", agreement_id: AGREEMENT_ID });

  it("builds the signed PDF from the recorded agreement, stores it, and records its fingerprint", async () => {
    const h = harness();
    h.state.agreement = fullySignedAgreement();
    const res = await finalize(h);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.path).toBe(`${AGREEMENT_ID}/signed-v3.pdf`);
    const stored = h.files.get(body.path)!;
    expect(Buffer.from(stored.slice(0, 5)).toString()).toBe("%PDF-");
    expect(body.sha256).toBe(createHash("sha256").update(stored).digest("hex"));
    expect(h.rpc).toHaveBeenCalledWith("record_final_pdf", { _agreement: AGREEMENT_ID, _path: body.path, _sha256: body.sha256 });

    const text = await pdfText(stored);
    expect(text).toContain("FULLY SIGNED. Both parties signed version 3 electronically");
    expect(text).toContain("Priya Nair");
    expect(text).toContain("Tahrem Ahmed Khan");
    expect(text).toContain("Verified by one-time code 2026-10-26 09:58 UTC");
    expect(text).toContain("Agreed to sign electronically");
    expect(text).toContain("$40,000.00");
    expect(text).not.toMatch(/\bDRAFT\b/);
  });

  it("is stamped with the signing time, so the same agreement always gives the same file", async () => {
    const a = harness(); a.state.agreement = fullySignedAgreement();
    const b = harness(); b.state.agreement = fullySignedAgreement();
    await finalize(a); await finalize(b);
    const [x] = [...a.files.values()]; const [y] = [...b.files.values()];
    expect(Buffer.from(x).equals(Buffer.from(y))).toBe(true);
    expect(await pdfText(x)).toContain("generated 2026-10-26 10:00 UTC");
  });

  it("lets either party ask, and answers the same for someone who is not a party", async () => {
    const founder = harness(); founder.state.agreement = fullySignedAgreement(); founder.state.user = { id: FOUNDER_ID };
    expect((await finalize(founder)).status).toBe(200);

    const stranger = harness(); stranger.state.agreement = fullySignedAgreement(); stranger.state.user = { id: "99999999-9999-4999-8999-999999999999" };
    const res = await finalize(stranger);
    expect(res.status).toBe(404);
    expect(stranger.files.size).toBe(0);
    const missing = harness(); missing.state.agreement = null;
    expect(await (await finalize(missing)).json()).toEqual(await res.json()); // no difference between "not yours" and "not there"
  });

  it("refuses until both parties have signed", async () => {
    const h = harness();
    h.state.agreement = pendingAgreement();
    const res = await finalize(h);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("not_signed");
    expect(h.files.size).toBe(0);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("never makes a second file once one is recorded", async () => {
    const h = harness();
    h.state.agreement = fullySignedAgreement({ finalPdf: { path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "a".repeat(64), createdAt: "2026-10-27T08:31:00Z" } });
    const res = await finalize(h);
    expect(await res.json()).toEqual({ path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "a".repeat(64), created_at: "2026-10-27T08:31:00Z" });
    expect(h.files.size).toBe(0);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("finishes the job when an earlier attempt stored the file but did not record it", async () => {
    const h = harness();
    h.state.agreement = fullySignedAgreement();
    await finalize(h);                                   // stores and records
    h.state.agreement = fullySignedAgreement();          // pretend the record step never happened
    h.rpc.mockClear();
    const res = await finalize(h);
    expect(res.status).toBe(200);
    expect(h.rpc).toHaveBeenCalledWith("record_final_pdf", expect.anything());
    expect(h.files.size).toBe(1);
  });

  it("refuses to record a stored file that is not what the agreement produces", async () => {
    const h = harness();
    h.state.agreement = fullySignedAgreement();
    h.files.set(`${AGREEMENT_ID}/signed-v3.pdf`, new TextEncoder().encode("%PDF-planted"));
    const res = await finalize(h);
    expect(res.status).toBe(500);
    expect((await res.json()).code).toBe("file_mismatch");
    expect(h.rpc).not.toHaveBeenCalled();
    expect(new TextDecoder().decode(h.files.get(`${AGREEMENT_ID}/signed-v3.pdf`))).toBe("%PDF-planted"); // and it was not overwritten
  });

  it("answers with the recorded file when both parties ask at once", async () => {
    const h = harness({
      rpc: (name, args) => {
        if (name === "record_final_pdf") {
          h.state.agreement = { ...h.state.agreement!, finalPdf: { path: args._path as string, sha256: "b".repeat(64), createdAt: "2026-10-27T08:31:00Z" } };
          return { data: null, error: { code: "PB010", message: "The signed PDF is already stored" } };
        }
        return { data: null, error: null };
      },
    });
    h.state.agreement = fullySignedAgreement();
    const res = await finalize(h);
    expect(res.status).toBe(200);
    expect((await res.json()).sha256).toBe("b".repeat(64));
  });

  it("builds a template v1 agreement in its own words, as signed", async () => {
    const h = harness();
    h.state.agreement = fullySignedAgreement({ templateVersion: "agreement-template-v1", confirmations: [] });
    await finalize(h);
    const text = await pdfText([...h.files.values()][0]);
    expect(text).toContain("SIGNED. Both parties confirmed version 3");
    expect(text).toContain("Confirming this agreement");
    expect(text).not.toContain("Electronic signatures");
  });
});
