/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { IdeaCardItem } from "@/components/IdeaCardItem";
import EntrepreneurMicrosite from "@/pages/EntrepreneurMicrosite";
import IdeaDetail from "@/pages/app/IdeaDetail";
import { forgetVerifiedEntrepreneurs } from "@/lib/identityVerification";
import { VERIFIED_EXPLANATION } from "@/components/identity/VerifiedBadge";

const FOUNDER = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const IDEA = "44444444-4444-4444-8444-444444444444";

const db = vi.hoisted(() => ({
  results: {} as Record<string, unknown>,
  tables: [] as string[],
  rpc: [] as [string, any][],
  verified: new Set<string>(),
}));
const builder = (table: string): any =>
  new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") return (resolve: any) => resolve({ data: db.results[table] ?? null, error: null });
      return () => builder(table);
    },
  });
vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => { db.tables.push(table); return builder(table); },
      rpc: (name: string, args: any) => {
        db.rpc.push([name, args]);
        if (name === "verified_entrepreneurs") {
          return Promise.resolve({ data: (args._user_ids as string[]).filter(id => db.verified.has(id)).map(user_id => ({ user_id, verified_at: "2026-11-30T12:00:00Z" })), error: null });
        }
        return Promise.resolve({ data: null, error: null });
      },
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, role: null }) }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/SendProposalDialog", () => ({ SendProposalDialog: () => null }));
vi.mock("@/components/pitch/PitchAccessCard", () => ({ PitchAccessCard: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const card = (id: string, user_id: string) => ({ id, user_id, title: `Pitch ${id}`, funding_target: 1000, funding_raised: 100, presenter_type: "individual" });

beforeEach(() => {
  db.results = {}; db.tables = []; db.rpc = [];
  db.verified = new Set([FOUNDER]);
  forgetVerifiedEntrepreneurs();
});

describe("Verified badge", () => {
  it("shows on the pitch cards of a verified founder only, with one lookup for the whole list", async () => {
    render(
      <MemoryRouter>
        <IdeaCardItem idea={card("1", FOUNDER)} />
        <IdeaCardItem idea={card("2", OTHER)} />
        <IdeaCardItem idea={card("3", FOUNDER)} />
      </MemoryRouter>,
    );
    const badges = await screen.findAllByText("Verified founder");
    expect(badges).toHaveLength(2);
    expect(badges[0].closest("[data-testid=verified-badge]")).toHaveAttribute("title", VERIFIED_EXPLANATION);
    const verifiedCalls = db.rpc.filter(([name]) => name === "verified_entrepreneurs");
    expect(verifiedCalls).toEqual([["verified_entrepreneurs", { _user_ids: [FOUNDER, OTHER] }]]);
  });

  it("shows nothing for a founder who is pending, rejected or not submitted", async () => {
    db.verified = new Set();
    render(<MemoryRouter><IdeaCardItem idea={card("1", FOUNDER)} /></MemoryRouter>);
    await new Promise(r => setTimeout(r, 20));
    expect(screen.queryByTestId("verified-badge")).not.toBeInTheDocument();
  });

  it("stands next to the entrepreneur's name on their public microsite, and on their cards there", async () => {
    db.results = {
      entrepreneur_microsites: { user_id: FOUNDER, slug: "tahreem-nisa", is_published: true, skills: [], experience: [], education: [], achievements: [], company_role: "", company_industry: "", company_description: "", linkedin_url: "" },
      profiles: { id: FOUNDER, full_name: "Tahreem Nisa", avatar_url: null, headline: "Founder", bio: null, company: null, website: null, location: null },
      ideas: [{ id: IDEA, title: "ShopPay", tagline: null, category: "FinTech", stage: "mvp", funding_target: 1000, funding_raised: 0, cover_image_url: null, views_count: 0, presenter_type: "individual" }],
    };
    render(
      <MemoryRouter initialEntries={["/entrepreneurs/tahreem-nisa"]}>
        <Routes><Route path="/entrepreneurs/:slug" element={<EntrepreneurMicrosite />} /></Routes>
      </MemoryRouter>,
    );
    const heading = await screen.findByRole("heading", { level: 1, name: "Tahreem Nisa" });
    expect(await within(heading.parentElement!).findByText("Verified")).toBeInTheDocument();
    expect(await screen.findByText("Verified founder")).toBeInTheDocument();
    // Nothing from the identity records is ever loaded on a public page.
    expect(db.tables).not.toContain("identity_verifications");
    expect(document.body.textContent).not.toMatch(/CNIC|\d{5}-\d{7}-\d/);
  });

  it("stands next to the founder's name on the pitch page", async () => {
    db.results = {
      ideas: { id: IDEA, user_id: FOUNDER, title: "ShopPay", category: "FinTech", stage: "mvp", funding_target: 1000, funding_raised: 0, status: "published", visibility: "public", presenter_type: "individual" },
      profiles: { id: FOUNDER, full_name: "Tahreem Nisa", headline: "Founder" },
    };
    render(
      <MemoryRouter initialEntries={[`/app/ideas/${IDEA}`]}>
        <Routes><Route path="/app/ideas/:id" element={<IdeaDetail />} /></Routes>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { name: "ShopPay" });
    const name = await screen.findByText("Tahreem Nisa", { selector: "span" });
    expect(await within(name.parentElement!).findByText("Verified")).toBeInTheDocument();
    expect(await screen.findByText("Verified founder")).toBeInTheDocument();
    expect(db.tables).not.toContain("identity_verifications");
  });
});
