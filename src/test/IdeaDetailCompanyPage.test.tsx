/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import IdeaDetail from "@/pages/app/IdeaDetail";

const fake = vi.hoisted(() => ({ db: null as any }));
vi.mock("@/integrations/supabase/client", async () => {
  const { createFakeSupabase } = await import("./fakeSupabase");
  fake.db = createFakeSupabase();
  return { supabase: fake.db.client };
});
// One stable object, like the real hook: a new user object on every render would reload the page each time.
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, role: "investor" }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/SendProposalDialog", () => ({ SendProposalDialog: () => null }));
vi.mock("@/components/pitch/PitchAccessCard", () => ({ PitchAccessCard: () => null }));

const INVESTOR = "11111111-1111-4111-8111-111111111111";
const FOUNDER = "d0000000-0000-4000-8000-000000000012";
const IDEA = "a5000000-0000-4000-8000-000000000003";

const renderPage = () => render(
  <MemoryRouter initialEntries={[`/app/ideas/${IDEA}`]}>
    <Routes><Route path="/app/ideas/:id" element={<IdeaDetail />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  fake.db.reset();
  auth.user = { id: INVESTOR };
  fake.db.tables.ideas = [{
    id: IDEA, user_id: FOUNDER, title: "PayRoute", category: "FinTech", stage: "scaling", funding_target: 1000000, funding_raised: 0,
    status: "published", visibility: "public", presenter_type: "company",
  }];
  fake.db.tables.profiles = [{ id: FOUNDER, full_name: "Aisha Bello", headline: "Payments founder" }];
  fake.db.tables.idea_presenters = [{ idea_id: IDEA, company_name: "PayRoute Technologies Ltd", founding_team: [], achievements: [] }];
  fake.db.tables.entrepreneur_microsites = [{ user_id: FOUNDER, slug: "aisha-bello", is_published: true }];
  fake.db.tables.company_microsites = [{ user_id: FOUNDER, slug: "payroute", company_name: "payroute technologies ltd", is_published: true }];
});

describe("pitch page: the company's own page", () => {
  it("links a company pitch to its company's page, next to the founder's microsite", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: /view company page/i })).toHaveAttribute("href", "/companies/payroute");
    expect(screen.getByRole("link", { name: /view microsite/i })).toHaveAttribute("href", "/entrepreneurs/aisha-bello");
  });

  it("shows no company page link to visitors when the page is hidden", async () => {
    fake.db.tables.company_microsites = [{ user_id: FOUNDER, slug: "payroute", company_name: "PayRoute Technologies Ltd", is_published: false }];
    renderPage();
    await screen.findByRole("link", { name: /view microsite/i });
    expect(screen.queryByRole("link", { name: /company page/i })).not.toBeInTheDocument();
  });

  it("points the founder to where a hidden or missing company page is managed", async () => {
    auth.user = { id: FOUNDER };
    fake.db.tables.company_microsites = [{ user_id: FOUNDER, slug: "payroute", company_name: "PayRoute Technologies Ltd", is_published: false }];
    const first = renderPage();
    expect(await screen.findByRole("link", { name: /company page is hidden/i })).toHaveAttribute("href", "/app/microsite?tab=companies");
    first.unmount();

    fake.db.tables.company_microsites = [];
    renderPage();
    expect(await screen.findByRole("link", { name: /set up the company page/i })).toHaveAttribute("href", "/app/microsite?tab=companies");
  });

  it("does not look up company pages for an individual pitch", async () => {
    fake.db.tables.ideas[0].presenter_type = "individual";
    renderPage();
    await screen.findByRole("link", { name: /view microsite/i });
    expect(fake.db.calls.some((c: any) => c.table === "company_microsites")).toBe(false);
    expect(screen.queryByRole("link", { name: /company page/i })).not.toBeInTheDocument();
  });
});
