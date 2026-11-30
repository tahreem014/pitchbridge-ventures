/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import CompanyMicrosite from "@/pages/CompanyMicrosite";

const fake = vi.hoisted(() => ({ db: null as any }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakeSupabase } = await import("./fakeSupabase");
  fake.db = createFakeSupabase();
  return { supabase: fake.db.client };
});
const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const OWNER = "d0000000-0000-4000-8000-000000000012";
const OTHER = "d0000000-0000-4000-8000-000000000099";

const page = {
  id: "page-1", user_id: OWNER, slug: "payroute", is_published: true, company_name: "PayRoute Technologies Ltd",
  tagline: "Payments between wallets and banks", company_logo_url: null,
  company_description: "PayRoute moves money across West Africa.", company_industry: "Payments", company_stage: "established",
  company_business_model: "A fee of 0.8% on each transfer.", company_products: "PayRoute Business and PayRoute Links.",
  company_website: "https://payroute.example", linkedin_url: "https://www.linkedin.com/company/payroute",
  founded_year: 2021, headquarters: "Lagos, Nigeria",
  founding_team: [{ name: "Aisha Bello", role: "Co-founder & CEO", background: "Eight years in payments." }],
  achievements: [{ title: "$4.2M processed every month", description: "Across 3,100 merchants." }],
};
const idea = (id: string, title: string, change: Record<string, unknown> = {}) => ({
  id, user_id: OWNER, title, tagline: null, category: "FinTech", stage: "scaling", funding_target: 1000000, funding_raised: 0,
  cover_image_url: null, views_count: 0, presenter_type: "company", status: "published", visibility: "public", ...change,
});

const Where = () => <div data-testid="where">{useLocation().pathname}{useLocation().search}</div>;
const renderPage = (slug = "payroute") =>
  render(
    <MemoryRouter initialEntries={[`/companies/${slug}`]}>
      <Routes>
        <Route path="/companies/:slug" element={<CompanyMicrosite />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  fake.db.reset();
  auth.user = null;
  fake.db.tables.company_microsites = [{ ...page }];
  fake.db.tables.profiles = [{ id: OWNER, full_name: "Aisha Bello", avatar_url: null, headline: "Payments founder" }];
  fake.db.tables.entrepreneur_microsites = [{ user_id: OWNER, slug: "aisha-bello", is_published: true }];
  fake.db.tables.ideas = [
    idea("i1", "PayRoute"),
    idea("i2", "Clinic queue", { presenter_type: "company" }),
    idea("i3", "Side project", { presenter_type: "individual" }),
  ];
  fake.db.tables.idea_presenters = [
    { idea_id: "i1", company_name: "payroute technologies ltd" },
    { idea_id: "i2", company_name: "Another Company" },
  ];
});

describe("Public company page", () => {
  it("shows the whole company page to a signed-out visitor", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "PayRoute Technologies Ltd" })).toBeInTheDocument();
    expect(screen.getByText("Payments between wallets and banks")).toBeInTheDocument();
    expect(screen.getByText("Founded 2021")).toBeInTheDocument();
    expect(screen.getAllByText("Lagos, Nigeria").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Established").length).toBeGreaterThan(0);
    for (const text of [
      "PayRoute moves money across West Africa.", "A fee of 0.8% on each transfer.", "PayRoute Business and PayRoute Links.",
      "Aisha Bello", "Co-founder & CEO", "Eight years in payments.", "$4.2M processed every month",
    ]) expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    for (const heading of ["About the company", "Business model", "Products & services", "Founding team", "Achievements & progress"]) {
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    }
  });

  it("lists only this company's public pitches, opened through the normal pitch page", async () => {
    renderPage();
    const link = await screen.findByRole("link", { name: "PayRoute" });
    expect(link).toHaveAttribute("href", "/app/ideas/i1");
    expect(screen.getByRole("heading", { name: "Startup ideas (1)" })).toBeInTheDocument();
    expect(screen.queryByText("Clinic queue")).not.toBeInTheDocument();
    expect(screen.queryByText("Side project")).not.toBeInTheDocument();
    expect(screen.getByText(/Sign in to open a pitch/)).toBeInTheDocument();

    // only published, public, company pitches of this entrepreneur are asked for
    const ideaQuery = fake.db.calls.find((c: any) => c.table === "ideas")!;
    expect(ideaQuery.filters).toEqual(expect.arrayContaining([
      ["eq", "user_id", OWNER], ["eq", "status", "published"], ["eq", "visibility", "public"], ["eq", "presenter_type", "company"],
    ]));
    expect(ideaQuery.columns).not.toContain("*");
    expect(fake.db.calls.find((c: any) => c.table === "company_microsites")!.columns).not.toContain("*");
    expect(fake.db.calls.find((c: any) => c.table === "idea_presenters")!.columns).toBe("idea_id, company_name");
  });

  it("names the entrepreneur who represents the company, with a link to their own page", async () => {
    renderPage();
    const card = within(await screen.findByLabelText("Represented by"));
    expect(card.getByText("Aisha Bello")).toBeInTheDocument();
    expect(card.getByText("Payments founder")).toBeInTheDocument();
    expect(card.getByRole("link", { name: /view profile/i })).toHaveAttribute("href", "/entrepreneurs/aisha-bello");
  });

  it("has no profile link when the entrepreneur's own page is not published", async () => {
    fake.db.tables.entrepreneur_microsites = [];
    renderPage();
    const card = within(await screen.findByLabelText("Represented by"));
    expect(card.queryByRole("link", { name: /view profile/i })).not.toBeInTheDocument();
  });

  it("links to the website and LinkedIn safely, and never renders an unsafe link or logo", async () => {
    renderPage();
    const website = await screen.findByRole("link", { name: /^website$/i });
    expect(website).toHaveAttribute("href", "https://payroute.example/");
    expect(website).toHaveAttribute("rel", expect.stringContaining("noopener"));
    expect(screen.getByRole("link", { name: /linkedin/i })).toHaveAttribute("href", "https://www.linkedin.com/company/payroute");
  });

  it("drops links that are not plain web addresses", async () => {
    fake.db.tables.company_microsites = [{ ...page, company_website: "javascript:alert(1)", linkedin_url: "data:text/html,x", company_logo_url: "javascript:alert(1)" }];
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "PayRoute Technologies Ltd" });
    expect(screen.queryByRole("link", { name: /website/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /linkedin/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /logo/i })).not.toBeInTheDocument();
    for (const a of document.querySelectorAll("a")) expect(a.getAttribute("href") ?? "").not.toMatch(/^(javascript|data):/i);
  });

  it("renders stored text as text, never as markup", async () => {
    fake.db.tables.company_microsites = [{ ...page, company_description: '<img src=x onerror="alert(1)"> hello' }];
    renderPage();
    expect(await screen.findByText(/hello/)).toBeInTheDocument();
    expect(document.querySelector("img[onerror]")).toBeNull();
  });

  it("looks the page up by a lower-cased address", async () => {
    renderPage("PayRoute");
    await screen.findByRole("heading", { level: 1, name: "PayRoute Technologies Ltd" });
    expect(fake.db.calls[0].filters).toEqual([["eq", "slug", "payroute"]]);
  });

  it("hides sections that have nothing in them", async () => {
    fake.db.tables.company_microsites = [{
      ...page, tagline: null, company_description: null, company_business_model: null, company_products: null, founding_team: [], achievements: [],
      company_industry: null, company_stage: null, founded_year: null, headquarters: null, company_website: null,
    }];
    fake.db.tables.ideas = [];
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "PayRoute Technologies Ltd" });
    for (const heading of ["About the company", "Business model", "Products & services", "Founding team", "Achievements & progress", "At a glance"]) {
      expect(screen.queryByRole("heading", { name: heading })).not.toBeInTheDocument();
    }
    expect(screen.getByText("No published startup ideas from PayRoute Technologies Ltd yet.")).toBeInTheDocument();
  });

  it("says the page is unavailable when there is no published company page", async () => {
    fake.db.tables.company_microsites = [];
    renderPage("nothing-here");
    expect(await screen.findByRole("heading", { name: /isn.t available/i })).toBeInTheDocument();
    expect(fake.db.calls.map((c: any) => c.table)).toEqual(["company_microsites"]);
  });

  it("sends a signed-out visitor to sign in when they try to get in touch", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /^contact$/i }));
    expect(await screen.findByTestId("where")).toHaveTextContent("/auth");
  });

  it("opens a conversation with the representative for a signed-in visitor", async () => {
    auth.user = { id: OTHER };
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /message aisha/i }));
    expect(await screen.findByTestId("where")).toHaveTextContent(`/app/messages?with=${OWNER}`);
  });

  it("shows its entrepreneur a preview banner on a hidden page, and no contact buttons", async () => {
    auth.user = { id: OWNER };
    fake.db.tables.company_microsites = [{ ...page, is_published: false }];
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "PayRoute Technologies Ltd" });
    expect(screen.getByText(/Only you can see this company page/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the editor" })).toHaveAttribute("href", "/app/microsite?tab=companies");
    expect(screen.queryByRole("button", { name: /contact|message/i })).not.toBeInTheDocument();
  });

  it("sets the browser tab title", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "PayRoute Technologies Ltd" });
    expect(document.title).toBe("PayRoute Technologies Ltd – PitchBridge Ventures");
  });
});
