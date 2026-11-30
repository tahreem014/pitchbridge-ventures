// @vitest-environment node
// The "Idea ownership and contribution protection" section of template v4, for all four participation types.
import { describe, expect, it, vi } from "vitest";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import {
  type AgreementItem, defaultExpectedContributions, describeChanges, formFromAgreement, ipOwnershipLabel, lacksOwnershipSection, termsFromForm, toTerms,
  validateTerms,
} from "@/lib/agreements";
import { buildAgreementPdf } from "@/lib/agreementPdf";
import { type Clause, OWNERSHIP_PART, buildClauses } from "@/lib/agreementText";
import {
  ORIGIN, coFounderAgreement, coFounderV4, contractorV4, equityHolderV4, investorV4, pendingAgreement,
} from "./agreementFixtures";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const SECTION = [
  "Original idea creator", "The original idea and existing intellectual property", "Ownership of new work",
  // then "Rights of the <role>", "Contributions", "Changes to ownership and usage rights"
];
const part = (a: AgreementItem) => buildClauses(a).filter(c => c.part === "ownership");
const clause = (a: AgreementItem, heading: string): Clause => {
  const found = buildClauses(a).find(c => c.heading === heading);
  if (!found) throw new Error(`no clause "${heading}" in: ${buildClauses(a).map(c => c.heading).join(" | ")}`);
  return found;
};
const words = (c: Clause) => [...c.paragraphs, ...(c.table?.rows.flat() ?? [])].join(" ");

const TYPES = [
  { label: "co-founder", make: coFounderV4, role: "Co-founder", responsibilities: "Role and responsibilities" },
  { label: "equity holder", make: equityHolderV4, role: "Equity Holder", responsibilities: "Responsibilities of the Equity Holder" },
  { label: "investor", make: investorV4, role: "Investor", responsibilities: "Responsibilities of the Investor" },
  { label: "contractor", make: contractorV4, role: "Contractor", responsibilities: "Responsibilities of the Contractor" },
] as const;

describe.each(TYPES)("the ownership section in a $label agreement", ({ make, role, responsibilities }) => {
  const a = make();

  it("has six clauses in one block, after the responsibilities and before confidentiality", () => {
    const headings = buildClauses(a).map(c => c.heading);
    expect(part(a).map(c => c.heading)).toEqual([...SECTION, `Rights of the ${role}`, "Contributions", "Changes to ownership and usage rights"]);
    const first = headings.indexOf("Original idea creator");
    expect(headings.slice(first, first + 6).every(h => part(a).some(c => c.heading === h))).toBe(true);
    expect(first).toBeGreaterThan(headings.indexOf(responsibilities));
    expect(headings.indexOf("Confidentiality")).toBe(first + 6);
    // it replaces the v3 clauses, so nothing is said twice
    expect(headings).not.toContain("Intellectual property");
    expect(headings).not.toContain("Contributions and idea ownership");
  });

  it("names the original creator, the original title, the date and the creator's role", () => {
    const c = clause(a, "Original idea creator");
    expect(c.paragraphs[0]).toBe('Tahrem Khan originally submitted the idea "SkillSwap" on PitchBridge on Oct 1, 2026 and is recorded as its original creator. They are the Founder under this agreement.');
    expect(c.table?.rows).toEqual([
      ["Original creator", "Tahrem Khan"],
      ["Original idea title", "SkillSwap"],
      ["Original submission date", "Oct 1, 2026"],
      ["Creator's role in the startup", "Founder and CEO"],
      ["Recorded by PitchBridge", `Pitch version 1, fingerprint ${"cd".repeat(32)}`],
    ]);
    expect(words(c)).toMatch(/No later agreement, contribution, change of role or change of ownership can replace or remove the original creator/);
    expect(words(c)).toMatch(/not the same as owning equity/);
    expect(clause(a, "Parties and roles").paragraphs.join(" ")).toContain("The idea behind the Project was originally submitted by Tahrem Khan.");
  });

  it("says joining gives no rights in the original idea, and nothing is transferred by default", () => {
    const text = words(clause(a, "The original idea and existing intellectual property"));
    expect(text).toContain(`does not by itself give the ${role} any ownership of, or rights in, the original idea`);
    expect(text).toContain("This agreement does not transfer or license any of that existing intellectual property.");
  });

  it("covers the participant's role, expected contributions and that contributions never transfer ownership", () => {
    const text = words(clause(a, "Contributions"));
    expect(text).toContain("Tahrem Khan is the Founder (Founder and CEO)");
    expect(text).toContain(`"${responsibilities}"`);
    expect(text).toContain("Lead the engineering work and ship the first release.");
    expect(text).toContain("does not by itself give or transfer any ownership, equity or intellectual property");
    expect(text).toContain("Future contributions are recorded in the same way.");
  });

  it("allows changes only through a new version that every affected party signs", () => {
    const text = words(clause(a, "Changes to ownership and usage rights"));
    expect(text).toContain("every affected party reads and signs on PitchBridge");
    expect(text).toContain("Nothing changes automatically.");
  });
});

describe("rights for each participation type", () => {
  it("co-founder: the creator keeps their rights; role, decision rights and the agreed equity only", () => {
    const text = words(clause(coFounderV4(), "Rights of the Co-founder"));
    expect(text).toContain("The original creator keeps the rights described above");
    expect(text).toContain("the role of CTO, the decision-making rights described in it, and 10% of the equity of the Project, vesting as follows: 4 years with a 1-year cliff.");
    expect(text).toContain("does not make the Co-founder an owner or co-creator of the original idea");
  });

  it("co-founder without equity: no equity is assumed anywhere", () => {
    const a = coFounderV4({ equity_percent: undefined, vesting: undefined });
    expect(words(clause(a, "Rights of the Co-founder"))).toContain("and no equity.");
    expect(words(clause(a, "Contributions"))).toContain("this agreement gives the Co-founder no equity or other ownership in the Project");
  });

  it("equity holder: the agreed percentage, which is not ownership of the idea", () => {
    const text = words(clause(equityHolderV4(), "Rights of the Equity Holder"));
    expect(text).toContain("5% of the equity of the Project, with the ownership rights described in this agreement, for no price.");
    expect(text).toContain("It is not ownership of the original idea or of the Project's intellectual property");
    expect(words(clause(equityHolderV4(), "Contributions"))).toContain("the Equity Holder receives 5% of the equity of the Project");
  });

  it("investor: what the investment gives, and IP only if written expressly", () => {
    const equity = words(clause(investorV4(), "Rights of the Investor"));
    expect(equity).toContain("The Investor's rights are 9% of the equity of the Project, in return for the investment.");
    expect(equity).toContain("no rights in the Project's intellectual property, unless they are written expressly in this agreement");
    const loan = investorV4({ equity_percent: undefined, interest_rate: 8, term_months: 24, repayment: "monthly" }, { type: "loan" });
    expect(words(clause(loan, "Rights of the Investor"))).toContain("repayment of the loan, with any agreed interest. A loan gives no equity or ownership");
    expect(words(clause(loan, "Contributions"))).toContain("gives the Investor no equity or other ownership");
  });

  it("contractor: scope, no equity, and ownership of the deliverables", () => {
    const a = contractorV4();
    expect(words(clause(a, "Rights of the Contractor"))).toContain("receives no equity, ownership or share of profits in the Project, and no rights in the original idea");
    expect(words(clause(a, "Rights of the Contractor"))).toContain("Work outside the agreed services is not covered");
    expect(words(clause(a, "Ownership of new work"))).toContain("belong to the Project once they have been paid for");
  });
});

describe("configurable terms", () => {
  it("new work: owned by the startup, licensed to it, or kept by the participant", () => {
    expect(words(clause(coFounderV4(), "Ownership of new work"))).toContain("Work, designs, documents, code and other materials that the Co-founder creates for the Project under this agreement belong to the Project.");
    expect(words(clause(coFounderV4({ ip_ownership: "licensed" }), "Ownership of new work"))).toContain("gives the Project a permanent, worldwide, royalty-free licence");
    expect(words(clause(contractorV4({ ip_ownership: "contractor" }), "Ownership of new work"))).toContain("The Contractor keeps the intellectual property");
    expect(words(clause(coFounderV4({ ip_terms: "Open-source parts stay open source." }), "Ownership of new work"))).toContain("Open-source parts stay open source.");
  });

  it("existing IP: a licence or a transfer is written out, and never changes the creator record", () => {
    const licensed = words(clause(coFounderV4({ existing_ip: "licensed", existing_ip_details: "Use of the pitch deck while this agreement lasts." }), "The original idea and existing intellectual property"));
    expect(licensed).toContain("receives a licence to use that existing intellectual property on the following terms: Use of the pitch deck while this agreement lasts.");
    expect(licensed).toContain("It does not transfer ownership");
    const transferred = words(clause(contractorV4({ existing_ip: "transferred", existing_ip_details: "The wireframes go to the Project." }), "The original idea and existing intellectual property"));
    expect(transferred).toContain("The wireframes go to the Project.");
    expect(transferred).toContain("does not change who is recorded as the original creator");
    const missing = words(clause(coFounderV4({ existing_ip: "licensed" }), "The original idea and existing intellectual property"));
    expect(missing).toContain("[to be completed]");
  });

  it("future contributions and conditions for changes appear when the parties write them", () => {
    const a = coFounderV4({ contribution_terms: "Reviewed every quarter.", ownership_change_terms: "Unvested equity returns if the co-founder leaves in year one." });
    expect(words(clause(a, "Contributions"))).toContain("Future contributions will be handled as follows: Reviewed every quarter.");
    expect(words(clause(a, "Changes to ownership and usage rights"))).toContain("The parties have also agreed these conditions: Unvested equity returns if the co-founder leaves in year one.");
  });

  it("a creator who is not the founder party is named without calling them the Founder", () => {
    const a = coFounderV4({ idea_origin: { ...ORIGIN, creator_id: "99999999-9999-4999-8999-999999999999", creator_name: "Zara Original" } });
    expect(clause(a, "Original idea creator").paragraphs[0]).toBe('Zara Original originally submitted the idea "SkillSwap" on PitchBridge on Oct 1, 2026 and is recorded as its original creator.');
    expect(words(clause(a, "Contributions"))).toContain("Tahrem Khan is the Founder,");
  });

  it("a record without a name uses the founder's name when the founder is the creator", () => {
    const a = coFounderV4({ idea_origin: { ...ORIGIN, creator_name: null } });
    expect(clause(a, "Original idea creator").table?.rows[0]).toEqual(["Original creator", "Tahrem Khan"]);
  });

  it("an idea recorded before creator records existed says so", () => {
    expect(words(clause(coFounderV4({ idea_origin: { ...ORIGIN, source: "backfill" } }), "Original idea creator"))).toContain("made later from the earliest saved version");
  });
});

describe("older templates keep their wording", () => {
  it("a v3 agreement has no ownership section and its own IP clause", () => {
    const a = coFounderAgreement();
    expect(part(a)).toEqual([]);
    expect(buildClauses(a).map(c => c.heading)).toContain("Intellectual property");
    expect(lacksOwnershipSection(a)).toBe(true);
    expect(lacksOwnershipSection(coFounderAgreement({ status: "executed" }))).toBe(false);
    expect(lacksOwnershipSection(coFounderV4())).toBe(false);
  });
});

describe("reading and editing the ownership terms", () => {
  it("reads the creator record and drops anything malformed", () => {
    const t = toTerms({ idea_origin: { ...ORIGIN, source: "made-up" }, existing_ip: "sold", creator_role: "Founder" });
    expect(t.idea_origin).toEqual({ ...ORIGIN, source: "idea" });
    expect(t).not.toHaveProperty("existing_ip");
    expect(toTerms({ idea_origin: { creator_name: "No date" } })).not.toHaveProperty("idea_origin");
    expect(toTerms({ idea_origin: "text" })).not.toHaveProperty("idea_origin");
  });

  it.each(TYPES)("$label: form and back keeps every term, and never sends the creator record", ({ make }) => {
    const a = make({ contribution_terms: "Reviewed monthly.", ownership_change_terms: "Only in writing." });
    const { idea_origin: _origin, ...withoutOrigin } = a.terms;
    expect(termsFromForm(formFromAgreement(a)).terms).toEqual(withoutOrigin);
  });

  it("licence details are sent only when something is licensed or transferred", () => {
    const form = formFromAgreement(coFounderV4({ existing_ip: "licensed", existing_ip_details: "Pitch deck only." }));
    expect(termsFromForm(form).terms.existing_ip_details).toBe("Pitch deck only.");
    expect(termsFromForm({ ...form, existingIp: "retained" }).terms).not.toHaveProperty("existing_ip_details");
  });

  it("an older agreement opens with the defaults a new one gets (the database uses the same wording)", () => {
    const form = formFromAgreement(coFounderAgreement());
    expect(form).toMatchObject({ creatorRole: "Founder", existingIp: "retained", ipOwnership: "startup", expectedContributions: defaultExpectedContributions("co_founder", null) });
    expect(formFromAgreement(pendingAgreement()).expectedContributions).toBe(defaultExpectedContributions("investor", 40000));
    expect(defaultExpectedContributions("equity_holder", 1000)).toMatch(/^Pay the agreed price/);
    expect(defaultExpectedContributions("equity_holder", null)).toMatch(/^No work or money is expected/);
  });

  it("checks the same things as the database, with the same messages", () => {
    const form = formFromAgreement(coFounderV4());
    expect(validateTerms(form, null, true)).toEqual([]);
    expect(validateTerms({ ...form, creatorRole: "" }, null, true)).toContain("Say what the original creator's role in the startup is");
    expect(validateTerms({ ...form, creatorRole: "" }, null, false)).toEqual([]);
    expect(validateTerms({ ...form, creatorRole: "x".repeat(121) }, null, false)).toContain("The original creator's role can have at most 120 characters");
    expect(validateTerms({ ...form, existingIp: "" }, null, false)).toContain("Choose what happens to the original idea and the existing intellectual property");
    expect(validateTerms({ ...form, existingIp: "licensed", existingIpDetails: "" }, null, true)).toContain("Describe the licence to the existing intellectual property");
    expect(validateTerms({ ...form, existingIp: "transferred", existingIpDetails: "short" }, null, true)).toContain("Describe which existing intellectual property is transferred, and to whom");
    expect(validateTerms({ ...form, ipOwnership: "" }, null, false)).toContain("Choose who owns the work the co-founder creates");
    expect(validateTerms({ ...form, expectedContributions: "" }, null, true)).toContain("Describe the co-founder's expected contributions");
    expect(validateTerms({ ...form, ownershipChangeTerms: "x".repeat(2001) }, null, false)).toContain("The conditions for ownership changes can have at most 2000 characters");
    // An older agreement being signed as it is: the ownership terms are not required.
    expect(validateTerms({ ...form, creatorRole: "", expectedContributions: "" }, null, true, { ownership: false })).toEqual([]);
  });

  it("names the new terms in the change history, and labels new-work ownership by role", () => {
    expect(describeChanges(["idea_origin", "creator_role", "existing_ip", "existing_ip_details", "expected_contributions", "ownership_change_terms"]))
      .toEqual(["Original creator record", "Original creator's role", "Original idea and existing IP", "Licence or transfer terms", "Expected contributions", "Conditions for ownership changes"]);
    expect(ipOwnershipLabel("licensed", "co_founder")).toBe("The co-founder owns it; the startup gets a licence");
    expect(ipOwnershipLabel("contractor", "equity_holder")).toBe("The equity holder owns the work");
    expect(ipOwnershipLabel("startup", "investor")).toBe("The startup owns the work");
  });
});

/** Everything drawn in the PDF, read back out of its content streams. */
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
    return parts.join(" ");
  }).join(" ").replace(/\s+/g, " ");
}

describe("the PDF", () => {
  it.each(TYPES)("$label: includes the section, the creator facts and the role's rights", async ({ make, role }) => {
    const signed = make({}, { status: "executed", executedAt: "2026-11-02T10:00:00Z" });
    const text = await pdfText(await buildAgreementPdf(signed, new Date("2026-11-02T10:00:00Z")));
    expect(text).toContain(OWNERSHIP_PART.title.toUpperCase());
    expect(text).toContain("Original creator Tahrem Khan, submitted Oct 1, 2026");   // key facts row
    expect(text).toContain("Original idea creator");
    expect(text).toContain("Creator's role in the startup");
    expect(text).toContain(`Rights of the ${role}`);
    expect(text).toContain("Changes to ownership and usage rights");
  });

  it("an older agreement's PDF has no ownership section", async () => {
    const text = await pdfText(await buildAgreementPdf(coFounderAgreement(), new Date("2026-11-02T10:00:00Z")));
    expect(text).not.toContain(OWNERSHIP_PART.title.toUpperCase());
    expect(text).not.toContain("Original creator");
  });
});

