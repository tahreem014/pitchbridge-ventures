/* eslint-disable @typescript-eslint/no-explicit-any */
// The ownership section on screen: the document, the terms form and the agreement page, for all four participation types.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AgreementDetail from "@/pages/app/AgreementDetail";
import { AgreementDocument } from "@/components/agreements/AgreementDocument";
import { AgreementTermsForm } from "@/components/agreements/AgreementTermsForm";
import type { AgreementItem } from "@/lib/agreements";
import {
  AGREEMENT_ID, INVESTOR_ID, coFounderAgreement, coFounderV4, contractorV4, equityHolderV4, investorV4, pendingAgreement,
} from "./agreementFixtures";

const api = vi.hoisted(() => ({
  fetchAgreement: vi.fn(), saveTerms: vi.fn(), cancelAgreement: vi.fn(), rejectAgreement: vi.fn(), buildAgreementPdf: vi.fn(),
  recordReview: vi.fn(), sendSigningCode: vi.fn(), verifySigningCode: vi.fn(), signAgreement: vi.fn(),
  ensureSignedPdf: vi.fn(), downloadSignedPdf: vi.fn(), expireOverdueAgreements: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { id: "d0000000-0000-4000-8000-000000000005" } }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = { on: () => channel, subscribe: () => channel };
  return { supabase: { channel: () => channel, removeChannel: () => {} } };
});
vi.mock("@/lib/agreements", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/agreements")>()),
  fetchAgreement: api.fetchAgreement, saveTerms: api.saveTerms, cancelAgreement: api.cancelAgreement, rejectAgreement: api.rejectAgreement,
  recordReview: api.recordReview, sendSigningCode: api.sendSigningCode, verifySigningCode: api.verifySigningCode, signAgreement: api.signAgreement,
  ensureSignedPdf: api.ensureSignedPdf, downloadSignedPdf: api.downloadSignedPdf, expireOverdueAgreements: api.expireOverdueAgreements,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const renderPage = () => render(
  <MemoryRouter initialEntries={[`/app/agreements/${AGREEMENT_ID}`]}>
    <Routes><Route path="/app/agreements/:id" element={<AgreementDetail />} /></Routes>
  </MemoryRouter>,
);
const found = (agreement: AgreementItem) => api.fetchAgreement.mockResolvedValue({ agreement, events: [] });

beforeEach(() => {
  Object.values(api).forEach(fn => fn.mockReset());
  toast.success.mockReset(); toast.error.mockReset();
  auth.user.id = INVESTOR_ID;
  api.expireOverdueAgreements.mockResolvedValue(undefined);
});

const TYPES = [
  { label: "co-founder", make: coFounderV4, role: "Co-founder" },
  { label: "equity holder", make: equityHolderV4, role: "Equity Holder" },
  { label: "investor", make: investorV4, role: "Investor" },
  { label: "contractor", make: contractorV4, role: "Contractor" },
] as const;

describe("the agreement document", () => {
  it.each(TYPES)("$label: shows the ownership clauses together in one marked section", ({ make, role }) => {
    render(<AgreementDocument agreement={make()} />);
    const section = screen.getByRole("region", { name: "Idea ownership and contribution protection" });
    const headings = within(section).getAllByRole("heading", { level: 4 }).map(h => h.textContent?.replace(/^\d+\. /, ""));
    expect(headings).toEqual([
      "Original idea creator", "The original idea and existing intellectual property", "Ownership of new work",
      `Rights of the ${role}`, "Contributions", "Changes to ownership and usage rights",
    ]);
    expect(within(section).getByRole("cell", { name: "Founder and CEO" })).toBeInTheDocument();
    expect(within(section).getByText(/not been reviewed by a lawyer/)).toBeInTheDocument();
  });

  it("numbers the clauses straight through the section", () => {
    render(<AgreementDocument agreement={coFounderV4()} />);
    const all = screen.getAllByRole("heading", { level: 4 }).map(h => Number(h.textContent?.split(".")[0]));
    expect(all).toEqual(all.map((_, i) => i + 1));
  });

  it("an older agreement has no ownership section", () => {
    render(<AgreementDocument agreement={coFounderAgreement()} />);
    expect(screen.queryByRole("region", { name: "Idea ownership and contribution protection" })).not.toBeInTheDocument();
  });
});

describe("editing the ownership terms", () => {
  it("shows the creator record read-only and the choices for this participation type", () => {
    render(<AgreementTermsForm agreement={contractorV4()} onSave={vi.fn()} onCancel={vi.fn()} />);
    const fields = screen.getByTestId("ownership-fields");
    expect(within(fields).getByTestId("origin-facts")).toHaveTextContent('Tahrem Khan originally submitted "SkillSwap" on Oct 1, 2026.');
    expect(within(fields).queryByRole("textbox", { name: /Original creator$/ })).not.toBeInTheDocument();
    expect(within(fields).getByLabelText("Original creator's role in the startup")).toHaveValue("Founder and CEO");
    expect(within(fields).getByRole("radio", { name: /Not transferred or licensed/ })).toBeChecked();
    expect(within(fields).getByRole("radio", { name: "The contractor owns the work" })).toBeInTheDocument();
    expect(within(fields).getByLabelText("Expected contributions of the contractor")).toHaveValue("Lead the engineering work and ship the first release.");
  });

  it("a licence needs its terms before signing, and saving sends them", () => {
    const onSave = vi.fn();
    render(<AgreementTermsForm agreement={coFounderV4()} onSave={onSave} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: /Licensed on written terms/ }));
    expect(screen.getByText("Describe the licence to the existing intellectual property")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Licence terms"), { target: { value: "Use of the pitch deck while this agreement lasts." } });
    fireEvent.click(screen.getByRole("radio", { name: "The co-founder owns it; the startup gets a licence" }));
    fireEvent.click(screen.getByRole("button", { name: "Save as a new version" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ existingIp: "licensed", existingIpDetails: "Use of the pitch deck while this agreement lasts.", ipOwnership: "licensed" }));
  });

  it("an older draft: nothing to save until asked to add the section", () => {
    const { unmount } = render(<AgreementTermsForm agreement={coFounderAgreement()} onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Save as a new version" })).toBeDisabled();
    expect(screen.getByTestId("origin-facts")).toHaveTextContent("copied from the idea's ownership history when the terms are saved");
    unmount();
    render(<AgreementTermsForm agreement={coFounderAgreement()} addingSection onSave={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Save as a new version" })).toBeEnabled();
  });
});

describe("the agreement page", () => {
  it.each(TYPES)("$label: a summary of the section above the agreement", async ({ make }) => {
    found(make());
    renderPage();
    const summary = await screen.findByTestId("ownership-summary");
    expect(summary).toHaveTextContent("Original creatorTahrem Khan, submitted Oct 1, 2026");
    expect(summary).toHaveTextContent("Creator's role in the startupFounder and CEO");
    expect(summary).toHaveTextContent("Original idea and existing IPNot transferred or licensed");
    expect(summary).toHaveTextContent("Any change to these terms makes a new version that both parties must sign again.");
  });

  it("a v4 draft cannot be signed until the ownership terms are complete", async () => {
    found(coFounderV4({ creator_role: "", expected_contributions: "" }));
    renderPage();
    expect(await screen.findByText("Before you can sign:")).toBeInTheDocument();
    expect(screen.getByText("Say what the original creator's role in the startup is")).toBeInTheDocument();
    expect(screen.getByText("Describe the co-founder's expected contributions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Review and sign version/ })).toBeDisabled();
  });

  it("an older draft can still be signed, or the section added as a new version", async () => {
    found(pendingAgreement());
    api.saveTerms.mockResolvedValue(3);
    renderPage();
    const missing = await screen.findByTestId("ownership-missing");
    expect(missing).toHaveTextContent("You can sign it as it is");
    expect(screen.getByRole("button", { name: /Review and sign version 2/ })).toBeEnabled();
    fireEvent.click(within(missing).getByRole("button", { name: "Add the ownership section" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save as a new version" }));
    await waitFor(() => expect(api.saveTerms).toHaveBeenCalledTimes(1));
    expect(api.saveTerms.mock.calls[0][1]).toMatchObject({ creatorRole: "Founder", existingIp: "retained", ipOwnership: "startup" });
  });

  it("a fully signed older agreement shows no ownership notice", async () => {
    found(pendingAgreement({ status: "executed", executedAt: "2026-10-26T10:00:00Z" }));
    renderPage();
    await screen.findByRole("heading", { name: "SkillSwap" });
    expect(screen.queryByTestId("ownership-missing")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ownership-summary")).not.toBeInTheDocument();
  });
});
