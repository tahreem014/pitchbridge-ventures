// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  MATERIAL_RULES, MAX_PDF_PAGES, MAX_TOTAL_BYTES, categoryLabel, downloadName, fetchStampedCopy, fileNameFor, formatBytes,
  friendlyDatabaseError, inspectFile, kindLabel, kindOf, limitProblem, listPublicMaterials, listSharedDocuments, mimeOf,
  openConfidentialVideo, removeDocument, replaceMaterialFile, signedUrls, storagePath, titleFromFileName, updateMaterial,
  uploadMaterial, validateFile, type OwnDocument,
} from "@/lib/pitchDocuments";

const IDEA = "a0000000-0000-4000-8000-000000000012";
const ME = "11111111-1111-4111-8111-111111111111";
const MB = 1024 * 1024;

const m = vi.hoisted(() => ({
  put: vi.fn(), remove: vi.fn(), insert: vi.fn(), update: vi.fn(), del: vi.fn(), select: vi.fn(), rpc: vi.fn(), invoke: vi.fn(),
  sign: vi.fn(), signOne: vi.fn(),
}));

vi.mock("@/lib/storageUpload", async importOriginal => ({ ...(await importOriginal<typeof import("@/lib/storageUpload")>()), uploadWithProgress: m.put }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const filters: [string, unknown][] = [];
      const chain = {
        insert: (row: unknown) => ({ select: () => ({ single: () => m.insert(row) }) }),
        update: (patch: unknown) => ({ eq: (c: string, v: string) => ({ select: () => ({ single: () => m.update(patch, c, v) }) }) }),
        delete: () => ({ eq: (column: string, value: string) => m.del(column, value) }),
        select: () => chain,
        eq: (c: string, v: unknown) => { filters.push([c, v]); return chain; },
        order: () => m.select(filters),
      };
      return chain;
    },
    storage: {
      from: (bucket: string) => ({
        remove: (...a: unknown[]) => m.remove(bucket, ...a),
        createSignedUrls: (...a: unknown[]) => m.sign(bucket, ...a),
        createSignedUrl: (...a: unknown[]) => m.signOne(bucket, ...a),
      }),
    },
    rpc: (...a: unknown[]) => m.rpc(...a),
    functions: { invoke: (...a: unknown[]) => m.invoke(...a) },
  },
}));

const makePdf = async (pages = 1) => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < pages; i++) pdf.addPage([300, 300]);
  return pdf.save();
};
const pdfFile = async (pages = 1, name = "deck.pdf") => new File([await makePdf(pages)], name, { type: "application/pdf" });
const pngBytes = () => new Uint8Array(readFileSync(resolve(process.cwd(), "public/apple-touch-icon.png")));
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
// The first box of an MP4 file: size, "ftyp", brand.
const mp4Bytes = () => new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 1, 2, 3, 4]);
const webmBytes = () => new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 1, 2, 3, 4, 5, 6, 7, 8]);

const row = (over: Record<string, unknown> = {}) => ({
  id: "doc-1", title: "deck", file_path: "p", mime_type: "application/pdf", size_bytes: 100, created_at: "2026-10-26T10:00:00Z",
  kind: "document", category: "pitch_deck", access: "confidential", ...over,
});
const own = (over: Partial<OwnDocument> = {}): OwnDocument => ({
  id: "doc-1", title: "Deck", filePath: `${IDEA}/abc-deck.pdf`, mimeType: "application/pdf", sizeBytes: 10, createdAt: "2026-10-26T10:00:00Z",
  kind: "document", category: "pitch_deck", access: "confidential", ...over,
});

beforeEach(() => {
  Object.values(m).forEach(fn => fn.mockReset());
  m.put.mockResolvedValue(undefined);
  m.remove.mockResolvedValue({ data: [], error: null });
  m.del.mockResolvedValue({ error: null });
});

describe("file helpers", () => {
  it("formats sizes for people", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(1.5 * MB)).toBe("1.5 MB");
    expect(formatBytes(10 * MB)).toBe("10 MB"); // whole megabytes have no decimal
  });

  it("names the kinds of file and the categories", () => {
    expect(kindLabel("application/pdf")).toBe("PDF");
    expect(kindLabel("image/png")).toBe("PNG image");
    expect(kindLabel("video/quicktime")).toBe("MOV video");
    expect(kindLabel("application/zip")).toBe("File");
    expect(categoryLabel("document", "financial_projections")).toBe("Financial projections");
    expect(categoryLabel("video", "product_demo")).toBe("Product demonstration");
    expect(categoryLabel("image", "nonsense")).toBe("Other image");
  });

  it("suggests a title from the file name", () => {
    expect(titleFromFileName("Pitch_Deck-v2.pdf")).toBe("Pitch Deck v2");
    expect(titleFromFileName("financials.PNG")).toBe("financials");
  });

  it("works out a file's type from its extension when the browser reports none", () => {
    expect(mimeOf({ name: "demo.MOV", type: "" })).toBe("video/quicktime");
    expect(mimeOf({ name: "demo.mp4", type: "application/octet-stream" })).toBe("video/mp4");
    expect(mimeOf({ name: "x.pdf", type: "application/pdf" })).toBe("application/pdf");
    expect(kindOf("video/webm")).toBe("video");
    expect(kindOf("image/jpeg")).toBe("image");
    expect(kindOf("text/plain")).toBeNull();
  });

  it("accepts each kind's own types within its size limit", () => {
    expect(validateFile({ name: "a.pdf", type: "application/pdf", size: 1000 }, "document")).toBeNull();
    expect(validateFile({ name: "a.png", type: "image/png", size: 10 * MB }, "image")).toBeNull();
    expect(validateFile({ name: "a.jpg", type: "image/jpeg", size: 1 }, "image")).toBeNull();
    expect(validateFile({ name: "a.mov", type: "", size: 50 * MB }, "video")).toBeNull();
    expect(validateFile({ name: "a.webm", type: "video/webm", size: 1 }, "video")).toBeNull();
  });

  it("refuses the wrong types, empty files and files over each kind's limit", () => {
    expect(validateFile({ name: "a.png", type: "image/png", size: 10 }, "document")).toMatch(/Only PDF files can be added as documents/);
    expect(validateFile({ name: "a.webp", type: "image/webp", size: 10 }, "image")).toMatch(/Only PNG or JPEG files/);
    expect(validateFile({ name: "a.avi", type: "video/x-msvideo", size: 10 }, "video")).toMatch(/Only MP4, WebM or MOV files/);
    expect(validateFile({ name: "a.pdf", type: "application/pdf", size: 0 }, "document")).toMatch(/empty/);
    expect(validateFile({ name: "a.pdf", type: "application/pdf", size: 10 * MB + 1 }, "document")).toMatch(/at most 10 MB each/);
    expect(validateFile({ name: "a.mp4", type: "video/mp4", size: 50 * MB + 1 }, "video")).toMatch(/Videos can be at most 50 MB each/);
  });

  it("asks for a PDF export of presentations and office files", () => {
    expect(validateFile({ name: "Deck.pptx", type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", size: 10 }, "document"))
      .toMatch(/Export your presentation, Word or Excel file to PDF/);
    expect(validateFile({ name: "Model.xlsx", type: "", size: 10 }, "document")).toMatch(/to PDF first/);
  });

  it("checks the per-kind counts and the total per pitch", () => {
    const videos = Array.from({ length: 3 }, () => ({ kind: "video" as const, sizeBytes: MB }));
    expect(limitProblem("video", videos, [{ size: 1 }])).toBe("A pitch can have at most 3 videos.");
    expect(limitProblem("image", videos, [{ size: 1 }])).toBeNull();
    expect(limitProblem("image", [{ kind: "video", sizeBytes: MAX_TOTAL_BYTES - 10 }], [{ size: 11 }])).toMatch(/at most 250 MB/);
    expect(MATERIAL_RULES.document.maxCount).toBe(10);
    expect(MATERIAL_RULES.image.maxCount).toBe(12);
  });

  it("builds a unique path inside the idea's own folder, with a safe name", () => {
    const a = storagePath(IDEA, "My Deck (FINAL) ✓.PDF");
    const b = storagePath(IDEA, "My Deck (FINAL) ✓.PDF");
    expect(a).toMatch(new RegExp(`^${IDEA}/[0-9a-f-]{36}-my-deck-final\\.pdf$`));
    expect(a).not.toBe(b);
    const sneaky = storagePath(IDEA, "../../etc/passwd.pdf");
    expect(sneaky.startsWith(`${IDEA}/`)).toBe(true);
    expect(sneaky.slice(IDEA.length + 1)).not.toContain("/");
    expect(sneaky).not.toContain("..");
  });

  it("names downloads after the file", () => {
    expect(downloadName("Pitch deck (v2)")).toBe("pitch-deck-v2-confidential.pdf");
    expect(downloadName("???")).toBe("document-confidential.pdf");
    expect(fileNameFor({ title: "Product Demo!", mimeType: "video/quicktime" })).toBe("product-demo.mov");
  });

  it("turns database rule names into plain messages", () => {
    expect(friendlyDatabaseError('new row violates check constraint "pitch_documents_size"')).toMatch(/too large/);
    expect(friendlyDatabaseError('new row violates row-level security policy for table "pitch_documents"')).toMatch(/your own pitches/);
    expect(friendlyDatabaseError("A pitch can have at most 3 videos.")).toBe("A pitch can have at most 3 videos.");
  });
});

describe("inspectFile", () => {
  it("returns the SHA-256 fingerprint of the exact bytes", async () => {
    const bytes = await makePdf(2);
    const { sha256: fingerprint } = await inspectFile(new File([bytes], "deck.pdf", { type: "application/pdf" }), "application/pdf");
    expect(fingerprint).toBe(sha256(bytes));
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("accepts a real PNG, MP4 and WebM", async () => {
    const png = pngBytes();
    expect((await inspectFile(new File([png], "logo.png"), "image/png")).sha256).toBe(sha256(png));
    expect((await inspectFile(new File([mp4Bytes()], "demo.mp4"), "video/mp4")).sha256).toBe(sha256(mp4Bytes()));
    expect((await inspectFile(new File([mp4Bytes()], "demo.mov"), "video/quicktime")).sha256).toMatch(/^[0-9a-f]{64}$/);
    expect((await inspectFile(new File([webmBytes()], "demo.webm"), "video/webm")).sha256).toBe(sha256(webmBytes()));
  });

  it("rejects a file whose contents do not match its type", async () => {
    await expect(inspectFile(new File(["just some text"], "deck.pdf"), "application/pdf")).rejects.toThrow(/do not match its type. Choose a real PDF file/);
    await expect(inspectFile(new File([pngBytes()], "photo.jpg"), "image/jpeg")).rejects.toThrow(/do not match its type/);
    await expect(inspectFile(new File([webmBytes()], "demo.mp4"), "video/mp4")).rejects.toThrow(/Choose a real MP4 file/);
    await expect(inspectFile(new File(["renamed.exe"], "demo.webm"), "video/webm")).rejects.toThrow(/do not match/);
  });

  it("rejects a damaged PDF", async () => {
    const whole = await makePdf(3);
    const truncated = new File([whole.slice(0, Math.floor(whole.length / 2))], "deck.pdf");
    await expect(inspectFile(truncated, "application/pdf")).rejects.toThrow(/password-protected or damaged/);
  });

  it("rejects a PDF with too many pages", async () => {
    await expect(inspectFile(await pdfFile(MAX_PDF_PAGES + 1), "application/pdf")).rejects.toThrow(new RegExp(`${MAX_PDF_PAGES + 1} pages`));
  });
});

describe("uploadMaterial", () => {
  const base = { ideaId: IDEA, userId: ME, title: "", category: "pitch_deck", access: "confidential" as const };

  it("uploads a document into the idea's folder with progress, then records it", async () => {
    m.insert.mockResolvedValue({ data: row(), error: null });
    const file = await pdfFile(1, "Pitch_Deck.pdf");
    const onProgress = vi.fn();
    const doc = await uploadMaterial({ ...base, file, kind: "document", onProgress });

    const sent = m.put.mock.calls[0][0];
    expect(sent).toMatchObject({ bucket: "pitch-documents", contentType: "application/pdf", file, onProgress });
    expect(sent.path).toMatch(new RegExp(`^${IDEA}/`));

    const inserted = m.insert.mock.calls[0][0];
    expect(inserted).toMatchObject({
      idea_id: IDEA, title: "Pitch Deck", file_path: sent.path, mime_type: "application/pdf", size_bytes: file.size, uploaded_by: ME,
      kind: "document", category: "pitch_deck", access: "confidential",
    });
    expect(inserted.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(doc).toMatchObject({ id: "doc-1", mimeType: "application/pdf", sizeBytes: 100, kind: "document", access: "confidential" });
  });

  it("puts videos in the video bucket, with the type worked out from the name when the browser gives none", async () => {
    m.insert.mockResolvedValue({ data: row({ kind: "video", mime_type: "video/quicktime", access: "public" }), error: null });
    const file = new File([mp4Bytes()], "Demo Day.mov", { type: "" });
    const doc = await uploadMaterial({ ...base, file, kind: "video", category: "product_demo", access: "public", title: "Demo" });
    expect(m.put.mock.calls[0][0]).toMatchObject({ bucket: "pitch-videos", contentType: "video/quicktime" });
    expect(m.insert.mock.calls[0][0]).toMatchObject({ kind: "video", mime_type: "video/quicktime", access: "public", category: "product_demo", title: "Demo" });
    expect(doc).toMatchObject({ kind: "video", access: "public" });
  });

  it("removes the uploaded file again if the record could not be saved", async () => {
    m.insert.mockResolvedValue({ data: null, error: { message: "A pitch can have at most 10 documents." } });
    await expect(uploadMaterial({ ...base, file: await pdfFile(), kind: "document", title: "Deck" })).rejects.toThrow("A pitch can have at most 10 documents.");
    expect(m.remove).toHaveBeenCalledWith("pitch-documents", [m.put.mock.calls[0][0].path]);
  });

  it("saves nothing if the upload itself fails", async () => {
    m.put.mockRejectedValue(new Error("Storage does not accept this type of file."));
    await expect(uploadMaterial({ ...base, file: await pdfFile(), kind: "document", title: "Deck" })).rejects.toThrow("Storage does not accept");
    expect(m.insert).not.toHaveBeenCalled();
  });

  it("refuses bad files before anything is sent", async () => {
    const zip = new File(["x"], "a.zip", { type: "application/zip" });
    await expect(uploadMaterial({ ...base, file: zip, kind: "document", title: "Zip" })).rejects.toThrow(/Only PDF files/);
    const fake = new File(["not a pdf"], "a.pdf", { type: "application/pdf" });
    await expect(uploadMaterial({ ...base, file: fake, kind: "document", title: "Fake" })).rejects.toThrow(/do not match/);
    const image = new File([pngBytes()], "a.png", { type: "image/png" });
    await expect(uploadMaterial({ ...base, file: image, kind: "video", title: "Not a video" })).rejects.toThrow(/Only MP4, WebM or MOV/);
    await expect(uploadMaterial({ ...base, file: await pdfFile(), kind: "document", title: "x".repeat(121) })).rejects.toThrow(/120 characters/);
    expect(m.put).not.toHaveBeenCalled();
    expect(m.insert).not.toHaveBeenCalled();
  });
});

describe("replacing, editing and removing", () => {
  it("replaces a file in place and then deletes the old original", async () => {
    m.update.mockResolvedValue({ data: row({ file_path: "new-path", size_bytes: 999 }), error: null });
    const old = own();
    const file = await pdfFile(1, "deck-v2.pdf");
    const updated = await replaceMaterialFile(old, IDEA, file);
    const sent = m.put.mock.calls[0][0];
    expect(sent).toMatchObject({ bucket: "pitch-documents", contentType: "application/pdf" });
    const [patch, column, id] = m.update.mock.calls[0];
    expect(patch).toMatchObject({ file_path: sent.path, mime_type: "application/pdf", size_bytes: file.size });
    expect(patch.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect([column, id]).toEqual(["id", "doc-1"]);
    expect(m.remove).toHaveBeenCalledWith("pitch-documents", [old.filePath]);
    expect(updated.filePath).toBe("new-path");
  });

  it("keeps the old file and drops the new one if the replacement is refused", async () => {
    m.update.mockResolvedValue({ data: null, error: { message: "A pitch can hold at most 250 MB of supporting materials. Remove something first." } });
    const old = own({ kind: "video", mimeType: "video/mp4", filePath: `${IDEA}/old.mp4` });
    await expect(replaceMaterialFile(old, IDEA, new File([mp4Bytes()], "new.mp4", { type: "video/mp4" }))).rejects.toThrow(/250 MB/);
    expect(m.remove).toHaveBeenCalledTimes(1);
    expect(m.remove).toHaveBeenCalledWith("pitch-videos", [m.put.mock.calls[0][0].path]);
  });

  it("only accepts a replacement of the same kind", async () => {
    await expect(replaceMaterialFile(own(), IDEA, new File([pngBytes()], "a.png", { type: "image/png" }))).rejects.toThrow(/Only PDF files/);
    expect(m.put).not.toHaveBeenCalled();
  });

  it("saves a new title, category and access level", async () => {
    m.update.mockResolvedValue({ data: row({ title: "Investor deck", access: "public" }), error: null });
    const doc = await updateMaterial("doc-1", { title: "  Investor deck ", category: "presentation", access: "public" });
    expect(m.update).toHaveBeenCalledWith({ title: "Investor deck", category: "presentation", access: "public" }, "id", "doc-1");
    expect(doc.access).toBe("public");
    await expect(updateMaterial("doc-1", { title: "   " })).rejects.toThrow(/Give the file a title/);
  });

  it("deletes the record, then the file from the right bucket", async () => {
    await removeDocument(own());
    expect(m.del).toHaveBeenCalledWith("id", "doc-1");
    expect(m.remove).toHaveBeenCalledWith("pitch-documents", [`${IDEA}/abc-deck.pdf`]);
    await removeDocument(own({ kind: "video", filePath: `${IDEA}/v.mp4` }));
    expect(m.remove).toHaveBeenLastCalledWith("pitch-videos", [`${IDEA}/v.mp4`]);
  });

  it("keeps the file if the record could not be deleted", async () => {
    m.del.mockResolvedValue({ error: { message: "nope" } });
    await expect(removeDocument(own())).rejects.toThrow("nope");
    expect(m.remove).not.toHaveBeenCalled();
  });
});

describe("reading", () => {
  it("lists the public materials of a pitch", async () => {
    m.select.mockResolvedValue({ data: [row({ kind: "image", mime_type: "image/png", access: "public" })], error: null });
    const list = await listPublicMaterials(IDEA);
    expect(m.select).toHaveBeenCalledWith([["idea_id", IDEA], ["access", "public"]]);
    expect(list[0]).toMatchObject({ kind: "image", access: "public", filePath: "p" });
  });

  it("makes signed links per bucket and keys them by material", async () => {
    m.sign.mockImplementation(async (bucket: string, paths: string[]) => ({ data: paths.map(path => ({ path, signedUrl: `https://s/${bucket}/${path}`, error: null })), error: null }));
    const urls = await signedUrls([own({ id: "a", kind: "image", filePath: "i.png" }), own({ id: "b", kind: "video", filePath: "v.mp4" })]);
    expect(urls).toEqual({ a: "https://s/pitch-documents/i.png", b: "https://s/pitch-videos/v.mp4" });
    expect(m.sign).toHaveBeenCalledWith("pitch-documents", ["i.png"], 3600);
    expect(m.sign).toHaveBeenCalledWith("pitch-videos", ["v.mp4"], 3600);
  });

  it("maps the server's list of confidential materials, which has no storage path", async () => {
    m.rpc.mockResolvedValue({
      data: [{ id: "d1", title: "Deck", mime_type: "application/pdf", size_bytes: 2048, created_at: "2026-10-26T10:00:00Z", kind: "document", category: "business_plan", access: "confidential" }],
      error: null,
    });
    const docs = await listSharedDocuments(IDEA);
    expect(m.rpc).toHaveBeenCalledWith("list_pitch_documents", { _idea_id: IDEA });
    expect(docs).toEqual([{ id: "d1", title: "Deck", mimeType: "application/pdf", sizeBytes: 2048, createdAt: "2026-10-26T10:00:00Z", kind: "document", category: "business_plan", access: "confidential" }]);
  });

  it("throws the server's reason when access is refused", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "You do not have access to this pitch" } });
    await expect(listSharedDocuments(IDEA)).rejects.toThrow("You do not have access to this pitch");
  });
});

describe("fetchStampedCopy", () => {
  it("asks the server function for the document and returns the stamped file", async () => {
    const blob = new Blob(["%PDF-stamped"], { type: "application/pdf" });
    m.invoke.mockResolvedValue({ data: blob, error: null });
    expect(await fetchStampedCopy("doc-1")).toBe(blob);
    expect(m.invoke).toHaveBeenCalledWith("pitch-document", { body: { document_id: "doc-1" } });
  });

  it("shows the reason the server gave", async () => {
    const error = Object.assign(new Error("Edge Function returned a non-2xx status code"), {
      context: new Response(JSON.stringify({ error: "You do not have access to this document" }), { status: 403 }),
    });
    m.invoke.mockResolvedValue({ data: null, error });
    await expect(fetchStampedCopy("doc-1")).rejects.toThrow("You do not have access to this document");
  });

  it("falls back to a plain message when the server gave no reason", async () => {
    m.invoke.mockResolvedValue({ data: null, error: new Error("Failed to send a request to the Edge Function") });
    await expect(fetchStampedCopy("doc-1")).rejects.toThrow("The document could not be opened. Please try again.");
  });

  it("does not accept an answer that is not a file", async () => {
    m.invoke.mockResolvedValue({ data: { hello: "world" }, error: null });
    await expect(fetchStampedCopy("doc-1")).rejects.toThrow(/could not be prepared/);
  });
});

describe("openConfidentialVideo", () => {
  it("returns the short-lived link and who is watching", async () => {
    m.invoke.mockResolvedValue({ data: { url: "https://x.supabase.co/storage/v1/object/sign/pitch-videos/a.mp4?token=t", expires_in: 600, viewer_name: "Priya", viewer_email: "p@x.test" }, error: null });
    expect(await openConfidentialVideo("v1")).toEqual({ url: "https://x.supabase.co/storage/v1/object/sign/pitch-videos/a.mp4?token=t", expiresIn: 600, viewerName: "Priya", viewerEmail: "p@x.test" });
    expect(m.invoke).toHaveBeenCalledWith("pitch-document", { body: { document_id: "v1" } });
  });

  it("refuses an answer without a web link, and shows the server's reason", async () => {
    m.invoke.mockResolvedValue({ data: { url: "javascript:alert(1)" }, error: null });
    await expect(openConfidentialVideo("v1")).rejects.toThrow(/could not be prepared/);
    m.invoke.mockResolvedValue({ data: null, error: Object.assign(new Error("x"), { context: new Response(JSON.stringify({ error: "You do not have access to this document" }), { status: 403 }) }) });
    await expect(openConfidentialVideo("v1")).rejects.toThrow("You do not have access to this document");
  });
});
