/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AgreementDetail from "@/pages/app/AgreementDetail";
import type { AgreementItem, EventItem } from "@/lib/agreements";
import {
  AGREEMENT_ID, FOUNDER_ID, INVESTOR_ID, confirmation, draftAgreement, fullySignedAgreement, makeAgreement, partiallySignedAgreement, pendingAgreement, signature,
} from "./agreementFixtures";

const api = vi.hoisted(() => ({
  fetchAgreement: vi.fn(), saveTerms: vi.fn(), cancelAgreement: vi.fn(), rejectAgreement: vi.fn(), buildAgreementPdf: vi.fn(),
  recordReview: vi.fn(), sendSigningCode: vi.fn(), verifySigningCode: vi.fn(), signAgreement: vi.fn(),
  ensureSignedPdf: vi.fn(), downloadSignedPdf: vi.fn(), expireOverdueAgreements: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: { id: "d0000000-0000-4000-8000-000000000005" } }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const realtime = vi.hoisted(() => ({ tables: [] as string[] }));

vi.mock("@/integrations/supabase/client", () => {
  const channel: any = {
    on: (_type: string, filter: { table: string }) => { realtime.tables.push(filter.table); return channel; },
    subscribe: () => channel,
  };
  return { supabase: { channel: () => channel, removeChannel: () => {} } };
});
vi.mock("@/lib/agreements", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/agreements")>()),
  fetchAgreement: api.fetchAgreement, saveTerms: api.saveTerms, cancelAgreement: api.cancelAgreement, rejectAgreement: api.rejectAgreement,
  recordReview: api.recordReview, sendSigningCode: api.sendSigningCode, verifySigningCode: api.verifySigningCode, signAgreement: api.signAgreement,
  ensureSignedPdf: api.ensureSignedPdf, downloadSignedPdf: api.downloadSignedPdf, expireOverdueAgreements: api.expireOverdueAgreements,
}));
vi.mock("@/lib/agreementPdf", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/agreementPdf")>()), buildAgreementPdf: api.buildAgreementPdf }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: any) => <div>{children}</div> }));
vi.mock("sonner", () => ({ toast }));

const renderPage = () => render(
  <MemoryRouter initialEntries={[`/app/agreements/${AGREEMENT_ID}`]}>
    <Routes>
      <Route path="/app/agreements/:id" element={<AgreementDetail />} />
      <Route path="/app/agreements" element={<div>LIST PAGE</div>} />
    </Routes>
  </MemoryRouter>,
);

const found = (agreement: AgreementItem, events: EventItem[] = []) => api.fetchAgreement.mockResolvedValue({ agreement, events });
const event = (over: Partial<EventItem>): EventItem => ({ id: "e", actorId: FOUNDER_ID, event: "created", version: 1, details: null, createdAt: "2026-10-20T10:00:00Z", ...over });
const signButton = () => screen.getByRole("button", { name: /^(Review and sign version|You signed version)/ });
const openTab = (name: RegExp) => fireEvent.mouseDown(screen.getByRole("tab", { name }));
const heading = () => screen.findByRole("heading", { name: "SkillSwap" });

beforeEach(() => {
  Object.values(api).forEach(fn => fn.mockReset());
  toast.success.mockReset(); toast.error.mockReset();
  realtime.tables = [];
  auth.user.id = INVESTOR_ID; // Priya, the investor
  api.expireOverdueAgreements.mockResolvedValue(undefined);
  api.ensureSignedPdf.mockResolvedValue({ path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), createdAt: "2026-10-26T10:01:00Z" });
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:agreement"), revokeObjectURL: vi.fn() });
});

afterEach(() => { vi.restoreAllMocks(); });

describe("agreement page: reading", () => {
  it("shows the deal, who it is with, its status, what happens next, and the agreement itself", async () => {
    found(pendingAgreement());
    renderPage();
    expect(await heading()).toBeInTheDocument();
    expect(api.fetchAgreement).toHaveBeenCalledWith(AGREEMENT_ID);
    expect(screen.getByText("Pending signatures")).toBeInTheDocument();
    expect(screen.getByText("Equity investment")).toBeInTheDocument();
    expect(screen.getByText("Version 2")).toBeInTheDocument();
    expect(screen.getByText("$40,000 for 9% equity")).toBeInTheDocument();
    expect(screen.getByText("Tahrem Khan")).toBeInTheDocument();
    expect(screen.getByText("You are the investor; they are the founder")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent("Read the terms, change anything you need, then sign.");
    expect(screen.getByTestId("sign-by")).toHaveTextContent(/^Sign by Dec 8, 2026/);
    // the document, with its clauses and the standard disclaimer
    expect(screen.getByText("1. Parties and project")).toBeInTheDocument();
    expect(screen.getByText("3. Payment schedule")).toBeInTheDocument();
    expect(screen.getByText(/has not been reviewed by a lawyer/)).toBeInTheDocument();
    expect(screen.getByText("Fixed by the accepted proposal")).toBeInTheDocument();
  });

  it("closes agreements that nobody signed in time before it loads", async () => {
    found(pendingAgreement());
    renderPage();
    await heading();
    expect(api.expireOverdueAgreements).toHaveBeenCalledTimes(1);
    expect(api.expireOverdueAgreements.mock.invocationCallOrder[0]).toBeLessThan(api.fetchAgreement.mock.invocationCallOrder[0]);
  });

  it("links back to the list, and to a message to the other person", async () => {
    found(pendingAgreement());
    renderPage();
    expect(await screen.findByRole("link", { name: /All agreements/ })).toHaveAttribute("href", "/app/agreements");
    expect(screen.getByRole("link", { name: /Message Tahrem/ })).toHaveAttribute("href", `/app/messages?with=${FOUNDER_ID}`);
  });

  it("listens for live changes to the agreement, its signatures and its timeline", async () => {
    found(pendingAgreement());
    renderPage();
    await heading();
    expect(realtime.tables).toEqual(["agreements", "agreement_confirmations", "agreement_events"]);
  });

  it("says when the agreement does not exist, or belongs to other people", async () => {
    api.fetchAgreement.mockResolvedValue(null);
    renderPage();
    expect(await screen.findByText("Agreement not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /All agreements/ })).toBeInTheDocument();
  });

  it("shows the reason when loading fails, and tries again", async () => {
    api.fetchAgreement.mockRejectedValueOnce(new Error("network down"));
    api.fetchAgreement.mockResolvedValueOnce({ agreement: pendingAgreement(), events: [] });
    renderPage();
    expect(await screen.findByText("We could not load this agreement")).toBeInTheDocument();
    expect(screen.getByText("network down")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await heading()).toBeInTheDocument();
  });
});

describe("agreement page: signing", () => {
  it("opens the signing steps for the person whose turn it is, and records nothing until they go through them", async () => {
    found(pendingAgreement());
    renderPage();
    await heading();
    expect(signButton()).toHaveTextContent("Review and sign version 2");
    expect(signButton()).toBeEnabled();
    fireEvent.click(signButton());
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: /Sign this agreement/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("region", { name: "The agreement" })).toBeInTheDocument();
    expect(api.recordReview).not.toHaveBeenCalled();
    expect(api.signAgreement).not.toHaveBeenCalled();
  });

  it("goes through read, name, code and sign, then waits for the other side", async () => {
    found(pendingAgreement());
    api.recordReview.mockResolvedValue(undefined);
    api.sendSigningCode.mockResolvedValue({ sentTo: "pr******@demo.pitchbridge.test", expiresInSeconds: 600, resendAfterSeconds: 60 });
    api.verifySigningCode.mockResolvedValue(undefined);
    api.signAgreement.mockResolvedValue("draft");
    renderPage();
    await heading();
    fireEvent.click(signButton());
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(within(dialog).getByLabelText(/I have read the whole of version 2/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(api.recordReview).toHaveBeenCalledWith(AGREEMENT_ID, 2));

    fireEvent.change(await within(dialog).findByLabelText("Your full legal name"), { target: { value: "Priya  Nair" } });
    fireEvent.click(within(dialog).getByLabelText(/I agree to sign it electronically/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Email me a code" }));
    await waitFor(() => expect(api.sendSigningCode).toHaveBeenCalledWith(AGREEMENT_ID, 2));

    expect(await within(dialog).findByTestId("sent-to")).toHaveTextContent("pr******@demo.pitchbridge.test");
    fireEvent.change(within(dialog).getByLabelText("Code from the email"), { target: { value: "482915" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Verify and sign version 2/ }));

    await waitFor(() => expect(api.verifySigningCode).toHaveBeenCalledWith(AGREEMENT_ID, 2, "482915"));
    await waitFor(() => expect(api.signAgreement).toHaveBeenCalledWith(AGREEMENT_ID, 2, "Priya Nair", true)); // the name is tidied
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Signed. Waiting for Tahrem to sign."));
    await waitFor(() => expect(api.fetchAgreement).toHaveBeenCalledTimes(2)); // shows the true state afterwards
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("tells both people it is fully signed when the second signature arrives", async () => {
    found(partiallySignedAgreement({ confirmations: [signature({ userId: FOUNDER_ID, party: "entrepreneur", version: 2 })] }));
    api.recordReview.mockResolvedValue(undefined);
    api.sendSigningCode.mockResolvedValue({ sentTo: "pr******@demo.pitchbridge.test", expiresInSeconds: 600, resendAfterSeconds: 60 });
    api.verifySigningCode.mockResolvedValue(undefined);
    api.signAgreement.mockResolvedValue("executed");
    renderPage();
    await heading();
    expect(screen.getByText("Partially signed")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent("Tahrem signed version 2. Read it, and sign if you agree.");

    fireEvent.click(signButton());
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByLabelText(/I have read the whole of version 2/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    fireEvent.change(await within(dialog).findByLabelText("Your full legal name"), { target: { value: "Priya Nair" } });
    fireEvent.click(within(dialog).getByLabelText(/I agree to sign it electronically/));
    fireEvent.click(within(dialog).getByRole("button", { name: "Email me a code" }));
    fireEvent.change(await within(dialog).findByLabelText("Code from the email"), { target: { value: "111222" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Verify and sign version 2/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Agreement fully signed. $40,000 now counts as raised."));
  });

  it("will not let anyone sign until the document is complete, and lists what is missing", async () => {
    found(pendingAgreement({ terms: { ...pendingAgreement().terms, governing_law: "", investor_responsibilities: "" } }));
    renderPage();
    await heading();
    expect(signButton()).toBeDisabled();
    expect(screen.getByText("Before you can sign:")).toBeInTheDocument();
    expect(screen.getByText("Say which law governs the agreement")).toBeInTheDocument();
    expect(screen.getByText("Describe the investor's responsibilities")).toBeInTheDocument();
  });

  it("shows that you have signed and are waiting for the other side, with no way to sign twice", async () => {
    found(partiallySignedAgreement());
    renderPage();
    await heading();
    expect(signButton()).toHaveTextContent("You signed version 2");
    expect(signButton()).toBeDisabled();
    expect(screen.getByText("Partially signed")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent("You signed version 2. Waiting for Tahrem to sign.");
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument(); // nothing is waiting on you
  });

  it("asks again when a change made your earlier signature stale", async () => {
    // Priya signed version 2, then the terms moved to version 3
    found(pendingAgreement({ version: 3, confirmations: [signature({ version: 2 })] }));
    renderPage();
    await heading();
    expect(signButton()).toHaveTextContent("Review and sign version 3");
    expect(signButton()).toBeEnabled();
    expect(screen.getByText("Pending signatures")).toBeInTheDocument();
  });

  it("will not let anyone sign once the time to sign has passed", async () => {
    found(pendingAgreement({ expiresAt: "2020-01-01T00:00:00Z" }));
    renderPage();
    await heading();
    expect(signButton()).toBeDisabled();
    expect(screen.getByTestId("overdue")).toHaveTextContent(/closed as expired/);
    expect(screen.queryByTestId("sign-by")).not.toBeInTheDocument();
  });

  it("will not let anyone sign an agreement on the old template, and says how to move it on", async () => {
    found(draftAgreement({ expiresAt: "2026-12-08T16:30:00Z" }));
    renderPage();
    await heading();
    expect(signButton()).toBeDisabled();
    expect(screen.getByTestId("next-step")).toHaveTextContent(/older template.*Save its terms once/);
    expect(screen.getByRole("button", { name: "Edit terms and update" })).toBeEnabled();
  });
});

describe("agreement page: rejecting", () => {
  it("rejects only after the person confirms, with the reason they give", async () => {
    found(pendingAgreement());
    api.rejectAgreement.mockResolvedValue(undefined);
    renderPage();
    await heading();

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Nobody will be able to sign it, the money will not count as raised/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep the agreement" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.rejectAgreement).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const again = await screen.findByRole("dialog");
    fireEvent.change(within(again).getByLabelText(/Why\?/), { target: { value: "The equity is too low" } });
    fireEvent.click(within(again).getByRole("button", { name: "Reject agreement" }));
    await waitFor(() => expect(api.rejectAgreement).toHaveBeenCalledWith(AGREEMENT_ID, "The equity is too low"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Agreement rejected"));
    await waitFor(() => expect(api.fetchAgreement).toHaveBeenCalledTimes(2));
  });

  it("shows the reason when rejecting is refused", async () => {
    found(pendingAgreement());
    api.rejectAgreement.mockRejectedValue(new Error("Only an agreement that is waiting for signatures can be rejected"));
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Reject agreement" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only an agreement that is waiting for signatures can be rejected"));
  });

  it("shows a rejected agreement as rejected, with who and why, and offers nothing to change", async () => {
    found(makeAgreement({ templateVersion: "agreement-template-v2", status: "rejected", executedAt: null, rejectedAt: "2026-10-27T00:00:00Z", rejectedBy: FOUNDER_ID, rejectionReason: "Equity too low", confirmations: [] }));
    renderPage();
    await heading();
    expect(screen.getByText("Rejected")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent('Tahrem rejected this agreement: "Equity too low". The money does not count.');
    expect(screen.queryByRole("button", { name: /Review and sign|You signed/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit terms/ })).not.toBeInTheDocument();
  });

  it("shows an expired agreement as expired, and offers nothing to change", async () => {
    found(makeAgreement({ templateVersion: "agreement-template-v2", status: "expired", executedAt: null, expiredAt: "2026-12-09T00:00:00Z", confirmations: [] }));
    renderPage();
    await heading();
    expect(screen.getByText("Expired")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent("This agreement expired before both parties signed, so the money does not count.");
    expect(screen.queryByRole("button", { name: /Review and sign|Reject|Edit terms/ })).not.toBeInTheDocument();
  });
});

describe("agreement page: editing the terms", () => {
  it("opens the editor with a warning, and saves a new version", async () => {
    found(pendingAgreement());
    api.saveTerms.mockResolvedValue(3);
    renderPage();
    await heading();

    fireEvent.click(screen.getByRole("button", { name: /Edit terms/ }));
    expect(await screen.findByText("Saving a change makes version 3. Tahrem will be told.")).toBeInTheDocument();
    expect(screen.queryByText("1. Parties and project")).not.toBeInTheDocument(); // the editor replaces the preview

    fireEvent.change(screen.getByLabelText("Governing law"), { target: { value: "Laws of England" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a new version" }));

    await waitFor(() => expect(api.saveTerms).toHaveBeenCalledTimes(1));
    expect(api.saveTerms.mock.calls[0][0]).toBe(AGREEMENT_ID);
    expect(api.saveTerms.mock.calls[0][1]).toMatchObject({ type: "equity", governingLaw: "Laws of England", equityPercent: "9" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved as version 3"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save as a new version" })).not.toBeInTheDocument());
    await waitFor(() => expect(api.fetchAgreement).toHaveBeenCalledTimes(2));
  });

  it("warns that a change makes everyone read and sign again when someone already has", async () => {
    found(pendingAgreement({ confirmations: [signature({ userId: FOUNDER_ID, party: "entrepreneur", version: 2 })] }));
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Edit terms/ }));
    expect(await screen.findByText("Tahrem has signed version 2. Saving a change makes version 3, and everyone will need to read and sign again.")).toBeInTheDocument();
  });

  it("names both people when both have signed (which cannot happen to a draft, but the wording must hold)", async () => {
    found(pendingAgreement({ confirmations: [signature({ version: 2 }), signature({ id: "c2", userId: FOUNDER_ID, party: "entrepreneur", version: 2 })] }));
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Edit terms/ }));
    expect(await screen.findByText(/Both of you have signed version 2/)).toBeInTheDocument();
  });

  it("says when nothing actually changed", async () => {
    found(pendingAgreement());
    api.saveTerms.mockResolvedValue(2);
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Edit terms/ }));
    fireEvent.change(await screen.findByLabelText("Governing law"), { target: { value: "Laws of England" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a new version" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Nothing changed"));
  });

  it("keeps the editor open and shows the reason when saving fails", async () => {
    found(pendingAgreement());
    api.saveTerms.mockRejectedValue(new Error("This agreement can no longer be changed"));
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Edit terms/ }));
    fireEvent.change(await screen.findByLabelText("Governing law"), { target: { value: "Laws of England" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as a new version" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This agreement can no longer be changed"));
    expect(screen.getByRole("button", { name: "Save as a new version" })).toBeInTheDocument();
  });

  it("leaves the editor without saving when cancelled", async () => {
    found(pendingAgreement());
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Edit terms/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByText("1. Parties and project")).toBeInTheDocument();
    expect(api.saveTerms).not.toHaveBeenCalled();
  });
});

describe("agreement page: cancelling", () => {
  it("cancels only after the person confirms, and explains the effect", async () => {
    found(pendingAgreement());
    api.cancelAgreement.mockResolvedValue(undefined);
    renderPage();
    await heading();

    fireEvent.click(screen.getByRole("button", { name: /Cancel agreement/ }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/The proposal will be marked withdrawn and the money will not count as raised/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Keep the agreement" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(api.cancelAgreement).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Cancel agreement/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel agreement" }));
    await waitFor(() => expect(api.cancelAgreement).toHaveBeenCalledWith(AGREEMENT_ID));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Agreement cancelled"));
  });

  it("shows the reason when cancelling is refused", async () => {
    found(pendingAgreement());
    api.cancelAgreement.mockRejectedValue(new Error("Only a draft agreement can be cancelled"));
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Cancel agreement/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel agreement" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only a draft agreement can be cancelled"));
  });
});

describe("agreement page: fully signed and cancelled", () => {
  it("offers nothing to change once it is fully signed", async () => {
    found(fullySignedAgreement({ finalPdf: { path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), createdAt: "2026-10-26T10:01:00Z" } }));
    renderPage();
    await heading();
    expect(screen.getByText("Fully signed")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent(/^Fully signed on Oct 26, 2026 at .*\. \$40,000 counts as raised\.$/);
    expect(screen.queryByRole("button", { name: /Review and sign|You signed/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit terms/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cancel agreement/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    expect(screen.getByText("1. Parties and project")).toBeInTheDocument(); // the document is still there to read
  });

  it("offers the stored signed PDF instead of building one in the browser", async () => {
    found(fullySignedAgreement({ finalPdf: { path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), createdAt: "2026-10-26T10:01:00Z" } }));
    renderPage();
    await heading();
    const card = screen.getByTestId("signed-pdf");
    expect(within(card).getByText("Signed agreement (PDF)")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /Download signed PDF/ })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Download PDF/ })).not.toBeInTheDocument();
    expect(api.ensureSignedPdf).not.toHaveBeenCalled();
  });

  it("asks the server to make the signed PDF when there is none yet, and then shows it", async () => {
    found(fullySignedAgreement());
    renderPage();
    await heading();
    await waitFor(() => expect(api.ensureSignedPdf).toHaveBeenCalledWith(AGREEMENT_ID));
    expect(api.ensureSignedPdf).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(api.fetchAgreement).toHaveBeenCalledTimes(2)); // reloads to pick up the stored file
  });

  it("offers nothing to change once it is cancelled", async () => {
    found(makeAgreement({ status: "cancelled", executedAt: null, cancelledAt: "2026-10-27T00:00:00Z" }));
    renderPage();
    await heading();
    expect(screen.getByText("Cancelled")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent("This agreement was cancelled, so the money does not count.");
    expect(screen.queryByRole("button", { name: /Edit terms/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Review and sign/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("signed-pdf")).not.toBeInTheDocument();
  });
});

describe("agreement page: the draft PDF", () => {
  it("builds the PDF from this agreement and downloads it under a clear name", async () => {
    const draft = pendingAgreement();
    found(draft);
    api.buildAgreementPdf.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    const downloads: [string, string][] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { downloads.push([this.download, this.href]); });

    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Download PDF/ }));

    await waitFor(() => expect(downloads).toEqual([["investment-agreement-skillswap-v2-draft.pdf", "blob:agreement"]]));
    expect(api.buildAgreementPdf).toHaveBeenCalledWith(draft);
    expect((URL.createObjectURL as any).mock.calls[0][0]).toBeInstanceOf(Blob);
    expect((URL.createObjectURL as any).mock.calls[0][0].type).toBe("application/pdf");
  });

  it("says so when the PDF cannot be made, and lets the person try again", async () => {
    found(pendingAgreement());
    api.buildAgreementPdf.mockRejectedValue(new Error("boom"));
    renderPage();
    await heading();
    fireEvent.click(screen.getByRole("button", { name: /Download PDF/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The PDF could not be created. Please try again."));
    await waitFor(() => expect(screen.getByRole("button", { name: /Download PDF/ })).toBeEnabled());
  });
});

describe("agreement page: signatures and history", () => {
  it("shows who signed which version, with the full record of each electronic signature", async () => {
    found(fullySignedAgreement({
      version: 3,
      confirmations: [
        signature({ id: "old", version: 2, confirmedAt: "2026-10-24T10:00:00Z", ip: "203.0.113.7" }),
        signature({ id: "f3", userId: FOUNDER_ID, party: "entrepreneur", version: 3, name: "Tahrem Khan", signatureName: "Tahrem Ahmed Khan", email: "tahrem014@gmail.com" }),
        signature({ id: "i3", version: 3 }),
      ],
    }));
    renderPage();
    await heading();
    openTab(/Signatures/);

    expect(await screen.findAllByText(/Signed version 3/)).toHaveLength(2);
    expect(screen.getByText("Record of every signature")).toBeInTheDocument();
    const records = screen.getAllByTestId("signature-record").map(r => r.textContent ?? "");
    expect(records).toHaveLength(3);
    expect(records.some(r => /Tahrem Ahmed Khan \(tahrem014@gmail\.com\) signed version 3/.test(r))).toBe(true);
    expect(records.some(r => /Email verified by one-time code on/.test(r) && /Agreed to sign electronically\./.test(r) && /Read the agreement on/.test(r))).toBe(true);
    expect(screen.getByText(/\(an earlier version, no longer counts\)/)).toBeInTheDocument();
    expect(screen.getByText(/from 203\.0\.113\.7/)).toBeInTheDocument();
  });

  it("shows an old one-click confirmation as exactly that", async () => {
    found(makeAgreement());
    renderPage();
    await heading();
    openTab(/Signatures/);
    expect(await screen.findAllByText(/Confirmed version 3/)).toHaveLength(2);
    expect(screen.getAllByText(/One-click confirmation, from before electronic signing/)).toHaveLength(2);
    expect(screen.getAllByText(/Priya Nair <priya\.nair@demo\.pitchbridge\.test>/).length).toBeGreaterThanOrEqual(1);
  });

  it("says who has not signed yet", async () => {
    found(partiallySignedAgreement({ founder: { ...makeAgreement().founder, email: null } }));
    renderPage();
    await heading();
    openTab(/Signatures/);
    expect(await screen.findByText("Has not signed version 2")).toBeInTheDocument();
    expect(screen.getByText("Email appears after they sign")).toBeInTheDocument();
  });

  it("lists what happened, newest first, saying 'You' for your own actions", async () => {
    found(pendingAgreement(), [
      event({ id: "e1", event: "created", version: 1, actorId: FOUNDER_ID, createdAt: "2026-10-20T10:00:00Z" }),
      event({ id: "e2", event: "terms_updated", version: 2, actorId: INVESTOR_ID, details: { changed: ["governing_law"] }, createdAt: "2026-10-21T10:00:00Z" }),
      event({ id: "e3", event: "reviewed", version: 2, actorId: FOUNDER_ID, createdAt: "2026-10-22T09:00:00Z" }),
      event({ id: "e4", event: "signed", version: 2, actorId: FOUNDER_ID, createdAt: "2026-10-22T10:00:00Z" }),
    ]);
    renderPage();
    await heading();
    openTab(/History/);

    const lines = await screen.findAllByText(/accepted the proposal|changed the terms|signed version|reviewed version/);
    expect(lines.map(l => l.textContent)).toEqual([
      "Tahrem Khan signed version 2 electronically",
      "Tahrem Khan reviewed version 2",
      "You changed the terms (now version 2): Governing law",
      "Tahrem Khan accepted the proposal, which started this agreement",
    ]);
  });

  it("says so when nothing has happened", async () => {
    found(pendingAgreement(), []);
    renderPage();
    await heading();
    openTab(/History/);
    expect(await screen.findByText("Nothing has happened yet.")).toBeInTheDocument();
  });
});

describe("agreement page: as the founder", () => {
  it("sees the investor as the other party", async () => {
    auth.user.id = FOUNDER_ID;
    found(partiallySignedAgreement());
    renderPage();
    await heading();
    expect(screen.getByText("You are the founder; they are the investor")).toBeInTheDocument();
    expect(screen.getByTestId("next-step")).toHaveTextContent("Priya signed version 2. Read it, and sign if you agree.");
    expect(signButton()).toHaveTextContent("Review and sign version 2");
    expect(screen.getByRole("link", { name: /Message Priya/ })).toHaveAttribute("href", `/app/messages?with=${INVESTOR_ID}`);
  });

  it("can still reject while the investor has signed and it is the founder's turn", async () => {
    auth.user.id = FOUNDER_ID;
    found(partiallySignedAgreement());
    renderPage();
    await heading();
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled();
  });
});

// Anything the old confirm tests covered that still matters: a one-click confirmation on an old agreement still counts as "signed" in the list.
describe("agreement page: old confirmations", () => {
  it("treats an old-template draft's one-click confirmation as that person's turn done", async () => {
    found(draftAgreement({ confirmations: [confirmation({ version: 2 })], expiresAt: "2026-12-08T16:30:00Z" }));
    renderPage();
    await heading();
    expect(screen.getByText("Partially signed")).toBeInTheDocument();
  });
});
