import { beforeEach, describe, expect, it, vi } from "vitest";
import { UploadCancelledError, storageErrorMessage, uploadWithProgress } from "@/lib/storageUpload";

const session = vi.hoisted(() => ({ token: "user-jwt" as string | null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: session.token ? { access_token: session.token } : null } }) } },
}));

// A stand-in for XMLHttpRequest that records the request and lets the test finish it.
class FakeXhr {
  static last: FakeXhr;
  method = ""; url = ""; headers: Record<string, string> = {}; body: unknown; status = 0; responseText = "";
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null; onerror: (() => void) | null = null; onabort: (() => void) | null = null;
  constructor() { FakeXhr.last = this; }
  open(method: string, url: string) { this.method = method; this.url = url; }
  setRequestHeader(name: string, value: string) { this.headers[name] = value; }
  send(body: unknown) { this.body = body; }
  abort() { this.onabort?.(); }
  respond(status: number, text = "{}") { this.status = status; this.responseText = text; this.onload?.(); }
}

beforeEach(() => {
  session.token = "user-jwt";
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
});

describe("uploadWithProgress", () => {
  it("sends the raw file as the signed-in user, never overwriting, and reports progress", async () => {
    const file = new Blob(["%PDF"], { type: "application/pdf" });
    const onProgress = vi.fn();
    const done = uploadWithProgress({ bucket: "pitch-documents", path: "idea 1/ab-deck.pdf", file, contentType: "application/pdf", onProgress });
    await vi.waitFor(() => expect(FakeXhr.last?.body).toBe(file));
    const xhr = FakeXhr.last;
    expect(xhr.method).toBe("POST");
    expect(xhr.url).toBe("https://proj.supabase.co/storage/v1/object/pitch-documents/idea%201/ab-deck.pdf");
    expect(xhr.headers).toMatchObject({ Authorization: "Bearer user-jwt", apikey: "anon-key", "x-upsert": "false", "Content-Type": "application/pdf" });
    xhr.upload.onprogress?.({ lengthComputable: true, loaded: 25, total: 100 });
    expect(onProgress).toHaveBeenLastCalledWith(0.25);
    xhr.respond(200);
    await done;
    expect(onProgress).toHaveBeenLastCalledWith(1);
  });

  it("explains storage's refusals in plain words", async () => {
    const done = uploadWithProgress({ bucket: "pitch-videos", path: "i/v.mp4", file: new Blob(["x"]), contentType: "video/mp4" });
    await vi.waitFor(() => expect(FakeXhr.last?.url).toContain("pitch-videos"));
    FakeXhr.last.respond(413, JSON.stringify({ statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size" }));
    await expect(done).rejects.toThrow("This file is larger than storage allows for this kind of material.");
    expect(storageErrorMessage(400, JSON.stringify({ error: "invalid_mime_type", message: "mime type video/x-msvideo is not supported" }))).toBe("Storage does not accept this type of file.");
    expect(storageErrorMessage(400, JSON.stringify({ message: "new row violates row-level security policy" }))).toMatch(/your own pitches/);
    expect(storageErrorMessage(500, "")).toBe("The upload failed (error 500). Please try again.");
  });

  it("can be cancelled, and refuses to start without a session", async () => {
    const controller = new AbortController();
    const done = uploadWithProgress({ bucket: "b", path: "p", file: new Blob(["x"]), contentType: "image/png", signal: controller.signal });
    await vi.waitFor(() => expect(FakeXhr.last?.url).toContain("/b/p"));
    controller.abort();
    await expect(done).rejects.toBeInstanceOf(UploadCancelledError);

    session.token = null;
    await expect(uploadWithProgress({ bucket: "b", path: "p2", file: new Blob(["x"]), contentType: "image/png" })).rejects.toThrow(/Sign in again/);
  });
});
