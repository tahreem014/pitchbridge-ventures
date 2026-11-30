// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  SIGNING_LABELS, consentStatement, isOpenForSigning, maskEmail, needsTemplateUpgrade, normalizeLegalName, signByLabel, signingStatus,
  toAgreementItem, turnOf, validateLegalName,
} from "@/lib/agreements";
import {
  AGREEMENT_ID, FOUNDER_ID, INVESTOR_ID, draftAgreement, fullySignedAgreement, makeAgreement, partiallySignedAgreement, pendingAgreement, signature,
} from "./agreementFixtures";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("signing status", () => {
  const rejected = makeAgreement({ status: "rejected", executedAt: null });
  const expired = makeAgreement({ status: "expired", executedAt: null });

  it("is Pending signatures until someone signs, Partially signed after one, Fully signed after both", () => {
    expect(signingStatus(pendingAgreement())).toBe("pending");
    expect(signingStatus(partiallySignedAgreement())).toBe("partial");
    expect(signingStatus(fullySignedAgreement())).toBe("signed");
    expect(SIGNING_LABELS).toMatchObject({ pending: "Pending signatures", partial: "Partially signed", signed: "Fully signed", rejected: "Rejected", expired: "Expired" });
  });

  it("shows Rejected, Expired and Cancelled whatever was signed before", () => {
    const withSignature = [signature({ version: 3 })];
    expect(signingStatus({ ...rejected, confirmations: withSignature })).toBe("rejected");
    expect(signingStatus({ ...expired, confirmations: withSignature })).toBe("expired");
    expect(signingStatus(makeAgreement({ status: "cancelled", confirmations: withSignature }))).toBe("cancelled");
  });

  it("does not count a signature on an earlier version", () => {
    const stale = pendingAgreement({ version: 3, confirmations: [signature({ version: 2 })] });
    expect(signingStatus(stale)).toBe("pending");
    expect(turnOf(stale, INVESTOR_ID)).toBe("you");
  });

  it("is only open for signing while waiting, on the electronic template, and before the deadline", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    expect(isOpenForSigning(pendingAgreement({ expiresAt: "2026-12-08T16:30:00Z" }), now)).toBe(true);
    expect(isOpenForSigning(pendingAgreement({ expiresAt: "2026-11-30T00:00:00Z" }), now)).toBe(false);
    expect(isOpenForSigning(pendingAgreement({ expiresAt: null }), now)).toBe(true);
    expect(isOpenForSigning(draftAgreement({ expiresAt: "2026-12-08T16:30:00Z" }), now)).toBe(false);   // old template
    expect(isOpenForSigning(fullySignedAgreement(), now)).toBe(false);
    expect(needsTemplateUpgrade(draftAgreement())).toBe(true);
    expect(needsTemplateUpgrade(pendingAgreement())).toBe(false);
    expect(needsTemplateUpgrade(makeAgreement())).toBe(false);   // a signed old-template agreement is left alone
  });

  it("says by when to sign, only while it is waiting", () => {
    expect(signByLabel(pendingAgreement())).toMatch(/Dec 8, 2026/);
    expect(signByLabel(fullySignedAgreement())).toBeNull();
    expect(signByLabel(pendingAgreement({ expiresAt: null }))).toBeNull();
  });
});

describe("the electronic signature itself", () => {
  it.each(["Priya Nair", "Tahrem Ahmed Khan", "Mary-Jane O'Neil", "José Álvarez", "Dr. Ana de la Cruz", "Zoë Müller"])("accepts %s", name => {
    expect(validateLegalName(name)).toBeNull();
  });

  it.each([
    ["", "Type your full legal name"],
    ["Priya", "first and last name"],
    ["Priya 2 Nair", "letters of your name"],
    ["a@b.com Nair", "letters of your name"],
    ["علی خان", "letters of your name"],
    ["Priya <b>Nair</b>", "letters of your name"],
    ["x".repeat(121), "at most 120"],
  ])("refuses %j", (name, message) => {
    expect(validateLegalName(name)).toContain(message);
  });

  it("tidies spaces the way the database does", () => {
    expect(normalizeLegalName("  Priya \t  Nair  ")).toBe("Priya Nair");
    expect(validateLegalName("   ")).toBe("Type your full legal name");
  });

  it("states what is agreed to, naming the version and the project", () => {
    expect(consentStatement({ version: 3, ideaTitle: "SkillSwap" })).toBe(
      'I have read version 3 of the agreement for "SkillSwap" in full and I agree to sign it electronically. ' +
      "I understand that typing my full legal name and confirming my email with a one-time code has the same effect as signing on paper.");
    expect(consentStatement({ version: 1, ideaTitle: null })).toContain('"this project"');
  });

  it("hides most of an email address", () => {
    expect(maskEmail("priya.nair@demo.pitchbridge.test")).toBe("pr******@demo.pitchbridge.test");
    expect(maskEmail("ab@x.io")).toBe("ab*@x.io");
    expect(maskEmail("nonsense")).toBe("your registered email");
  });
});

describe("reading a signed agreement from database rows", () => {
  const row = {
    id: AGREEMENT_ID, proposal_id: "p1", idea_id: "i1", investor_id: INVESTOR_ID, entrepreneur_id: FOUNDER_ID, agreement_type: "equity", amount: "40000.00",
    terms: makeAgreement().terms, version: 3, terms_hash: "ab".repeat(32), status: "executed", template_version: "agreement-template-v2",
    parties: { investor: { name: "Priya Nair", email: "p@x.test" }, entrepreneur: { name: "Tahrem Khan", email: "t@x.test" } },
    executed_at: "2026-10-26T10:00:00Z", cancelled_at: null, created_at: "2026-10-20T10:00:00Z", updated_at: "2026-10-26T10:00:00Z",
    expires_at: null, rejected_at: null, rejected_by: null, rejection_reason: null, expired_at: null,
    final_pdf_path: `${AGREEMENT_ID}/signed-v3.pdf`, final_pdf_sha256: "cd".repeat(32), final_pdf_at: "2026-10-26T10:01:00Z",
  };
  const sigRow = (over: object = {}) => ({
    id: "s1", agreement_id: AGREEMENT_ID, user_id: INVESTOR_ID, party: "investor", version: 3, terms_hash: "ab".repeat(32), name: "Priya Nair", email: "p@x.test",
    ip_address: "203.0.113.5", user_agent: "Mozilla", confirmed_at: "2026-10-26T09:00:00Z", signature_method: "typed_name_otp", signature_name: "Priya Nair",
    consent_given: true, consent_text: "I agree", reviewed_at: "2026-10-26T08:50:00Z", email_verified: true, email_verified_at: "2026-10-26T08:58:00Z", ...over,
  });

  it("carries the signature details and the stored PDF", () => {
    const a = toAgreementItem(row, { ideaTitle: "SkillSwap", profiles: new Map(), confirmations: [sigRow()] });
    expect(a.amount).toBe(40000);
    expect(a.status).toBe("executed");
    expect(a.finalPdf).toEqual({ path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "cd".repeat(32), createdAt: "2026-10-26T10:01:00Z" });
    expect(a.investor).toMatchObject({ name: "Priya Nair", email: "p@x.test" });
    expect(a.confirmations[0]).toMatchObject({
      method: "typed_name_otp", signatureName: "Priya Nair", consentGiven: true, consentText: "I agree", emailVerified: true,
      emailVerifiedAt: "2026-10-26T08:58:00Z", reviewedAt: "2026-10-26T08:50:00Z",
    });
  });

  it("reads an old one-click confirmation as exactly that", () => {
    const a = toAgreementItem(row, {
      ideaTitle: null, profiles: new Map(),
      confirmations: [sigRow({ signature_method: "confirm", signature_name: null, consent_given: false, consent_text: null, reviewed_at: null, email_verified: false, email_verified_at: null })],
    });
    expect(a.confirmations[0]).toMatchObject({ method: "confirm", signatureName: null, consentGiven: false, emailVerified: false });
  });

  it("has no PDF until one is recorded, and falls back to the profile name before signing", () => {
    const a = toAgreementItem(
      { ...row, status: "draft", executed_at: null, parties: null, final_pdf_path: null, final_pdf_sha256: null, final_pdf_at: null, expires_at: "2026-12-08T16:30:00Z" },
      { ideaTitle: "SkillSwap", profiles: new Map([[FOUNDER_ID, { id: FOUNDER_ID, full_name: "Tahrem Khan", avatar_url: null }]]), confirmations: [] },
    );
    expect(a.finalPdf).toBeNull();
    expect(a.expiresAt).toBe("2026-12-08T16:30:00Z");
    expect(a.founder.name).toBe("Tahrem Khan");
    expect(a.investor.name).toBe("PitchBridge member");
  });
});
