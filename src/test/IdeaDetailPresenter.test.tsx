/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import IdeaDetail from "@/pages/app/IdeaDetail";

const IDEA = "a5000000-0000-4000-8000-000000000008";
const FOUNDER = "d0000000-0000-4000-8000-000000000014";

const db = vi.hoisted(() => ({
  idea: null as any,
  profile: null as any,
  presenter: null as any,
  presenterFilters: [] as any[][],
}));

const chain = (result: unknown, onCall?: (prop: string, args: unknown[]) => void): any =>
  new Proxy({}, {
    get: (_t, prop) => (prop === "then"
      ? (resolve: any) => resolve(result)
      : (...args: unknown[]) => { onCall?.(String(prop), args); return chain(result, onCall); }),
  });

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => ({
        select: () => {
          if (table === "ideas") return chain({ data: db.idea });
          if (table === "profiles") return chain({ data: db.profile });
          if (table === "idea_presenters") return chain({ data: db.presenter }, (prop, args) => { if (prop === "eq") db.presenterFilters.push(args); });
          return chain({ data: null });
        },
      }),
      rpc: () => chain({ error: null }),
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});
// One stable object, like the real hook: a new user object on every render would reload the page each time.
const auth = vi.hoisted(() => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, role: "investor" }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/SendProposalDialog", () => ({ SendProposalDialog: () => null }));
vi.mock("@/components/pitch/PitchAccessCard", () => ({ PitchAccessCard: () => null }));

const baseIdea = {
  id: IDEA, user_id: FOUNDER, title: "HeatLoop", category: "ClimateTech", stage: "mvp", funding_target: 3500000, funding_raised: 2100000,
  status: "published", visibility: "public", has_detailed_pitch: true, presenter_type: "individual",
};
const profile = { id: FOUNDER, full_name: "Mei Lin Tan", headline: "Climate engineer and hardware founder", bio: "Ten years in heat pumps." };

const renderPage = () => render(
  <MemoryRouter initialEntries={[`/app/ideas/${IDEA}`]}>
    <Routes><Route path="/app/ideas/:id" element={<IdeaDetail />} /></Routes>
  </MemoryRouter>,
);

const presenterCard = async () => within(await screen.findByLabelText("Presenter"));

beforeEach(() => {
  db.idea = { ...baseIdea };
  db.profile = { ...profile };
  db.presenter = null;
  db.presenterFilters = [];
});

describe("pitch page: who presents the idea", () => {
  it("shows an individual entrepreneur's background", async () => {
    db.presenter = {
      idea_id: IDEA, intro: "I have built heat pumps for a decade.", skills: ["Thermodynamics", "Hardware"],
      experience: [{ role: "Lead engineer", organization: "Daikin", start_year: "2016", end_year: "2023", description: "" }],
      education: [{ school: "NUS", degree: "MEng", field: "Mechanical", start_year: "", end_year: "2015" }],
      achievements: [{ title: "Climate prize 2024", description: "" }], founding_team: [],
    };
    renderPage();
    const card = await presenterCard();
    expect(card.getByRole("heading", { name: "Presented by an individual entrepreneur" })).toBeInTheDocument();
    expect(card.getByText("Mei Lin Tan")).toBeInTheDocument();
    expect(card.getByText("Idea stage: MVP")).toBeInTheDocument();
    expect(card.getByText("I have built heat pumps for a decade.")).toBeInTheDocument();
    expect(card.getByText("Thermodynamics")).toBeInTheDocument();
    expect(card.getByText("Lead engineer")).toBeInTheDocument();
    expect(card.getByText("2016 – 2023")).toBeInTheDocument();
    expect(card.getByText("NUS")).toBeInTheDocument();
    expect(card.getByText("Climate prize 2024")).toBeInTheDocument();
    expect(screen.getByText("Individual")).toBeInTheDocument(); // header badge
    expect(screen.getByText("Founder")).toBeInTheDocument();
    expect(db.presenterFilters).toEqual([["idea_id", IDEA]]);
  });

  it("falls back to the profile bio for an older pitch with no presenter details", async () => {
    renderPage();
    const card = await presenterCard();
    expect(card.getByRole("heading", { name: "Presented by an individual entrepreneur" })).toBeInTheDocument();
    expect(card.getByText("Ten years in heat pumps.")).toBeInTheDocument();
  });

  it("shows a company's details, team and progress for a company pitch", async () => {
    db.idea = { ...baseIdea, presenter_type: "company" };
    db.presenter = {
      idea_id: IDEA, company_name: "HeatLoop Systems", company_industry: "ClimateTech", company_stage: "early_stage",
      company_website: "https://www.heatloop.example/about", company_logo_url: "https://x.supabase.co/storage/v1/object/public/avatars/u/company-logos/1.webp",
      company_description: "Heat pumps for apartment blocks.", company_business_model: "Leasing with a monthly service fee.",
      company_products: "HeatLoop One, a 12 kW heat pump.", founding_team: [{ name: "Mei Lin Tan", role: "CEO", background: "Ten years in heat pumps." }],
      achievements: [{ title: "200 units installed", description: "" }], skills: [], experience: [], education: [],
    };
    renderPage();
    const card = await presenterCard();
    expect(card.getByRole("heading", { name: "Presented by a company" })).toBeInTheDocument();
    expect(card.getByText("HeatLoop Systems")).toBeInTheDocument();
    expect(card.getByText("Early stage")).toBeInTheDocument();
    expect(card.getByRole("link", { name: /heatloop\.example/ })).toHaveAttribute("href", "https://www.heatloop.example/about");
    expect(card.getByRole("img", { name: "HeatLoop Systems logo" })).toBeInTheDocument();
    expect(card.getByText("Heat pumps for apartment blocks.")).toBeInTheDocument();
    expect(card.getByText("Leasing with a monthly service fee.")).toBeInTheDocument();
    expect(card.getByText("HeatLoop One, a 12 kW heat pump.")).toBeInTheDocument();
    expect(card.getByText("CEO")).toBeInTheDocument();
    expect(card.getByText("200 units installed")).toBeInTheDocument();
    // the individual's sections are not shown for a company pitch
    expect(card.queryByRole("heading", { name: /skills/i })).not.toBeInTheDocument();
    expect(screen.getByText("Company · HeatLoop Systems")).toBeInTheDocument(); // header badge
    expect(screen.getByText("Presented on behalf of the company by")).toBeInTheDocument();
  });

  it("says so when a company pitch has no company details yet", async () => {
    db.idea = { ...baseIdea, presenter_type: "company" };
    renderPage();
    const card = await presenterCard();
    expect(card.getByRole("heading", { name: "Presented by a company" })).toBeInTheDocument();
    expect(card.getByText("The company has not added more details yet.")).toBeInTheDocument();
  });

  it("never links to a company website that is not a plain web address", async () => {
    db.idea = { ...baseIdea, presenter_type: "company" };
    db.presenter = { idea_id: IDEA, company_name: "Acme", company_website: "javascript:alert(1)", company_logo_url: "javascript:alert(1)" };
    renderPage();
    const card = await presenterCard();
    expect(card.getByText("Acme")).toBeInTheDocument();
    for (const a of document.querySelectorAll("a")) expect(a.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
    for (const img of document.querySelectorAll("img")) expect(img.getAttribute("src") ?? "").not.toMatch(/^javascript:/i);
  });
});
