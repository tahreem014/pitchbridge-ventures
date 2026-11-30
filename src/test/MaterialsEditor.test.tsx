import { createRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MaterialsEditor, MaterialsEditorHandle } from "@/components/pitch/MaterialsEditor";
import type { OwnDocument } from "@/lib/pitchDocuments";

const IDEA = "a0000000-0000-4000-8000-000000000012";
const ME = "11111111-1111-4111-8111-111111111111";
const MB = 1024 * 1024;

const lib = vi.hoisted(() => ({
  listOwnDocuments: vi.fn(), uploadMaterial: vi.fn(), removeDocument: vi.fn(), replaceMaterialFile: vi.fn(), updateMaterial: vi.fn(), signedUrls: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/pitchDocuments", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/pitchDocuments")>()), ...lib }));
vi.mock("sonner", () => ({ toast }));

const doc = (over: Partial<OwnDocument> = {}): OwnDocument => ({
  id: "d1", title: "Pitch deck", filePath: `${IDEA}/x-deck.pdf`, mimeType: "application/pdf", sizeBytes: 250 * 1024, createdAt: "2026-10-20T10:00:00Z",
  kind: "document", category: "pitch_deck", access: "confidential", ...over,
});
const pdf = (name = "Business_Plan-2026.pdf") => new File(["%PDF-1.4"], name, { type: "application/pdf" });
const mp4 = (name = "demo.mp4", size = 10) => {
  const file = new File(["x"], name, { type: "video/mp4" });
  Object.defineProperty(file, "size", { value: size });
  return file;
};

const renderEditor = (props: { ideaId?: string | null; onBusyChange?: (b: boolean) => void } = {}) => {
  const ref = createRef<MaterialsEditorHandle>();
  render(<MaterialsEditor ref={ref} ideaId={props.ideaId === undefined ? IDEA : props.ideaId} userId={ME} onBusyChange={props.onBusyChange} />);
  return ref;
};
const choose = (label: string, ...files: File[]) => fireEvent.change(screen.getByLabelText(label), { target: { files } });
const openTab = (name: RegExp) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0, ctrlKey: false });

beforeEach(() => {
  Object.values(lib).forEach(fn => fn.mockReset());
  toast.success.mockReset(); toast.error.mockReset();
  lib.listOwnDocuments.mockResolvedValue([]);
  lib.signedUrls.mockResolvedValue({});
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }); // jsdom has no object URLs
});

describe("supporting materials editor", () => {
  it("explains confidential and public, with a tab per kind showing the limits", async () => {
    renderEditor();
    expect(await screen.findByText(/They never receive your original/)).toBeInTheDocument();
    expect(screen.getByText(/anyone who can see this pitch can view and download the file/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Documents 0\/10/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Images 0\/12/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Videos 0\/3/ })).toBeInTheDocument();
    expect(screen.getByText(/PDF · up to 10 MB each · at most 10/)).toBeInTheDocument();
    expect(screen.getByText(/Export PowerPoint, Word or Excel files to PDF first/)).toBeInTheDocument();
  });

  it("lists what was uploaded with category, type, size, date and who can see it", async () => {
    lib.listOwnDocuments.mockResolvedValue([doc(), doc({ id: "d2", title: "One pager", access: "public", category: "business_plan" })]);
    renderEditor();
    expect(await screen.findByText("Pitch deck")).toBeInTheDocument();
    expect(screen.getByText(/Pitch deck · PDF · 250 KB · added Oct 20, 2026/)).toBeInTheDocument();
    const onePager = screen.getByText("One pager").closest("li")!;
    expect(within(onePager).getByText("Public")).toBeInTheDocument();
    expect(within(screen.getByText("Pitch deck").closest("li")!).getByText("Confidential")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Documents 2\/10/ })).toBeInTheDocument();
  });

  it("on a new pitch, keeps chosen files until the pitch is saved, then uploads them with the chosen settings", async () => {
    const ref = renderEditor({ ideaId: null });
    choose("Add documents", pdf());
    expect(screen.getByLabelText("Title for Business_Plan-2026.pdf")).toHaveValue("Business Plan 2026");
    expect(screen.getByText("These files are uploaded when you publish the pitch.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Upload 1 file/ })).not.toBeInTheDocument();
    expect(lib.listOwnDocuments).not.toHaveBeenCalled();

    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Who can see Business_Plan-2026.pdf" })).getByRole("radio", { name: /Public/ }));
    expect(ref.current!.queuedCount()).toBe(1);

    lib.uploadMaterial.mockImplementation(async (input: { onProgress: (f: number) => void }) => {
      input.onProgress(0.5);
      return doc({ id: "new", title: "Business Plan 2026", access: "public" });
    });
    let result: { uploaded: number; failed: number } | undefined;
    await act(async () => { result = await ref.current!.uploadQueued(IDEA); });
    expect(result).toEqual({ uploaded: 1, failed: 0 });
    expect(lib.uploadMaterial).toHaveBeenCalledWith(expect.objectContaining({
      ideaId: IDEA, userId: ME, kind: "document", title: "Business Plan 2026", category: "pitch_deck", access: "public",
    }));
    expect(screen.getByText("Business Plan 2026")).toBeInTheDocument();
    expect(ref.current!.queuedCount()).toBe(0);
  });

  it("refuses files of the wrong kind before anything is sent, and asks for a PDF export of slides", async () => {
    renderEditor();
    await screen.findByText("No documents yet.");
    choose("Add documents", new File(["x"], "Deck.pptx", { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Deck.pptx: Documents must be PDFs. Export your presentation/));
    expect(screen.queryByLabelText(/Title for/)).not.toBeInTheDocument();
  });

  it("shows upload progress, then the finished file", async () => {
    const busy = vi.fn();
    renderEditor({ onBusyChange: busy });
    await screen.findByText("No documents yet.");
    choose("Add documents", pdf());
    let finish: (d: OwnDocument) => void = () => {};
    lib.uploadMaterial.mockImplementation((input: { onProgress: (f: number) => void }) => new Promise<OwnDocument>(resolve => {
      input.onProgress(0.42);
      finish = resolve;
    }));
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 file" }));
    expect(await screen.findByText("42%")).toBeInTheDocument();
    expect(screen.getByLabelText("Uploading Business_Plan-2026.pdf")).toBeInTheDocument();
    expect(busy).toHaveBeenLastCalledWith(true);

    await act(async () => finish(doc({ id: "new", title: "Business Plan 2026" })));
    expect(await screen.findByText("Business Plan 2026")).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("File uploaded");
    expect(busy).toHaveBeenLastCalledWith(false);
  });

  it("keeps a failed file in the list with the reason, so it can be tried again", async () => {
    renderEditor();
    await screen.findByText("No documents yet.");
    choose("Add documents", pdf());
    lib.uploadMaterial.mockRejectedValueOnce(new Error("A pitch can hold at most 250 MB of supporting materials. Remove something first."));
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 file" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at most 250 MB/);
    expect(screen.getByLabelText("Title for Business_Plan-2026.pdf")).toBeInTheDocument();

    lib.uploadMaterial.mockResolvedValueOnce(doc({ id: "new", title: "Business Plan 2026" }));
    fireEvent.click(screen.getByRole("button", { name: "Upload 1 file" }));
    expect(await screen.findByText("Business Plan 2026")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("puts videos on their own tab and stops at the limit of 3", async () => {
    lib.listOwnDocuments.mockResolvedValue([1, 2].map(i => doc({ id: `v${i}`, title: `Video ${i}`, kind: "video", mimeType: "video/mp4", category: "product_demo" })));
    renderEditor();
    await screen.findByRole("tab", { name: /Videos 2\/3/ });
    openTab(/Videos/);
    expect(await screen.findByText("Video 1")).toBeInTheDocument();
    expect(screen.getByText(/MP4, WebM or MOV · up to 50 MB each · at most 3/)).toBeInTheDocument();

    choose("Add videos", mp4("a.mp4"), mp4("b.mp4"));
    expect(toast.error).toHaveBeenCalledWith("b.mp4: A pitch can have at most 3 videos.");
    expect(screen.getByLabelText("Title for a.mp4")).toBeInTheDocument();
    expect(screen.getByText("You have reached the limit of 3 videos")).toBeInTheDocument();
    expect(screen.getByLabelText("Add videos")).toBeDisabled();
    expect(screen.queryByLabelText("Title for b.mp4")).not.toBeInTheDocument();
  });

  it("refuses a video over 50 MB", async () => {
    renderEditor();
    await screen.findByText("No documents yet.");
    openTab(/Videos/);
    choose("Add videos", mp4("long.mp4", 60 * MB));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/long.mp4: This file is 60 MB. Videos can be at most 50 MB each/));
  });

  it("edits the title, category and access level, warning before a file is made public", async () => {
    lib.listOwnDocuments.mockResolvedValue([doc()]);
    lib.updateMaterial.mockResolvedValue(doc({ title: "Investor deck", access: "public" }));
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Edit Pitch deck" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Investor deck" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: /Public/ }));
    expect(within(dialog).getByText(/will be able to view and download the original file/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(lib.updateMaterial).toHaveBeenCalledWith("d1", { title: "Investor deck", category: "pitch_deck", access: "public" }));
    expect(await screen.findByText("Investor deck")).toBeInTheDocument();
  });

  it("replaces a file in place", async () => {
    lib.listOwnDocuments.mockResolvedValue([doc()]);
    lib.replaceMaterialFile.mockResolvedValue(doc({ sizeBytes: 512 * 1024 }));
    renderEditor();
    await screen.findByText("Pitch deck");
    const file = pdf("deck-v2.pdf");
    choose("New file for Pitch deck", file);
    await waitFor(() => expect(lib.replaceMaterialFile).toHaveBeenCalledWith(doc(), IDEA, file, expect.any(Object)));
    expect(await screen.findByText(/PDF · 512 KB · added/)).toBeInTheDocument();
    expect(screen.getByText(/512 KB of 250 MB used/)).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith('"Pitch deck" replaced with deck-v2.pdf');
  });

  it("removes a file only after confirmation", async () => {
    lib.listOwnDocuments.mockResolvedValue([doc()]);
    lib.removeDocument.mockResolvedValue(undefined);
    renderEditor();
    fireEvent.click(await screen.findByRole("button", { name: "Remove Pitch deck" }));
    expect(lib.removeDocument).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Remove file" }));
    await waitFor(() => expect(lib.removeDocument).toHaveBeenCalledWith(doc()));
    expect(await screen.findByText("No documents yet.")).toBeInTheDocument();
  });

  it("offers a retry when the materials cannot be loaded", async () => {
    lib.listOwnDocuments.mockRejectedValueOnce(new Error("network down"));
    renderEditor();
    expect(await screen.findByText(/Could not load your materials: network down/)).toBeInTheDocument();
    lib.listOwnDocuments.mockResolvedValue([doc()]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Pitch deck")).toBeInTheDocument();
  });
});
