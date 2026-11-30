import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DocumentViewerDialog, PitchDocuments, PublicMaterials } from "@/components/pitch/PitchDocuments";

const lib = vi.hoisted(() => ({ fetchStampedCopy: vi.fn(), listPublicMaterials: vi.fn(), signedUrls: vi.fn(), downloadLink: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/pitchDocuments", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/pitchDocuments")>()), ...lib }));

const deck = {
  id: "d1", title: "Pitch deck", mimeType: "application/pdf", sizeBytes: 250 * 1024, createdAt: "2026-10-20T10:00:00Z",
  kind: "document" as const, category: "pitch_deck", access: "confidential" as const,
};
const logo = {
  id: "d2", title: "Logo", mimeType: "image/png", sizeBytes: 2 * 1024 * 1024, createdAt: "2026-10-21T10:00:00Z",
  kind: "image" as const, category: "design", access: "confidential" as const,
};

const createObjectURL = vi.fn();
const revokeObjectURL = vi.fn();

beforeEach(() => {
  Object.values(lib).forEach(fn => fn.mockReset());
  createObjectURL.mockReset().mockReturnValue("blob:confidential-1");
  revokeObjectURL.mockReset();
  // jsdom has no object URLs
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

describe("document list", () => {
  it("renders nothing when there are no documents", () => {
    const { container } = render(<PitchDocuments documents={[]} onView={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists each document with its kind and size, and opens the one chosen", () => {
    const onView = vi.fn();
    render(<PitchDocuments documents={[deck, logo]} onView={onView} note="Each copy is stamped with your name." />);
    expect(screen.getByRole("heading", { name: "Confidential materials" })).toBeInTheDocument();
    expect(screen.getByText("Each copy is stamped with your name.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Documents" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Images" })).toBeInTheDocument();
    expect(screen.getByText("Pitch deck · PDF · 250 KB")).toBeInTheDocument();
    expect(screen.getByText("Design · PNG image · 2 MB")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View Logo" }));
    expect(onView).toHaveBeenCalledWith(logo);
  });
});

describe("document viewer", () => {
  it("shows that a copy is being prepared, then the stamped copy with a download link", async () => {
    const blob = new Blob(["%PDF-stamped"], { type: "application/pdf" });
    lib.fetchStampedCopy.mockResolvedValue(blob);
    render(<DocumentViewerDialog doc={deck} onClose={() => {}} />);

    expect(screen.getByRole("heading", { name: "Pitch deck" })).toBeInTheDocument();
    expect(screen.getByText(/name and email stamped on every page/)).toBeInTheDocument();
    expect(screen.getByText("Preparing your copy...")).toBeInTheDocument();

    const frame = await screen.findByTitle("Pitch deck (confidential copy)");
    expect(frame).toHaveAttribute("src", "blob:confidential-1");
    expect(lib.fetchStampedCopy).toHaveBeenCalledWith("d1");
    expect(createObjectURL).toHaveBeenCalledWith(blob);

    const download = screen.getByRole("link", { name: /Download this copy/ });
    expect(download).toHaveAttribute("href", "blob:confidential-1");
    expect(download).toHaveAttribute("download", "pitch-deck-confidential.pdf");
    expect(screen.getByText(/traced back to you/)).toBeInTheDocument();
  });

  it("shows the server's reason and lets the reader try again", async () => {
    lib.fetchStampedCopy.mockRejectedValueOnce(new Error("You do not have access to this document"));
    lib.fetchStampedCopy.mockResolvedValueOnce(new Blob(["%PDF"], { type: "application/pdf" }));
    render(<DocumentViewerDialog doc={deck} onClose={() => {}} />);

    expect(await screen.findByText("You do not have access to this document")).toBeInTheDocument();
    expect(screen.queryByTitle("Pitch deck (confidential copy)")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTitle("Pitch deck (confidential copy)")).toBeInTheDocument();
    expect(lib.fetchStampedCopy).toHaveBeenCalledTimes(2);
  });

  it("releases the copy from memory when it is closed", async () => {
    lib.fetchStampedCopy.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
    const { rerender } = render(<DocumentViewerDialog doc={deck} onClose={() => {}} />);
    await screen.findByTitle("Pitch deck (confidential copy)");
    expect(revokeObjectURL).not.toHaveBeenCalled();

    rerender(<DocumentViewerDialog doc={null} onClose={() => {}} />);
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:confidential-1"));
  });

  it("does not request anything while no document is selected", () => {
    render(<DocumentViewerDialog doc={null} onClose={() => {}} />);
    expect(lib.fetchStampedCopy).not.toHaveBeenCalled();
  });

  it("asks for a fresh copy when a different document is opened", async () => {
    lib.fetchStampedCopy.mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
    createObjectURL.mockReturnValueOnce("blob:one").mockReturnValueOnce("blob:two");
    const { rerender } = render(<DocumentViewerDialog doc={deck} onClose={() => {}} />);
    await screen.findByTitle("Pitch deck (confidential copy)");
    rerender(<DocumentViewerDialog doc={logo} onClose={() => {}} />);
    expect(await screen.findByTitle("Logo (confidential copy)")).toHaveAttribute("src", "blob:two");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:one");
    expect(lib.fetchStampedCopy).toHaveBeenLastCalledWith("d2");
  });
});

describe("public pitch materials", () => {
  const IDEA = "a0000000-0000-4000-8000-000000000012";
  const pub = (over: Record<string, unknown>) => ({
    id: "p1", title: "Shop front", filePath: `${IDEA}/a.jpg`, mimeType: "image/jpeg", sizeBytes: 1024, createdAt: "2026-10-20T10:00:00Z",
    kind: "image", category: "photo", access: "public", ...over,
  });
  const photo1 = pub({ id: "p1", title: "Shop front" });
  const photo2 = pub({ id: "p2", title: "Prototype board", category: "prototype", filePath: `${IDEA}/b.png`, mimeType: "image/png" });
  const video = pub({ id: "v1", title: "Product demo", kind: "video", category: "product_demo", mimeType: "video/mp4", filePath: `${IDEA}/v.mp4`, sizeBytes: 5 * 1024 * 1024 });
  const onePager = pub({ id: "d1", title: "One pager", kind: "document", category: "business_plan", mimeType: "application/pdf", filePath: `${IDEA}/o.pdf` });

  it("shows nothing when the founder has made nothing public", async () => {
    lib.listPublicMaterials.mockResolvedValue([]);
    const { container } = render(<PublicMaterials ideaId={IDEA} />);
    await waitFor(() => expect(lib.listPublicMaterials).toHaveBeenCalledWith(IDEA));
    expect(container).toBeEmptyDOMElement();
    expect(lib.signedUrls).not.toHaveBeenCalled();
  });

  it("shows a gallery, video players and documents through signed links", async () => {
    lib.listPublicMaterials.mockResolvedValue([photo1, photo2, video, onePager]);
    lib.signedUrls.mockResolvedValue({ p1: "https://s/p1", p2: "https://s/p2", v1: "https://s/v1", d1: "https://s/d1" });
    render(<PublicMaterials ideaId={IDEA} />);

    expect(await screen.findByRole("heading", { name: "Pitch materials" })).toBeInTheDocument();
    expect(await screen.findByAltText("Shop front")).toHaveAttribute("src", "https://s/p1");
    expect(screen.getByLabelText("Product demo")).toHaveAttribute("src", "https://s/v1");
    expect(screen.getByText("Business plan · PDF · 1 KB")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open Shop front" }));
    expect(await screen.findByText("1 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next image" }));
    expect(await screen.findByText("2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Prototype board" })).toBeInTheDocument();
  });

  it("previews a public PDF and downloads the original", async () => {
    lib.listPublicMaterials.mockResolvedValue([onePager]);
    lib.signedUrls.mockResolvedValue({ d1: "https://s/d1" });
    lib.downloadLink.mockResolvedValue("https://s/d1?download=one-pager.pdf");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<PublicMaterials ideaId={IDEA} />);

    fireEvent.click(await screen.findByRole("button", { name: "Download One pager" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(lib.downloadLink).toHaveBeenCalledWith(onePager);

    fireEvent.click(screen.getByRole("button", { name: "Preview One pager" }));
    expect(await screen.findByTitle("One pager (preview)")).toHaveAttribute("src", "https://s/d1");
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
    click.mockRestore();
  });

  it("stays out of the way if the list cannot be loaded", async () => {
    lib.listPublicMaterials.mockRejectedValue(new Error("network down"));
    const { container } = render(<PublicMaterials ideaId={IDEA} />);
    await waitFor(() => expect(lib.listPublicMaterials).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
