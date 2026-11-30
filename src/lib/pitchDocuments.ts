import { supabase } from "@/integrations/supabase/client";
import { uploadWithProgress } from "@/lib/storageUpload";

// Supporting materials of a pitch: documents, images and videos. Each one is either
//  - confidential: only the founder can read the original. An investor whose request was approved and who accepted
//    the NDA gets documents and images as a copy stamped with their name (pitch-document server function), and
//    videos through a link that expires after a few minutes; or
//  - public: anyone who can see the pitch can view it, through short-lived signed links.
// The database checks every rule again (types, sizes, limits, the file really being in storage).

export const DOCUMENT_BUCKET = "pitch-documents";
export const VIDEO_BUCKET = "pitch-videos";
export const MAX_PDF_PAGES = 150;
export const MAX_TOTAL_BYTES = 250 * 1024 * 1024;
const MB = 1024 * 1024;

export type MaterialKind = "document" | "image" | "video";
export type MaterialAccess = "public" | "confidential";
export const MATERIAL_KINDS: MaterialKind[] = ["document", "image", "video"];

export interface KindRules {
  label: string;
  plural: string;
  types: string[];
  accept: string;
  maxBytes: number;
  maxCount: number;
  typeHint: string;
}

export const MATERIAL_RULES: Record<MaterialKind, KindRules> = {
  document: {
    label: "document", plural: "documents", types: ["application/pdf"], accept: ".pdf,application/pdf",
    maxBytes: 10 * MB, maxCount: 10, typeHint: "PDF",
  },
  image: {
    label: "image", plural: "images", types: ["image/png", "image/jpeg"], accept: ".png,.jpg,.jpeg,image/png,image/jpeg",
    maxBytes: 10 * MB, maxCount: 12, typeHint: "PNG or JPEG",
  },
  video: {
    label: "video", plural: "videos", types: ["video/mp4", "video/webm", "video/quicktime"],
    accept: ".mp4,.m4v,.webm,.mov,video/mp4,video/webm,video/quicktime", maxBytes: 50 * MB, maxCount: 3, typeHint: "MP4, WebM or MOV",
  },
};

export const MATERIAL_CATEGORIES: Record<MaterialKind, { value: string; label: string }[]> = {
  document: [
    { value: "pitch_deck", label: "Pitch deck" },
    { value: "business_plan", label: "Business plan" },
    { value: "financial_projections", label: "Financial projections" },
    { value: "market_research", label: "Market research report" },
    { value: "presentation", label: "Presentation" },
    { value: "other", label: "Other document" },
  ],
  image: [
    { value: "product", label: "Product image" },
    { value: "prototype", label: "Prototype" },
    { value: "design", label: "Design" },
    { value: "photo", label: "Business photo" },
    { value: "diagram", label: "Diagram or illustration" },
    { value: "other", label: "Other image" },
  ],
  video: [
    { value: "product_demo", label: "Product demonstration" },
    { value: "introduction", label: "Startup introduction" },
    { value: "prototype_demo", label: "Prototype demonstration" },
    { value: "presentation", label: "Business presentation" },
    { value: "other", label: "Other video" },
  ],
};

export const defaultCategory = (kind: MaterialKind) => MATERIAL_CATEGORIES[kind][0].value;
export const categoryLabel = (kind: MaterialKind, category: string) =>
  MATERIAL_CATEGORIES[kind].find(c => c.value === category)?.label ?? MATERIAL_CATEGORIES[kind].at(-1)!.label;

// What an investor sees: no storage path, because they can never read a confidential original.
export interface PitchDocument {
  id: string; title: string; mimeType: string; sizeBytes: number; createdAt: string;
  kind: MaterialKind; category: string; access: MaterialAccess;
}
// What the founder (all their files) or any viewer (public files only) sees: also where the file is stored.
export interface OwnDocument extends PitchDocument { filePath: string }

export const bucketFor = (kind: MaterialKind) => (kind === "video" ? VIDEO_BUCKET : DOCUMENT_BUCKET);

export const formatBytes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / MB;
  return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`; // "10 MB", not "10.0 MB"
};

const KIND_LABELS: Record<string, string> = {
  "application/pdf": "PDF", "image/png": "PNG image", "image/jpeg": "JPEG image",
  "video/mp4": "MP4 video", "video/webm": "WebM video", "video/quicktime": "MOV video",
};
export const kindLabel = (mimeType: string) => KIND_LABELS[mimeType] ?? "File";

const EXTENSION_TYPES: Record<string, string> = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime",
};
const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
};

// The type the browser reports, or (when it reports none, as some systems do for videos) the one the extension implies.
export const mimeOf = (file: { name: string; type: string }) => {
  const reported = file.type.toLowerCase();
  if (reported && reported !== "application/octet-stream") return reported;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  return EXTENSION_TYPES[ext] ?? reported;
};

export const kindOf = (mimeType: string): MaterialKind | null =>
  MATERIAL_KINDS.find(kind => MATERIAL_RULES[kind].types.includes(mimeType)) ?? null;

export const titleFromFileName = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

const OFFICE_FILE = /\.(pptx?|key|docx?|xlsx?|odp|odt|ods|csv)$/i;

// Checks that can be made from the file's name, type and size alone (the contents are checked in inspectFile).
export const validateFile = (file: { name: string; type: string; size: number }, kind: MaterialKind): string | null => {
  const rules = MATERIAL_RULES[kind];
  if (!rules.types.includes(mimeOf(file))) {
    if (kind === "document" && OFFICE_FILE.test(file.name)) {
      return "Documents must be PDFs. Export your presentation, Word or Excel file to PDF first, so investors can be given a stamped copy.";
    }
    return `Only ${rules.typeHint} files can be added as ${rules.plural}.`;
  }
  if (file.size === 0) return "This file is empty.";
  if (file.size > rules.maxBytes) return `This file is ${formatBytes(file.size)}. ${rules.plural[0].toUpperCase()}${rules.plural.slice(1)} can be at most ${formatBytes(rules.maxBytes)} each.`;
  return null;
};

// A path that is unique per upload (files are never overwritten) and starts with the idea's id, which is
// what the storage policies use to decide who may touch it.
export const storagePath = (ideaId: string, fileName: string) => {
  const dot = fileName.lastIndexOf(".");
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) : "";
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "file";
  return `${ideaId}/${crypto.randomUUID()}-${base}${ext ? `.${ext}` : ""}`;
};

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((b, i) => bytes[offset + i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
// MP4 and MOV files are a list of boxes; the first one is almost always "ftyp", older QuickTime files may start with another.
const QUICKTIME_BOXES = ["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"];

const matchesType = (head: Uint8Array, mimeType: string) => {
  switch (mimeType) {
    case "application/pdf": return startsWith(head, [0x25, 0x50, 0x44, 0x46]); // %PDF
    case "image/png": return startsWith(head, [0x89, 0x50, 0x4e, 0x47]);
    case "image/jpeg": return startsWith(head, [0xff, 0xd8, 0xff]);
    case "video/webm": return startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]);
    case "video/mp4": case "video/quicktime": return QUICKTIME_BOXES.includes(ascii(head, 4, 8));
    default: return false;
  }
};

const toHex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, "0")).join("");

// Reads the file: confirms the contents really are what the type says, rejects PDFs that could not be stamped
// (locked, damaged or very long), and returns the fingerprint that is stored with the file.
export async function inspectFile(file: Blob, mimeType: string): Promise<{ sha256: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!matchesType(bytes.subarray(0, 16), mimeType)) {
    throw new Error(`The contents of this file do not match its type. Choose a real ${kindLabel(mimeType).replace(/ (image|video)$/, "")} file.`);
  }

  if (mimeType === "application/pdf") {
    const { PDFDocument } = await import("pdf-lib");
    let pages: number;
    try {
      pages = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
    } catch {
      throw new Error("This PDF is password-protected or damaged. Remove the password or export it again, then retry.");
    }
    if (pages > MAX_PDF_PAGES) throw new Error(`This PDF has ${pages} pages. Documents can have at most ${MAX_PDF_PAGES} pages.`);
  }

  return { sha256: toHex(await crypto.subtle.digest("SHA-256", bytes)) };
}

// How much room the pitch has left, so the browser can refuse a file before sending it (the database checks again).
export const limitProblem = (kind: MaterialKind, existing: { kind: MaterialKind; sizeBytes: number }[], adding: { size: number }[]): string | null => {
  const rules = MATERIAL_RULES[kind];
  const count = existing.filter(d => d.kind === kind).length + adding.length;
  if (count > rules.maxCount) return `A pitch can have at most ${rules.maxCount} ${rules.plural}.`;
  const total = existing.reduce((sum, d) => sum + d.sizeBytes, 0) + adding.reduce((sum, f) => sum + f.size, 0);
  if (total > MAX_TOTAL_BYTES) return `A pitch can hold at most ${formatBytes(MAX_TOTAL_BYTES)} of supporting materials. Remove something first.`;
  return null;
};

export const friendlyDatabaseError = (message: string) => {
  if (/pitch_documents_size/.test(message)) return "This file is too large for its kind of material.";
  if (/pitch_documents_mime/.test(message)) return "This type of file cannot be added here.";
  if (/pitch_documents_category/.test(message)) return "Choose a category from the list.";
  if (/row-level security|own pitches/i.test(message)) return "You can only add materials to your own pitches.";
  return message;
};

const COLUMNS = "id, title, file_path, mime_type, size_bytes, created_at, kind, category, access";

type Row = {
  id: string; title: string; file_path: string; mime_type: string; size_bytes: number; created_at: string;
  kind: string; category: string; access: string;
};

const asKind = (value: string, mimeType: string): MaterialKind =>
  (MATERIAL_KINDS as string[]).includes(value) ? (value as MaterialKind) : (kindOf(mimeType) ?? "document");
const asAccess = (value: string): MaterialAccess => (value === "public" ? "public" : "confidential");

const toOwn = (row: Row): OwnDocument => ({
  id: row.id, title: row.title, filePath: row.file_path, mimeType: row.mime_type, sizeBytes: row.size_bytes, createdAt: row.created_at,
  kind: asKind(row.kind, row.mime_type), category: row.category, access: asAccess(row.access),
});

// Everything the founder has added to their own pitch (the table only gives a founder their own files).
export async function listOwnDocuments(ideaId: string): Promise<OwnDocument[]> {
  const { data, error } = await supabase.from("pitch_documents").select(COLUMNS).eq("idea_id", ideaId).order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(toOwn);
}

// The public materials of a pitch, for anyone who can see the pitch (the database applies the pitch's own visibility).
export async function listPublicMaterials(ideaId: string): Promise<OwnDocument[]> {
  const { data, error } = await supabase.from("pitch_documents").select(COLUMNS)
    .eq("idea_id", ideaId).eq("access", "public").order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map(toOwn);
}

// The only list an investor can get of the confidential materials: names and sizes, after the server has checked access.
export async function listSharedDocuments(ideaId: string): Promise<PitchDocument[]> {
  const { data, error } = await supabase.rpc("list_pitch_documents", { _idea_id: ideaId });
  if (error) throw new Error(error.message);
  return (data ?? []).map(d => ({
    id: d.id, title: d.title, mimeType: d.mime_type, sizeBytes: d.size_bytes, createdAt: d.created_at,
    kind: asKind(d.kind, d.mime_type), category: d.category, access: asAccess(d.access),
  }));
}

// Short-lived links to files the caller may read (their own, or public ones), keyed by material id.
export async function signedUrls(docs: OwnDocument[], expiresIn = 3600): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const kind of ["document", "video"] as const) {
    const group = docs.filter(d => bucketFor(d.kind) === bucketFor(kind));
    if (!group.length) continue;
    const { data, error } = await supabase.storage.from(bucketFor(kind)).createSignedUrls(group.map(d => d.filePath), expiresIn);
    if (error || !data) continue;
    const byPath = new Map(data.filter(s => s.signedUrl && !s.error).map(s => [s.path, s.signedUrl]));
    for (const d of group) {
      const url = byPath.get(d.filePath);
      if (url) out[d.id] = url;
    }
  }
  return out;
}

export const fileNameFor = (doc: Pick<PitchDocument, "title" | "mimeType">) =>
  `${doc.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file"}.${EXTENSIONS[doc.mimeType] ?? "bin"}`;

// A link that downloads the original of a file the caller may read (their own, or a public one).
export async function downloadLink(doc: OwnDocument): Promise<string> {
  const { data, error } = await supabase.storage.from(bucketFor(doc.kind)).createSignedUrl(doc.filePath, 300, { download: fileNameFor(doc) });
  if (error || !data?.signedUrl) throw new Error("The file could not be prepared for download. Please try again.");
  return data.signedUrl;
}

export interface UploadOptions { onProgress?: (fraction: number) => void; signal?: AbortSignal }

const checkedFile = async (file: File, kind: MaterialKind) => {
  const problem = validateFile(file, kind);
  if (problem) throw new Error(problem);
  const mimeType = mimeOf(file);
  const { sha256 } = await inspectFile(file, mimeType);
  return { mimeType, sha256 };
};

const cleanTitle = (title: string, fileName: string) => {
  const clean = title.trim() || titleFromFileName(fileName);
  if (!clean) throw new Error("Give the file a title.");
  if (clean.length > 120) throw new Error("The title can have at most 120 characters.");
  return clean;
};

export async function uploadMaterial(input: {
  ideaId: string; userId: string; file: File; kind: MaterialKind; title: string; category: string; access: MaterialAccess;
} & UploadOptions): Promise<OwnDocument> {
  const { ideaId, userId, file, kind } = input;
  const title = cleanTitle(input.title, file.name);
  const { mimeType, sha256 } = await checkedFile(file, kind);
  const bucket = bucketFor(kind);
  const path = storagePath(ideaId, file.name);

  await uploadWithProgress({ bucket, path, file, contentType: mimeType, onProgress: input.onProgress, signal: input.signal });

  const { data, error } = await supabase.from("pitch_documents")
    .insert({
      idea_id: ideaId, title, file_path: path, mime_type: mimeType, size_bytes: file.size, sha256, uploaded_by: userId,
      kind, category: input.category, access: input.access,
    })
    .select(COLUMNS).single();
  if (error) {
    await supabase.storage.from(bucket).remove([path]); // do not leave a file nobody can see
    throw new Error(friendlyDatabaseError(error.message));
  }
  return toOwn(data);
}

// Puts a new file in place of an existing one, keeping its title, category and access level.
export async function replaceMaterialFile(doc: OwnDocument, ideaId: string, file: File, options: UploadOptions = {}): Promise<OwnDocument> {
  const { mimeType, sha256 } = await checkedFile(file, doc.kind);
  const bucket = bucketFor(doc.kind);
  const path = storagePath(ideaId, file.name);

  await uploadWithProgress({ bucket, path, file, contentType: mimeType, onProgress: options.onProgress, signal: options.signal });

  const { data, error } = await supabase.from("pitch_documents")
    .update({ file_path: path, mime_type: mimeType, size_bytes: file.size, sha256 })
    .eq("id", doc.id).select(COLUMNS).single();
  if (error) {
    await supabase.storage.from(bucket).remove([path]);
    throw new Error(friendlyDatabaseError(error.message));
  }
  await supabase.storage.from(bucket).remove([doc.filePath]); // the old original is no longer referenced
  return toOwn(data);
}

export async function updateMaterial(id: string, changes: { title?: string; category?: string; access?: MaterialAccess }): Promise<OwnDocument> {
  const patch: { title?: string; category?: string; access?: MaterialAccess } = { ...changes };
  if (patch.title !== undefined) {
    patch.title = patch.title.trim();
    if (!patch.title) throw new Error("Give the file a title.");
    if (patch.title.length > 120) throw new Error("The title can have at most 120 characters.");
  }
  const { data, error } = await supabase.from("pitch_documents").update(patch).eq("id", id).select(COLUMNS).single();
  if (error) throw new Error(friendlyDatabaseError(error.message));
  return toOwn(data);
}

export async function removeDocument(doc: OwnDocument): Promise<void> {
  const { error } = await supabase.from("pitch_documents").delete().eq("id", doc.id);
  if (error) throw new Error(error.message);
  await supabase.storage.from(bucketFor(doc.kind)).remove([doc.filePath]); // the record is already gone; a leftover file is only visible to its owner
}

const messageFromFailure = async (error: unknown, fallback: string) => {
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const body = await context.json();
      if (typeof body?.error === "string") return body.error as string;
    } catch { /* fall through */ }
  }
  return fallback;
};

// Asks the server for a copy of a confidential document or image stamped with the signed-in person's name and email.
// The original is never sent.
export async function fetchStampedCopy(documentId: string): Promise<Blob> {
  const { data, error } = await supabase.functions.invoke("pitch-document", { body: { document_id: documentId } });
  if (error) throw new Error(await messageFromFailure(error, "The document could not be opened. Please try again."));
  if (!(data instanceof Blob)) throw new Error("The document could not be prepared. Please try again.");
  return data;
}

export interface VideoLink { url: string; expiresIn: number; viewerName: string; viewerEmail: string }

// A confidential video cannot be stamped, so after the same access check (which also records the view) the server
// returns a link to it that stops working after a few minutes.
export async function openConfidentialVideo(documentId: string): Promise<VideoLink> {
  const { data, error } = await supabase.functions.invoke("pitch-document", { body: { document_id: documentId } });
  if (error) throw new Error(await messageFromFailure(error, "The video could not be opened. Please try again."));
  const body = data as { url?: unknown; expires_in?: unknown; viewer_name?: unknown; viewer_email?: unknown } | null;
  if (!body || typeof body.url !== "string" || !/^https?:\/\//.test(body.url)) throw new Error("The video could not be prepared. Please try again.");
  return {
    url: body.url,
    expiresIn: typeof body.expires_in === "number" ? body.expires_in : 600,
    viewerName: typeof body.viewer_name === "string" ? body.viewer_name : "",
    viewerEmail: typeof body.viewer_email === "string" ? body.viewer_email : "",
  };
}

export const downloadName = (title: string) =>
  `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "document"}-confidential.pdf`;
