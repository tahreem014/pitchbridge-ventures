/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  companyKey, companyPagePayload, findCompanyPage, groupMyCompanies, ideasOfCompany, isNameClash, isSlugClash, mergeCompanyDetails,
  mergeCompanyPages, newCompanyPage, rowToCompanyPage, syncCompanyPage, validateCompanyPage, validateFoundedYear,
} from "@/lib/companyMicrosite";
import { emptyPresenter, PresenterForm, PublicCompany } from "@/lib/presenter";

const fake = vi.hoisted(() => ({ db: null as any }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakeSupabase } = await import("./fakeSupabase");
  fake.db = createFakeSupabase();
  return { supabase: fake.db.client };
});

const ME = "11111111-1111-4111-8111-111111111111";

const company = (change: Partial<PresenterForm> = {}): PresenterForm => ({
  ...emptyPresenter(),
  company_name: "Acme Labs",
  company_description: "Card terminals for supermarket chains.",
  company_industry: "Retail payments",
  company_stage: "startup",
  company_website: "https://acme.example",
  founding_team: [{ name: "Sara Khan", role: "CTO", background: "" }],
  achievements: [{ title: "100 stores", description: "" }],
  ...change,
});

const pageRow = (change: Record<string, unknown> = {}): any => ({
  id: "page-1", user_id: ME, slug: "acme-labs", is_published: true, company_name: "Acme Labs", tagline: "Payments for chains",
  company_logo_url: null, company_description: "Old description", company_industry: "Payments", company_stage: "idea",
  company_business_model: "Subscriptions", company_products: null, company_website: null, linkedin_url: "https://www.linkedin.com/company/acme",
  founded_year: 2021, headquarters: "Lahore", founding_team: [], achievements: [{ title: "Pilot with 3 shops", description: "" }],
  ...change,
});

beforeEach(() => fake.db.reset());

describe("company pages: reading and preparing", () => {
  it("recognises a company by its name, ignoring case and surrounding spaces", () => {
    expect(companyKey("  Acme Labs ")).toBe(companyKey("acme labs"));
    expect(companyKey(null)).toBe("");
  });

  it("never trusts stored values", () => {
    const page = rowToCompanyPage(pageRow({
      company_logo_url: "javascript:alert(1)", company_stage: "huge", founded_year: 20.5, tagline: 42, founding_team: "nope",
    }));
    expect(page.company.company_logo_url).toBe("");
    expect(page.company.company_stage).toBe("");
    expect(page.extras.founded_year).toBe("");
    expect(page.extras.tagline).toBe("");
    expect(page.company.founding_team).toEqual([]);
    expect(rowToCompanyPage(pageRow()).extras).toEqual({
      tagline: "Payments for chains", founded_year: "2021", headquarters: "Lahore", linkedin_url: "https://www.linkedin.com/company/acme",
    });
  });

  it("starts a new page from a pitch: address from the name, hidden, company details only", () => {
    const page = newCompanyPage(ME, { ...company(), intro: "About me", skills: ["Sales"] });
    expect(page).toMatchObject({ id: null, user_id: ME, slug: "acme-labs", is_published: false });
    expect(page.company.company_description).toBe("Card terminals for supermarket chains.");
    expect(page.company.achievements).toEqual([{ title: "100 stores", description: "" }]);
    expect(page.company.intro).toBe("");
    expect(page.company.skills).toEqual([]);
    expect(newCompanyPage(ME, company(), true).is_published).toBe(true);
  });

  it("brings a page up to date with a pitch without erasing what the pitch leaves empty", () => {
    const page = rowToCompanyPage(pageRow()).company;
    const merged = mergeCompanyDetails(page, company({ company_business_model: "", achievements: [] }));
    expect(merged.company_description).toBe("Card terminals for supermarket chains.");
    expect(merged.company_stage).toBe("startup");
    expect(merged.company_business_model).toBe("Subscriptions");
    expect(merged.achievements).toEqual([{ title: "Pilot with 3 shops", description: "" }]);
    expect(merged.founding_team).toEqual([{ name: "Sara Khan", role: "CTO", background: "" }]);
  });

  it("checks the address, the company, the founding year and the LinkedIn link", () => {
    const ok = { slug: "acme-labs", company: company(), extras: { tagline: "", founded_year: "2021", headquarters: "", linkedin_url: "" } };
    expect(validateCompanyPage(ok)).toBeNull();
    expect(validateCompanyPage({ ...ok, slug: "A" })).toMatch(/at least 3/);
    expect(validateCompanyPage({ ...ok, company: company({ company_name: " " }) })).toBe("Enter the company's name.");
    expect(validateCompanyPage({ ...ok, extras: { ...ok.extras, founded_year: "1700" } })).toMatch(/founding year/);
    expect(validateFoundedYear(String(new Date().getFullYear() + 1))).toMatch(/founding year/);
    expect(validateFoundedYear("")).toBeNull();
    expect(validateCompanyPage({ ...ok, extras: { ...ok.extras, linkedin_url: "https://example.com/acme" } })).toMatch(/linkedin\.com/);
  });

  it("prepares the row to store: trimmed, safe links, a number for the year", () => {
    const payload = companyPagePayload(ME, {
      slug: "acme-labs", is_published: true,
      company: company({ company_name: " Acme Labs ", company_website: "acme.example", company_logo_url: "data:image/png;base64,xx", company_products: "  " }),
      extras: { tagline: " Payments ", founded_year: "2021", headquarters: "", linkedin_url: "linkedin.com/company/acme" },
    });
    expect(payload).toMatchObject({
      user_id: ME, slug: "acme-labs", is_published: true, company_name: "Acme Labs", company_website: "https://acme.example/",
      company_logo_url: null, company_products: null, tagline: "Payments", founded_year: 2021, headquarters: null,
      linkedin_url: "https://linkedin.com/company/acme", achievements: [{ title: "100 stores", description: "" }],
    });
    expect(payload).not.toHaveProperty("intro");
    expect(payload).not.toHaveProperty("skills");
  });

  it("tells an address clash from a company name clash", () => {
    const slug = { code: "23505", message: 'duplicate key value violates unique constraint "company_microsite_slug_unique"' };
    const name = { code: "23505", message: 'duplicate key value violates unique constraint "company_microsites_owner_name"' };
    expect(isSlugClash(slug)).toBe(true);
    expect(isNameClash(slug)).toBe(false);
    expect(isNameClash(name)).toBe(true);
    expect(isSlugClash(name)).toBe(false);
    expect(isSlugClash(null)).toBe(false);
  });
});

describe("company pages: grouping", () => {
  it("lists each page and each pitched company without a page, newest pitch first", () => {
    const ideas = [
      { id: "i3", title: "Chains v2", status: "draft", visibility: "public" },
      { id: "i1", title: "ShopPay for Chains", status: "published", visibility: "public" },
      { id: "i2", title: "Clinic app", status: "published", visibility: "private" },
      { id: "i4", title: "No details yet", status: "published", visibility: "public" },
    ];
    const presenters = [
      { idea_id: "i1", company_name: "Acme Labs", company_description: "older" },
      { idea_id: "i3", company_name: "ACME LABS ", company_description: "newest" },
      { idea_id: "i2", company_name: "Nova Health" },
    ];
    const companies = groupMyCompanies([pageRow()], ideas, presenters);
    expect(companies.map(c => [c.name, c.page?.slug ?? null, c.pitches.map(p => p.title)])).toEqual([
      ["Acme Labs", "acme-labs", ["Chains v2", "ShopPay for Chains"]],
      ["Nova Health", null, ["Clinic app"]],
    ]);
    expect(companies[0].latest?.company_description).toBe("newest");
  });

  it("keeps only the ideas pitched for this company, with its name for the cards", () => {
    const ideas = [{ id: "i1", title: "A" }, { id: "i2", title: "B" }, { id: "i3", title: "C" }];
    const presenters = [{ idea_id: "i1", company_name: "acme labs" }, { idea_id: "i2", company_name: "Nova" }];
    expect(ideasOfCompany(ideas, presenters, "Acme Labs")).toEqual([{ id: "i1", title: "A", company_name: "acme labs" }]);
  });

  it("adds published pages to the companies on a personal page", () => {
    const fromPitches: PublicCompany[] = [{ name: "Acme Labs", logo_url: null, industry: "", stage: "", website: null, description: "", ideas: [{ id: "i1", title: "A" }] }];
    const merged = mergeCompanyPages(fromPitches, [pageRow({ company_name: "ACME LABS" }), pageRow({ slug: "nova", company_name: "Nova", company_website: "javascript:x" })]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ name: "Acme Labs", slug: "acme-labs", industry: "Payments", tagline: "Payments for chains", ideas: [{ id: "i1", title: "A" }] });
    expect(merged[1]).toMatchObject({ name: "Nova", slug: "nova", website: null, ideas: [] });
    expect(fromPitches[0].slug).toBeUndefined(); // the input is not changed
  });

  it("finds a page by company name", () => {
    const pages = [{ slug: "acme-labs", company_name: "Acme Labs", is_published: true }];
    expect(findCompanyPage(pages, " acme labs")?.slug).toBe("acme-labs");
    expect(findCompanyPage(pages, "Nova")).toBeNull();
    expect(findCompanyPage(pages, "")).toBeNull();
  });
});

describe("company pages: kept in step with pitches", () => {
  const pages = () => fake.db.rowsOf("company_microsites");

  it("creates a live page when a public company pitch is saved", async () => {
    const result = await syncCompanyPage({ userId: ME, company: company(), publishIfNew: true });
    expect(result).toEqual({ page: { slug: "acme-labs", published: true, created: true, name: "Acme Labs" } });
    expect(pages()).toHaveLength(1);
    expect(pages()[0]).toMatchObject({
      user_id: ME, slug: "acme-labs", is_published: true, company_name: "Acme Labs", company_stage: "startup",
      company_website: "https://acme.example/", founding_team: [{ name: "Sara Khan", role: "CTO", background: "" }],
      tagline: null, founded_year: null,
    });
  });

  it("creates a hidden page for a pitch that is not public", async () => {
    const result = await syncCompanyPage({ userId: ME, company: company(), publishIfNew: false });
    expect(result.page).toMatchObject({ created: true, published: false });
    expect(pages()[0].is_published).toBe(false);
  });

  it("updates the existing page instead of adding a second one, keeping its address, visibility and extras", async () => {
    fake.db.tables.company_microsites = [pageRow({ company_name: "acme labs", is_published: false })];
    const result = await syncCompanyPage({ userId: ME, company: company({ company_business_model: "" }), publishIfNew: true });
    expect(result.page).toEqual({ slug: "acme-labs", published: false, created: false, name: "Acme Labs" });
    expect(pages()).toHaveLength(1);
    expect(pages()[0]).toMatchObject({
      slug: "acme-labs", is_published: false, company_name: "Acme Labs", company_description: "Card terminals for supermarket chains.",
      company_business_model: "Subscriptions", tagline: "Payments for chains", founded_year: 2021, headquarters: "Lahore",
      linkedin_url: "https://www.linkedin.com/company/acme",
    });
  });

  it("moves the page to the new name when the company is renamed and no other pitch uses the old name", async () => {
    fake.db.tables.company_microsites = [pageRow()];
    fake.db.tables.ideas = [{ id: "i1", user_id: ME, presenter_type: "company" }];
    fake.db.tables.idea_presenters = [{ idea_id: "i1", company_name: "Acme Retail" }];
    const result = await syncCompanyPage({ userId: ME, company: company({ company_name: "Acme Retail" }), previousName: "Acme Labs", publishIfNew: true });
    expect(result.page).toMatchObject({ slug: "acme-labs", created: false, name: "Acme Retail" });
    expect(pages()).toHaveLength(1);
    expect(pages()[0].company_name).toBe("Acme Retail");
  });

  it("gives the renamed company its own page when another pitch still uses the old name", async () => {
    fake.db.tables.company_microsites = [pageRow()];
    fake.db.tables.ideas = [{ id: "i1", user_id: ME, presenter_type: "company" }, { id: "i2", user_id: ME, presenter_type: "company" }];
    fake.db.tables.idea_presenters = [{ idea_id: "i1", company_name: "Acme Retail" }, { idea_id: "i2", company_name: "Acme Labs" }];
    const result = await syncCompanyPage({ userId: ME, company: company({ company_name: "Acme Retail" }), previousName: "Acme Labs", publishIfNew: true });
    expect(result.page).toMatchObject({ slug: "acme-retail", created: true });
    expect(pages().map((p: any) => p.company_name)).toEqual(["Acme Labs", "Acme Retail"]);
  });

  it("picks another address when the suggested one is taken by someone else", async () => {
    fake.db.takenSlugs.add("acme-labs");
    const result = await syncCompanyPage({ userId: ME, company: company(), publishIfNew: true });
    expect(result.page?.slug).toMatch(/^acme-labs-[a-z0-9]{4}$/);
    expect(pages()).toHaveLength(1);
  });

  it("does nothing without a company name, and reports a failed save", async () => {
    expect(await syncCompanyPage({ userId: ME, company: company({ company_name: " " }), publishIfNew: true })).toEqual({ page: null });
    expect(fake.db.calls).toEqual([]);
    fake.db.failNext.company_microsites = { code: "42501", message: "new row violates row-level security policy" };
    expect(await syncCompanyPage({ userId: ME, company: company(), publishIfNew: true })).toEqual({
      page: null, error: "new row violates row-level security policy",
    });
  });
});
