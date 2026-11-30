/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import EntrepreneurMicrosite from "@/pages/EntrepreneurMicrosite";

const OWNER = "22222222-2222-4222-8222-222222222222";

const db = vi.hoisted(() => ({
  results: {} as Record<string, unknown>,
  calls: [] as { table: string; method: string; args: any[] }[],
}));

// Every query on the fake client is recorded, then answered with whatever the test stored for that table.
const builder = (table: string): any =>
  new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") return (resolve: any) => resolve({ data: db.results[table] ?? null, error: null });
      return (...args: any[]) => { db.calls.push({ table, method: String(prop), args }); return builder(table); };
    },
  });
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => builder(table) } }));

const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const site = {
  user_id: OWNER, slug: "tahreem-nisa", is_published: true,
  skills: ["Product strategy", "Fundraising"],
  experience: [{ role: "Founder & CEO", organization: "Acme Labs", start_year: "2021", end_year: "", description: "Built the first product." }],
  education: [{ school: "LUMS", degree: "BSc", field: "Computer Science", start_year: "2016", end_year: "2020" }],
  achievements: [{ title: "Best Startup 2024", description: "Won the national pitch contest." }],
  company_role: "Founder", company_industry: "FinTech", company_description: "Payments for small shops.",
  linkedin_url: "https://www.linkedin.com/in/tahreem",
};
const profile = {
  id: OWNER, full_name: "Tahreem Nisa", avatar_url: "https://x.supabase.co/storage/v1/object/public/avatars/a/b.webp",
  headline: "Founder building payments", bio: "I build payment tools for small shops.", company: "Acme Labs", website: "https://acme.example", location: "Lahore",
};
const idea = { id: "33333333-3333-4333-8333-333333333333", title: "ShopPay", tagline: "Tap to pay for every stall", category: "FinTech", stage: "mvp", funding_target: 100000, funding_raised: 25000, cover_image_url: null, views_count: 12 };

const renderPage = (slug = "tahreem-nisa") =>
  render(
    <MemoryRouter initialEntries={[`/entrepreneurs/${slug}`]}>
      <Routes>
        <Route path="/entrepreneurs/:slug" element={<EntrepreneurMicrosite />} />
        <Route path="/auth" element={<div>Sign in page</div>} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  db.calls = [];
  db.results = { entrepreneur_microsites: { ...site }, profiles: { ...profile }, ideas: [idea] };
  auth.user = null;
});

describe("Public entrepreneur microsite", () => {
  it("shows the whole page to a signed-out visitor", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" })).toBeInTheDocument();
    expect(screen.getByText("Founder building payments")).toBeInTheDocument();
    expect(screen.getByText("I build payment tools for small shops.")).toBeInTheDocument();
    expect(screen.getByText("Product strategy")).toBeInTheDocument();
    expect(screen.getByText("Fundraising")).toBeInTheDocument();
    expect(screen.getByText("Lahore")).toBeInTheDocument();
    expect(screen.getByText("Payments for small shops.")).toBeInTheDocument();
    expect(screen.getByText("FinTech", { selector: "div.inline-flex" })).toBeInTheDocument();
    // experience: an open end year reads "Present"
    expect(screen.getByText("Founder & CEO")).toBeInTheDocument();
    expect(screen.getByText("2021 – Present")).toBeInTheDocument();
    expect(screen.getByText("2016 – 2020")).toBeInTheDocument();
    expect(screen.getByText("LUMS")).toBeInTheDocument();
    expect(screen.getByText("Best Startup 2024")).toBeInTheDocument();
    expect(screen.getByText("Won the national pitch contest.")).toBeInTheDocument();
  });

  it("lists published ideas that open through the normal pitch page, and tells visitors to sign in", async () => {
    renderPage();
    const link = await screen.findByRole("link", { name: "ShopPay" });
    expect(link).toHaveAttribute("href", `/app/ideas/${idea.id}`);
    expect(screen.getByText(/Sign in to open a pitch/)).toBeInTheDocument();
  });

  it("marks each pitch as individual or company, and lists the companies behind the company pitches", async () => {
    const companyIdea = { ...idea, id: "44444444-4444-4444-8444-444444444444", title: "ShopPay for Chains", presenter_type: "company" };
    db.results.ideas = [{ ...idea, presenter_type: "individual" }, companyIdea];
    db.results.idea_presenters = [{
      idea_id: companyIdea.id, company_name: "Acme Labs", company_industry: "Retail payments", company_stage: "startup",
      company_website: "https://acme.example", company_description: "Card terminals for supermarket chains.",
      company_logo_url: "javascript:alert(1)",
    }];
    renderPage();

    const companies = within((await screen.findByRole("heading", { name: "Companies" })).closest("div.glass-card") as HTMLElement);
    expect(companies.getByRole("heading", { name: "Acme Labs" })).toBeInTheDocument();
    expect(companies.getByText("Startup")).toBeInTheDocument();
    expect(companies.getByText("Retail payments")).toBeInTheDocument();
    expect(companies.getByText("Card terminals for supermarket chains.")).toBeInTheDocument();
    expect(companies.getByRole("link", { name: "ShopPay for Chains" })).toHaveAttribute("href", `/app/ideas/${companyIdea.id}`);
    expect(companies.getByRole("link", { name: /acme\.example/ })).toHaveAttribute("href", "https://acme.example/");
    expect(companies.queryByRole("img")).not.toBeInTheDocument(); // the unsafe logo is never rendered

    // the cards say who presents each pitch
    expect(screen.getByText("Individual")).toBeInTheDocument();
    expect(screen.getByText("Company · Acme Labs")).toBeInTheDocument();

    // only explicit company columns, only for the company pitch
    const presenterSelect = db.calls.find(c => c.table === "idea_presenters" && c.method === "select")!.args[0] as string;
    expect(presenterSelect).not.toContain("*");
    for (const hidden of ["business_model", "intro", "founding_team", "financial"]) expect(presenterSelect).not.toContain(hidden);
    expect(db.calls.filter(c => c.table === "idea_presenters" && c.method === "in").map(c => c.args)).toEqual([["idea_id", [companyIdea.id]]]);
  });

  it("links each company to its own page, and lists a published company page that has no public pitch", async () => {
    const companyIdea = { ...idea, id: "44444444-4444-4444-8444-444444444444", title: "ShopPay for Chains", presenter_type: "company" };
    db.results.ideas = [companyIdea];
    db.results.idea_presenters = [{ idea_id: companyIdea.id, company_name: "Acme Labs", company_industry: null, company_website: null, company_description: "" }];
    db.results.company_microsites = [
      { slug: "acme-labs", company_name: "acme labs", tagline: "Payments for chains", company_industry: "Retail payments", company_description: "From the page." },
      { slug: "nova-health", company_name: "Nova Health", tagline: "", company_stage: "established", company_website: "javascript:alert(1)" },
    ];
    renderPage();

    const companies = within((await screen.findByRole("heading", { name: "Companies" })).closest("div.glass-card") as HTMLElement);
    // matched by name ignoring case: the pitch's company gets the page's link and fills its missing details
    expect(companies.getByRole("link", { name: "Acme Labs" })).toHaveAttribute("href", "/companies/acme-labs");
    expect(companies.getByText("Payments for chains")).toBeInTheDocument();
    expect(companies.getByText("Retail payments")).toBeInTheDocument();
    expect(companies.getByText("From the page.")).toBeInTheDocument();
    expect(companies.getByRole("link", { name: "ShopPay for Chains" })).toBeInTheDocument();
    // a company with a page but no public pitch is still listed, with no empty "Pitches:" line
    expect(companies.getByRole("link", { name: "Nova Health" })).toHaveAttribute("href", "/companies/nova-health");
    expect(companies.getByText("Established")).toBeInTheDocument();
    expect(companies.getAllByRole("link", { name: /company page/i }).map(a => a.getAttribute("href"))).toEqual(["/companies/acme-labs", "/companies/nova-health"]);
    expect(companies.getAllByText(/^Pitch/)).toHaveLength(1);
    for (const a of document.querySelectorAll("a")) expect(a.getAttribute("href") ?? "").not.toMatch(/^(javascript|data):/i);
  });

  it("does not look up companies when every pitch is an individual one", async () => {
    db.results.ideas = [{ ...idea, presenter_type: "individual" }];
    renderPage();
    await screen.findByRole("link", { name: "ShopPay" });
    expect(screen.queryByRole("heading", { name: "Companies" })).not.toBeInTheDocument();
    expect(db.calls.some(c => c.table === "idea_presenters")).toBe(false);
  });

  it("links to the website and LinkedIn safely", async () => {
    renderPage();
    const website = await screen.findByRole("link", { name: /website/i });
    expect(website).toHaveAttribute("href", "https://acme.example/");
    expect(website).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByRole("link", { name: /linkedin/i })).toHaveAttribute("href", "https://www.linkedin.com/in/tahreem");
  });

  it("never renders a link that is not a plain web address", async () => {
    db.results.profiles = { ...profile, website: "javascript:alert(1)" };
    db.results.entrepreneur_microsites = { ...site, linkedin_url: "data:text/html,<script>alert(1)</script>" };
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });
    expect(screen.queryByRole("link", { name: /website/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /linkedin/i })).not.toBeInTheDocument();
    for (const a of document.querySelectorAll("a")) expect(a.getAttribute("href") ?? "").not.toMatch(/^(javascript|data):/i);
  });

  it("renders stored text as text, never as markup", async () => {
    db.results.profiles = { ...profile, bio: '<img src=x onerror="alert(1)"> hello' };
    renderPage();
    expect(await screen.findByText(/hello/)).toBeInTheDocument();
    expect(document.querySelector("img[onerror]")).toBeNull();
  });

  it("asks only for public columns and only for published public ideas", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });

    const tables = new Set(db.calls.map(c => c.table));
    expect([...tables].sort()).toEqual(["company_microsites", "entrepreneur_microsites", "ideas", "profiles"]);

    // company pages: published ones of this entrepreneur only, explicit public columns
    const pageFilters = db.calls.filter(c => c.table === "company_microsites" && c.method === "eq").map(c => c.args);
    expect(pageFilters).toEqual(expect.arrayContaining([["user_id", OWNER], ["is_published", true]]));
    expect(db.calls.find(c => c.table === "company_microsites" && c.method === "select")!.args[0]).not.toContain("*");

    const selectOf = (table: string) => db.calls.find(c => c.table === table && c.method === "select")!.args[0] as string;
    expect(selectOf("profiles")).not.toContain("*");
    expect(selectOf("ideas")).not.toContain("*");
    for (const secret of ["email", "cnic", "phone", "business_model", "financial_estimates", "nda"]) {
      expect(selectOf("profiles") + selectOf("ideas")).not.toContain(secret);
    }

    const ideaFilters = db.calls.filter(c => c.table === "ideas" && c.method === "eq").map(c => c.args);
    expect(ideaFilters).toEqual(expect.arrayContaining([["status", "published"], ["visibility", "public"], ["user_id", OWNER]]));
  });

  it("looks the page up by a lower-cased address", async () => {
    renderPage("Tahreem-Nisa");
    await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });
    expect(db.calls.find(c => c.table === "entrepreneur_microsites" && c.method === "eq")!.args).toEqual(["slug", "tahreem-nisa"]);
  });

  it("hides sections that have nothing in them", async () => {
    db.results.entrepreneur_microsites = { ...site, skills: [], experience: [], education: [], achievements: [], company_role: null, company_industry: null, company_description: null };
    db.results.profiles = { ...profile, bio: null, company: null };
    db.results.ideas = [];
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });
    for (const title of ["About", "Experience", "Education", "Achievements", "Skills & expertise", "Company"]) {
      expect(screen.queryByRole("heading", { name: title })).not.toBeInTheDocument();
    }
    expect(screen.getByText("No published startup ideas yet.")).toBeInTheDocument();
  });

  it("says the page is unavailable when there is no published microsite", async () => {
    db.results.entrepreneur_microsites = null;
    renderPage("nobody-here");
    expect(await screen.findByRole("heading", { name: /isn.t available/i })).toBeInTheDocument();
    expect(screen.queryByText("Tahreem Nisa")).not.toBeInTheDocument();
    // nothing else is fetched for a page that does not exist
    expect(db.calls.some(c => c.table === "profiles" || c.table === "ideas")).toBe(false);
  });

  it("sends a signed-out visitor to sign in when they try to message", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /message/i }));
    expect(await screen.findByText("Sign in page")).toBeInTheDocument();
  });

  it("shows the owner a draft preview banner and no message button on their own page", async () => {
    auth.user = { id: OWNER };
    db.results.entrepreneur_microsites = { ...site, is_published: false };
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });
    expect(screen.getByText(/Only you can see this page/)).toBeInTheDocument();
    expect(within(document.body).queryByRole("button", { name: /message/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Sign in to open a pitch/)).not.toBeInTheDocument();
  });

  it("does not show the preview banner for a published page", async () => {
    auth.user = { id: OWNER };
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });
    expect(screen.queryByText(/Only you can see this page/)).not.toBeInTheDocument();
  });
});
