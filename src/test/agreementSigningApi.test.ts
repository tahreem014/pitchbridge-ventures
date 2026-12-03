// @vitest-environment node
/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SIGNED_BUCKET, SigningError, downloadSignedPdf, ensureSignedPdf, expireOverdueAgreements, fetchAgreement, fetchAgreements, recordReview,
  rejectAgreement, sendSigningCode, sha256Hex, signAgreement, verifySigningCode,
} from "@/lib/agreements";
import { AGREEMENT_ID, FOUNDER_ID, INVESTOR_ID, makeAgreement } from "./agreementFixtures";

const db = vi.hoisted(() => ({
  rpc: vi.fn(), invoke: vi.fn(), download: vi.fn(), tables: {} as Record<string, { data: unknown; error: { message: string } | null }>, selects: [] as [string, string][],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: db.rpc,
    functions: { invoke: db.invoke },
    storage: { from: (bucket: string) => ({ download: (path: string) => db.download(bucket, path) }) },
    // every query ends in a promise that resolves to what the test set up for that table
    from: (table: string) => {
      const result = () => Promise.resolve(db.tables[table] ?? { data: [], error: null });
      const chain: any = {
        select: (cols: string) => { db.selects.push([table, cols]); return chain; },
        order: () => chain, in: () => chain, eq: () => chain, maybeSingle: result,
        then: (ok: any, bad: any) => result().then(ok, bad),
      };
      return chain;
    },
  },
}));

const failure = (status: number, body: unknown) => ({ data: null, error: Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: new Response(JSON.stringify(body), { status }) }) });

beforeEach(() => {
  db.rpc.mockReset(); db.invoke.mockReset(); db.download.mockReset();
  db.tables = {}; db.selects = [];
});

describe("asking for and checking the emailed code", () => {
  it("asks the server function for a code and maps the answer", async () => {
    db.invoke.mockResolvedValue({ data: { sent_to: "pr******@demo.pitchbridge.test", expires_in: 600, resend_after: 60 }, error: null });
    await expect(sendSigningCode(AGREEMENT_ID, 3)).resolves.toEqual({ sentTo: "pr******@demo.pitchbridge.test", expiresInSeconds: 600, resendAfterSeconds: 60 });
    expect(db.invoke).toHaveBeenCalledWith("agreement-signing", { body: { action: "send_code", agreement_id: AGREEMENT_ID, version: 3 } });
  });

  it("passes on that no email was sent when the server is in test mode, and says nothing otherwise", async () => {
    db.invoke.mockResolvedValue({ data: { sent_to: "pr******@x.test", expires_in: 600, resend_after: 60, test_mode: true }, error: null });
    await expect(sendSigningCode(AGREEMENT_ID, 3)).resolves.toEqual({ sentTo: "pr******@x.test", expiresInSeconds: 600, resendAfterSeconds: 60, testMode: true });
    db.invoke.mockResolvedValue({ data: { sent_to: "pr******@x.test", expires_in: 600, resend_after: 60, test_mode: false }, error: null });
    expect(await sendSigningCode(AGREEMENT_ID, 3)).not.toHaveProperty("testMode");
  });

  it("sends the typed code to be checked, and nothing else about the person", async () => {
    db.invoke.mockResolvedValue({ data: { verified: true }, error: null });
    await expect(verifySigningCode(AGREEMENT_ID, 3, "482915")).resolves.toBeUndefined();
    expect(db.invoke).toHaveBeenCalledWith("agreement-signing", { body: { action: "verify_code", agreement_id: AGREEMENT_ID, version: 3, code: "482915" } });
  });

  it("turns the server's refusal into an error with its message, code and tries left", async () => {
    db.invoke.mockResolvedValue(failure(400, { error: "That code is not correct", code: "wrong_code", attempts_left: 2 }));
    const err = await verifySigningCode(AGREEMENT_ID, 3, "000000").catch(e => e);
    expect(err).toBeInstanceOf(SigningError);
    expect(err).toMatchObject({ message: "That code is not correct", code: "wrong_code", attemptsLeft: 2 });
  });

  it("says why when no mail service is set up", async () => {
    db.invoke.mockResolvedValue(failure(503, { error: "Email codes are not set up on this server yet", code: "email_not_configured" }));
    await expect(sendSigningCode(AGREEMENT_ID, 3)).rejects.toMatchObject({ message: "Email codes are not set up on this server yet", code: "email_not_configured" });
  });

  it("gives a plain message when the failure has no usable body (for example the network is down)", async () => {
    db.invoke.mockResolvedValue({ data: null, error: new Error("Failed to send a request to the Edge Function") });
    await expect(sendSigningCode(AGREEMENT_ID, 3)).rejects.toMatchObject({ message: "Something went wrong. Please try again." });
    db.invoke.mockResolvedValue({ data: null, error: Object.assign(new Error("x"), { context: new Response("<html>bad gateway</html>", { status: 502 }) }) });
    await expect(verifySigningCode(AGREEMENT_ID, 3, "123456")).rejects.toMatchObject({ message: "Something went wrong. Please try again." });
  });
});

describe("signing, rejecting and the other database calls", () => {
  it("records that the agreement was read", async () => {
    db.rpc.mockResolvedValue({ data: null, error: null });
    await recordReview(AGREEMENT_ID, 3);
    expect(db.rpc).toHaveBeenCalledWith("record_agreement_review", { _agreement_id: AGREEMENT_ID, _version: 3 });
    db.rpc.mockResolvedValue({ data: null, error: { message: "Read the whole agreement before signing it" } });
    await expect(recordReview(AGREEMENT_ID, 3)).rejects.toThrow("Read the whole agreement before signing it");
  });

  it("signs with the name and the consent, and says whether that completed the agreement", async () => {
    db.rpc.mockResolvedValue({ data: "draft", error: null });
    await expect(signAgreement(AGREEMENT_ID, 3, "Priya Nair", true)).resolves.toBe("draft");
    expect(db.rpc).toHaveBeenCalledWith("sign_agreement", { _agreement_id: AGREEMENT_ID, _version: 3, _legal_name: "Priya Nair", _consent: true });
    db.rpc.mockResolvedValue({ data: "executed", error: null });
    await expect(signAgreement(AGREEMENT_ID, 3, "Priya Nair", true)).resolves.toBe("executed");
  });

  it("passes on the database's reason when signing is refused", async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: "Confirm your email with the code we send you before signing" } });
    await expect(signAgreement(AGREEMENT_ID, 3, "Priya Nair", true)).rejects.toThrow("Confirm your email with the code we send you before signing");
  });

  it("rejects with a trimmed reason", async () => {
    db.rpc.mockResolvedValue({ data: null, error: null });
    await rejectAgreement(AGREEMENT_ID, "  Equity is too low  ");
    expect(db.rpc).toHaveBeenCalledWith("reject_agreement", { _agreement_id: AGREEMENT_ID, _reason: "Equity is too low" });
    db.rpc.mockResolvedValue({ data: null, error: { message: "nope" } });
    await expect(rejectAgreement(AGREEMENT_ID, "")).rejects.toThrow("nope");
  });

  it("closes overdue agreements, and never lets a failure there stop a page from loading", async () => {
    db.rpc.mockResolvedValue({ data: 2, error: null });
    await expect(expireOverdueAgreements()).resolves.toBeUndefined();
    expect(db.rpc).toHaveBeenCalledWith("expire_overdue_agreements");
    db.rpc.mockRejectedValue(new Error("network down"));
    await expect(expireOverdueAgreements()).resolves.toBeUndefined();
  });
});

describe("the signed PDF", () => {
  it("asks the server to make it, and maps the answer", async () => {
    db.invoke.mockResolvedValue({ data: { path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), created_at: "2026-10-26T10:01:00Z" }, error: null });
    await expect(ensureSignedPdf(AGREEMENT_ID)).resolves.toEqual({ path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), createdAt: "2026-10-26T10:01:00Z" });
    expect(db.invoke).toHaveBeenCalledWith("agreement-signing", { body: { action: "finalize", agreement_id: AGREEMENT_ID } });
  });

  it("reads the stored file from the private bucket and checks it against the recorded fingerprint", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.7 the signed agreement");
    const sha = createHash("sha256").update(bytes).digest("hex");
    db.download.mockResolvedValue({ data: new Blob([bytes]), error: null });
    const file = { path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: sha, createdAt: "2026-10-26T10:01:00Z" };
    const { blob, intact } = await downloadSignedPdf(file);
    expect(db.download).toHaveBeenCalledWith(SIGNED_BUCKET, file.path);
    expect(SIGNED_BUCKET).toBe("signed-agreements");
    expect(intact).toBe(true);
    expect(blob.type).toBe("application/pdf");
    expect(await sha256Hex(blob)).toBe(sha);
  });

  it("notices a file that no longer matches its fingerprint", async () => {
    db.download.mockResolvedValue({ data: new Blob([new TextEncoder().encode("%PDF-1.7 someone changed this")]), error: null });
    const { intact } = await downloadSignedPdf({ path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), createdAt: "2026-10-26T10:01:00Z" });
    expect(intact).toBe(false);
  });

  it("says so when the file cannot be opened (for example the person is not a party)", async () => {
    db.download.mockResolvedValue({ data: null, error: { message: "Object not found" } });
    await expect(downloadSignedPdf({ path: "x/y.pdf", sha256: "ab".repeat(32), createdAt: "" })).rejects.toThrow("The signed PDF could not be opened. Please try again.");
  });
});

describe("loading agreements", () => {
  const row = {
    id: AGREEMENT_ID, proposal_id: "p1", idea_id: "i1", investor_id: INVESTOR_ID, entrepreneur_id: FOUNDER_ID, agreement_type: "equity", amount: 40000,
    terms: makeAgreement().terms, version: 3, terms_hash: "ab".repeat(32), status: "draft", template_version: "agreement-template-v2", parties: null,
    executed_at: null, cancelled_at: null, created_at: "2026-10-20T10:00:00Z", updated_at: "2026-10-26T10:00:00Z",
    expires_at: "2026-12-08T16:30:00Z", rejected_at: null, rejected_by: null, rejection_reason: null, expired_at: null,
    final_pdf_path: null, final_pdf_sha256: null, final_pdf_at: null,
  };
  const signatureRow = {
    id: "s1", agreement_id: AGREEMENT_ID, user_id: INVESTOR_ID, party: "investor", version: 3, terms_hash: "ab".repeat(32), name: "Priya Nair", email: "p@x.test",
    ip_address: null, user_agent: null, confirmed_at: "2026-10-26T09:00:00Z", signature_method: "typed_name_otp", signature_name: "Priya Nair", consent_given: true,
    consent_text: "I agree", reviewed_at: "2026-10-26T08:50:00Z", email_verified: true, email_verified_at: "2026-10-26T08:58:00Z",
  };

  beforeEach(() => {
    db.tables = {
      agreements: { data: [row], error: null },
      ideas: { data: [{ id: "i1", title: "SkillSwap" }], error: null },
      profiles: { data: [{ id: INVESTOR_ID, full_name: "Priya Nair", avatar_url: null }, { id: FOUNDER_ID, full_name: "Tahrem Khan", avatar_url: null }], error: null },
      agreement_confirmations: { data: [signatureRow], error: null },
      agreement_events: { data: [{ id: "e1", actor_id: FOUNDER_ID, event: "signed", version: 3, details: null, created_at: "2026-10-26T09:00:00Z" }], error: null },
    };
  });

  it("asks for the signature and signing columns, and joins each signature to its agreement", async () => {
    const [a] = await fetchAgreements();
    expect(a).toMatchObject({ id: AGREEMENT_ID, ideaTitle: "SkillSwap", status: "draft", expiresAt: "2026-12-08T16:30:00Z", templateVersion: "agreement-template-v2" });
    expect(a.confirmations).toHaveLength(1);
    expect(a.confirmations[0]).toMatchObject({ method: "typed_name_otp", signatureName: "Priya Nair", emailVerified: true });
    const asked = Object.fromEntries(db.selects.map(([t, cols]) => [t, cols]));
    expect(asked.agreements).toContain("expires_at");
    expect(asked.agreements).toContain("final_pdf_sha256");
    expect(asked.agreement_confirmations).toContain("signature_name");
    expect(asked.agreement_confirmations).toContain("email_verified_at");
    expect(asked.agreement_confirmations).not.toContain("code_hash");   // the code table is never read by the app
    expect(db.selects.map(([t]) => t)).not.toContain("agreement_email_challenges");
  });

  it("loads one agreement with its timeline", async () => {
    db.tables.agreements = { data: row, error: null };
    const found = await fetchAgreement(AGREEMENT_ID);
    expect(found?.agreement.id).toBe(AGREEMENT_ID);
    expect(found?.events).toEqual([{ id: "e1", actorId: FOUNDER_ID, event: "signed", version: 3, details: null, createdAt: "2026-10-26T09:00:00Z" }]);
  });

  it("returns nothing for an agreement the person cannot see, and passes on a database error", async () => {
    db.tables.agreements = { data: null, error: null };
    await expect(fetchAgreement(AGREEMENT_ID)).resolves.toBeNull();
    db.tables.agreements = { data: null, error: { message: "permission denied" } };
    await expect(fetchAgreement(AGREEMENT_ID)).rejects.toThrow("permission denied");
    db.tables.agreements = { data: [row], error: null };
    db.tables.agreement_confirmations = { data: null, error: { message: "boom" } };
    await expect(fetchAgreements()).rejects.toThrow("boom");
  });
});
