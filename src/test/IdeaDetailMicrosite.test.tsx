/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import IdeaDetail from "@/pages/app/IdeaDetail";

const IDEA = "a5000000-0000-4000-8000-000000000008";
const FOUNDER = "d0000000-0000-4000-8000-000000000014";

const state = vi.hoisted(() => ({
  user: { id: "11111111-1111-4111-8111-111111111111" } as { id: string } | null,
  microsite: { slug: "mei-lin-tan" } as { slug: string } | null,
  micrositeFilters: [] as unknown[][],
}));

const chain = (result: unknown): any =>
  new Proxy({}, { get: (_t, prop) => (prop === "then" ? (resolve: any) => resolve(result) : () => chain(result)) });

// Remembers the .eq(column, value) filters the page puts on the microsite query.
const micrositeQuery = (): any => {
  const q: any = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "then") return (resolve: any) => resolve({ data: state.microsite });
      return (...args: unknown[]) => { if (prop === "eq") state.micrositeFilters.push(args); return q; };
    },
  });
  return q;
};

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => ({
        select: () => {
          if (table === "entrepreneur_microsites") return micrositeQuery();
          return chain({
            data: table === "ideas"
              ? { id: "a5000000-0000-4000-8000-000000000008", user_id: "d0000000-0000-4000-8000-000000000014", title: "HeatLoop", funding_target: 3500000, funding_raised: 2100000, status: "published", visibility: "public", has_detailed_pitch: true }
              : table === "profiles" ? { id: "d0000000-0000-4000-8000-000000000014", full_name: "Mei Lin Tan", headline: "Climate engineer and hardware founder" } : null,
          });
        },
      }),
      rpc: () => chain({ error: null }),
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: state.user, role: "investor" }) }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/SendProposalDialog", () => ({ SendProposalDialog: () => null }));
vi.mock("@/components/pitch/PitchAccessCard", () => ({ PitchAccessCard: () => null }));

const renderPage = () => render(
  <MemoryRouter initialEntries={[`/app/ideas/${IDEA}`]}>
    <Routes>
      <Route path="/app/ideas/:id" element={<IdeaDetail />} />
      <Route path="/entrepreneurs/:slug" element={<div>Public microsite page</div>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  state.user = { id: "11111111-1111-4111-8111-111111111111" };
  state.microsite = { slug: "mei-lin-tan" };
  state.micrositeFilters = [];
});

describe("View microsite button on an idea", () => {
  it("sits below the Message button and points to the founder's microsite", async () => {
    renderPage();
    const link = await screen.findByRole("link", { name: /view microsite/i });
    expect(link).toHaveAttribute("href", "/entrepreneurs/mei-lin-tan");
    const message = screen.getByRole("button", { name: /^message$/i });
    // DOCUMENT_POSITION_FOLLOWING: the link comes after the Message button
    expect(message.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens the microsite when clicked", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("link", { name: /view microsite/i }));
    expect(await screen.findByText("Public microsite page")).toBeInTheDocument();
  });

  it("is not shown when the founder has no published microsite", async () => {
    state.microsite = null;
    renderPage();
    await screen.findByRole("heading", { name: "HeatLoop" });
    await screen.findByRole("button", { name: /^message$/i });
    expect(screen.queryByRole("link", { name: /view microsite/i })).toBeNull();
  });

  it("only asks for the founder's published microsite", async () => {
    renderPage();
    await screen.findByRole("link", { name: /view microsite/i });
    expect(state.micrositeFilters).toEqual([["user_id", FOUNDER], ["is_published", true]]);
  });

  it("still shows for the founder viewing their own idea, who has no Message button", async () => {
    state.user = { id: FOUNDER };
    renderPage();
    expect(await screen.findByRole("link", { name: /view microsite/i })).toHaveAttribute("href", "/entrepreneurs/mei-lin-tan");
    expect(screen.queryByRole("button", { name: /^message$/i })).toBeNull();
  });
});
