import { describe, it, expect, vi } from "vitest";
import { describeChanges, formFromAgreement, termsFromForm, validateTerms } from "@/lib/agreements";
import { toTerms } from "@/lib/agreementCore";
import { buildClauses } from "@/lib/agreementText";
import { coFounderAgreement, contractorAgreement, equityHolderAgreement, investmentAgreementV3, makeAgreement } from "./agreementFixtures";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const headings = (a: Parameters<typeof buildClauses>[0]) => buildClauses(a).map(c => c.heading);
const clause = (a: Parameters<typeof buildClauses>[0]) => buildClauses(a).find(c => c.heading === "Contributions and idea ownership");

describe("the optional contributions and idea ownership term", () => {
  it("is shown in every participation type's document when the parties wrote it, after the IP clause", () => {
    for (const make of [coFounderAgreement, equityHolderAgreement, investmentAgreementV3, contractorAgreement]) {
      const base = make();
      const a = make({ terms: { ...base.terms, contribution_terms: "Work is reviewed monthly.\n\nNo equity for contributions." } });
      const h = headings(a);
      expect(h.indexOf("Contributions and idea ownership")).toBe(h.indexOf("Intellectual property") + 1);
      const c = clause(a)!;
      expect(c.paragraphs[0]).toMatch(/remains recorded on PitchBridge as the original creator/);
      expect(c.paragraphs[0]).toMatch(/does not by itself give or transfer any ownership, equity or intellectual property/);
      expect(c.paragraphs.slice(1)).toEqual(["Work is reviewed monthly.", "No equity for contributions."]);
    }
  });

  it("leaves documents without it exactly as they were", () => {
    for (const a of [coFounderAgreement(), equityHolderAgreement(), investmentAgreementV3(), contractorAgreement(), makeAgreement()]) {
      expect(clause(a)).toBeUndefined();
    }
  });

  it("is read from the database, edited in the form and sent back only when filled in", () => {
    expect(toTerms({ contribution_terms: "Recognised monthly." }).contribution_terms).toBe("Recognised monthly.");
    expect(toTerms({})).not.toHaveProperty("contribution_terms");
    const form = formFromAgreement(coFounderAgreement({ terms: { ...coFounderAgreement().terms, contribution_terms: "Recognised monthly." } }));
    expect(form.contributionTerms).toBe("Recognised monthly.");
    expect(termsFromForm({ ...form, contributionTerms: "  Changed.  " }).terms.contribution_terms).toBe("Changed.");
    expect(termsFromForm({ ...form, contributionTerms: "   " }).terms).not.toHaveProperty("contribution_terms");
  });

  it("is checked for length like the other optional terms, and named in the change list", () => {
    const form = formFromAgreement(coFounderAgreement());
    expect(validateTerms({ ...form, contributionTerms: "x".repeat(2001) }, null, false)).toContain("The contribution and idea ownership terms can have at most 2000 characters");
    expect(describeChanges(["contribution_terms"])).toEqual(["Contributions and idea ownership"]);
  });
});
