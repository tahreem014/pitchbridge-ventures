import { describe, it, expect } from "vitest";
import {
  companyLogoPath, companyStageLabel, copyCompany, emptyPresenter, fillFromProfile, groupCompanies, hasCompanyDetails,
  hasIndividualDetails, ideaStageLabel, PresenterForm, presenterPayload, presenterTypeOf, profileHasAnythingToFill, readTeam,
  rowToPresenter, validatePresenter,
} from "@/lib/presenter";

const company = (over: Partial<PresenterForm> = {}): PresenterForm => ({
  ...emptyPresenter(),
  company_name: "Acme Labs", company_industry: "FinTech", company_stage: "startup", company_website: "acme.example",
  company_description: "Payments for small shops.", company_business_model: "Subscription", company_products: "POS app",
  founding_team: [{ name: "Sara", role: "CEO", background: "Ex-bank" }],
  ...over,
});

describe("presenter type", () => {
  it("treats anything but 'company' as an individual pitch, including ideas from before the feature", () => {
    expect(presenterTypeOf("company")).toBe("company");
    expect(presenterTypeOf("individual")).toBe("individual");
    expect(presenterTypeOf(undefined)).toBe("individual");
    expect(presenterTypeOf("Company")).toBe("individual");
  });

  it("labels company and idea stages", () => {
    expect(companyStageLabel("early_stage")).toBe("Early stage");
    expect(companyStageLabel("established")).toBe("Established");
    expect(companyStageLabel("")).toBe("");
    expect(ideaStageLabel("early_revenue")).toBe("Early revenue");
    expect(ideaStageLabel("mvp")).toBe("MVP");
  });
});

describe("validatePresenter", () => {
  it("requires a company name for a company pitch", () => {
    expect(validatePresenter("company", company({ company_name: " " }))).toMatch(/company's name/);
    expect(validatePresenter("company", company())).toBeNull();
  });

  it("accepts an empty website but not a bad one", () => {
    expect(validatePresenter("company", company({ company_website: "" }))).toBeNull();
    expect(validatePresenter("company", company({ company_website: "javascript:alert(1)" }))).toMatch(/valid company website/);
    expect(validatePresenter("company", company({ company_website: "not a site" }))).toMatch(/valid company website/);
  });

  it("needs a name for every founding team member that has anything filled in", () => {
    expect(validatePresenter("company", company({ founding_team: [{ name: "", role: "CTO", background: "" }] }))).toMatch(/needs a name/);
    // a completely empty row is simply dropped
    expect(validatePresenter("company", company({ founding_team: [{ name: "", role: "", background: "" }] }))).toBeNull();
  });

  it("does not ask an individual for a company name, but checks their years", () => {
    expect(validatePresenter("individual", emptyPresenter())).toBeNull();
    const badYear = { ...emptyPresenter(), experience: [{ role: "CEO", organization: "X", start_year: "21", end_year: "", description: "" }] };
    expect(validatePresenter("individual", badYear)).toMatch(/four digits/);
    const backwards = { ...emptyPresenter(), education: [{ school: "LUMS", degree: "", field: "", start_year: "2020", end_year: "2016" }] };
    expect(validatePresenter("individual", backwards)).toMatch(/before its start year/);
  });
});

describe("presenterPayload", () => {
  const mixed: PresenterForm = {
    ...company(),
    intro: "  I build payment tools.  ",
    skills: ["Sales", " sales ", "Ops"],
    experience: [{ role: "CEO", organization: "Acme", start_year: "2021", end_year: "", description: "" }],
    education: [{ school: "LUMS", degree: "BSc", field: "CS", start_year: "", end_year: "" }],
    achievements: [{ title: "Won", description: "" }, { title: "", description: "" }],
  };

  it("keeps only the individual's fields for an individual pitch", () => {
    const row = presenterPayload("idea-1", "individual", mixed);
    expect(row).toMatchObject({
      idea_id: "idea-1", intro: "I build payment tools.", skills: ["Sales", "Ops"],
      experience: [mixed.experience[0]], education: [mixed.education[0]], achievements: [{ title: "Won", description: "" }],
      company_name: null, company_logo_url: null, company_description: null, company_industry: null, company_stage: null,
      company_business_model: null, company_products: null, company_website: null, founding_team: [],
    });
  });

  it("keeps only the company's fields for a company pitch, with a normalised website", () => {
    const row = presenterPayload("idea-1", "company", mixed);
    expect(row).toMatchObject({
      intro: null, skills: [], experience: [], education: [],
      achievements: [{ title: "Won", description: "" }],
      company_name: "Acme Labs", company_industry: "FinTech", company_stage: "startup", company_website: "https://acme.example/",
      founding_team: [{ name: "Sara", role: "CEO", background: "Ex-bank" }],
    });
  });

  it("never stores a logo that is not a plain web address", () => {
    expect(presenterPayload("i", "company", company({ company_logo_url: "javascript:alert(1)" })).company_logo_url).toBeNull();
    expect(presenterPayload("i", "company", company({ company_logo_url: "https://x.supabase.co/a.webp" })).company_logo_url).toBe("https://x.supabase.co/a.webp");
  });

  it("stores no company stage when none was chosen", () => {
    expect(presenterPayload("i", "company", company({ company_stage: "" })).company_stage).toBeNull();
  });
});

describe("reading stored rows", () => {
  it("never trusts stored values", () => {
    const p = rowToPresenter({
      company_name: "  Acme  ", company_stage: "unicorn" as never, company_logo_url: "data:image/png;base64,AAA",
      founding_team: [{ name: "Sara", role: 5, email: "x" }, "junk", null, { name: "", role: "", background: "" }] as never,
      skills: ["A", 3, ""] as never,
    });
    expect(p.company_name).toBe("Acme");
    expect(p.company_stage).toBe("");
    expect(p.company_logo_url).toBe("");
    expect(p.founding_team).toEqual([{ name: "Sara", role: "", background: "" }]);
    expect(p.skills).toEqual(["A"]);
  });

  it("turns a missing row into an empty presenter", () => {
    expect(rowToPresenter(null)).toEqual(emptyPresenter());
    expect(readTeam("nope")).toEqual([]);
  });

  it("knows when there is something to show", () => {
    expect(hasIndividualDetails(emptyPresenter())).toBe(false);
    expect(hasIndividualDetails({ ...emptyPresenter(), skills: ["A"] })).toBe(true);
    expect(hasCompanyDetails(emptyPresenter())).toBe(false);
    expect(hasCompanyDetails(company())).toBe(true);
  });
});

describe("reusing what the entrepreneur already wrote", () => {
  const source = {
    bio: "Payments engineer.", headline: "Founder",
    microsite: {
      skills: ["Sales"], experience: [{ role: "CEO", organization: "Acme", start_year: "2021", end_year: "", description: "" }],
      education: [], achievements: [{ title: "Prize", description: "" }],
    },
  };

  it("fills empty individual fields from the profile and microsite", () => {
    const filled = fillFromProfile(emptyPresenter(), source);
    expect(filled.intro).toBe("Payments engineer.");
    expect(filled.skills).toEqual(["Sales"]);
    expect(filled.experience).toHaveLength(1);
    expect(filled.achievements).toEqual([{ title: "Prize", description: "" }]);
  });

  it("never overwrites anything already typed", () => {
    const typed = { ...emptyPresenter(), intro: "My own words", skills: ["Design"] };
    const filled = fillFromProfile(typed, source);
    expect(filled.intro).toBe("My own words");
    expect(filled.skills).toEqual(["Design"]);
    expect(filled.experience).toHaveLength(1);
  });

  it("uses the headline when there is no bio, and reports when there is nothing to add", () => {
    expect(fillFromProfile(emptyPresenter(), { headline: "Founder" }).intro).toBe("Founder");
    expect(profileHasAnythingToFill(emptyPresenter(), {})).toBe(false);
    expect(profileHasAnythingToFill(emptyPresenter(), source)).toBe(true);
  });

  it("copies another pitch's company details, and its achievements only when none are entered", () => {
    const from = company({ achievements: [{ title: "1,000 shops", description: "" }] });
    const blank = copyCompany(emptyPresenter(), from);
    expect(blank.company_name).toBe("Acme Labs");
    expect(blank.founding_team).toEqual(from.founding_team);
    expect(blank.achievements).toEqual(from.achievements);
    const withOwn = copyCompany({ ...emptyPresenter(), achievements: [{ title: "Mine", description: "" }] }, from);
    expect(withOwn.achievements).toEqual([{ title: "Mine", description: "" }]);
  });
});

describe("companies on the microsite", () => {
  const ideas = [
    { id: "i3", title: "Newest", presenter_type: "company" },
    { id: "i2", title: "Solo idea", presenter_type: "individual" },
    { id: "i1", title: "Oldest", presenter_type: "company" },
    { id: "i0", title: "No details", presenter_type: "company" },
  ];

  it("groups pitches by company name, newest details first, filling gaps from older pitches", () => {
    const companies = groupCompanies([
      { idea_id: "i1", company_name: "acme labs", company_industry: "FinTech", company_website: "https://acme.example", company_stage: "startup" },
      { idea_id: "i3", company_name: "Acme Labs", company_industry: "Payments", company_description: "Newest words" },
      { idea_id: "i2", company_name: "Should be ignored" },
    ], ideas);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({
      name: "Acme Labs", industry: "Payments", description: "Newest words", website: "https://acme.example/", stage: "startup",
      ideas: [{ id: "i3", title: "Newest" }, { id: "i1", title: "Oldest" }],
    });
  });

  it("skips company pitches without a company name", () => {
    expect(groupCompanies([{ idea_id: "i0", company_name: "  " }], ideas)).toEqual([]);
  });
});

describe("company logo path", () => {
  it("stays inside the uploader's own folder, named after the real image type", () => {
    expect(companyLogoPath("user-1", "image/webp", 42)).toBe("user-1/company-logos/42.webp");
    expect(companyLogoPath("user-1", "image/png", 42)).toBe("user-1/company-logos/42.png");
  });
});
