import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { FounderAccessView, InvestorAccessView } from "@/components/pitch/AccessView";
import { ProposalsView } from "@/components/proposals/ProposalsView";
import type { AccessRequestItem } from "@/lib/pitchAccess";
import type { ProposalItem } from "@/lib/proposals";

const person = { id: "p1", name: "Priya Nair", avatar: null, headline: "Angel investor", company: null };
const request = (extra: Partial<AccessRequestItem> = {}): AccessRequestItem => ({
  id: "req-1", ideaId: "idea-1", ideaTitle: "Lumen", status: "pending", message: "I can lead engineering and bring two clients.",
  createdAt: "2026-11-30T09:00:00Z", decidedAt: null, ndaAcceptedAt: "2026-11-30T09:00:00Z", person,
  unlock: { proposalId: "prop-1", participationType: "co_founder", proposalStatus: "pending" }, ...extra,
});

const founder = (requests: AccessRequestItem[]) => render(
  <MemoryRouter>
    <FounderAccessView requests={requests} log={[]} versions={[]} tab="requests" onTab={() => {}} onDecide={vi.fn()} onViewRecord={vi.fn()} />
  </MemoryRouter>,
);

describe("Pitch access page, founder side", () => {
  it("sends an unlock request to the Proposals page instead of approving it here", () => {
    founder([request()]);
    expect(screen.getByRole("link", { name: /review the proposed terms/i })).toHaveAttribute("href", "/app/proposals");
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.getByText("Co-founder")).toBeInTheDocument();
    expect(screen.getByText(/Unlock request, confidentiality terms accepted/)).toBeInTheDocument();
    // The NDA record can be read before deciding.
    expect(screen.getByRole("button", { name: /view signed record/i })).toBeInTheDocument();
  });

  it("still approves an old-style request here", () => {
    founder([request({ unlock: null, ndaAcceptedAt: null })]);
    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /review the proposed terms/i })).not.toBeInTheDocument();
  });

  it("shows that a counter-proposal is waiting for the participant", () => {
    founder([request({ unlock: { proposalId: "prop-1", participationType: "co_founder", proposalStatus: "countered" } })]);
    expect(screen.getByText("Your counter-proposal is waiting for them")).toBeInTheDocument();
  });
});

describe("Pitch access page, participant side", () => {
  const investor = (requests: AccessRequestItem[]) => render(
    <MemoryRouter><InvestorAccessView requests={requests} onReviewTerms={vi.fn()} onViewRecord={vi.fn()} /></MemoryRouter>,
  );

  it("points to the counter-proposal", () => {
    investor([request({ unlock: { proposalId: "prop-1", participationType: "investor", proposalStatus: "countered" } })]);
    expect(screen.getByRole("link", { name: /review the counter-proposal/i })).toHaveAttribute("href", "/app/proposals");
  });

  it("shows a withdrawn request and offers to ask again", () => {
    investor([request({ status: "withdrawn" })]);
    expect(screen.getByText("You withdrew this request.")).toBeInTheDocument();
    expect(screen.getByText("Request withdrawn")).toBeInTheDocument();
  });
});

describe("Proposals page", () => {
  const item = (unlock: ProposalItem["unlock"]): ProposalItem => ({
    id: "prop-1", status: "pending", participationType: "co_founder", amount: null, equity: 10,
    terms: { role_title: "CTO", responsibilities: "Build the product" }, message: "Hello", counterAmount: null, counterEquity: null,
    counterTerms: null, counterMessage: null, createdAt: "2026-11-30T09:00:00Z", idea: { id: "idea-1", title: "Lumen", category: "SaaS" },
    agreement: null, unlock, counterpart: { id: "p1", name: "Priya Nair", avatar: null, headline: null, company: null },
  });
  const view = (items: ProposalItem[], side: "founder" | "investor" = "founder") => render(
    <MemoryRouter>
      <ProposalsView side={side} items={items} filter="all" onFilter={() => {}} typeFilter="all" onTypeFilter={() => {}} busyId={null} onAction={vi.fn()} />
    </MemoryRouter>,
  );

  it("marks a proposal that came with an unlock request and says what accepting does", () => {
    view([item({ status: "pending" })]);
    expect(screen.getByTestId("unlock-request")).toHaveTextContent(/accepted your confidentiality terms.*also unlocks the detailed pitch/);
    expect(screen.getByRole("button", { name: /Accept/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Counter/ })).toBeInTheDocument();
  });

  it("does not mark an ordinary proposal", () => {
    view([item(null)]);
    expect(screen.queryByTestId("unlock-request")).not.toBeInTheDocument();
  });
});
