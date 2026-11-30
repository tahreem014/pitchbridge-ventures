import type { AgreementItem, ConfirmationItem } from "@/lib/agreements";

export const HASH = "ab".repeat(32);
export const AGREEMENT_ID = "c3f2a1b0-1111-4222-8333-444455556666";
export const INVESTOR_ID = "d0000000-0000-4000-8000-000000000005";
export const FOUNDER_ID = "11111111-1111-4111-8111-111111111111";

// A one-click confirmation, as recorded before electronic signing existed (template v1).
export const confirmation = (over: Partial<ConfirmationItem> = {}): ConfirmationItem => ({
  id: "conf-1", userId: INVESTOR_ID, party: "investor", version: 3, hash: HASH, name: "Priya Nair", email: "priya.nair@demo.pitchbridge.test",
  ip: null, userAgent: null, confirmedAt: "2026-10-26T10:00:00Z",
  method: "confirm", signatureName: null, consentGiven: false, consentText: null, reviewedAt: null, emailVerified: false, emailVerifiedAt: null,
  ...over,
});

// An electronic signature: typed legal name, consent, and a verified email.
export const signature = (over: Partial<ConfirmationItem> = {}): ConfirmationItem => confirmation({
  method: "typed_name_otp", signatureName: "Priya Nair", consentGiven: true,
  consentText: 'I have read version 3 of the agreement for "SkillSwap" in full and I agree to sign it electronically.',
  reviewedAt: "2026-10-26T09:55:00Z", emailVerified: true, emailVerifiedAt: "2026-10-26T09:58:00Z", ...over,
});

// A signed equity agreement between Priya (investor) and Tahrem (founder), on the old click-to-confirm template.
// Override what a test cares about.
export const makeAgreement = (over: Partial<AgreementItem> = {}): AgreementItem => ({
  id: AGREEMENT_ID, proposalId: "p1", ideaId: "i1", ideaTitle: "SkillSwap", type: "equity", participationType: "investor", amount: 40000,
  terms: {
    governing_law: "Laws of Pakistan",
    founder_responsibilities: "Use the funds only for the Project and report to the investor every quarter.",
    investor_responsibilities: "Pay on the schedule and keep all confidential information private.",
    additional_terms: "",
    schedule: [{ due_date: "2026-12-01", amount: 25000, note: "First tranche" }, { due_date: "2027-02-01", amount: 15000 }],
    equity_percent: 9,
  },
  version: 3, hash: HASH, status: "executed", templateVersion: "agreement-template-v1",
  executedAt: "2026-10-26T10:00:00Z", cancelledAt: null, createdAt: "2026-10-20T10:00:00Z", updatedAt: "2026-10-26T10:00:00Z",
  expiresAt: null, rejectedAt: null, rejectedBy: null, rejectionReason: null, expiredAt: null, finalPdf: null,
  investor: { id: INVESTOR_ID, name: "Priya Nair", email: "priya.nair@demo.pitchbridge.test", avatar: null },
  founder: { id: FOUNDER_ID, name: "Tahrem Khan", email: "tahrem014@gmail.com", avatar: null },
  confirmations: [
    confirmation({ id: "conf-f", userId: FOUNDER_ID, party: "entrepreneur", name: "Tahrem Khan", email: "tahrem014@gmail.com", confirmedAt: "2026-10-26T09:00:00Z" }),
    confirmation(),
  ],
  ...over,
});

export const draftAgreement = (over: Partial<AgreementItem> = {}) =>
  makeAgreement({ status: "draft", executedAt: null, confirmations: [], version: 2, ...over });

// ---- agreements on the electronic-signature template (v2) ----

const V2 = "agreement-template-v2";

// Waiting for signatures, nobody has signed yet.
export const pendingAgreement = (over: Partial<AgreementItem> = {}) =>
  draftAgreement({ templateVersion: V2, expiresAt: "2026-12-08T16:30:00Z", ...over });

// The investor has signed version 2; the founder has not.
export const partiallySignedAgreement = (over: Partial<AgreementItem> = {}) =>
  pendingAgreement({ confirmations: [signature({ version: 2 })], ...over });

// Both have signed version 3 electronically.
export const fullySignedAgreement = (over: Partial<AgreementItem> = {}) =>
  makeAgreement({
    templateVersion: V2,
    confirmations: [
      signature({ id: "sig-f", userId: FOUNDER_ID, party: "entrepreneur", name: "Tahrem Khan", signatureName: "Tahrem Ahmed Khan", email: "tahrem014@gmail.com", confirmedAt: "2026-10-26T09:00:00Z", emailVerifiedAt: "2026-10-26T08:58:00Z" }),
      signature({ id: "sig-i" }),
    ],
    ...over,
  });

// ---- role-based agreements (template v3): one for each participation type ----

const V3 = "agreement-template-v3";
const BASE_TERMS = {
  governing_law: "The laws of Pakistan",
  founder_responsibilities: "Share the information the participant needs and keep accurate records.",
  investor_responsibilities: "Build and run the product and the engineering team.",
  additional_terms: "",
};

// A co-founder joining as CTO with 10% equity: no money, no payment schedule.
export const coFounderAgreement = (over: Partial<AgreementItem> = {}) =>
  pendingAgreement({
    templateVersion: V3, type: "co_founder", participationType: "co_founder", amount: null,
    terms: {
      ...BASE_TERMS, schedule: [], role_title: "CTO", decision_rights: "Final say on technology choices.", time_commitment: "Full time",
      equity_percent: 10, vesting: "4 years with a 1-year cliff", exit_conditions: "Unvested equity returns to the company if the co-founder leaves.",
    },
    ...over,
  });

// A contractor building the app for a fixed fee; the startup owns the work.
export const contractorAgreement = (over: Partial<AgreementItem> = {}) =>
  pendingAgreement({
    templateVersion: V3, type: "contractor", participationType: "contractor", amount: null,
    terms: {
      ...BASE_TERMS, investor_responsibilities: "Deliver the services on time and keep the Project's information private.", schedule: [],
      services: "Design and build the Android app.", deliverables: "Figma files and the source code.", timeline: "6 weeks from signing",
      compensation_terms: "Half on start, half on delivery.", compensation_amount: 4000, ip_ownership: "startup",
    },
    ...over,
  });

// An equity holder taking 5% for no price.
export const equityHolderAgreement = (over: Partial<AgreementItem> = {}) =>
  pendingAgreement({
    templateVersion: V3, type: "equity_holder", participationType: "equity_holder", amount: null,
    terms: { ...BASE_TERMS, schedule: [], equity_percent: 5, ownership_rights: "Ordinary shares with voting rights." },
    ...over,
  });

// An investment on the role-based template: the same money rules as before.
export const investmentAgreementV3 = (over: Partial<AgreementItem> = {}) =>
  pendingAgreement({ templateVersion: V3, terms: { ...makeAgreement().terms, expected_returns: "3x in five years" }, ...over });

// ---- template v4: the same documents with the idea ownership and contribution protection section ----

const V4 = "agreement-template-v4";
// The original creator record as the database copies it into an agreement (from the idea's ownership history).
export const ORIGIN = {
  creator_id: FOUNDER_ID, creator_name: "Tahrem Khan", idea_title: "SkillSwap", submitted_at: "2026-10-01T09:30:00Z",
  pitch_version: 1, content_hash: "cd".repeat(32), source: "submission" as const,
};
export const OWNERSHIP_TERMS = {
  idea_origin: ORIGIN, creator_role: "Founder and CEO", existing_ip: "retained" as const, ip_ownership: "startup" as const,
  expected_contributions: "Lead the engineering work and ship the first release.",
};
export const withOwnership = (a: AgreementItem, terms: Partial<AgreementItem["terms"]> = {}): AgreementItem =>
  ({ ...a, templateVersion: V4, terms: { ...a.terms, ...OWNERSHIP_TERMS, ...terms } });

export const coFounderV4 = (terms: Partial<AgreementItem["terms"]> = {}, over: Partial<AgreementItem> = {}) => withOwnership(coFounderAgreement(over), terms);
export const equityHolderV4 = (terms: Partial<AgreementItem["terms"]> = {}, over: Partial<AgreementItem> = {}) => withOwnership(equityHolderAgreement(over), terms);
export const investorV4 = (terms: Partial<AgreementItem["terms"]> = {}, over: Partial<AgreementItem> = {}) => withOwnership(investmentAgreementV3(over), terms);
export const contractorV4 = (terms: Partial<AgreementItem["terms"]> = {}, over: Partial<AgreementItem> = {}) => withOwnership(contractorAgreement(over), { ip_ownership: "startup", ...terms });
