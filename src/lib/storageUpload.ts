import { supabase } from "@/integrations/supabase/client";

// supabase-js cannot report upload progress, so this sends the same request it would (the raw file with its type,
// never overwriting an existing file) through XMLHttpRequest, which can. Storage still applies the bucket's size
// and type limits and its access policies to the signed-in user, exactly as for a supabase-js upload.

export class UploadCancelledError extends Error {
  constructor() {
    super("The upload was cancelled.");
    this.name = "UploadCancelledError";
  }
}

const storageUrl = () => `${import.meta.env.VITE_SUPABASE_URL}/storage/v1`;
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

// Storage answers with JSON such as {"statusCode":"413","error":"Payload too large","message":"..."}.
export const storageErrorMessage = (status: number, body: string): string => {
  let message = "";
  try {
    const parsed = JSON.parse(body) as { message?: unknown; error?: unknown };
    message = [parsed.message, parsed.error].filter(v => typeof v === "string").join(" ");
  } catch { message = body.slice(0, 200); }
  if (status === 413 || /maximum allowed size|too large/i.test(message)) return "This file is larger than storage allows for this kind of material.";
  if (/mime type|invalid_mime_type/i.test(message)) return "Storage does not accept this type of file.";
  if (/row-level security|unauthorized|not allowed/i.test(message) || status === 401 || status === 403) return "You can only upload files to your own pitches. Try signing in again.";
  if (/already exists|duplicate/i.test(message) || status === 409) return "A file with this name already exists. Please try again.";
  return message ? `The upload failed: ${message}` : `The upload failed (error ${status}). Please try again.`;
};

export async function uploadWithProgress(opts: {
  bucket: string;
  path: string;
  file: Blob;
  contentType: string;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session has ended. Sign in again to upload files.");
  if (opts.signal?.aborted) throw new UploadCancelledError();

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${storageUrl()}/object/${opts.bucket}/${encodePath(opts.path)}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=0");
    xhr.setRequestHeader("Content-Type", opts.contentType);
    xhr.upload.onprogress = event => {
      if (event.lengthComputable && event.total > 0) opts.onProgress?.(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { opts.onProgress?.(1); resolve(); }
      else reject(new Error(storageErrorMessage(xhr.status, xhr.responseText)));
    };
    xhr.onerror = () => reject(new Error("The upload failed. Check your connection and try again."));
    xhr.onabort = () => reject(new UploadCancelledError());
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(opts.file);
  });
}
