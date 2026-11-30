import { describe, it, expect, vi } from "vitest";
import {
  counterTermsPayload, describeOffer, emptyParticipationForm, formFromProposal, offerDetails, offerHeadline, offerSubline, participationPayload,
  participationTypeOf, readProposalTerms, validateParticipation, type ParticipationForm,
} from "@/lib/participation";
import {
  countParticipations, documentName, documentTitle, formFromAgreement, headline, nextStep, participationOf, summaryLine, termsFromForm, validateTerms,
} from "@/lib/agreements";
import { buildClauses } from "@/lib/agreementText";
import { buildAgreementPdf, pdfFileName } from "@/lib/agreementPdf";
import {
  FOUNDER_ID, INVESTOR_ID, coFounderAgreement, contractorAgreement, equityHolderAgreement, fullySignedAgreement, investmentAgreementV3, makeAgreement,
} from "./agreementFixtures";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const form = (type: ParticipationForm["type"], over: Partial<ParticipationForm> = {}): ParticipationForm => ({ ...emptyParticipationForm(type), ...over });

describe("participation proposals: what each type requires", () => {
  it("investor: an amount is required, equity stays optional (as it always was)", () => {
    expect(validateParticipation(form("investor")).amount).toBe("Enter an amount");
    expect(validateParticipation(form("investor", { amount: "5000" }))).toEqual({});
    expect(validateParticipation(form("investor", { amount: "5000", equity: "120" })).equity).toBe("Equity cannot be more than 100%");
  });

  it("investor loan: needs a rate, a whole number of months and a repayment plan", () => {
    const errors = validateParticipation(form("investor", { amount: "5000", investmentForm: "loan", termMonths: "2.5" }));
    expect(Object.keys(errors).sort()).toEqual(["interestRate", "repayment", "termMonths"]);
    expect(validateParticipation(form("investor", { amount: "5000", investmentForm: "loan", interestRate: "0", termMonths: "12", repayment: "monthly" }))).toEqual({});
  });

  it("investor revenue share: the share has to be described", () => {
    expect(validateParticipation(form("investor", { amount: "5000", investmentForm: "revenue_share" })).expectedReturns).toMatch(/revenue share/);
  });

  it("equity holder: a percentage and the rights are required, a price is optional", () => {
    const errors = validateParticipation(form("equity_holder"));
    expect(errors.equity).toBe("Enter the equity percentage");
    expect(errors.ownershipRights).toMatch(/ownership rights/);
    expect(errors.amount).toBeUndefined();
    expect(validateParticipation(form("equity_holder", { equity: "5", ownershipRights: "Ordinary shares with voting rights" }))).toEqual({});
  });

  it("co-founder: a role and responsibilities are required; equity is optional", () => {
    const errors = validateParticipation(form("co_founder"));
    expect(Object.keys(errors).sort()).toEqual(["responsibilities", "roleTitle"]);
    expect(validateParticipation(form("co_founder", { roleTitle: "CTO", responsibilities: "Build the product and the team" }))).toEqual({});
  });

  it("contractor: services, deliverables, a timeline and compensation terms are required; the fee may be zero", () => {
    const errors = validateParticipation(form("contractor"));
    expect(Object.keys(errors).sort()).toEqual(["compensationTerms", "deliverables", "services", "timeline"]);
    const ok = form("contractor", { services: "Design the mobile app", deliverables: "Figma files", timeline: "6 weeks", compensationTerms: "Unpaid, for a portfolio credit", compensationAmount: "0" });
    expect(validateParticipation(ok)).toEqual({});
    expect(validateParticipation({ ...ok, compensationAmount: "-1" }).compensationAmount).toBe("The amount cannot be negative");
  });
});

describe("participation proposals: what is stored", () => {
  it("investor: the money and equity, with the form of investment", () => {
    expect(participationPayload(form("investor", { amount: "50000", equity: "8", expectedReturns: " 3x " }))).toEqual({
      participation_type: "investor", amount: 50000, equity: 8, message: null, terms: { investment_form: "equity", expected_returns: "3x" },
    });
  });

  it("a loan carries no equity, even if some was typed before switching", () => {
    const p = participationPayload(form("investor", { amount: "30000", equity: "5", investmentForm: "loan", interestRate: "8", termMonths: "24", repayment: "monthly" }));
    expect(p.equity).toBeNull();
    expect(p.terms).toEqual({ investment_form: "loan", interest_rate: 8, term_months: 24, repayment: "monthly" });
  });

  it("equity holder: the price is the only money, and may be empty", () => {
    expect(participationPayload(form("equity_holder", { equity: "5", ownershipRights: "Ordinary shares" }))).toMatchObject({ amount: null, equity: 5 });
    expect(participationPayload(form("equity_holder", { equity: "2", amount: "15000", ownershipRights: "Ordinary shares" }))).toMatchObject({ amount: 15000, equity: 2 });
  });

  it("co-founder and contractor: never any money into the startup", () => {
    expect(participationPayload(form("co_founder", { roleTitle: "CTO", responsibilities: "Build it", amount: "999", equity: "10" }))).toMatchObject({ amount: null, equity: 10 });
    const contractor = participationPayload(form("contractor", { services: "Design", deliverables: "Files", timeline: "6 weeks", compensationTerms: "Fixed", compensationAmount: "4000", amount: "5", equity: "3" }));
    expect(contractor).toMatchObject({ amount: null, equity: null });
    expect(contractor.terms).toMatchObject({ compensation_amount: 4000, ip_ownership: "startup" });
  });

  it("a counter sends emptied fields as empty, so the original is not kept", () => {
    const start = formFromProposal({ participationType: "co_founder", amount: null, equity: 20, terms: { role_title: "CTO", responsibilities: "Build it all", vesting: "4 years" } });
    expect(start.vesting).toBe("4 years");
    const counter = counterTermsPayload({ ...start, vesting: "" });
    expect(counter.vesting).toBe("");
    expect(counter.role_title).toBe("CTO");
  });

  it("reads stored terms defensively", () => {
    expect(readProposalTerms({ role_title: "  CTO ", ip_ownership: "everyone", compensation_amount: "4000", junk: 1 })).toEqual({ role_title: "CTO" });
    expect(participationTypeOf("contractor")).toBe("contractor");
    expect(participationTypeOf(undefined)).toBe("investor"); // proposals from before participation types
  });
});

describe("participation proposals: how they read", () => {
  it("each type has its own headline and summary", () => {
    expect(offerHeadline({ participationType: "investor", amount: 50000, equity: 10, terms: {} })).toBe("$50,000");
    expect(offerSubline({ participationType: "investor", amount: 50000, equity: 10, terms: {} })).toBe("10% equity");
    expect(describeOffer({ participationType: "equity_holder", amount: null, equity: 5, terms: {} })).toBe("5% equity with no price");
    expect(describeOffer({ participationType: "co_founder", amount: null, equity: null, terms: { role_title: "CTO" } })).toBe("CTO, no equity");
    expect(offerHeadline({ participationType: "contractor", amount: null, equity: null, terms: { compensation_amount: 4000 } })).toBe("$4,000");
    expect(offerDetails({ participationType: "contractor", amount: null, equity: null, terms: { services: "Design", ip_ownership: "licensed" } }))
      .toEqual([{ label: "Services", value: "Design" }, { label: "Work ownership", value: "The contractor owns it; the startup gets a licence" }]);
  });
});

describe("role-based agreements: terms", () => {
  it("knows which participation each document belongs to", () => {
    expect(participationOf("loan")).toBe("investor");
    expect(participationOf("contractor")).toBe("contractor");
    expect(documentTitle(coFounderAgreement())).toBe("Co-founder Agreement");
    expect(documentName(makeAgreement())).toBe("Investment agreement");
  });

  it("an agreement without money has no payment schedule, and refuses one", () => {
    const a = coFounderAgreement();
    expect(validateTerms(formFromAgreement(a), null, true)).toEqual([]);
    const withPayment = { ...formFromAgreement(a), schedule: [{ dueDate: "2027-01-01", amount: "100", note: "" }] };
    expect(validateTerms(withPayment, null, false)).toContain("This agreement has no payment into the project, so it has no payment schedule");
  });

  it("asks for each type's own terms before signing", () => {
    const empty = { ...formFromAgreement(coFounderAgreement()), roleTitle: "", decisionRights: "", exitConditions: "", investorResponsibilities: "" };
    expect(validateTerms(empty, null, true)).toEqual(expect.arrayContaining([
      "Describe the co-founder's responsibilities", "Give the co-founder role a title", "Describe the co-founder's decision-making rights", "Describe the exit conditions",
    ]));
    const contractor = { ...formFromAgreement(contractorAgreement()), ipOwnership: "" as const };
    expect(validateTerms(contractor, null, false)).toContain("Choose who owns the work the contractor creates");
    const holder = { ...formFromAgreement(equityHolderAgreement()), equityPercent: "" };
    expect(validateTerms(holder, null, false)).toContain("Enter an equity percentage above 0 and at most 100");
  });

  it("keeps the investment checks and messages as they were", () => {
    const a = makeAgreement();
    expect(validateTerms({ ...formFromAgreement(a), investorResponsibilities: "" }, 40000, true)).toContain("Describe the investor's responsibilities");
  });

  it("sends only the fields of the document's type", () => {
    const { type, terms } = termsFromForm(formFromAgreement(contractorAgreement()));
    expect(type).toBe("contractor");
    expect(terms).toMatchObject({ services: "Design and build the Android app.", ip_ownership: "startup", compensation_amount: 4000, schedule: [] });
    expect(terms).not.toHaveProperty("equity_percent");
    // optional text that is empty is left out, as the database does
    expect(termsFromForm(formFromAgreement(makeAgreement())).terms).not.toHaveProperty("ip_terms");
  });

  it("describes money only when there is some", () => {
    expect(headline(makeAgreement())).toBe("$40,000");
    expect(headline(coFounderAgreement())).toBe("Co-founder");
    expect(summaryLine(coFounderAgreement())).toBe("CTO, 10% equity");
    expect(summaryLine(equityHolderAgreement())).toBe("5% equity, no price paid");
    expect(summaryLine(contractorAgreement())).toBe("Services for $4,000");
    const signed = coFounderAgreement({ status: "executed", executedAt: "2026-11-27T10:00:00Z" });
    expect(nextStep(signed, FOUNDER_ID)).toMatch(/The co-founder participation is active\.$/);
    expect(nextStep(coFounderAgreement({ status: "expired" }), FOUNDER_ID)).toBe("This agreement expired before both parties signed, so the participation does not start.");
    expect(nextStep(makeAgreement({ status: "expired" }), FOUNDER_ID)).toBe("This agreement expired before both parties signed, so the money does not count.");
  });

  it("counts only fully signed participations as active", () => {
    const counts = countParticipations([fullySignedAgreement(), coFounderAgreement(), contractorAgreement({ status: "executed" })]);
    expect(counts).toEqual({ co_founder: 0, equity_holder: 0, investor: 1, contractor: 1 });
  });
});

describe("role-based agreements: the four documents", () => {
  const COMMON = ["Parties and roles", "Responsibilities of the Founder", "Intellectual property", "Confidentiality", "Duration and termination", "Disputes", "Governing law", "Nothing else is given", "Signing this agreement electronically"];
  const headings = (a: Parameters<typeof buildClauses>[0]) => buildClauses(a).map(c => c.heading);
  const text = (a: Parameters<typeof buildClauses>[0]) => buildClauses(a).flatMap(c => c.paragraphs).join("\n");

  it("every document covers parties, rights, IP, confidentiality, termination, disputes and law", () => {
    for (const a of [coFounderAgreement(), equityHolderAgreement(), investmentAgreementV3(), contractorAgreement()]) {
      expect(headings(a)).toEqual(expect.arrayContaining(COMMON));
    }
  });

  it("co-founder: role, decisions, ownership with vesting, and exit; no payment schedule", () => {
    const a = coFounderAgreement();
    expect(headings(a)).toEqual(expect.arrayContaining(["Role and responsibilities", "Decision-making", "Ownership", "Expectations and exit"]));
    expect(headings(a)).not.toContain("Payment schedule");
    expect(text(a)).toContain('the "Co-founder"');
    expect(text(a)).toContain("will hold 10% of the equity of the Project, vesting as follows: 4 years with a 1-year cliff");
  });

  it("co-founder without equity: the document says no ownership is given", () => {
    const a = coFounderAgreement({ terms: { ...coFounderAgreement().terms, equity_percent: undefined } });
    expect(text(a)).toContain("This agreement gives the Co-founder no equity or other ownership in the Project");
  });

  it("equity holder: the percentage, no price, rights; no payment schedule", () => {
    const a = equityHolderAgreement();
    expect(headings(a)).toEqual(expect.arrayContaining(["Equity", "Ownership rights"]));
    expect(headings(a)).not.toContain("Payment schedule");
    expect(text(a)).toContain("The Equity Holder will hold 5% of the equity of the Project.");
    expect(text(a)).toContain("The Equity Holder pays no price for this equity.");
  });

  it("equity holder with a price: the price and a payment schedule", () => {
    const a = equityHolderAgreement({ amount: 15000, terms: { ...equityHolderAgreement().terms, schedule: [{ due_date: "2027-01-01", amount: 15000 }] } });
    expect(headings(a)).toContain("Payment schedule");
    expect(text(a)).toContain("The Equity Holder will pay $15,000.00 for this equity");
  });

  it("investment: the investment, expected returns and the payment schedule", () => {
    const a = investmentAgreementV3();
    expect(headings(a)).toEqual(expect.arrayContaining(["The investment (equity investment)", "Expected returns", "Payment schedule", "Responsibilities of the Investor"]));
  });

  it("contractor: services, deliverables, compensation that is not an investment, and who owns the work", () => {
    const a = contractorAgreement();
    expect(headings(a)).toEqual(expect.arrayContaining(["Services", "Deliverables and timeline", "Compensation", "Responsibilities of the Contractor"]));
    expect(text(a)).toContain("The Founder will pay the Contractor $4,000.00 for the services.");
    expect(text(a)).toContain("It is not an investment in the Project");
    expect(text(a)).toContain("transfers to the Project all intellectual property rights");
    const licensed = contractorAgreement({ terms: { ...contractorAgreement().terms, ip_ownership: "licensed" } });
    expect(text(licensed)).toContain("royalty-free licence");
  });

  it("the confidentiality clause refers to the existing confidentiality terms", () => {
    expect(text(contractorAgreement())).toContain("under the confidentiality terms they accepted, if any");
  });

  it("older templates keep their wording", () => {
    expect(headings(makeAgreement())[0]).toBe("Parties and project");
    expect(headings(fullySignedAgreement())).toContain("Term and ending the agreement");
  });
});

describe("role-based agreements: the PDF", () => {
  it("is titled and named after the document, with the participant's role", async () => {
    const a = contractorAgreement();
    expect(pdfFileName(a)).toBe("contractor-agreement-skillswap-v2-draft.pdf");
    expect(pdfFileName(makeAgreement())).toBe("investment-agreement-skillswap-v3.pdf");
    const bytes = await buildAgreementPdf(a, new Date("2026-11-27T08:00:00Z"));
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getTitle()).toBe("Contractor agreement - SkillSwap (version 2)");
    expect(doc.getSubject()).toBe("Contractor services between Priya Nair and Tahrem Khan");
    expect(INVESTOR_ID).toBeTruthy();
  });
});
