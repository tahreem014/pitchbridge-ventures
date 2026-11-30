import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SignedPdfCard } from "@/components/agreements/SignedPdfCard";
import type { FinalPdf } from "@/lib/agreements";
import { AGREEMENT_ID, fullySignedAgreement, makeAgreement, pendingAgreement } from "./agreementFixtures";

const api = vi.hoisted(() => ({ ensureSignedPdf: vi.fn(), downloadSignedPdf: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/agreements", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/agreements")>()), ...api }));
vi.mock("sonner", () => ({ toast }));

const FILE: FinalPdf = { path: `${AGREEMENT_ID}/signed-v3.pdf`, sha256: "ab".repeat(32), createdAt: "2026-10-26T10:01:00Z" };
const withFile = () => fullySignedAgreement({ finalPdf: FILE });

beforeEach(() => {
  Object.values(api).forEach(fn => fn.mockReset());
  toast.success.mockReset(); toast.error.mockReset();
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:signed"), revokeObjectURL: vi.fn() });
});

describe("signed PDF card", () => {
  it("shows nothing until both parties have signed", () => {
    const { container } = render(<SignedPdfCard agreement={pendingAgreement()} onMade={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    expect(api.ensureSignedPdf).not.toHaveBeenCalled();
  });

  it("shows the stored file, when it was made and its fingerprint, and says who can open it", () => {
    render(<SignedPdfCard agreement={withFile()} onMade={() => {}} />);
    expect(screen.getByText("Signed agreement (PDF)")).toBeInTheDocument();
    expect(screen.getByText(/Stored securely .*fingerprint abababab/)).toBeInTheDocument();
    expect(screen.getByText(/Only the two parties can open it/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Download signed PDF/ })).toBeEnabled();
    expect(api.ensureSignedPdf).not.toHaveBeenCalled();
  });

  it("downloads the stored file under a clear name, after checking its fingerprint", async () => {
    api.downloadSignedPdf.mockResolvedValue({ blob: new Blob(["%PDF"], { type: "application/pdf" }), intact: true });
    const downloads: [string, string][] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { downloads.push([this.download, this.href]); });
    render(<SignedPdfCard agreement={withFile()} onMade={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Download signed PDF/ }));
    await waitFor(() => expect(downloads).toEqual([["investment-agreement-skillswap-v3.pdf", "blob:signed"]]));
    expect(api.downloadSignedPdf).toHaveBeenCalledWith(FILE);
    expect(await screen.findByText(/Checked: this file matches the fingerprint recorded when it was signed/)).toBeInTheDocument();
  });

  it("shows the stored file in the page", async () => {
    api.downloadSignedPdf.mockResolvedValue({ blob: new Blob(["%PDF"], { type: "application/pdf" }), intact: true });
    render(<SignedPdfCard agreement={withFile()} onMade={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /View/ }));
    const frame = await screen.findByTitle("Signed agreement PDF");
    expect(frame).toHaveAttribute("src", "blob:signed");
  });

  it("refuses to open a file that does not match its recorded fingerprint, and says so", async () => {
    api.downloadSignedPdf.mockResolvedValue({ blob: new Blob(["changed"]), intact: false });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<SignedPdfCard agreement={withFile()} onMade={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Download signed PDF/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/does not match the fingerprint recorded when it was signed/)));
    expect(click).not.toHaveBeenCalled();
    expect(screen.getByText("This file does not match its recorded fingerprint.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /View/ }));
    await waitFor(() => expect(api.downloadSignedPdf).toHaveBeenCalledTimes(2));
    expect(screen.queryByTitle("Signed agreement PDF")).not.toBeInTheDocument();
  });

  it("shows the reason when the file cannot be opened", async () => {
    api.downloadSignedPdf.mockRejectedValue(new Error("The signed PDF could not be opened. Please try again."));
    render(<SignedPdfCard agreement={withFile()} onMade={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Download signed PDF/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The signed PDF could not be opened. Please try again."));
    await waitFor(() => expect(screen.getByRole("button", { name: /Download signed PDF/ })).toBeEnabled());
  });

  it("asks the server to make the PDF, once, when a fully signed agreement has none, and tells the page", async () => {
    let finish: (f: FinalPdf) => void = () => {};
    api.ensureSignedPdf.mockReturnValue(new Promise<FinalPdf>(resolve => { finish = resolve; }));
    const onMade = vi.fn();
    const { rerender } = render(<SignedPdfCard agreement={fullySignedAgreement()} onMade={onMade} />);
    expect(await screen.findByText("Preparing the signed PDF…")).toBeInTheDocument();
    expect(api.ensureSignedPdf).toHaveBeenCalledWith(AGREEMENT_ID);

    rerender(<SignedPdfCard agreement={fullySignedAgreement({ updatedAt: "2026-10-27T00:00:00Z" })} onMade={onMade} />);   // a re-render must not ask again
    finish(FILE);
    await waitFor(() => expect(onMade).toHaveBeenCalledTimes(1));
    expect(api.ensureSignedPdf).toHaveBeenCalledTimes(1);
  });

  it("also makes the signed PDF for an agreement signed before electronic signing existed", async () => {
    api.ensureSignedPdf.mockResolvedValue(FILE);
    render(<SignedPdfCard agreement={makeAgreement()} onMade={() => {}} />);
    await waitFor(() => expect(api.ensureSignedPdf).toHaveBeenCalledWith(AGREEMENT_ID));
  });

  it("shows why it failed and lets the person try again", async () => {
    api.ensureSignedPdf.mockRejectedValueOnce(new Error("The signed PDF could not be saved. Please try again."));
    api.ensureSignedPdf.mockResolvedValueOnce(FILE);
    const onMade = vi.fn();
    render(<SignedPdfCard agreement={fullySignedAgreement()} onMade={onMade} />);
    expect(await screen.findByText("The signed PDF could not be saved. Please try again.")).toBeInTheDocument();
    expect(onMade).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(onMade).toHaveBeenCalledTimes(1));
    expect(api.ensureSignedPdf).toHaveBeenCalledTimes(2);
  });
});
